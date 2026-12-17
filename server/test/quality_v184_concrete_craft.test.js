// v1.5.27（用户要求"提高文笔、继续去 AI 味和 AI 特征"）：现有规则多拦"AI 腔词句"，
// 但 AI 最大破绽是"合理却空洞"——写什么都对，就是没有一个只有懂行/本地人/过来人
// 才写得出的具体细节。本轮补"具体质感铁律"：
// ①新增 CONCRETE_CRAFT_CORE（具体优先 + 行家视角 + 过日子细节 + 反中庸 + 反匀质 +
//   反概念空转），由 ANTI_AI_STYLE 引用，覆盖写作首稿/润色/改写全链路；
// ②AI 量化红线补"三连排比"与"使/让/令解释句"两条；
// ③方案（NOVEL_PLAN_SYSTEM / PLAN_SKELETON_SYSTEM）注入"方案具体化"简版；
// ④灵感（IDEAS_SYSTEM 加"具体锚点"、评审 distinctiveness 维加"泛化=降分"）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const promptsSrc = readFileSync(path.join(ROOT, 'src/prompts.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.27`);
}

const prompts = await import('../src/prompts.js');

test('v184-1 CONCRETE_CRAFT_CORE 六条齐备且被 ANTI_AI_STYLE 引用', () => {
  const core = prompts.CONCRETE_CRAFT_CORE;
  assert.ok(core && core.length > 200, '应导出 CONCRETE_CRAFT_CORE');
  for (const kw of ['具体优先', '行家视角', '过日子的细节', '反中庸', '反匀质', '反概念空转']) {
    assert.ok(core.includes(kw), `具体质感核心须含：${kw}`);
  }
  assert.ok(prompts.ANTI_AI_STYLE.includes('具体质感铁律'), 'ANTI_AI_STYLE 须引用具体质感核心');
});

test('v184-2 行家视角与反中庸是去 AI 味的关键抓手', () => {
  const core = prompts.CONCRETE_CRAFT_CORE;
  assert.ok(/医生先看气色|厨子闻一下|木匠摸一把|老兵听枪声/.test(core), '须给行家视角的具体例证');
  assert.ok(/正确感/.test(core) && /偏执|记仇|钻牛角尖/.test(core), '须点出 AI 正确感破绽与有偏执的真实');
});

test('v184-3 ANTI_AI_STYLE 既有教学未被破坏（对照示范/自查/唤醒令）', () => {
  assert.ok(prompts.ANTI_AI_STYLE.includes('改写对照示范'), '对照示范须保留');
  assert.ok(prompts.ANTI_AI_STYLE.includes('落笔前 30 秒自查'), '落笔自查须保留');
  assert.ok(promptsSrc.includes('章节第一句严禁是') && promptsSrc.includes('被…唤醒'), '全章禁唤醒令须保留');
});

test('v184-4 量化红线新增三连排比与使役解释句限额', () => {
  const body = prompts.ANTI_AI_STYLE;
  assert.ok(body.includes('三连排比') && body.includes('最多 1 处'), '须加三连排比限额');
  assert.ok(body.includes('使/让/令') && /使…变得/.test(body), '须加使役解释句限额');
});

test('v184-5 方案系统注入方案具体化（拒绝抽象概述 + 每卷具体锚点）', () => {
  assert.ok(prompts.NOVEL_PLAN_SYSTEM.includes('方案具体化'), 'NOVEL_PLAN_SYSTEM 须含方案具体化');
  assert.ok(prompts.PLAN_SKELETON_SYSTEM.includes('方案具体化'), 'PLAN_SKELETON_SYSTEM 须含方案具体化');
  assert.ok(/具体锚点/.test(prompts.NOVEL_PLAN_SYSTEM), '方案须要求每卷具体锚点');
});

test('v184-6 灵感加具体锚点要求，评审对泛化设定降分', () => {
  assert.ok(prompts.IDEAS_SYSTEM.includes('具体锚点'), 'IDEAS_SYSTEM 须加具体锚点要求');
  assert.ok(prompts.IDEAS_QUALITY_REVIEW_SYSTEM.includes('只有本书才成立的独特具体锚点'), '评审须对"无独特锚点"降分');
});
