// v1.4.112 上下文压缩与超长篇质量保障测试：
// 1) extractBriefEntities 专名提取（书名号/高频词/停用词过滤）
// 2) estimateBriefHealth 健康度（空简报/过短/无状态卡/无悬念/正常）
// 3) validateBriefContinuity 实体留存率（全覆盖/丢失检测）
// 4) buildContinuityBlock 压缩衔接块（滞后摘要+上一章结尾）
// 5) buildHistorySummariesAnchored 锚点采样（预算内全保留/断层缩到锚点间隔）
// 6) getKeyMoments 锚点采样（量少全保留/超量两级采样）
// 7) formatFactsBlock 自适应预算与单组上限
// 8) buildHierarchicalContext L5 与总预算裁剪
// 9) formatWorldSettings 类目优先级预算截断
// 10) trimUserPromptToBudget 两级裁剪（简报KEEP/参考类先裁/记忆类后裁/裁剪统计）
// 11) COMPRESS_SYSTEM / COMPRESS_UPDATE_SYSTEM 防丢失与状态卡要求
// 12) pruneMemoryTables 归档（废弃事实/角色时间线/故事时间线）
// 13) summarizeContextParts 上下文装配统计
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v112';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let db;
let extractBriefEntities, estimateBriefHealth, validateBriefContinuity, buildContinuityBlock;
let buildHistorySummariesAnchored, getKeyMoments, formatKeyMoments, formatWorldSettings;
let summarizeContextParts, addKeyMomentUnique;
let formatFactsBlock, saveFact, buildHierarchicalContext, saveChapterSummary;
let pruneMemoryTables, saveTimelineEvent;
let COMPRESS_SYSTEM, COMPRESS_UPDATE_SYSTEM;
let trimUserPromptToBudget;

before(async () => {
  ({ db } = await import('../src/db.js'));
  const lib = await import('../src/lib.js');
  extractBriefEntities = lib.extractBriefEntities;
  estimateBriefHealth = lib.estimateBriefHealth;
  validateBriefContinuity = lib.validateBriefContinuity;
  buildContinuityBlock = lib.buildContinuityBlock;
  buildHistorySummariesAnchored = lib.buildHistorySummariesAnchored;
  getKeyMoments = lib.getKeyMoments;
  formatKeyMoments = lib.formatKeyMoments;
  formatWorldSettings = lib.formatWorldSettings;
  summarizeContextParts = lib.summarizeContextParts;
  addKeyMomentUnique = lib.addKeyMomentUnique;
  const mem = await import('../src/memory.js');
  formatFactsBlock = mem.formatFactsBlock;
  saveFact = mem.saveFact;
  buildHierarchicalContext = mem.buildHierarchicalContext;
  saveChapterSummary = mem.saveChapterSummary;
  pruneMemoryTables = mem.pruneMemoryTables;
  saveTimelineEvent = mem.saveTimelineEvent;
  const prompts = await import('../src/prompts.js');
  COMPRESS_SYSTEM = prompts.COMPRESS_SYSTEM;
  COMPRESS_UPDATE_SYSTEM = prompts.COMPRESS_UPDATE_SYSTEM;
  // trimUserPromptToBudget 是 routes.js 内部函数，连同其三个正则常量一起提取验证
  const routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf-8');
  const m = routesSrc.match(/const TRIM_KEEP_RE[\s\S]*?function trimUserPromptToBudget[\s\S]*?\n\}/);
  assert.ok(m, 'routes.js 应包含 trimUserPromptToBudget 与裁剪正则');
  trimUserPromptToBudget = new Function('estimateTokens', `${m[0]}; return trimUserPromptToBudget;`)(lib.estimateTokens);
});

// 建库工具
function createNovel(title = '测试书') {
  const info = db.prepare("INSERT INTO novels (title, genre, created_at, updated_at) VALUES (?, '玄幻', datetime('now','localtime'), datetime('now','localtime'))").run(title);
  return Number(info.lastInsertRowid);
}
function addChapter(novelId, idx, content, summary) {
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, summary, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', datetime('now','localtime'), datetime('now','localtime'))")
    .run(novelId, idx, `第${idx}章`, content, summary || `第${idx}章剧情摘要`, );
}

// ========== 1. extractBriefEntities ==========

