import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v130';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, storeSrc, db, getSampleSnippets, getUnlearnedCorporaTitles, createCorpus, saveSamples, clearSamples, updateCorpusStatus;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  storeSrc = fs.readFileSync(path.join(__dirname, '../src/knowledge_store.js'), 'utf8');
  ({ db } = await import('../src/db.js'));
  const store = await import('../src/knowledge_store.js');
  getSampleSnippets = store.getSampleSnippets;
  getUnlearnedCorporaTitles = store.getUnlearnedCorporaTitles;
  createCorpus = store.createCorpus;
  saveSamples = store.saveSamples;
  clearSamples = store.clearSamples;
  updateCorpusStatus = store.updateCorpusStatus;
});

// ===== 1. 打标提速（慢的主源） =====

test('v130: 打标批量大并发高，精标上限 600 片', () => {
  const m = routesSrc.match(/async function tagSlicesRateLimited[\s\S]*?const LLM_TAG_LIMIT = (\d+)/);
  assert.ok(m, '应定义 LLM_TAG_LIMIT');
  assert.equal(m[1], '600', '2000 片全量精标要 400 次串行调用（20-50 分钟），应裁到 600');
  const seg = routesSrc.match(/async function tagSlicesRateLimited[\s\S]*?const BATCH = (\d+);\s*\n\s*const concurrency = (\d+)/);
  assert.ok(seg, '应有 BATCH/concurrency 定义');
  assert.equal(seg[1], '12', '批大小应从 5 提到 12');
  assert.equal(seg[2], '8', '并发应从 5 提到 8');
  assert.ok(routesSrc.includes('const llmSlices = slices.slice(0, LLM_TAG_LIMIT)'), '超限切片应沿用规则标签');
  assert.ok(routesSrc.includes('maxTokens: 1600, streamIdleTimeout: 600000'), '12 片批的输出空间应从 800 提到 1600');
});

// ===== 2. 无 query 均匀散布采样（"只学开头"静默失败源） =====

test('v130: getSampleSnippets 无 query 时均匀散布全书', () => {
  const corpusId = createCorpus({ title: '散布测试书', genre: '玄幻' });
  try {
    const N = 30;
    const chunks = Array.from({ length: N }, (_, i) => ({
      slice_index: i,
      text: `【第${String(i + 1).padStart(3, '0')}片】` + ('样本内容占位文本，用于验证采样散布。'.repeat(15)),
      keywords: '',
      scene_tags: []
    }));
    clearSamples(corpusId);
    saveSamples(corpusId, chunks);
    const out = getSampleSnippets(corpusId, 1800);
    assert.ok(out.includes('【第001片】'), '应含开头片');
    assert.ok(out.includes('【第030片】') || out.includes('【第0'), '应散布到非开头区域');
    const hits = [...out.matchAll(/【第(\d{3})片】/g)].map((m2) => Number(m2[1]));
    assert.ok(hits.length >= 3, `1800 字预算应装入至少 3 个采样点（实测 ${hits.length} 个），而非旧逻辑只装第 1 片`);
    const spread = Math.max(...hits) - Math.min(...hits);
    assert.ok(spread >= 15, `采样点应散布全书（跨度 ${spread} 片），旧逻辑永远只取开头`);
  } finally {
    clearSamples(corpusId);
  }
});

test('v130: getSampleSnippets 有 query 时保持关键词命中排序', () => {
  const corpusId = createCorpus({ title: '检索测试书', genre: '都市' });
  try {
    const chunks = Array.from({ length: 12 }, (_, i) => ({
      slice_index: i,
      text: `第${i + 1}段。` + (i === 7 ? '这一段讲的是灵脉争夺战的关键转折。' : '日常内容占位。'),
      keywords: i === 7 ? '灵脉 争夺' : '',
      scene_tags: []
    }));
    clearSamples(corpusId);
    saveSamples(corpusId, chunks);
    const out = getSampleSnippets(corpusId, 3000, '灵脉 争夺');
    assert.ok(out.includes('第8段'), '命中关键词的切片应排到最前');
  } finally {
    clearSamples(corpusId);
  }
});

// ===== 3. 未学完库的使用端可见性 =====

test('v130: getUnlearnedCorporaTitles 识别未学完库', () => {
  const c1 = createCorpus({ title: '未学完的书', genre: '玄幻' });
  const c2 = createCorpus({ title: '已学完的书', genre: '玄幻' });
  try {
    updateCorpusStatus(c2, 'learned');
    let un = getUnlearnedCorporaTitles([c1, c2]);
    assert.deepEqual(un, ['未学完的书'], '只应列出未学完的库');
    updateCorpusStatus(c1, 'learned');
    un = getUnlearnedCorporaTitles([c1, c2]);
    assert.deepEqual(un, [], '全部学完应返回空');
  } finally {
    db.prepare('DELETE FROM knowledge_samples WHERE corpus_id IN (?,?)').run(c1, c2);
    db.prepare('DELETE FROM knowledge_corpora WHERE id IN (?,?)').run(c1, c2);
  }
});

test('v130: 方案与正文路由对未学完库显式提示', () => {
  assert.ok(routesSrc.includes("const planUnlearned = getUnlearnedCorporaTitles(manualIds)"), '方案路由应提示未学完的库');
  assert.ok(routesSrc.includes('本次方案未注入其内容'), '方案路由提示语应存在');
  assert.ok(routesSrc.includes("const chapterUnlearned = getUnlearnedCorporaTitles(manualIds)"), '正文路由应提示未学完的库');
  assert.ok(routesSrc.includes('本次正文未注入其内容'), '正文路由提示语应存在');
});

// ===== 4. 学习产物体检（空壳警告） =====

test('v130: 学习完成后空壳检测（v131 已演进为 11 维自适应过半阈值）', () => {
  const seg = routesSrc.match(/\/\/ v1\.4\.130 学习产物体检[\s\S]*?const SE_QUALITY_FIELDS[\s\S]*?filledCount[\s\S]*?halfMark[\s\S]*?if \(filledCount < halfMark\) \{[\s\S]*?警告：学习完成但产物质量低/);
  assert.ok(seg, '应存在学习产物体检段');
  assert.ok(routesSrc.includes("['writing_style', 'plot_patterns', 'logic_rules', 'worldview', 'character_craft', 'scene_patterns', 'transition_craft', 'foreshadowing', 'pacing_rhythm', 'replicable_techniques', 'concrete_examples']"), '体检字段应为知识分析 11 维（含过渡/伏笔/节奏）');
  assert.ok(routesSrc.includes('length >= 40'), '实质内容门槛应为 40 字（低于此为空话）');
  assert.ok(routesSrc.includes('建议检查模型配置后删除本库重新学习'), '空壳应警告用户重学而非静默标 learned');
});
