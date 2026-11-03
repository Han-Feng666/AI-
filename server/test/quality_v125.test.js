// v1.4.125 回归测试
// 覆盖：灵感生成器同质化与越权光环——①通用冲突池重构扩容（砍"旧事/秘密"引导轴）
// ②查案骨架正则扩容（遗愿执行/旧事追查/带话变体）③axisBlock 正向导向禁令
// ④IDEAS_SYSTEM 权限匹配自检 ⑤评审 logic 维越权判定 + payload 补 protagonist.identity
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v125';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
});

// ===== 1. 通用冲突池重构 =====

test('v125: CONFLICT_GENERAL 扩容并砍掉旧事引导轴', () => {
  const m = routesSrc.match(/const CONFLICT_GENERAL = \[([\s\S]*?)\];/);
  assert.ok(m, '应定义 CONFLICT_GENERAL');
  const body = m[1];
  const count = (body.match(/',\s*\n/g) || []).length + 1;
  assert.ok(count >= 16, `现实冲突池应扩容到 16+ 条，实际 ${count}`);
  assert.ok(!body.includes('旧案重启'), '应砍掉"旧案重启"轴（直接引导追查旧事）');
  assert.ok(!body.includes('被公开的秘密'), '应砍掉"被公开的秘密"轴');
  for (const kw of ['手艺与传承之争', '名额与资格之争', '地盘与客源之争', '资源断供危机']) {
    assert.ok(body.includes(kw), `现实池应含生活/事业类机制 ${kw}`);
  }
});

// ===== 2. 查案骨架正则扩容 =====

test('v125: CASE_MAIN_RE 覆盖遗愿/旧事/带话变体', () => {
  const m = routesSrc.match(/const CASE_MAIN_RE = \/(.+?)\/;/);
  assert.ok(m, '应定义 CASE_MAIN_RE');
  const re = new RegExp(m[1]);
  const hits = ['追查多年前旧事', '完成师父遗愿', '替死人带话', '把没说出口的话说出口', '尘封多年的秘密', '翻旧账', '旧案重启', '查案'];
  for (const t of hits) assert.ok(re.test(t), `应命中追查骨架变体：${t}`);
  const pass = ['宗门资源争夺', '经营一方势力', '手艺传承之争', '当铺鉴宝', '长辈留下一件遗物'];
  for (const t of pass) assert.ok(!re.test(t), `不应误伤正常表述：${t}`);
});

// ===== 3. axisBlock 正向导向禁令 =====

test('v125: 差异化块有"正在进行的利害"导向与追查旧事禁令', () => {
  const m = routesSrc.match(/const axisBlock = `([\s\S]*?)`;/);
  assert.ok(m, '应定义 axisBlock');
  const body = m[1];
  assert.ok(body.includes('冲突必须发生在"正在进行的利害"上'), '应有正向导向');
  assert.ok(body.includes('严禁把"追查多年前旧事/翻旧案/完成遗愿/替人带话/把没说出口的话说出口"当作主线骨架'), '应有追查旧事骨架禁令');
  assert.ok(body.includes('过去的事只能作背景引子'), '应明确过去与当下的分工');
});

// ===== 4. IDEAS_SYSTEM 权限匹配自检 =====

test('v125: 三问常理含权限与身份匹配要求', () => {
  const body = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('主角能调动的资源/人脉/权限必须与身份地位匹配'), '应有权限匹配要求');
  assert.ok(body.includes('刚入行的新人一句话调动整个行业'), '应点名越权光环反例');
  assert.ok(body.includes('关键人物欠他人情/用稀缺能力交换/职权赋予'), '应给资源来路的白名单');
});

// ===== 5. 评审越权判定与 payload =====

test('v125: 评审 logic 维含越权光环判定', () => {
  const body = promptsSrc.match(/export const IDEAS_QUALITY_REVIEW_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('主角的权限/资源与其身份地位是否匹配'), 'logic 维应有越权判定');
  assert.ok(body.includes('刚入行的新人动用行业级资源且无合理来路=越权光环'), '应定义越权光环标准');
});

test('v125: 评审 payload 注入 protagonist.identity', () => {
  assert.ok(routesSrc.includes('protagonist: it.protagonist ? { identity: it.protagonist.identity, golden_finger: it.protagonist.golden_finger } : undefined'), '评审 payload 应含主角身份（越权判定依据）');
});

test('v125: 定向重写提示词同步权限匹配要求', () => {
  const m = routesSrc.match(/const rewritePrompt = `([\s\S]*?)`;/);
  assert.ok(m, '应定义 rewritePrompt');
  assert.ok(m[1].includes('主角能调动的资源与权限必须和身份地位匹配'), '重写要求应有权限匹配');
  assert.ok(m[1].includes('追查旧事/遗愿执行骨架'), '重写要求应禁追查/遗愿骨架');
});