test('extractBriefEntities 提取书名号实体与高频词', () => {
  const ents = extractBriefEntities('林渊得到《焚天诀》后实力大涨。林渊与苏清雪结伴，林渊突破筑基。苏清雪受伤，林渊救下苏清雪。青云宗长老追杀，青云宗覆灭。');
  assert.ok(ents.has('焚天诀'), '书名号内容应被提取');
  assert.ok(ents.has('林渊'), '高频人名应被提取');
  assert.ok(!ents.has('实力'), '普通词频不足不应提取');
});

test('extractBriefEntities 过滤停用词', () => {
  const ents = extractBriefEntities('他们自己知道什么没有这个已经但是可是因为所以如果然后这些那些东西地方时候。他们自己知道什么没有这个已经但是可是因为所以如果然后这些那些东西地方时候。他们自己知道什么没有这个已经但是可是因为所以如果然后这些那些东西地方时候。');
  for (const w of ['他们', '自己', '知道', '没有', '这些', '东西', '地方', '时候']) {
    assert.ok(!ents.has(w), `停用词 ${w} 不应进入实体集`);
  }
});

// ========== 2. estimateBriefHealth ==========

test('estimateBriefHealth 空简报得 0 分', () => {
  const h = estimateBriefHealth('');
  assert.equal(h.score, 0);
  assert.ok(h.issues.some((i) => i.includes('为空')));
});

test('estimateBriefHealth 完整简报高分', () => {
  const brief = `主角林渊在《焚天诀》中突破金丹期，林渊离开青云宗前往北荒，青云宗长老送行。
林渊与苏清雪在北荒城汇合，苏清雪身受重伤，林渊以焚天诀为苏清雪疗伤。
血魔教长老追杀而来，林渊与苏清雪联手击退血魔教，血魔教长老败退时留下狠话。
【当前状态卡】
- 主角：林渊，金丹中期，位于北荒城，随身携带焚天令，当前目标是寻找上古剑冢
- 配角：苏清雪伤势未愈；青云宗长老返回宗门求援
- 活跃悬念：血魔教幕后主使身份未明；剑冢钥匙下落不明；苏清雪体内封印未解
- 剧情方向：林渊进入剑冢获得传承，引出血魔教全面反扑`;
  const h = estimateBriefHealth(brief);
  assert.ok(h.score >= 75, `完整简报应高分，实际 ${h.score}：${h.issues.join('；')}`);
});

test('estimateBriefHealth 缺状态卡与悬念扣分', () => {
  const brief = '主角一路修炼，实力提升，打败了一些敌人，继续前进。主角一路修炼，实力提升，打败了一些敌人，继续前进。主角一路修炼，实力提升，打败了一些敌人，继续前进。主角一路修炼前进。';
  const h = estimateBriefHealth(brief);
  assert.ok(h.score < 75, `缺状态卡/悬念应扣分，实际 ${h.score}`);
  assert.ok(h.issues.some((i) => i.includes('状态卡')));
  assert.ok(h.issues.some((i) => i.includes('悬念')));
});

// ========== 3. validateBriefContinuity ==========

test('validateBriefContinuity 全留存覆盖率 1', () => {
  const old = '林渊在《焚天诀》修炼，林渊突破，苏清雪同行，青云宗庇护，血魔教来袭，林渊再突破，苏清雪护法，青云宗支援，血魔教败退。';
  const cont = validateBriefContinuity(old, old);
  assert.equal(cont.coverage, 1);
  assert.equal(cont.lost.length, 0);
});

test('validateBriefContinuity 丢失实体被检出', () => {
  const old = '林渊得到《焚天诀》，林渊突破筑基，林渊遇到苏清雪，苏清雪加入青云宗，青云宗长老指点，血魔教进攻，林渊反击，苏清雪受伤。';
  const newBrief = '林渊继续冒险，林渊遇到新敌，新敌强大，林渊苦战获胜，继续前进。';
  const cont = validateBriefContinuity(old, newBrief);
  assert.ok(cont.coverage < 0.6, `实体大量丢失应低覆盖率，实际 ${cont.coverage}`);
  assert.ok(cont.lost.includes('焚天诀') || cont.lost.includes('苏清雪') || cont.lost.includes('青云宗'), '丢失清单应含关键专名');
});

