import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v132';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, db, saveChunkCraftRows, getChunkCraftBlock, deleteCorpus, createCorpus, updateCorpusStatus;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  ({ db } = await import('../src/db.js'));
  const store = await import('../src/knowledge_store.js');
  saveChunkCraftRows = store.saveChunkCraftRows;
  getChunkCraftBlock = store.getChunkCraftBlock;
  deleteCorpus = store.deleteCorpus;
  createCorpus = store.createCorpus;
  updateCorpusStatus = store.updateCorpusStatus;
});

// ===== 1. 入库链路（零新增 LLM 调用） =====

test('v132: 学习管线经 onChunkDone 收集块章法并入库', () => {
  const seg = routesSrc.match(/const craftRows = \[\];[\s\S]{0,900}?saveChunkCraftRows\(corpusId, craftRows\)/);
  assert.ok(seg, '学习管线应收集 craftRows 并调用 saveChunkCraftRows');
  assert.ok(seg[0].includes('onChunkDone: (chunkIndex, parsed)'), '应复用 onChunkDone 钩子收集（零新增 LLM 调用）');
  assert.ok(/已保存 \$\{craftRows\.length\} 段一手章法示范/.test(routesSrc), '入库后应有用户可见提示');
});

test('v132: 重新学习路由同样重建章法库', () => {
  const seg = routesSrc.match(/const craftRows = \[\];[\s\S]{0,900}?saveChunkCraftRows\(corpus\.id, craftRows\)/);
  assert.ok(seg, '重新学习路由应重建章法库（旧章法先清后插）');
});

// ===== 2. 注入链路（正文场景感知 / 方案均匀采样） =====

