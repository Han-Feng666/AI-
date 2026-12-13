import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

test('v1.4.140 CASE_MAIN_RE 扩隐忍爆发句式', () => {
  const m = routesSrc.match(/const CASE_MAIN_RE = (\/[\s\S]+?\/);/);
  assert.ok(m, 'CASE_MAIN_RE 必须存在');
  // eslint-disable-next-line no-eval
  const CASE_MAIN_RE = eval(m[1]);
  // 应拦：把X年的话说出来式钩子（用户原话句式）
  for (const s of ['把埋了十年的话说出来', '把忍了三年的真相揭开', '把藏了多年的秘密公之于众',
    '憋了十年的火今天终于爆发', '藏了八年的秘密终于曝光', '忍了五年的冤情今日摊牌',
    '憋屈了七年的话终于说出口', '尘封多年的真相终于揭开']) {
    assert.ok(CASE_MAIN_RE.test(s), `应命中：${s}`);
  }
  // 原有查案词仍有效
  for (const s of ['追查当年的真凶', '翻旧案', '灭门惨案后追凶']) {
    assert.ok(CASE_MAIN_RE.test(s), `原有词应命中：${s}`);
  }
  // 不误伤：隐忍作背景、收集流、当下对抗
  for (const s of ['藏了三年的兵刃今日开锋，斩敌于阵前', '忍气吞声的杂役在大比上接连爆冷，赌上晋升名额',
    '为夺灵脉与对家正面相争，退一步矿脉易主', '十年磨一剑的铸剑师challenge宗门首席']) {
    assert.ok(!CASE_MAIN_RE.test(s), `不应误伤：${s}`);
  }
});

test('v1.4.140 生成层 axisBlock：隐忍爆发钩子禁令', () => {
  assert.ok(routesSrc.includes('憋了X年/藏了X年/忍了X年的话（秘密/真相/实力），今天终于说出来/爆发/亮出"式钩子'),
    'axisBlock 必须有隐忍爆发钩子禁令');
  assert.ok(routesSrc.includes('连十几年前的斗破苍穹这类传统网文都比这有看点'),
    '禁令须带用户实报参照');
});

test('v1.4.140 预扫一查案 reason：覆盖隐忍爆发', () => {
  assert.ok(routesSrc.includes('主线撞"惨案→查案/追凶"或"憋/藏/忍了X年的话（秘密/真相）今天终于说出来"式回望骨架'),
    '预扫一 reason 须覆盖隐忍爆发');
  assert.ok(routesSrc.includes('隐忍与旧事只能作主角背景，钩子必须是当下正在发生的对抗事件'),
    'reason 须给出改写方向');
});

test('v1.4.140 评审系统提示词 logic 维：回望骨架判定', () => {
  const logicM = promptsSrc.match(/- logic 常理逻辑：[^\n]+/);
  assert.ok(logicM, 'logic 维度定义存在');
  assert.ok(logicM[0].includes('憋了X年的话（秘密/真相）今天终于说出来/爆发"式回望骨架'),
    'logic 须含隐忍爆发回望骨架判定');
  assert.ok(logicM[0].includes('非悬疑题材的主线/钩子是否是"查案/追凶'),
    'logic 须含非悬疑查案判定');
});

test('v1.4.140 rewritePrompt：隐忍爆发禁令', () => {
  const m = routesSrc.match(/const rewritePrompt = `[\s\S]{0,6000}?\`;/);
  assert.ok(m, 'rewritePrompt 存在');
  const src = m[0];
  assert.ok(src.includes('严禁"憋了X年/藏了X年的话（秘密/真相）今天终于说出来/爆发"式回望钩子'),
    '重写任务须含隐忍爆发禁令');
  assert.ok(src.includes('隐忍与旧事只能作主角背景'), '重写任务须给出背景放行边界');
});
