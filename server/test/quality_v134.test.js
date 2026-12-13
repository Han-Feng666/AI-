import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v134';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc, storeSrc, libSrc;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  storeSrc = fs.readFileSync(path.join(__dirname, '../src/knowledge_store.js'), 'utf8');
  libSrc = fs.readFileSync(path.join(__dirname, '../src/lib.js'), 'utf8');
});

// ===== 1. 四处注入文案全部校准为用户口径（人名禁/地名放/情节借鉴须改编） =====

test('v134: 章法块引导语为新口径', () => {
  const m = storeSrc.match(/【参考作品章法示范[^\n]*/);
  assert.ok(m, '应存在章法块引导语');
  assert.ok(m[0].includes('人物名/称谓严禁使用'), '人名禁令应保留');
  assert.ok(m[0].includes('地名可复用'), '地名应明确放开');
  assert.ok(m[0].includes('情节可借鉴其冲突与节奏骨架但须改编'), '情节应允许借鉴但要求改编');
  assert.ok(!m[0].includes('一律不得用于本书'), '旧口径全禁文案应移除');
});

test('v134: 方案路由剧情参考块为新口径', () => {
  const m = routesSrc.match(/【已导入小说剧情参考[^\n]*/);
  assert.ok(m, '应存在方案剧情参考块');
  assert.ok(m[0].includes('可借鉴其节奏与冲突设置'), '应允许借鉴节奏与冲突');
  assert.ok(m[0].includes('须改编——换场景载体\/换因果链\/换人物关系组合'), '应给出改编的具体操作');
  assert.ok(m[0].includes('事件序列不得原样照搬'), '应禁止事件原样照搬');
  assert.ok(m[0].includes('人物名/称谓严禁使用'), '人名禁令应保留');
  // v1.4.152 用户明确：地名/势力名均可照搬（人名除外）
  assert.ok(m[0].includes('地名/势力名可复用'), '地名/势力名应放开');
});

test('v134: 正文剧情结构参考块为新口径', () => {
  const m = routesSrc.match(/【已导入同类小说的剧情结构参考[^\n]*/);
  assert.ok(m, '应存在正文剧情结构参考块');
  assert.ok(m[0].includes('人物名/称谓严禁用于本书'), '人名禁令应保留');
  assert.ok(m[0].includes('地名可复用'), '地名应放开');
  assert.ok(m[0].includes('情节可借鉴其节奏与冲突结构'), '情节应允许借鉴');
  assert.ok(m[0].includes('事件组合与因果链须改编'), '应要求改编');
});

test('v134: 范文样本引导语（KNOWLEDGE_SAMPLE_INTRO）为新口径', () => {
  const m = promptsSrc.match(/export const KNOWLEDGE_SAMPLE_INTRO = `[\s\S]*?`;/);
  assert.ok(m, '应存在 KNOWLEDGE_SAMPLE_INTRO');
  assert.ok(m[0].includes('人物名与专属称谓严禁写进本书正文'), '人名禁令应保留');
  assert.ok(m[0].includes('地名可复用'), '地名应放开');
  assert.ok(m[0].includes('情节可借鉴其冲突与节奏骨架'), '情节应允许借鉴');
  assert.ok(!m[0].includes('任何人物名、地名'), '旧的全量禁令（含地名）应移除');
  assert.ok(m[0].includes('组织/势力/功法/物品名不得原样照搬，可换名改编'), '组织/功法/物品应允许换名改编');
});

// ===== 2. 检测层与口径一致性 =====

test('v134: 人名黑名单只收人名不收地名（口径的检测层印证）', () => {
  // 块分析/风格分析的 characters 字段定义均只收人名与专属称谓——
  // 地名放开后 scanBorrowedNames 天然不会误杀正文里复用的地名
  const perChunk = promptsSrc.match(/export const PER_CHUNK_ANALYSIS_SYSTEM = `[\s\S]*?`;/)[0];
  assert.ok(perChunk.includes('只收具体人名和含姓氏/特定修饰的专属称谓'), '块分析 characters 应只收人名');
  const styleAnalyze = promptsSrc.match(/export const STYLE_ANALYZE_SYSTEM = `[\s\S]*?`;/)[0];
  assert.ok(styleAnalyze.includes('只收具体人名和含姓氏/特定修饰的专属称谓'), '风格分析 characters 应只收人名');
  assert.ok(libSrc.includes('Array.isArray(parsed.characters)'), '黑名单来源应是 characters 字段（人名专用），不含地名字段');
});

test('v134: 人名挪用拒绝原因口径一致（允许借鉴情节）', () => {
  const m = routesSrc.match(/挪用参考作品人物名\/称谓[^\n]*/);
  assert.ok(m, '应存在人名挪用拒绝原因');
  assert.ok(m[0].includes('只允许借鉴情节/世界观/写法'), '拒绝原因应说明情节可借鉴（与人名禁令形成对照）');
});
