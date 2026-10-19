// v1.4.113 全面体检回归测试
// 覆盖本轮修复：知识图谱/自动学习状态值错误、job 年龄时区错配、
// 压缩失败计数清零、重试回退保旧简报、context-report 重复计数、
// reviseFactsBlock 作用域、safeParseJsonArray 防御
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v113';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let db;
let buildNovelKnowledgeGraph;
let safeParseJsonArray;
let routesSrc;
let autoLearnSrc;

before(async () => {
  ({ db } = await import('../src/db.js'));
  const kg = await import('../src/knowledge_graph.js');
  buildNovelKnowledgeGraph = kg.buildNovelKnowledgeGraph;
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  autoLearnSrc = fs.readFileSync(path.join(__dirname, '../src/auto_learn.js'), 'utf8');
  // 从 routes.js 提取 safeParseJsonArray 做行为测试
  const m = routesSrc.match(/function safeParseJsonArray[\s\S]*?\n\}/);
  assert.ok(m, 'routes.js 应包含 safeParseJsonArray');
  safeParseJsonArray = new Function(`${m[0]}; return safeParseJsonArray;`)();
});

function mkNovel(title) {
  return db.prepare("INSERT INTO novels (title, genre, created_at, updated_at) VALUES (?, '玄幻', datetime('now','localtime'), datetime('now','localtime'))").run(title).lastInsertRowid;
}

function mkChapter(novelId, idx, content, status) {
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, word_count, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'), datetime('now','localtime'))")
    .run(novelId, idx, `第${idx}章`, content, content.length, status || 'done');
}

// ===== 1. 知识图谱：状态值修复（原 'completed' 永远查不到） =====

test('v113: done 状态章节可构建知识图谱', () => {
  const nid = mkNovel('图谱测试书v113');
  mkChapter(nid, 1, '林渊睁开眼，发现自己回到了十年前。他握紧拳头，决定这次一定要保护苏晴。林渊走出房门，天色已经大亮。', 'done');
  mkChapter(nid, 2, '苏晴站在校门口等林渊。林渊快步走上前，苏晴笑着说：“你今天来得很早。”林渊点头，两人一起走进校园。', 'done');
  const graph = buildNovelKnowledgeGraph(nid);
  assert.ok(graph, '应返回图谱');
  assert.equal(graph.chapterRange.from, 1);
  assert.equal(graph.chapterRange.to, 2);
});

test('v113: draft 状态有正文的章节同样可分析（不再依赖状态枚举）', () => {
  const nid = mkNovel('图谱草稿书v113');
  mkChapter(nid, 1, '王铁柱走进铁匠铺，把剑放在案上。老铁匠接过剑端详片刻，说这剑的来历非同寻常。王铁柱追问来历。'.repeat(2), 'draft');
  const graph = buildNovelKnowledgeGraph(nid);
  assert.ok(graph);
});

test('v113: 无正文小说报可读错误', () => {
  const nid = mkNovel('空书v113');
  mkChapter(nid, 1, '', 'planned');
  assert.throws(() => buildNovelKnowledgeGraph(nid), /没有可分析的章节/);
});

// ===== 2. auto_learn：摘要入队查询修复 =====

test('v113: auto_learn 摘要查询不再依赖错误状态值', () => {
  assert.ok(!autoLearnSrc.includes("c.status = 'completed'"), '不应再引用不存在的 completed 状态');
  const nid = mkNovel('自学习v113');
  mkChapter(nid, 1, '这一章有正文内容。'.repeat(20), 'done');
  // 复现修复后的查询（限定本书）：有正文且缺 level=0 摘要的章节应能被找到
  const rows = db.prepare(`
    SELECT c.id, c.novel_id, c.chapter_index
    FROM chapters c
    LEFT JOIN chapter_summaries cs ON cs.novel_id = c.novel_id AND cs.level = 0 AND cs.start_chapter = c.chapter_index
    WHERE cs.id IS NULL AND c.content != '' AND c.novel_id = ?
    LIMIT 5
  `).all(nid);
  assert.ok(rows.length >= 1, '新章节应入队范围');
});

// ===== 3. job 年龄由服务端计算（时区错配修复） =====

test('v113: job 端点用服务端 julianday 计算 age_minutes', () => {
  assert.ok(routesSrc.includes('age_minutes'), 'job 端点应返回 age_minutes');
  assert.ok(/julianday\('now','localtime'\)\s*-\s*julianday\(\?\)/.test(routesSrc), '应使用 SQL julianday 计算年龄');
});

// ===== 4. 压缩失败计数与重试回退 =====

test('v113: 压缩成功后清除失败计数', () => {
  assert.ok(routesSrc.includes('compressFailCounts.delete'), '成功分支应 delete 失败计数');
});

test('v113: 简报更新重试仍低时保留旧简报（break 不覆盖）', () => {
  assert.ok(routesSrc.includes('已保留旧简报'), '应存在保旧简报分支');
});

// ===== 5. context-report 不重复计数事实库 =====

test('v113: context-report 不再单独推送硬事实库（增强记忆块已内含）', () => {
  assert.ok(!routesSrc.includes("parts.push(['硬事实库'"), '报告不应重复计入硬事实库');
});

// ===== 6. reviseFactsBlock 作用域修复 =====

test('v113: 改写路由的 facts 块在 reviseFactsBlock 内自带定义', () => {
  const m = routesSrc.match(/const reviseFactsBlock = \(\(\) => \{ try \{ return String\(formatFactsBlock/);
  assert.ok(m, 'reviseFactsBlock 应为自持 IIFE（不再引用润色路由作用域变量）');
});

// ===== 7. safeParseJsonArray 防御行为 =====

test('v113: safeParseJsonArray 各种坏输入', () => {
  assert.deepEqual(safeParseJsonArray('["a","b"]'), ['a', 'b']);
  assert.deepEqual(safeParseJsonArray('not json'), []);
  assert.deepEqual(safeParseJsonArray(''), []);
  assert.deepEqual(safeParseJsonArray(null), []);
  assert.deepEqual(safeParseJsonArray('{"a":1}'), []);
  assert.deepEqual(safeParseJsonArray('"just a string"'), []);
  assert.deepEqual(safeParseJsonArray('[1,2'), []); // 截断 JSON
});

// ===== 8. 归档表 novel_id 迁移 =====

test('v113: memory_archive 含 novel_id 列且可按书统计', () => {
  const cols = db.prepare("PRAGMA table_info(memory_archive)").all().map((c) => c.name);
  assert.ok(cols.includes('novel_id'), 'memory_archive 应有 novel_id 列');
  const nid = mkNovel('归档书v113');
  db.prepare("INSERT INTO memory_archive (novel_id, source_table, source_id, payload) VALUES (?, 'novel_facts', 1, '{}')").run(nid);
  const n = db.prepare('SELECT COUNT(*) c FROM memory_archive WHERE novel_id = ?').get(nid).c;
  assert.equal(n, 1);
});