// ========== 4. buildContinuityBlock ==========

test('buildContinuityBlock 含滞后章节摘要与上一章结尾', () => {
  const id = createNovel('衔接块测试');
  addChapter(id, 1, '开篇内容。' + '剧情推进。'.repeat(200), '第一章：主角觉醒金手指');
  addChapter(id, 2, '第二章内容。', '第二章：主角离村');
  addChapter(id, 3, '第三章正文若干。他握紧了剑，转身走入夜色深处。', '第三章：主角入门');
  const block = buildContinuityBlock(id, 4, 1, { tailChars: 100 });
  assert.ok(block.includes('简报滞后章节摘要'), '应含滞后摘要块头');
  assert.ok(block.includes('第2章') && block.includes('第3章'), '应列出简报截止后的章节摘要');
  assert.ok(block.includes('上一章结尾原文'), '应含上一章结尾块头');
  assert.ok(block.includes('走入夜色深处'), '结尾原文应取自第3章末尾');
});

test('buildContinuityBlock 简报未滞后时只有上一章结尾', () => {
  const id = createNovel('衔接块测试2');
  addChapter(id, 1, '只有一章。结尾句在此。', '摘要');
  const block = buildContinuityBlock(id, 2, 1, { tailChars: 50 });
  assert.ok(!block.includes('简报滞后章节摘要'), '无滞后章节不应有滞后块');
  assert.ok(block.includes('上一章结尾原文'));
});

// ========== 5. buildHistorySummariesAnchored ==========

test('buildHistorySummariesAnchored 预算充足时全部保留', () => {
  const id = createNovel('锚点采样1');
  for (let i = 1; i <= 30; i++) addChapter(id, i, `第${i}章正文`, `第${i}章摘要：主角继续冒险`);
  const rows = buildHistorySummariesAnchored(id, 100000, 31);
  assert.equal(rows.length, 30, '预算充足应全保留');
});

test('buildHistorySummariesAnchored 超预算时锚点续命', () => {
  const id = createNovel('锚点采样2');
  for (let i = 1; i <= 60; i++) {
    addChapter(id, i, `第${i}章正文`, `第${i}章摘要：${'剧情细节'.repeat(20)}${i}`);
  }
  const all = buildHistorySummariesAnchored(id, 0, 61);
  assert.equal(all.length, 60);
  // 极小预算：只装得下约 3 条 → 锚点（1/26/51 章）应尽可能在列
  const tight = buildHistorySummariesAnchored(id, 160, 61);
  assert.ok(tight.length >= 2, `极小预算也应保留锚点，实际 ${tight.length} 条`);
  const keptCh = tight.map((r) => r.chapter_index);
  assert.ok(keptCh.includes(51) || keptCh.includes(26) || keptCh.includes(1), `锚点章应被保留，实际 ${keptCh.join(',')}`);
  // 断层检查：锚点之间的空隙 <= 25（锚点间隔）
  const sorted = [...keptCh].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i] - sorted[i - 1] <= 26, `第${sorted[i - 1]}与${sorted[i]}章之间断层超限`);
  }
});

// ========== 6. getKeyMoments 锚点采样 ==========

test('getKeyMoments 量少时全保留', () => {
  const id = createNovel('关键事实1');
  for (let i = 1; i <= 10; i++) addKeyMomentUnique(id, `事实${i}：${'独'.repeat(i)}特内容`, i);
  const rows = getKeyMoments(id, 80, 11);
  assert.equal(rows.length, 10);
});

test('getKeyMoments 超量时两级采样含早期锚点', () => {
  const id = createNovel('关键事实2');
  for (let i = 1; i <= 200; i++) addKeyMomentUnique(id, `第${i}章确立的事实：独一无二的编号${i}记载`, i);
  const rows = getKeyMoments(id, 40, 201);
  assert.ok(rows.length <= 40, `采样后不超过 limit，实际 ${rows.length}`);
  const chs = rows.map((r) => r.chapter_index);
  assert.ok(Math.min(...chs) <= 60, `应含早期锚点事实，最小章号 ${Math.min(...chs)}`);
  assert.ok(Math.max(...chs) >= 180, `应含最新事实，最大章号 ${Math.max(...chs)}`);
  const sorted = [...chs].sort((a, b) => a - b);
  assert.equal(new Set(sorted).size, sorted.length, '不应重复');
});

