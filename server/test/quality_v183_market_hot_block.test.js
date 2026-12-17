// v1.5.19（用户要求"所有题材灵感都要优化，参考近年番茄/七猫/起点热门"）：
// 新增 buildMarketHotBlock——在"题材主流叙事骨架"之外，补"近年当红细分 + 爽点节奏 +
// 平台调性 + 降温避雷"的正向方向块，按勾选题材条件注入，未勾的题材不注入。
// 本测试测真身（直接 import 函数），并校验已接入 /ideas 的 userPrompt。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.19`);
}

const { buildMarketHotBlock } = await import('../src/prompts.js');

test('v183-1 未勾选题材不注入（返回空串，控 token）', () => {
  assert.equal(buildMarketHotBlock([]), '');
  assert.equal(buildMarketHotBlock(['无法归类的冷门标签']), '');
});

test('v183-2 悬疑/怪谈/无限流：命中中式民俗规则怪谈+无限流范式', () => {
  const block = buildMarketHotBlock(['规则怪谈']);
  assert.ok(block.includes('规则怪谈'), '须点出规则怪谈风口');
  assert.ok(/无限流|串珠式/.test(block), '须点出无限流/串珠式副本结构');
  assert.ok(/人性博弈|逻辑破局/.test(block), '须点出逻辑解谜+人性博弈');
  assert.ok(/入殓师|捞尸人|守墓人/.test(block), '须给出阴间职业细分');
});

test('v183-3 女频/言情：命中大女主无CP事业流+女性悬疑+清醒女主反套路', () => {
  const block = buildMarketHotBlock(['言情']);
  assert.ok(/真大女主|无CP/.test(block), '须点出真大女主/无CP事业流');
  assert.ok(/女性悬疑/.test(block), '须点出女性悬疑');
  assert.ok(/清醒女主|拒绝恋爱脑|主动止损/.test(block), '须点出清醒女主反套路');
  assert.ok(/工业糖精/.test(block), '须点名工业糖精作为避雷项');
});

test('v183-4 都市：命中职业异能+反内卷系统，点名战神/赘婿退潮', () => {
  const block = buildMarketHotBlock(['都市']);
  assert.ok(/职业异能|反内卷/.test(block), '须点出职业异能/反内卷系统');
  assert.ok(/战神|赘婿/.test(block), '须点名战神/赘婿退潮避雷');
});

test('v183-5 玄幻/历史/科幻/西幻：命中近年创新细分', () => {
  assert.ok(/苟道修仙|赛博修仙|家族群像|无CP修仙/.test(buildMarketHotBlock(['玄幻'])), '玄幻须给创新细分');
  assert.ok(/实业强国|建厂|乡村振兴/.test(buildMarketHotBlock(['年代'])), '年代须给实业强国方向');
  assert.ok(/工业科幻|末世秩序重建|星际基建/.test(buildMarketHotBlock(['科幻'])), '科幻须给工业科幻/末世重建');
  assert.ok(/魔法工业|低魔中古|领主种田/.test(buildMarketHotBlock(['西幻'])), '西幻须给创新方向');
});

test('v183-6 跨题材通用爆款法则总在注入（融合/短剧切片/真实感/反憋屈）', () => {
  const block = buildMarketHotBlock(['都市']);
  assert.ok(block.includes('近年平台爆款范式'), '须有块标题');
  assert.ok(/题材融合/.test(block), '须给题材融合法则');
  assert.ok(/短剧|切片/.test(block), '须给短剧可切片法则');
  assert.ok(/真实感回归|小人物逆袭/.test(block), '须给真实感回归法则');
});

test('v183-7 已接入 /ideas userPrompt（注入紧邻 genreSpineBlock 之后）', () => {
  assert.ok(routesSrc.includes('buildMarketHotBlock'), 'routes.js 须 import buildMarketHotBlock');
  assert.ok(routesSrc.includes('const marketHotBlock = buildMarketHotBlock(genreList)'), '须构造 marketHotBlock');
  assert.ok(/\$\{genreSpineBlock\}\$\{marketHotBlock\}/.test(routesSrc), 'userPrompt 须在 genreSpineBlock 后注入 marketHotBlock');
});
