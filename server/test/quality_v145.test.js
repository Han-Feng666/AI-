import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const libSrc = readFileSync(join(__dirname, '..', 'src', 'lib.js'), 'utf8');

// 从 routes.js 源码提取 seedAllowsByMention 函数实体
function loadSeedAllows() {
  const m = routesSrc.match(/const seedAllowsByMention = \(seedText, kwRe\) => \{[\s\S]*?\n    \};/);
  assert.ok(m, 'seedAllowsByMention 必须存在');
  // eslint-disable-next-line no-eval
  return eval('(' + m[0].replace('const seedAllowsByMention = ', '').replace(/\s*;\s*$/, '') + ')');
}

test('v1.4.145 seedAllows 否定语义：用户写"不要X"不得放行 X 的门禁', () => {
  const seedAllowsByMention = loadSeedAllows();
  const PRECOG_KW = /预知|预见|预言|先知|占卜|未卜先知|推演/;
  // 用户实报场景：灵感框写"不要预知未来"，旧实现 .test(seed) 命中"预知"二字，
  // 反而把预知流门禁放行——否定句提及必须判为排除要求
  assert.equal(seedAllowsByMention('主角金手指不要预知未来，也不要吞噬流', PRECOG_KW), false, '"不要预知未来"不得放行预知门');
  assert.equal(seedAllowsByMention('不要预知、不要吞噬、不要看破弱点', /吞噬|吞纳|掠夺|炼化/), false, '"不要吞噬"不得放行吞噬门');
  assert.equal(seedAllowsByMention('金手指严禁写成看穿敌人弱点', /弱点|破绽|命门|死穴|罩门|软肋|要害/), false, '否定句提及弱点不得放行弱点门');
  // 用户主动要求（非否定句）才放行
  assert.equal(seedAllowsByMention('金手指是预知未来三天的罗盘', PRECOG_KW), true, '主动要求预知应放行');
  assert.equal(seedAllowsByMention('不要预知未来，用推演复盘占先', PRECOG_KW), true, '同句中非否定的"推演"仍应放行');
  assert.equal(seedAllowsByMention('', PRECOG_KW), false, '空 seed 不放行');
});

test('v1.4.145 弱点透视流门：即时视觉型命中，复盘分析型放行', () => {
  const defM = routesSrc.match(/const WEAKNESS_RE = (\/[\s\S]+?\/|new RegExp\(\[[\s\S]*?\]\.join\('\|'\)\));/);
  assert.ok(defM, 'WEAKNESS_RE 必须存在');
  // eslint-disable-next-line no-eval
  const WEAKNESS_RE = eval(defM[1]);
  assert.ok(/!seedAllowsWeakness && WEAKNESS_RE\.test\(gfFullBlobOf\(it\)\)/.test(routesSrc), 'WEAKNESS_RE 必须在预扫判定链中实际应用');
  // 用户实报的"能直接看到敌人的弱点"形态必须全部命中
  for (const s of [
    '能看穿一切敌人的弱点',
    '双目可透视对手的命门所在',
    '视野中敌人的弱点自动高亮',
    '看破对手破绽以一敌百',
    '他的眼睛能看见万物的死穴',
    '直接看到敌人的弱点'
  ]) {
    assert.ok(WEAKNESS_RE.test(s), `应命中：${s}`);
  }
  // 复盘分析型（推演复盘轴的合法形态）不得误伤
  for (const s of [
    '通过复盘对手过往战斗找出其习惯与破绽',
    '靠账目分析找出对手资金链的漏洞',
    '积累情报缩小对手可能的弱点范围，仍需赌判断',
    '对人性与制度的现代洞察（看穿局中局）'
  ]) {
    assert.ok(!WEAKNESS_RE.test(s), `不应误伤：${s}`);
  }
});

test('v1.4.145 axisBlock 与 rewritePrompt 补弱点透视流禁令', () => {
  assert.ok(routesSrc.includes('【弱点透视流禁令】'), 'axisBlock 必须有弱点透视流禁令');
  const rewriteM = routesSrc.match(/const rewritePrompt = `[\s\S]*?`;/);
  assert.ok(rewriteM, 'rewritePrompt 存在');
  assert.ok(rewriteM[0].includes('严禁弱点透视流金手指'), '重写任务须含弱点透视流禁令');
});

test('v1.4.145 重写产物复核：deterministicWeakScan 对合并结果再跑一轮', () => {
  assert.ok(routesSrc.includes('const deterministicWeakScan = (list) => {'), '确定性预扫必须抽成独立函数');
  assert.ok(routesSrc.includes('return reviewAndRewrite(merged, depth + 1)'), '重写产物仍有命中时必须递归复核（深度限制 1）');
  assert.ok(routesSrc.includes('const reviewAndRewrite = async (list, depth = 0) => {'), '递归需要深度参数防死循环');
});

test('v1.4.145 detectGarbledText 存在且被改编单章落库前调用', () => {
  assert.ok(libSrc.includes('export function detectGarbledText'), 'lib.js 必须导出 detectGarbledText');
  assert.ok(routesSrc.includes('detectGarbledText,'), 'routes.js 必须导入 detectGarbledText');
  // 改编单章：候选生成后必须过健全性门，不合格先重试再拦截
  assert.ok(/const garbleIssues = detectGarbledText\(candidateContent\);[\s\S]*?请重新改写本章并严格遵守[\s\S]*?const finalGarble = detectGarbledText\(candidateContent\);[\s\S]*?已拦截未保存/.test(routesSrc), '改编章节落库前必须：检测 → 带纠错重试一次 → 仍异常拦截');
});
