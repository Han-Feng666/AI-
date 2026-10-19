// v1.4.109 风格库 + 知识学习库增强测试：
// 1) deleteCorpus 级联清理 samples（孤儿数据防护）
// 2) formatKnowledgeBlock maxChars 上限 + null analysis 修复
// 3) getSampleSnippets query 关键词加权
// 4) getCorpusTagStats 分布降序
// 5) retrieveFromSlices 切片质量降权（AI 词密集片让位）
// 6) offline_learn 新维度（adjectives_per_1k / ai_blacklist_per_1k）
// 7) style_dna 新维度接线（DNA_DIMS/formatDNABlock/buildDNAPolishInstructions/mergeDNA）
// 8) tools.js style_match 工具注册
// 9) 级联删除清理 novels 引用（在 routes 层逻辑，此处测 store 层配合）
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v109';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let db;
let knowledgeStore, sliceStore, styleDna, offlineLearn, tools;
let createCorpus, saveSamples, getSamples, deleteCorpus, formatKnowledgeBlock,
  getSampleSnippets, getCorpusTagStats, getCorpus, updateCorpusStatus;

before(async () => {
  ({ db } = await import('../src/db.js'));
  knowledgeStore = await import('../src/knowledge_store.js');
  createCorpus = knowledgeStore.createCorpus;
  saveSamples = knowledgeStore.saveSamples;
  getSamples = knowledgeStore.getSamples;
  deleteCorpus = knowledgeStore.deleteCorpus;
  formatKnowledgeBlock = knowledgeStore.formatKnowledgeBlock;
  getSampleSnippets = knowledgeStore.getSampleSnippets;
  getCorpusTagStats = knowledgeStore.getCorpusTagStats;
  getCorpus = knowledgeStore.getCorpus;
  updateCorpusStatus = knowledgeStore.updateCorpusStatus;
  sliceStore = await import('../src/slice_store.js');
  styleDna = await import('../src/style_dna.js');
  offlineLearn = await import('../src/offline_learn.js');
  tools = await import('../src/tools.js');
});

// ========== 1. deleteCorpus 级联 ==========

test('deleteCorpus 级联清理 knowledge_samples 不留孤儿', () => {
  const id = createCorpus({ title: '级联测试', genre: '玄幻', content: '占位' });
  saveSamples(id, [
    { slice_index: 0, text: '主角一路修炼升级，最终登顶。', scene_tags: ['日常'], keywords: '修炼' },
    { slice_index: 1, text: '女主与主角在雪山相遇。', scene_tags: ['对话'], keywords: '女主' }
  ]);
  assert.ok(getSamples(id).length === 2, '写入后应有 2 片样本');

  const orphanBefore = db.prepare('SELECT COUNT(*) c FROM knowledge_samples WHERE corpus_id = ?').get(id).c;
  assert.equal(orphanBefore, 2);

  deleteCorpus(id);
  const orphanAfter = db.prepare('SELECT COUNT(*) c FROM knowledge_samples WHERE corpus_id = ?').get(id).c;
  assert.equal(orphanAfter, 0, '删除后 samples 应被级联清空');
  assert.equal(getCorpus(id), undefined, 'corpora 行也应被删除');
});

test('deleteCorpus 删除不存在的 id 安全', () => {
  assert.doesNotThrow(() => deleteCorpus(987654321));
});

// ========== 2. formatKnowledgeBlock ==========

test('formatKnowledgeBlock 超长 analysis 被 maxChars 截断', () => {
  const id = createCorpus({ title: '截断测试', genre: '都市' });
  const longAnalysis = JSON.stringify({
    writing_style: '超长风格描述'.repeat(600),
    narrative_perspective: '第三人称'
  });
  updateCorpusStatus(id, 'learned', { analysis: longAnalysis });

  const block = formatKnowledgeBlock([id], 2000);
  assert.ok(block.length <= 2100, `应不超过约 2000 字符，实际 ${block.length}`);
  assert.ok(block.includes('截断测试'), '标题应保留');
  assert.ok(block.includes('文笔'), '应含字段标签');
  deleteCorpus(id);
});

test('formatKnowledgeBlock 对 null analysis 不再整体丢失字段', () => {
  const id = createCorpus({ title: 'null测试', genre: '都市' });
  // analysis 为字符串 "null"（LLM 曾返回 null 导致的存量脏数据）
  updateCorpusStatus(id, 'learned', { analysis: 'null' });
  const block = formatKnowledgeBlock([id], 4000);
  assert.ok(block.includes('null测试'), '标题不应丢失');
  deleteCorpus(id);
});

