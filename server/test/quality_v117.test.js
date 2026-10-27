// v1.4.117 回归测试
// 覆盖：改写对照示范提取为 STYLE_EXEMPLARS 并注入润色/按要求修改链路（三链路同源教学）、
// tailSurgery 公共助手提取、章尾无钩子走定向手术
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v117';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc;
let promptMod;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  promptMod = await import('../src/prompts.js');
});

// ===== 1. STYLE_EXEMPLARS 三链路同源 =====

test('v117: STYLE_EXEMPLARS 独立导出且 ANTI_AI_STYLE 插值引用', () => {
  assert.ok(typeof promptMod.STYLE_EXEMPLARS === 'string', '应导出 STYLE_EXEMPLARS');
  assert.ok(promptMod.STYLE_EXEMPLARS.includes('AI 腔：') && promptMod.STYLE_EXEMPLARS.includes('人味：'), '示范应含对照标记');
  assert.ok((promptMod.STYLE_EXEMPLARS.match(/AI 腔：/g) || []).length >= 3, '至少 3 组对照');
  assert.ok(/export const ANTI_AI_STYLE[\s\S]{0,400}\$\{STYLE_EXEMPLARS\}/.test(promptsSrc) || promptsSrc.includes('STYLE_EXEMPLARS}\n\n【落笔前'), 'ANTI_AI_STYLE 应插值引用示范');
});

test('v117: 润色与按要求修改链路注入改写对照', () => {
  const polish = promptMod.buildPolishSystem([], '', '', [], {});
  const revise = promptMod.buildReviseSystem([], '', '', [], {});
  assert.ok(polish.includes('【改写对照示范'), 'buildPolishSystem 应含对照示范');
  assert.ok(revise.includes('【改写对照示范'), 'buildReviseSystem 应含对照示范');
});

test('v117: 首稿链路仍含对照与落笔自查', () => {
  assert.ok(promptMod.CHAPTER_SYSTEM.includes('【改写对照示范'), 'CHAPTER_SYSTEM 应含对照示范');
  assert.ok(promptMod.CHAPTER_SYSTEM.includes('【落笔前 30 秒自查'), 'CHAPTER_SYSTEM 应含落笔自查');
});

// ===== 2. tailSurgery 助手与无钩子手术 =====

test('v117: tailSurgery 公共助手定义且带复检参数', () => {
  const m = routesSrc.match(/const tailSurgery = async \(text, reason, recheck\)/);
  assert.ok(m, 'routes.js 应定义 tailSurgery(text, reason, recheck)');
  assert.ok(routesSrc.includes('recheck && recheck(cand)'), '助手内应按 recheck 复检产物');
});

test('v117: 章尾钩子模板与无钩子两处都走 tailSurgery', () => {
  const hook2 = routesSrc.match(/const hookIssue2 = scanChapterEndHook\(full\);[\s\S]*?structureFixes\.push\(hookIssue2\);/);
  assert.ok(hook2, '无钩子处理块应存在');
  assert.ok(hook2[0].includes('await tailSurgery(full, hookIssue2, scanChapterEndHook)'), '无钩子应走定向手术并复检');
  assert.ok(routesSrc.includes('await tailSurgery(full, tailIssues[0], scanEndingHookCliche)'), '钩子模板应走定向手术并复检');
});

test('v117: 无钩子手术失败降级为润色指令', () => {
  // 手术失败（复检未过）与无预算两个分支都应回退 structureFixes
  assert.ok(routesSrc.includes("send({ type: 'status', message: '章尾钩子重写未通过复检，将随润色轮再修' })"), '复检失败应发状态消息');
  const fallbacks = routesSrc.match(/structureFixes\.push\(hookIssue2\)/g) || [];
  assert.ok(fallbacks.length >= 2, '应存在两处回退（复检失败/无预算）');
});

// ===== 3. 版本号 =====

test('v117: 版本号已升至 1.4.117', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const cmp = (a, b) => a.split('.').map(Number).reduce((acc, n, i) => acc || (n - b.split('.').map(Number)[i]) || 0, 0);
  assert.ok(cmp(pkg.version, '1.4.117') >= 0, `版本应 ≥ 1.4.117（当前 ${pkg.version}）`);
});