test('v132: 正文路由按本章标题/概要检索一手章法', () => {
  const seg = routesSrc.match(/let chapterCraftBlock = '';;?[\s\S]{0,600}?getChunkCraftBlock\(knowledgeIds, \{ query: craftQuery/);
  assert.ok(seg, '正文路由应存在 chapterCraftBlock 检索');
  assert.ok(routesSrc.includes('existing?.title, existing?.summary, existing?.hook, existing?.arc_hint'), '检索 query 应取本章标题/概要/钩子');
  const useSeg = routesSrc.match(/chapterSysOpts = \{[\s\S]{0,400}?plotReferenceBlock \+ chapterCraftBlock\)\.trim\(\)/);
  assert.ok(useSeg, '章法块应拼进正文系统提示');
  assert.ok(routesSrc.includes('dynKnowledgeSamples + plotReferenceBlock + chapterCraftBlock'), '动态召回分支也应携带章法块');
});

test('v132: 方案路由注入均匀采样章法块', () => {
  assert.ok(routesSrc.includes('getChunkCraftBlock(knowledgeIds, { maxChars: 1200 })'), '方案阶段应无 query 均匀采样');
  assert.ok(routesSrc.includes('+ planCraftBlock'), '章法块应拼进方案知识块');
});

test('v132: regen 照抄降级路径剔除样本原文时章法块一并剔除', () => {
  const seg = routesSrc.match(/isRegen && lastProblems\.some[\s\S]{0,200}?knowledgeBlock: formatKnowledgeBlock\(knowledgeIds\)/);
  assert.ok(seg, '照抄降级应只留分析概括（章法块含原句引用，照抄场景必须剔除）');
  assert.ok(!/formatKnowledgeBlock\(knowledgeIds\).*chapterCraftBlock/s.test(seg[0]), '降级块不应再拼章法');
});

// ===== 3. 行为验证：入库与检索（真实 DB） =====

test('v132: saveChunkCraftRows 过滤空壳行并保留 chunk_index', () => {
  const corpusId = createCorpus({ title: '章法测试书', genre: '仙侠' });
  try {
    saveChunkCraftRows(corpusId, [
      {
        chunk_index: 0,
        scene_patterns: '对峙场景：两方隔桌谈判，情绪压而不爆，收在一句冷话上。',
        transition_craft: '时间跳跃过渡：上场景尾茶杯，下场景开场冷掉，两句完成切换。',
        foreshadowing: '本段无',
        pacing_rhythm: '三紧一缓，高潮点压在段末。',
        replicable_techniques: '用环境暗示心理。',
        characters: ['陆沉']
      },
      {
        chunk_index: 1,
        scene_patterns: '本段无',
        transition_craft: '',
        foreshadowing: '无',
        pacing_rhythm: '',
        replicable_techniques: '暂无'
      }
    ]);
    const rows = db.prepare('SELECT * FROM knowledge_chunk_craft WHERE corpus_id = ?').all(corpusId);
    assert.equal(rows.length, 1, '全空壳行应被过滤，只留 1 行');
    assert.equal(rows[0].chunk_index, 0, 'chunk_index 应保留');
    assert.ok(JSON.parse(rows[0].characters).includes('陆沉'), 'characters 应存 JSON 数组');
    // 重插先清后插
    saveChunkCraftRows(corpusId, [{ chunk_index: 5, transition_craft: '视角切换：从主角切到旁观者，用一句环境声完成。' }]);
    const rows2 = db.prepare('SELECT * FROM knowledge_chunk_craft WHERE corpus_id = ?').all(corpusId);
    assert.equal(rows2.length, 1, '重插应先清空旧行');
    assert.equal(rows2[0].chunk_index, 5, '新行 chunk_index 应正确');
  } finally {
    deleteCorpus(corpusId);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM knowledge_chunk_craft WHERE corpus_id = ?').get(corpusId).n, 0, '删库应级联清理章法表');
  }
});

test('v132: getChunkCraftBlock 检索排序 / 均匀采样 / 人名清洗 / 空库静默', () => {
  const c1 = createCorpus({ title: '章法检索书', genre: '仙侠' });
  updateCorpusStatus(c1, 'learned');
  saveChunkCraftRows(c1, [
    { chunk_index: 0, scene_patterns: '追逐场景：陆沉翻窗而出，短句连发，环境碎片化描写加速紧张感。', transition_craft: '动作直接衔接，不加过渡句。', pacing_rhythm: '全程紧张无喘息。', characters: ['陆沉'] },
    { chunk_index: 1, scene_patterns: '密谋场景：低声对话，信息在台词缝隙里释放。', foreshadowing: '埋设：桌上的密信被折了三折（轻描淡写带过）。', characters: ['顾长风'] },
    { chunk_index: 2, scene_patterns: '独白场景：内心与外景交替，节奏放缓。', replicable_techniques: '用雨声切割独白段落。', characters: [] }
  ]);
  try {
    // 场景感知检索：追逃类关键词应命中追逐块排最前
    const chase = getChunkCraftBlock([c1], { query: '追逐 追逃 紧张' });
    assert.ok(chase.includes('【参考作品章法示范'), '应渲染章法块');
    assert.ok(chase.indexOf('追逐场景') < chase.indexOf('密谋场景'), '命中数高的块应排前');
    assert.ok(chase.indexOf('追逐场景') < chase.indexOf('独白场景'), '未命中块应靠后');
    // 人名清洗
    assert.ok(!chase.includes('陆沉'), '章法文本中原作人名应被清洗');
    assert.ok(chase.includes('原作角色'), '原作人名应替换为原作角色N');
    // 均匀采样（无 query）：3 块全采
    const spread = getChunkCraftBlock([c1], { maxChars: 3000 });
    assert.ok(spread.includes('追逐场景') && spread.includes('密谋场景') && spread.includes('独白场景'), '3 块应均匀全采');
    // 预算封顶
    const tiny = getChunkCraftBlock([c1], { maxChars: 200 });
    assert.ok(tiny.length <= 400, '总长应受 maxChars 封顶（含块头引导语）');
    // 空库静默
    const c2 = createCorpus({ title: '空章法库', genre: '都市' });
    updateCorpusStatus(c2, 'learned');
    assert.equal(getChunkCraftBlock([c2]), '', '无章法数据的库应返回空串不报错');
    assert.equal(getChunkCraftBlock([]), '', '空 ID 列表应返回空串');
    db.prepare('DELETE FROM knowledge_corpora WHERE id = ?').run(c2);
  } finally {
    deleteCorpus(c1);
  }
});

test('v132: 升级前导入的旧库（无章法数据）生成链路不受影响', () => {
  // formatKnowledgeBlock/getSampleSnippets 均不依赖章法表；getChunkCraftBlock 空表返回空串——
  // 旧库注入结果与 v131 完全一致，章法块为空字符串拼接无副作用
  const c = createCorpus({ title: '旧库', genre: '都市' });
  updateCorpusStatus(c, 'learned', { analysis: JSON.stringify({ writing_style: '短句白描。' }) });
  try {
    assert.equal(getChunkCraftBlock([c]), '', '旧库无章法数据应静默跳过');
  } finally {
    deleteCorpus(c);
  }
});
