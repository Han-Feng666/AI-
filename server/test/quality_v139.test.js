import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

test('v1.4.139 金手指模式池：转化汲取型替换为万法熔铸型', () => {
  const m = routesSrc.match(/const GF_PATTERNS = \[([\s\S]*?)\];/);
  assert.ok(m, 'GF_PATTERNS 必须存在');
  const pool = m[1];
  assert.ok(pool.includes('万法熔铸型'), '池里必须有万法熔铸型');
  assert.ok(!pool.includes('转化汲取型'), '不得再保留转化汲取型（措辞引导吞噬流）');
  assert.ok(!/吞噬/.test(pool), '模式池措辞本身不得出现吞噬引导');
  const count = (pool.match(/^\s{4}'/gm) || []).length;
  // v1.4.149：池子由 7 扩到 9（补至宝养成型/面板数值型两条市场主轴高爽点模式，
  // 用户实报还债/反噬式低质量灵感），1 换 1 的约束演进为不缩池
  assert.ok(count >= 7, `池子不得少于 7 项，实际 ${count}`);
});

test('v1.4.139 axisBlock：吞噬流禁令 + 用户排除最高优先级', () => {
  assert.ok(routesSrc.includes('【吞噬掠夺流禁令】'), 'axisBlock 必须有吞噬掠夺流禁令');
  assert.ok(routesSrc.includes('【用户排除要求最高优先级】'), 'axisBlock 必须有用户排除优先级行');
  assert.ok(/严禁以活人、死者为源/.test(routesSrc), '禁令须限定吞噬对象只能是无主之物');
});

test('v1.4.139 预扫 1.7：吞噬掠夺流确定性检测存在', () => {
  // v1.4.145：DEVOUR_RE 提升到常量区（new RegExp 多分支形态），并必须在判定链中
  // 真实应用——v1.4.139 曾把正则定义在独立块里从未执行（死代码），吞噬流创意
  // 从这道门畅通无阻，本次回归锁定"定义 + 应用"两处都在。
  const defM = routesSrc.match(/const DEVOUR_RE = (\/[\s\S]+?\/|new RegExp\(\[[\s\S]*?\]\.join\('\|'\)\));/);
  assert.ok(defM, 'DEVOUR_RE 必须存在');
  // eslint-disable-next-line no-eval
  const DEVOUR_RE = eval(defM[1]);
  assert.ok(/!seedAllowsDevour && DEVOUR_RE\.test\(gfBlobOf\(it\)\)/.test(routesSrc), 'DEVOUR_RE 必须在预扫判定链中实际应用（防死代码回归）');
  // 应拦：以人为源夺取能力要素
  for (const s of ['吞噬他的修为', '掠夺死者的记忆', '炼化对方的神魂', '吸收敌人血脉', '他吞噬了长老的全部修为', '夺走其气运', '吞掉师尊的记忆']) {
    assert.ok(DEVOUR_RE.test(s), `应命中：${s}`);
  }
  // 反向语序（宾语在前）也应命中
  for (const s of ['修为被吞噬殆尽', '记忆遭掠夺一空', '神魂被炼化']) {
    assert.ok(DEVOUR_RE.test(s), `反向语序应命中：${s}`);
  }
  // 应放行：以无主之物为源的合法设定
  for (const s of ['吞碎兵残片入骨，得该兵上一任主人的成名绝技烙印', '炼化妖兽内丹', '吸收天地灵气', '吞噬星辰之力淬体', '掠夺商队货物', '夺取大比头名']) {
    assert.ok(!DEVOUR_RE.test(s), `不应误伤：${s}`);
  }
});

test('v1.4.139 评审消息：注入用户想法框原文与历史创意', () => {
  assert.ok(routesSrc.includes('【用户想法框原文（含排除要求）'), '评审消息必须带用户想法框原文');
  assert.ok(routesSrc.includes('【历史已生成创意——本批任何创意与历史创意按同样六项判定'), '评审消息必须带历史创意摘要');
  assert.ok(/reason 必须引用被违反的原句/.test(routesSrc), '违反用户要求的判定必须要求引用原句');
});

test('v1.4.139 评审系统提示词：logic 加用户要求与吞噬流判定，distinctiveness 同步', () => {
  const logicM = promptsSrc.match(/- logic 常理逻辑：[^\n]+/);
  assert.ok(logicM, 'logic 维度定义存在');
  assert.ok(logicM[0].includes('用户想法框原文'), 'logic 须含用户排除要求判定');
  assert.ok(logicM[0].includes('吞噬流'), 'logic 须含吞噬流判定');
  const disM = promptsSrc.match(/- distinctiveness 批内区分度：[^\n]+/);
  assert.ok(disM, 'distinctiveness 维度定义存在');
  assert.ok(disM[0].includes('万法熔铸'), 'distinctiveness 成长模式清单须同步万法熔铸');
  assert.ok(!disM[0].includes('转化汲取'), 'distinctiveness 不得再列转化汲取');
  assert.ok(disM[0].includes('历史已生成创意'), 'distinctiveness 须含历史对比');
  assert.ok(disM[0].includes('吞噬流形态也计一项相同'), '吞噬流形态应计换皮相同项');
});

test('v1.4.139 rewritePrompt：同步吞噬流禁令与用户排除要求', () => {
  const m = routesSrc.match(/const rewritePrompt = `[\s\S]{0,6000}?\`;/);
  assert.ok(m, 'rewritePrompt 存在');
  const src = m[0];
  assert.ok(src.includes('严禁吞噬流'), '重写任务须含吞噬流禁令');
  assert.ok(src.includes('严禁以活人、死者为源'), '重写任务须限定吞噬对象');
  assert.ok(src.includes('用户想法框里明确写出'), '重写任务须含用户排除要求');
  assert.ok(src.includes('万法熔铸'), '重写任务成长模式清单同步');
  assert.ok(!src.includes('转化汲取'), '重写任务不得再列转化汲取');
});