test('formatKnowledgeBlock 正常解析多库并带标题', () => {
  const a = createCorpus({ title: '库甲', genre: '玄幻' });
  const b = createCorpus({ title: '库乙', genre: '玄幻' });
  updateCorpusStatus(a, 'learned', { analysis: JSON.stringify({ writing_style: '热血爽文' }) });
  updateCorpusStatus(b, 'learned', { analysis: JSON.stringify({ writing_style: '权谋深沉' }) });
  const block = formatKnowledgeBlock([a, b], 4000);
  assert.ok(block.includes('库甲') && block.includes('库乙'));
  assert.ok(block.includes('热血爽文') && block.includes('权谋深沉'));
  deleteCorpus(a);
  deleteCorpus(b);
});

test('formatKnowledgeBlock 跳过未学习的库', () => {
  const a = createCorpus({ title: '已学', genre: '玄幻' });
  const b = createCorpus({ title: '未学', genre: '玄幻' });
  updateCorpusStatus(a, 'learned', { analysis: JSON.stringify({ writing_style: '热血' }) });
  const block = formatKnowledgeBlock([a, b], 4000);
  assert.ok(block.includes('已学'));
  assert.ok(!block.includes('未学'), 'pending 状态的库不应出现');
  deleteCorpus(a);
  deleteCorpus(b);
});

// ========== 3. getSampleSnippets 关键词加权 ==========

test('getSampleSnippets 带查询时命中关键词多的样本排前', () => {
  const id = createCorpus({ title: '加权测试', genre: '玄幻' });
  saveSamples(id, [
    { slice_index: 0, text: '主角在天梯之上一步步攀登，身后是万丈深渊。', scene_tags: ['动作/打斗'], keywords: '修炼 突破' },
    { slice_index: 1, text: '主角修炼遇到瓶颈，翻阅古籍寻找突破之法，修炼日夜不停。', scene_tags: ['心理'], keywords: '修炼 突破 古籍' },
    { slice_index: 2, text: '两人在酒楼闲聊家常，说起去年的收成。', scene_tags: ['日常'], keywords: '日常 酒楼' }
  ]);
  const noQuery = getSampleSnippets(id, 6000, '');
  assert.ok(noQuery.includes('天梯') && noQuery.includes('瓶颈'), '无查询时应按顺序全量返回');

  const withQuery = getSampleSnippets(id, 6000, '修炼 突破 古籍');
  // 片 1（含修炼/突破/古籍）应排在片 0 前面
  assert.ok(withQuery.indexOf('瓶颈') < withQuery.indexOf('天梯'), '关键词加权应让命中多的片排前');
  deleteCorpus(id);
});

test('getSampleSnippets 空库返回空串', () => {
  const id = createCorpus({ title: '空库', genre: '玄幻' });
  assert.equal(getSampleSnippets(id), '');
  deleteCorpus(id);
});

// ========== 4. getCorpusTagStats 降序 ==========

test('getCorpusTagStats distribution 按 count 降序排列', () => {
  const id = createCorpus({ title: '分布测试', genre: '玄幻' });
  saveSamples(id, [
    { slice_index: 0, text: '对话内容一。', scene_tags: ['对话'] },
    { slice_index: 1, text: '对话内容二。', scene_tags: ['对话'] },
    { slice_index: 2, text: '对话内容三。', scene_tags: ['对话'] },
    { slice_index: 3, text: '打斗内容一。', scene_tags: ['动作/打斗'] },
    { slice_index: 4, text: '日常内容一。', scene_tags: ['日常'] }
  ]);
  const stats = getCorpusTagStats(id);
  assert.ok(Array.isArray(stats.distribution) && stats.distribution.length >= 3);
  const counts = stats.distribution.map((d) => d.count);
  const sorted = [...counts].sort((a, b) => b - a);
  assert.deepEqual(counts, sorted, '分布应按 count 降序');
  assert.equal(stats.distribution[0].tag, '对话');
  assert.equal(stats.distribution[0].count, 3);
  deleteCorpus(id);
});

// ========== 5. 切片质量降权 ==========

