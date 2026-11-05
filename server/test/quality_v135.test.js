import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v135';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, storeSrc, dbSrc, vueSrc, apiSrc, db, saveChunkCraftRows, getChunkCraftBlock, createCorpus, deleteCorpus;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  storeSrc = fs.readFileSync(path.join(__dirname, '../src/knowledge_store.js'), 'utf8');
  dbSrc = fs.readFileSync(path.join(__dirname, '../src/db.js'), 'utf8');
  apiSrc = fs.readFileSync(path.join(__dirname, '../../web/src/api/index.js'), 'utf8');
  vueSrc = fs.readFileSync(path.join(__dirname, '../../web/src/views/KnowledgeBase.vue'), 'utf8');
  ({ db } = await import('../src/db.js'));
  const store = await import('../src/knowledge_store.js');
  saveChunkCraftRows = store.saveChunkCraftRows;
  getChunkCraftBlock = store.getChunkCraftBlock;
  createCorpus = store.createCorpus;
  deleteCorpus = store.deleteCorpus;
});

// ===== 1. 块分析 11 维全持久化（衍生的原料） =====

test('v135: knowledge_chunk_craft 扩 5 列，块分析 11 维全落库', () => {
  for (const col of ['writing_style', 'plot_patterns', 'logic_rules', 'worldview', 'character_craft']) {
    assert.ok(dbSrc.includes(`ensureColumn('knowledge_chunk_craft', '${col}'`), `应有 ${col} 列迁移`);
  }
  assert.ok(storeSrc.includes('INSERT INTO knowledge_chunk_craft (corpus_id, chunk_index, writing_style, plot_patterns, logic_rules, worldview, character_craft, scene_patterns, transition_craft, foreshadowing, pacing_rhythm, replicable_techniques, concrete_examples, characters)'), 'INSERT 应覆盖全 11 维');
});

test('v135: saveChunkCraftRows 行为验证——全维度入库（真实 DB）', () => {
  const corpusId = createCorpus({ title: '衍生存储测试', genre: '仙侠' });
  try {
    saveChunkCraftRows(corpusId, [{
      chunk_index: 0,
      writing_style: '第三人称限制视角，短句白描。',
      plot_patterns: '冲突前置，章末钩子。',
      logic_rules: '动机链完整。',
      worldview: '设定随剧情渗出。',
      character_craft: '出场靠动作定性格。',
      scene_patterns: '对峙场景，压而不爆。',
      transition_craft: '时间跳跃过渡，两句完成。',
      foreshadowing: '本段无',
      pacing_rhythm: '三紧一缓。',
      replicable_techniques: '环境暗示心理。',
      concrete_examples: '他数着檐角的雨。',
      characters: ['陆沉']
    }]);
    const row = db.prepare('SELECT * FROM knowledge_chunk_craft WHERE corpus_id = ?').get(corpusId);
    assert.equal(row.writing_style, '第三人称限制视角，短句白描。', 'writing_style 应入库');
    assert.equal(row.plot_patterns, '冲突前置，章末钩子。', 'plot_patterns 应入库');
    assert.equal(row.character_craft, '出场靠动作定性格。', 'character_craft 应入库');
  } finally {
    deleteCorpus(corpusId);
  }
});

// ===== 2. 衍生路由（不重复学习是核心价值） =====

test('v135: derive-style 路由复用块分析与切片，不重跑切块/打标', () => {
  assert.ok(routesSrc.includes("router.post('/knowledge/corpora/:id/derive-style'"), '应注册衍生路由');
  // v1.4.137 实现抽到公共函数 deriveStyleFromCorpus（导入即双学共用），路由只做 SSE 包装
  const seg = routesSrc.match(/async function deriveStyleFromCorpus\([\s\S]{0,5000}?\n\}/);
  assert.ok(seg, '应有公共衍生函数（学习管线自动同步与手动路由共用）');
  const s = seg[0];
  assert.ok(routesSrc.includes("end({ type: 'done', data: result })"), '衍生路由应有 done 响应');
  assert.ok(s.includes('FROM knowledge_chunk_craft'), '应直接读块分析表（复用）');
  assert.ok(s.includes('compactPartialResults(partials)'), '应用已存块分析做综合原料');
  assert.ok(s.includes('system: STYLE_ANALYZE_SYSTEM'), '综合应用 15 维风格提示词');
  assert.ok(s.includes('FROM knowledge_samples'), '应复制知识库切片');
  assert.ok(!s.includes('analyzeChunksRateLimited'), '衍生绝不应重跑块分析（10-20 分钟的成本）');
  assert.ok(!s.includes('tagSlicesRateLimited'), '衍生绝不应重跑打标（LLM 调用大头）');
  assert.ok(s.includes('saveStyleSlices(styleId, slices)'), '切片应写入风格库');
  assert.ok(s.includes('computeStyleDNA'), '应计算风格 DNA');
});

test('v135: 衍生幂等（同名覆盖重建）+ 前置校验', () => {
  // v1.4.137 前置校验移入公共函数
  const seg = routesSrc.match(/async function deriveStyleFromCorpus\([\s\S]{0,3000}?onStatus\?\.\('/);
  assert.ok(seg, '应有公共衍生函数前置校验段');
  assert.ok(seg[0].includes("corpus.status !== 'learned'"), '未学完的库应拒绝衍生');
  assert.ok(seg[0].includes('没有块级分析数据'), '旧库（无块分析）应提示先重新学习');
  assert.ok(routesSrc.includes('SELECT id FROM styles WHERE name = ?'), '同名风格应查出并删除（幂等覆盖）');
});

// ===== 3. 前端入口 =====

test('v135: 前端有一键转文风库入口', () => {
  assert.ok(apiSrc.includes('deriveStyleFromKnowledge'), 'api 层应有衍生方法');
  assert.ok(vueSrc.includes('转为文风库'), '知识库详情应有"转为文风库"按钮');
  assert.ok(vueSrc.includes('复用本库已有的块分析结果'), '确认弹窗应说明复用逻辑（约 30 秒）');
});

// ===== 4. 章法检索回归确认（新列不影响渲染通道） =====

test('v135: getChunkCraftBlock 渲染不回归', () => {
  const corpusId = createCorpus({ title: '渲染回归书', genre: '都市' });
  try {
    saveChunkCraftRows(corpusId, [{
      chunk_index: 0,
      writing_style: '全维度入库后渲染仍只取结构维度。',
      scene_patterns: '密谈场景：信息在台词缝隙里释放。',
      transition_craft: '空间切换：一声门响接下一场。',
      pacing_rhythm: '两紧一缓。',
      characters: []
    }]);
    const block = getChunkCraftBlock([corpusId], { maxChars: 2000 });
    assert.ok(block.includes('密谈场景'), '结构维度应照常渲染');
    assert.ok(!block.includes('全维度入库后渲染仍只取结构维度'), 'writing_style 不应进章法块渲染');
  } finally {
    deleteCorpus(corpusId);
  }
});
