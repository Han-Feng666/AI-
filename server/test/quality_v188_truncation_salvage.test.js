// v1.5.27（用户实报"云端模型方案输出格式错误"，贴出 1484 章方案 JSON 截断样本：
// 断在 story_arcs 的 {"n，恰好 8192 tokens=DEFAULT maxTokens）：
// 根因是双重封顶——llm.js effectiveMax 用 Math.min(maxTokens, cfg.maxTokens) 把调用方
// 精心算出的输出预算（骨架 12288/章节批 8400/截断重试递增 1.5x）静默封回用户配置值，
// cfg.maxTokens=8192 时三次重试同点位截断、格式全败。本轮锁死以下行为：
// ①llm.js 调用方显式 maxTokens 优先，cfg.maxTokens 仅作默认，上限保护= contextLength×0.8；
// ②extractJson 截断自愈去掉结尾字符门控（截断落在嵌套 } 之后也能修）；
// ③安全点从"仅逗号"扩到"嵌套闭合括号后"（少丢一个完整卷/弧线对象）；
// ④字符串尾部奇数反斜杠先去掉再补闭合引号；
// ⑤完整 JSON 不被修复路径破坏（内部平衡检查穿透）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const llmSrc = readFileSync(path.join(ROOT, 'src/llm.js'), 'utf-8');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.27`);
}

const { extractJson } = await import('../src/prompts.js');

// 构造用户实报形态的 1484 章骨架样本（13 卷/8 台账/9 弧线）
const buildPlan = () => {
  const plan = {
    title: '测试书', genre: '都市', world_view: '世界观'.repeat(30), outline: '大纲'.repeat(30),
    golden_three: ['第1章目标', '第2章目标', '第3章目标'],
    volumes: Array.from({ length: 13 }, (_, i) => ({
      name: '卷' + (i + 1), chapter_range: `第${i * 114 + 1}-${(i + 1) * 114}章`,
      goal: '本卷目标', end_hook: '卷末钩子', page_turner: '追读引擎'
    })),
    foreshadow_ledger: Array.from({ length: 8 }, (_, i) => ({
      item: '伏笔' + i, plant: '第' + (i + 1) + '章', payoff: '第' + (i + 30) + '章', payoff_way: '回收方式'
    })),
    story_arcs: Array.from({ length: 9 }, (_, i) => ({
      name: '弧线' + i, type: i === 0 ? 'main' : 'sub', description: '弧线描述', key_chapters: '1-100'
    }))
  };
  return { plan, full: JSON.stringify(plan) };
};

test('v188-1 llm.js 调用方显式 maxTokens 优先（不再被 cfg.maxTokens 封回）', () => {
  // 旧 bug：Math.min(maxTokens, cfg.maxTokens) 把骨架 12288 封回 8192
  assert.ok(!llmSrc.includes('Math.min(maxTokens, cfg.maxTokens)'),
    '不得再用 Math.min 封顶调用方显式 maxTokens');
  // 调用方优先语义 + ctx×0.8 上限保护
  assert.ok(/maxTokens \|\| cfg\.maxTokens/.test(llmSrc),
    '调用方未传时才回退 cfg.maxTokens');
  assert.ok(/ctxCap[\s\S]{0,80}Math\.floor\(safeNum\(cfg\.contextLength, 32768\) \* 0\.8\)/.test(llmSrc),
    '须有 contextLength×0.8 上限保护（与思考模型重试路径同款）');
});

test('v188-2 extractJson 救回用户实报形态（story_arcs 断在 {"n）', () => {
  const { plan, full } = buildPlan();
  const arcPrefix = full.slice(0, full.indexOf('"story_arcs"'));
  const cut = arcPrefix + '"story_arcs": [' +
    JSON.stringify(plan.story_arcs.slice(0, 8)).slice(1, -1) + ', {"n';
  const r = extractJson(cut);
  assert.ok(r, '截断在 {"n 须能救回（用户实报：1.5.23 上此形态直接格式错误失败）');
  assert.equal(r.volumes.length, 13, '13 个卷必须全数保住');
  assert.equal(r.foreshadow_ledger.length, 8, '8 条伏笔台账全数保住');
  assert.equal(r.story_arcs.length, 8, '断头前 8/9 条弧线保住');
  assert.equal(r.title, '测试书');
});

test('v188-3 截断落在嵌套闭合 } 之后（旧门控跳过场景）不再返回 null', () => {
  const { full } = buildPlan();
  // 截到第 5 卷闭合 } 之后：文本以 } 结尾但外层 { 和 volumes [ 未闭合
  const key = '"name":"卷5"';
  const idx = full.indexOf(key);
  assert.ok(idx > 0, '样本须含第 5 卷');
  const tail = full.slice(idx + key.length);
  const closeIdx = tail.indexOf('}');
  const cut = full.slice(0, idx + key.length + closeIdx + 1);
  const r = extractJson(cut);
  assert.ok(r, '断在嵌套 } 后须能救回（旧 endsWith 门控跳过修复→整体/切片路径全败→null）');
  assert.equal(r.volumes.length, 5, '前 5 个完整卷保住');
  assert.equal(r.golden_three.length, 3, 'golden_three 完整');
});

test('v188-4 字符串尾部奇数反斜杠：去掉一个再补闭合引号', () => {
  // 奇数个尾部反斜杠会把补的 " 转义掉，字符串仍未闭合（JSON 文本里一个字面反斜杠）
  const r = extractJson('{"title": "abc\\');
  assert.ok(r && r.title === 'abc', '须闭合字符串并救回 title=abc');
});

test('v188-5 完整 JSON 不被修复路径破坏（平衡检查穿透）', () => {
  const { full, plan } = buildPlan();
  const r = extractJson(full);
  assert.deepEqual(r, plan, '完整 JSON 必须原样解析，修复逻辑不得介入');
});

test('v188-6 前缀文字+截断组合仍可救回', () => {
  const { plan, full } = buildPlan();
  const arcPrefix = full.slice(0, full.indexOf('"story_arcs"'));
  const cut = '好的，以下是创作方案：' + arcPrefix + '"story_arcs": [' +
    JSON.stringify(plan.story_arcs.slice(0, 8)).slice(1, -1) + ', {"n';
  const r = extractJson(cut);
  assert.ok(r, '前缀+截断须能救回');
  assert.equal(r.story_arcs.length, 8);
});

test('v188-7 骨架输出预算链路完好（路由预算→llm.js 不再截流）', () => {
  // 骨架预算下限 12288 且重试递增 1.5x 存在；llm.js 修复后这些值真实生效
  assert.ok(/skeletonMaxOut = Math\.min\(Math\.max\(maxOut, 12288\), 16384\)/.test(routesSrc),
    '骨架输出预算下限 12288 必须保留');
  assert.ok(/mt = Math\.min\(cap, Math\.round\(mt \* 1\.5\)\)/.test(routesSrc),
    '截断重试 max_tokens 递增 1.5x 必须保留');
  assert.ok(/{ cap: skeletonMaxOut }/.test(routesSrc),
    '骨架 jsonFrom 调用须传 cap: skeletonMaxOut（重试递增不被 maxOut 封顶）');
});