test('retrieveFromSlices AI 词密集的片被降权，干净片优先', () => {
  const info = db.prepare("INSERT INTO styles (name) VALUES (?)").run('降权测试风格');
  const styleId = info.lastInsertRowid;
  // 同主题（剑斗）两片：一片干净白描，一片 AI 修饰词密集
  const clean = '他拔剑出鞘，剑尖挑起，一招直取咽喉。对面那人侧身让过，刀背磕在剑脊上，火星四溅。两人拆了三十招，掌心全是汗。';
  const polluted = '他深邃的眸子里闪过一丝冷意，仿佛时间在这一刻凝固。他修长的手指握紧剑柄，宛如天神降世，不由自主地泛起冰冷的杀意，嘴角勾起一抹意味深长的弧度，空气仿佛都为之颤抖。';
  sliceStore.saveStyleSlices(styleId, [
    { slice_index: 0, text: polluted, keywords: '剑斗' },
    { slice_index: 1, text: clean, keywords: '剑斗' }
  ]);
  const hits = sliceStore.retrieveFromSlices('style_slices', [styleId], '剑斗 剑 招', { topK: 4, maxChars: 4000 });
  assert.ok(hits.length >= 2, `应召回两片，实际 ${hits.length}`);
  assert.equal(hits[0].slice_index, 1, `干净片应排第一（AI 词密集片被降权），实际 ${hits[0].slice_index}`);
});

// ========== 6. offline_learn 新维度 ==========

test('analyzeStyleStats 输出 adjectives_per_1k 与 ai_blacklist_per_1k', () => {
  // 造一段 AI 词密集文本 + 白描文本对比
  const aiText = ('他深邃的眸子里闪过一丝冷意，仿佛时间凝固。嘴角勾起一抹弧度，修长的手指握紧剑柄，空气仿佛颤抖。').repeat(30);
  const plainText = ('他拔剑出鞘，直取咽喉。对面那人侧身让过，刀背磕在剑脊上，火星四溅。').repeat(30);
  const aiStats = offlineLearn.analyzeStyleStats(aiText);
  const plainStats = offlineLearn.analyzeStyleStats(plainText);
  assert.ok(typeof aiStats.adjectives_per_1k === 'number', '新维度 adjectives_per_1k 应存在');
  assert.ok(typeof aiStats.ai_blacklist_per_1k === 'number', '新维度 ai_blacklist_per_1k 应存在');
  assert.ok(aiStats.adjectives_per_1k > plainStats.adjectives_per_1k * 2, `AI 文形容词密度应显著更高：${aiStats.adjectives_per_1k} vs ${plainStats.adjectives_per_1k}`);
  assert.ok(aiStats.ai_blacklist_per_1k > plainStats.ai_blacklist_per_1k * 3, `AI 文黑名单词密度应显著更高：${aiStats.ai_blacklist_per_1k} vs ${plainStats.ai_blacklist_per_1k}`);
});

test('analyzeStyleStats 空文本返回 null', () => {
  assert.equal(offlineLearn.analyzeStyleStats(''), null);
  assert.equal(offlineLearn.analyzeStyleStats('   \n '), null);
});

test('getCorpusTagStats 返回降序数组形态', () => {
  const id = createCorpus({ title: '形态测试', genre: '玄幻' });
  saveSamples(id, [
    { slice_index: 0, text: '对话一。', scene_tags: ['对话'] },
    { slice_index: 1, text: '对话二。', scene_tags: ['对话'] },
    { slice_index: 2, text: '打斗一。', scene_tags: ['动作/打斗'] }
  ]);
  const stats = getCorpusTagStats(id);
  assert.ok(Array.isArray(stats.distribution), 'v1.4.109 起分布应为数组（前端 tagStats.length 判断依赖）');
  assert.equal(stats.distribution[0].tag, '对话');
  assert.equal(stats.distribution[0].count, 2);
  assert.equal(stats.total, 3);
  deleteCorpus(id);
});

// ========== 7. style_dna 新维度接线 ==========

test('computeStyleDNA 包含新维度且数值合理', () => {
  const aiText = ('他深邃的眸子里闪过一丝冷意，仿佛时间凝固。嘴角勾起一抹弧度。').repeat(40);
  const dna = styleDna.computeStyleDNA(aiText);
  assert.ok(dna, '应产出 DNA');
  assert.ok(typeof dna.adjectives_per_1k === 'number');
  assert.ok(dna.adjectives_per_1k > 0, 'AI 文应有形容词密度');
  assert.ok(typeof dna.ai_blacklist_per_1k === 'number');
});