// ========== 7. formatFactsBlock 自适应预算与单组上限 ==========

test('formatFactsBlock 单组超 12 条只保留最新并注明', () => {
  const id = createNovel('事实组上限');
  for (let i = 1; i <= 15; i++) {
    saveFact(id, { subject_type: 'character', subject_name: '林渊', fact_key: `境界记录${i}`, fact_value: `第${i}次突破` }, i);
  }
  const block = formatFactsBlock(id, null);
  assert.ok(block.includes('另有 3 条更早记录已省略'), '应注明省略条数');
  assert.ok(block.includes('境界记录15'), '应保留最新条目');
  assert.ok(!block.includes('境界记录1=') || block.includes('境界记录12'), '最早条目被裁，最新在列');
});

test('formatFactsBlock 显式预算生效', () => {
  const id = createNovel('事实预算');
  saveFact(id, { subject_type: 'character', subject_name: '林渊', fact_key: '境界', fact_value: '筑基' }, 1);
  const block = formatFactsBlock(id, null, 2000);
  assert.ok(block.includes('境界=筑基'));
});

// ========== 8. buildHierarchicalContext L5 与总预算 ==========

test('buildHierarchicalContext 预算裁剪后仍返回可用文本', () => {
  const id = createNovel('分层预算');
  for (let i = 1; i <= 12; i++) {
    saveChapterSummary(id, i, `第${i}章摘要：${'情节推进'.repeat(30)}${i}`);
  }
  const big = buildHierarchicalContext(id, 13, 100000);
  assert.ok(big.includes('最近章节摘要'));
  const tight = buildHierarchicalContext(id, 13, 500);
  assert.ok(tight.length <= 900, `裁剪后不应远超预算，实际 ${tight.length}`);
  assert.ok(tight.includes('按上下文预算裁剪'), '裁剪应注明');
});

// ========== 9. formatWorldSettings 类目优先级 ==========

test('formatWorldSettings 预算不足时低优先类目被省略并注明', () => {
  const items = [
    { category: '人物', name: '林渊', content: '主角，性格坚韧，' + '细节'.repeat(50) },
    { category: '其他', name: '杂项一', content: 'x'.repeat(3000) },
    { category: '其他', name: '杂项二', content: 'y'.repeat(3000) }
  ];
  const out = formatWorldSettings(items, 2500);
  assert.ok(out.includes('【人物】'), '人物类应优先保留');
  assert.ok(out.includes('未列出'), '省略应注明');
});

// ========== 10. trimUserPromptToBudget 两级裁剪 ==========

test('trimUserPromptToBudget 简报永不裁剪', () => {
  const brief = '【故事状态简报（已压缩）】\n' + '剧情简报内容。'.repeat(200);
  const iron = '【本章信息】\n写主角突破。';
  const filler = '【参考范文】\n' + '范文内容。'.repeat(500);
  const r = trimUserPromptToBudget(`${iron}\n${brief}\n${filler}`, 1000);
  assert.ok(r.text.includes('【故事状态简报'), '简报必须保留');
  assert.ok(r.dropped.includes('参考范文'), '参考类先被裁');
});

test('trimUserPromptToBudget 两级顺序：参考类先于记忆类', () => {
  const iron = '【本章信息】\n写主角突破。';
  const ref = '【参考范文】\n' + '范文。'.repeat(300);
  const mem = '【前情阶段摘要】\n' + '阶段摘要。'.repeat(300);
  const r1 = trimUserPromptToBudget(`${iron}\n${ref}\n${mem}`, 1200);
  assert.ok(r1.dropped.includes('参考范文'), '第一级裁参考类');
  assert.ok(!r1.dropped.includes('前情阶段摘要'), '第一级不裁记忆类');
  assert.ok(r1.text.includes('【前情阶段摘要】'));
  const r2 = trimUserPromptToBudget(`${iron}\n${ref}\n${mem}`, 300);
  assert.ok(r2.dropped.includes('参考范文') && r2.dropped.includes('前情阶段摘要'), '第二级裁记忆类');
});

