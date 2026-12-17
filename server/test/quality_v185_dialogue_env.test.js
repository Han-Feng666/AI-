// v1.5.27（用户实报两大 AI 特征）：①人物总喜欢以说教式对话（角色替作者讲道理、
// 价值观宣言、道德总结）；②无关紧要的环境描写过多且重复（雨/风/光反复写，开篇
// 观察流水线把设定逐项交代）。本轮：新增 scanPreachyDialogue 检测器并接入定向改写门，
// 同时把"说教对话/环境复读/戏剧化顿悟节拍/观察流水线"写进 STYLE_EXEMPLARS 与
// ANTI_AI_STYLE 显式红线；方案层分章概要禁氛围渲染与说教台词。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const promptsSrc = readFileSync(path.join(ROOT, 'src/prompts.js'), 'utf-8');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.27`);
}

const lib = await import('../src/lib.js');
const prompts = await import('../src/prompts.js');

const PAD = '风从巷口灌进来，吹得门板咔咔响。院子里的人都没说话，等着老者开口。'.repeat(16);

test('v185-1 scanPreachyDialogue 检出说教对话，正常对话与短文本不误报', () => {
  const preachy = PAD + '老者看着他，语重心长地说：“你要记住，人这一辈子，最重要的不是强不强，而是守住心里那点底线。”另一人叹气：“这世上，做人总要讲个良心，别忘了本分。”少年点头：“真正的强者，从不会恃强凌弱，这就是道理。”';
  const hits = lib.scanPreachyDialogue(preachy);
  assert.ok(hits.length >= 1, '说教对话须被检出');
  assert.ok(hits[0].word.includes('说教式对话'), '提示语须点明说教式对话');

  const normal = PAD + '“伞拿着。”她把伞塞回他手里。“我送你到——”“拿着。”他把伞推回去：“那你淋着？”“我跑两步就到。”她没再说话，转身走进雨里。';
  assert.equal(lib.scanPreachyDialogue(normal).length, 0, '带私心/呛人的正常对话不得误报');
  assert.equal(lib.scanPreachyDialogue('你要记住，做人要善良。').length, 0, '文本过短不触发');
});

test('v185-2 STYLE_EXEMPLARS 补说教对话与开篇观察流水线对照范例', () => {
  assert.ok(promptsSrc.includes('例五（说教式对话）'), '须加说教式对话对照范例');
  assert.ok(promptsSrc.includes('例六（开篇环境 + 观察流水线）'), '须加环境/观察流水线对照范例');
  assert.ok(/老头先算计利害|呛人/.test(promptsSrc), '说教范例须点出真人台词带私心/呛人');
  assert.ok(/才真正醒过神来/.test(promptsSrc), '环境范例须给出"才真正醒过神来"的 AI 反例');
});

test('v185-3 ANTI_AI_STYLE 新增角色不开讲座与环境只为当下服务', () => {
  const body = prompts.ANTI_AI_STYLE;
  assert.ok(body.includes('角色不开讲座'), '须加"角色不开讲座"规则');
  assert.ok(/人生道理|道德总结|价值观宣言/.test(body), '须点明禁讲人生道理/价值观宣言');
  assert.ok(body.includes('环境只为当下服务'), '须加"环境只为当下服务"规则');
  assert.ok(/不得隔段复述|同一意象/.test(body), '须禁止环境隔段复述');
});

test('v185-4 量化红线新增戏剧化顿悟节拍与环境复读限额', () => {
  const body = prompts.ANTI_AI_STYLE;
  assert.ok(body.includes('禁戏剧化顿悟节拍'), '须加禁戏剧化顿悟节拍');
  assert.ok(/才真正醒过神来|猛地回神|如梦初醒/.test(body), '须点出戏剧化顿悟反例词');
  assert.ok(body.includes('禁环境复读'), '须加禁环境复读');
});

test('v185-5 方案具体化覆盖分章概要（拒绝氛围渲染与说教台词）', () => {
  assert.ok(prompts.NOVEL_PLAN_SYSTEM.includes('分章概要'), '方案须覆盖分章概要');
  assert.ok(/不预设说教台词|不写氛围渲染/.test(prompts.NOVEL_PLAN_SYSTEM), '分章概要须禁氛围渲染与说教台词');
});

test('v185-6 routes 定向改写门接入说教对话与观察流水线检测', () => {
  assert.ok(/scanPreachyDialogue/.test(routesSrc), 'routes 须引用 scanPreachyDialogue');
  assert.ok(/scanObservationPipeline/.test(routesSrc), 'routes 须引用 scanObservationPipeline');
  assert.ok(/structureFixes\.push\(\.\.\.scanPreachyDialogue/.test(routesSrc.replace(/\s+/g, ' ')), '须把说教对话检测接入 structureFixes 定向润色');
  assert.ok(/structureFixes\.push\(\.\.\.scanObservationPipeline/.test(routesSrc.replace(/\s+/g, ' ')), '须把观察流水线检测接入 structureFixes 定向润色');
});

test('v185-7 润色提示词去重并按关键项优先，说教/观察项不被 slice 截断', () => {
  const issues = [];
  for (let i = 0; i < 12; i++) issues.push(`普通修复项${i}`);
  issues.push('说教式对话(3处，如"你要记住，人这一辈子")——角色讲人生道理');
  issues.push('观察流水线×4处——醒来→感受→看环境→摸伤口逐项交代');
  issues.push('普通修复项0');
  const out = prompts.buildPolishWithIssues([], '', '', issues, [], []);
  assert.ok(out.includes('说教式对话'), '说教式对话须进入提示词，不能因靠后而被截断');
  assert.ok(out.includes('观察流水线'), '观察流水线须进入提示词，不能因靠后而被截断');
  assert.equal((out.match(/普通修复项0/g) || []).length, 1, '重复修复项须去重');
});