test('formatDNABlock 含 [修饰] 行且高形容词给出华丽度说明', () => {
  const heavy = styleDna.formatDNABlock({ adjectives_per_1k: 18.5, ai_blacklist_per_1k: 0 });
  assert.ok(heavy.includes('[修饰]'), '应含修饰行');
  assert.ok(heavy.includes('华丽'), '高密度应标注华丽');
  assert.ok(!heavy.includes('[干净度]'), 'AI 词为 0 时不输出干净度行');
  const withAi = styleDna.formatDNABlock({ adjectives_per_1k: 8, ai_blacklist_per_1k: 6.2 });
  assert.ok(withAi.includes('[干净度]'), 'AI 词 >0 应输出干净度行');
});

test('buildDNAPolishInstructions 输出形容词超标修正指令', () => {
  const text = styleDna.buildDNAPolishInstructions({
    details: [{ dim: 'adjectives_per_1k', label: '形容词/千字', target: 6, actual: 15, deviation: 150 }]
  });
  assert.ok(text.includes('形容词密度超标'));
  assert.ok(text.includes('每段最多'));
});

test('buildDNAPolishInstructions 低偏差维度被过滤', () => {
  const text = styleDna.buildDNAPolishInstructions({
    details: [{ dim: 'adjectives_per_1k', label: '形容词/千字', target: 6, actual: 6.5, deviation: 8 }]
  });
  assert.equal(text, '', '偏差 <20% 的维度不应产生指令');
});

test('mergeDNA 合并含新维度的 DNA', () => {
  const a = { avg_sentence_length: 20, adjectives_per_1k: 8, ai_blacklist_per_1k: 2 };
  const b = { avg_sentence_length: 30, adjectives_per_1k: 12, ai_blacklist_per_1k: 4 };
  const merged = styleDna.mergeDNA([a, b]);
  assert.ok(Math.abs(merged.avg_sentence_length - 25) < 0.01);
  assert.ok(Math.abs(merged.adjectives_per_1k - 10) < 0.01, '新维度应参与合并');
  assert.ok(Math.abs(merged.ai_blacklist_per_1k - 3) < 0.01);
});

test('compareDNA 对新维度给出偏差', () => {
  const target = { avg_sentence_length: 20, adjectives_per_1k: 2, ai_blacklist_per_1k: 0.5 };
  const actual = { avg_sentence_length: 20, adjectives_per_1k: 15, ai_blacklist_per_1k: 3 };
  const cmp = styleDna.compareDNA(target, actual);
  const adj = (cmp.details || []).find((d) => d.dim === 'adjectives_per_1k');
  assert.ok(adj, '对比明细应含形容词维度');
  assert.ok(adj.deviation >= 90, `非相对维度偏差应触顶（100%），实际 ${adj.deviation}`);
});

// ========== 8. tools.js style_match ==========

test('style_match 工具已注册且 schema 合法', () => {
  const schemas = tools.getToolSchemas();
  const sm = schemas.find((s) => s?.function?.name === 'style_match');
  assert.ok(sm, 'style_match 应在工具注册表');
  assert.ok(sm.function.description.includes('DNA'));
  assert.ok(sm.function.parameters.required.includes('novel_id'));
});

test('style_match executor 对未绑定风格的书返回提示', async () => {
  const info = db.prepare("INSERT INTO novels (title, genre) VALUES (?, ?)").run('风格对比测试书', '玄幻');
  const novelId = info.lastInsertRowid;
  const r = await tools.toolRegistry.style_match.executor({ novel_id: novelId });
  assert.equal(r.ok, false);
  assert.ok(r.error.includes('未绑定'));
});

test('style_match executor 对正文不足的书返回提示', async () => {
  const info = db.prepare("INSERT INTO novels (title, genre) VALUES (?, ?)").run('风格对比短书', '玄幻');
  const novelId = info.lastInsertRowid;
  // 绑定一个已完成学习的风格（styles 表无 status 列，以 style_dna 非空为准）
  const styleInfo = db.prepare("INSERT INTO styles (name, style_dna) VALUES (?,?)").run(
    '对比目标风格', JSON.stringify({ avg_sentence_length: 20, dialogue_ratio: 30 })
  );
  db.prepare('UPDATE novels SET style_ids = ? WHERE id = ?').run(JSON.stringify([styleInfo.lastInsertRowid]), novelId);
  // 只写 1 章正文
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, word_count) VALUES (?,?,?,?,?)")
    .run(novelId, 1, '第一章', '他拔剑出鞘。'.repeat(100), 600);
  const r = await tools.toolRegistry.style_match.executor({ novel_id: novelId });
  assert.equal(r.ok, false);
  assert.ok(r.error.includes('3 章'), `应提示正文不足 3 章，实际：${r.error}`);
});