test('trimUserPromptToBudget 预算充足返回原文', () => {
  const src = '【本章信息】\n写主角突破。';
  const r = trimUserPromptToBudget(src, 10000);
  assert.equal(r.text, src);
  assert.deepEqual(r.dropped, []);
});

// ========== 11. 压缩提示词防丢失与状态卡 ==========

test('COMPRESS_SYSTEM 要求状态卡与专有名词保全', () => {
  assert.ok(COMPRESS_SYSTEM.includes('当前状态卡'), '首次压缩应要求状态卡');
  assert.ok(COMPRESS_SYSTEM.includes('任何专有名词丢失都会导致剧情断裂'), '应强调专名保全');
  assert.ok(COMPRESS_SYSTEM.includes('800-1500 字'), '篇幅要求应上调');
});

test('COMPRESS_UPDATE_SYSTEM 有防丢失铁律与自查要求', () => {
  assert.ok(COMPRESS_UPDATE_SYSTEM.includes('防丢失铁律'), '增量更新应含防丢失铁律');
  assert.ok(COMPRESS_UPDATE_SYSTEM.includes('自查'), '应要求合并后自查');
  assert.ok(COMPRESS_UPDATE_SYSTEM.includes('当前状态卡'), '增量更新应刷新状态卡');
});

// ========== 12. pruneMemoryTables 归档 ==========

test('pruneMemoryTables 废弃事实超阈值归档', () => {
  const id = createNovel('归档测试');
  // 直接插入 5010 条废弃事实（superseded_by=-1）
  const ins = db.prepare("INSERT INTO novel_facts (novel_id, subject_type, subject_name, fact_key, fact_value, chapter_index, superseded_by) VALUES (?, 'character', '张三', 'k', 'v', 1, -1)");
  for (let i = 0; i < 5010; i++) ins.run(id);
  const n = pruneMemoryTables(id);
  assert.ok(n.facts >= 2000, `应归档至少 2000 条，实际 ${n.facts}`);
  const remain = db.prepare('SELECT COUNT(*) c FROM novel_facts WHERE novel_id = ? AND superseded_by IS NOT NULL').get(id)?.c || 0;
  assert.ok(remain <= 3010, `归档后废弃事实应减少，剩余 ${remain}`);
  const archived = db.prepare('SELECT COUNT(*) c FROM memory_archive WHERE source_table = ?').get('novel_facts')?.c || 0;
  assert.ok(archived >= 2000, '归档表应有记录');
  // 归档 payload 可解析
  const row = db.prepare('SELECT payload FROM memory_archive WHERE source_table = ? LIMIT 1').get('novel_facts');
  const parsed = JSON.parse(row.payload);
  assert.equal(parsed.subject_name, '张三');
});

test('pruneMemoryTables 角色时间线每角色保留最新 40 条', () => {
  const id = createNovel('时间线归档');
  const chId = db.prepare("INSERT INTO characters (novel_id, name, role_type) VALUES (?, '李四', '主角')").run(id);
  const charId = Number(chId.lastInsertRowid);
  const ins = db.prepare('INSERT INTO character_timeline (novel_id, character_id, chapter_index, field, new_value) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 60; i++) ins.run(id, charId, i, '境界', `第${i}阶`);
  const n = pruneMemoryTables(id);
  assert.ok(n.characterTimeline >= 20, `应归档约 20 条，实际 ${n.characterTimeline}`);
  const remain = db.prepare('SELECT COUNT(*) c FROM character_timeline WHERE novel_id = ? AND character_id = ?').get(id, charId)?.c || 0;
  assert.equal(remain, 40, '应保留最新 40 条');
  const maxCh = db.prepare('SELECT MAX(chapter_index) m FROM character_timeline WHERE novel_id = ? AND character_id = ?').get(id, charId)?.m || 0;
  assert.equal(maxCh, 60, '保留的应是最新记录');
});

// ========== 13. summarizeContextParts ==========

test('summarizeContextParts 统计各块体量', () => {
  const r = summarizeContextParts([['简报', 'x'.repeat(100)], ['空块', ''], ['事实', 'y'.repeat(50)]]);
  assert.equal(r.detail.length, 2, '空块不计入');
  assert.equal(r.total, 150);
  assert.ok(r.tokens > 0);
  assert.equal(r.detail[0].name, '简报');
});
