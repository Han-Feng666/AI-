// v1.5.17（用户实报"生成创作方案太耗 Token"）：方案生成链路 Token 瘦身四件套——
// ①细纲批注入精简版骨架上下文 buildSkeletonBriefLite（完整 brief ~2.5K tok 在
//   每个细纲批全量重发，200 章书 40 批 ≈ 100K+ tok 纯重复；精简版只留本批所属卷
//   目标+人物名册+世界观/主线截断，单批 ~1K tok，省 50-70%）
// ②jsonFrom 默认重试 5→3（每次重试全量重发大请求，第 4/5 次成功率极低纯烧 token）
// ③知识参考块瘦身（剧情脉络每点 500→300 字、章法块 2000→1200 字）
// ④骨架重生成只在硬违规（灵感违反/题材漂移/人名挪用）时触发，逻辑自洽软问题
//   单独出现只提示不重生成（省 ~18K tok/次 + 省 retry 的 coherence LLM 调用）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');
const { buildSkeletonBriefLite } = await import(path.join(ROOT, 'src/routes.js'));

// 读两个 package.json 验证版本
const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.22', `${p} 版本须为 1.5.17`);
}

test('v181-1 buildSkeletonBriefLite：精简上下文形态（卷定位+名册+截断）', () => {
  const sk = {
    title: '剑骨临渊', genre: '玄幻',
    world_view: '世'.repeat(1000),
    outline: '纲'.repeat(1000),
    characters: [{ name: '林凡', role_type: '主角', personality: '性'.repeat(500) }],
    relationships: [{ a: '林凡', relation_type: '敌对', b: '魔尊' }],
    volumes: [{ name: '第一卷', chapter_range: '第1-40章', goal: 'G'.repeat(100), end_hook: '卷末悬念' }]
  };
  const lite = buildSkeletonBriefLite(sk, 30, 40);
  // 书名/类型在
  assert.ok(lite.includes('剑骨临渊'), '含书名');
  assert.ok(lite.includes('玄幻'), '含类型');
  // 世界观/主线截断到 200/300 字：完整 1000 字不得出现
  assert.ok(lite.includes('世'.repeat(200)), '世界观截断保留 200 字');
  assert.ok(!lite.includes('世'.repeat(201)), '世界观不得出现完整 1000 字');
  assert.ok(lite.includes('纲'.repeat(300)), '主线截断保留 300 字');
  assert.ok(!lite.includes('纲'.repeat(301)), '主线不得出现完整 1000 字');
  // 角色只出名册，不出 personality
  assert.ok(lite.includes('林凡（主角）'), '角色名册');
  assert.ok(!lite.includes('性'.repeat(500)), '不得携带角色 personality 全文');
  // 关系线在
  assert.ok(lite.includes('林凡 —敌对→ 魔尊'), '关系线保留');
  // 批区间命中卷：卷名+目标+钩子在
  assert.ok(lite.includes('本批所属卷'), '含本批所属卷定位');
  assert.ok(lite.includes('第一卷'), '含卷名');
  assert.ok(lite.includes('G'.repeat(80)), '含卷目标（80 字截断）');
  assert.ok(lite.includes('卷末悬念'), '含卷末钩子');
  // 批区间不命中任何卷：无卷定位块
  const lite2 = buildSkeletonBriefLite(sk, 50, 60);
  assert.ok(!lite2.includes('本批所属卷'), '批区间 50-60 不命中第 1-40 章的卷');
});

test('v181-2 细纲主链路与续跑链路均切换精简版上下文', () => {
  // 主链路：细纲 userContent 用 briefLite + 精简版标记
  assert.ok(routesSrc.includes('作品骨架（精简版）：\\n${briefLite(b.batchStart + 1, b.batchEnd)}'), '主链路细纲用 briefLite');
  // 快照存 skeletonLite（续跑按批重建），保留 brief 字段兼容旧快照读取回退
  assert.ok(routesSrc.includes('skeletonLite: {'), '快照存精简骨架数据');
  // 续跑链路：按批重建，旧快照回退完整 brief
  assert.ok(routesSrc.includes('briefForBatch'), '续跑链路按批重建精简上下文');
  assert.ok(routesSrc.includes('skeletonLite ? buildSkeletonBriefLite(skeletonLite, fromCh, toCh) : brief'), '旧快照回退完整 brief');
  // 完整 brief 仍留给分章批（分章批需要完整设定）
  assert.ok(routesSrc.includes('const brief = buildSkeletonBrief(skeleton);'), '完整 brief 仍构造（分章批用）');
});

test('v181-3 jsonFrom 默认重试 5→3（大请求重试是纯烧 token）', () => {
  assert.ok(routesSrc.includes('const maxAttempts = Number(opts.maxAttempts) > 0 ? opts.maxAttempts : 3;'), '默认 maxAttempts=3');
  assert.ok(!routesSrc.includes('? opts.maxAttempts : 5;'), '不得再残留默认 5');
});

test('v181-4 知识参考块瘦身：脉络每点 300 字、章法块 1200 字', () => {
  assert.ok(routesSrc.includes('getPlotArcSamples(id, { points: 3, perPoint: 300 })'), '剧情脉络每点 300 字');
  assert.ok(!routesSrc.includes('perPoint: 500'), '不得残留 500 字版本');
  assert.ok(routesSrc.includes("getChunkCraftBlock(knowledgeIds, { maxChars: 1200 })"), '骨架阶段章法块 1200 字');
  // 正文阶段的章法块 2400 字保持不动（正文是最终质量关口）
  assert.ok(routesSrc.includes('maxChars: 2400'), '正文阶段章法块 2400 字保持');
});

test('v181-5 骨架重生成只在硬违规时触发：软问题降级为提示', () => {
  // 硬问题集合（灵感违反/题材漂移/人名挪用）驱动重生成
  assert.ok(routesSrc.includes('const hardIssues = [...genreIssues, ...violations, ...borrowedIssues];'), '硬违规集合驱动重生成');
  // 软问题（逻辑自洽）单独出现只提示
  assert.ok(routesSrc.includes("} else if (coherenceIssues.length) {"), '软问题单独出现走提示分支');
  assert.ok(routesSrc.includes('处逻辑自洽瑕疵'), '软问题提示文案');
  // retry 采纳判定聚焦硬违规，不再跑 retry 的 coherence 校验（省一次 LLM 调用）
  assert.ok(!routesSrc.includes('retryCoherence'), 'retryCoherence 标识符应已移除');
});
