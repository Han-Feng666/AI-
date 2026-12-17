// v1.5.27 全功能体检发现的完整性缺陷回归锁定：
// ①TXT 导入事务边界错误——原实现先 INSERT novels 再 BEGIN，novel 行落在事务外，
//   章节写入失败回滚时会残留一本空书（与"整体回滚"注释矛盾）。锁死 BEGIN 必须先于 novels INSERT。
// ②删书级联遗漏——manager_sessions 存 novel_id 却无 FK/级联、也不在原手工删除清单，
//   删书后残留孤儿会话。锁死删除清单必须包含 manager_sessions。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

// 独立数据目录：必须在动态 import 任何 db/routes/lib 模块前设置，避免污染真实库
process.env.NOVEL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'v186-integrity-test-'));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.27`);
}

function block(startMarker, endMarker) {
  const a = routesSrc.indexOf(startMarker);
  assert.ok(a >= 0, `源码须包含起始标记：${startMarker}`);
  const b = routesSrc.indexOf(endMarker, a + startMarker.length);
  assert.ok(b > a, `源码须包含结束标记：${endMarker}`);
  return routesSrc.slice(a, b);
}

test('v186-1 TXT 导入事务 BEGIN 先于 novels INSERT（否则回滚残留空书）', () => {
  const body = block("router.post('/novels/import-txt',", "router.post('/novels/import-txt/preview'");
  const beginIdx = body.indexOf("db.prepare('BEGIN')");
  const insertIdx = body.indexOf('INSERT INTO novels');
  const commitIdx = body.indexOf("db.prepare('COMMIT')");
  const rollbackIdx = body.indexOf("db.prepare('ROLLBACK')");
  assert.ok(beginIdx >= 0 && insertIdx >= 0, '须同时存在 BEGIN 与 novels INSERT');
  assert.ok(commitIdx >= 0 && rollbackIdx >= 0, '须保留 COMMIT 与 ROLLBACK');
  assert.ok(beginIdx < insertIdx, 'BEGIN 必须早于 novels INSERT，否则 novel 行在事务外');
  assert.ok(insertIdx < commitIdx, 'COMMIT 必须在 novels INSERT 之后');
});

test('v186-2 删书手工删除清单包含 manager_sessions（无 FK 级联，需显式清理）', () => {
  const body = block("router.delete('/novels/:id',", '// ---------- 大纲生成');
  assert.ok(/DELETE FROM novels WHERE id = \?/.test(body), '须删除 novels 主行');
  const loopMatch = body.match(/for \(const t of \[([^\]]+)\]\)/);
  assert.ok(loopMatch, '须存在孤儿表清理循环');
  assert.ok(loopMatch[1].includes('manager_sessions'), '清理清单须包含 manager_sessions，避免删书后残留孤儿会话');
});

test('v186-3 删书时 novels 主行最后删除（其余表先行，防不可达孤儿）', () => {
  const body = block("router.delete('/novels/:id',", '// ---------- 大纲生成');
  const novelsDel = body.indexOf('DELETE FROM novels WHERE id = ?');
  const chaptersDel = body.indexOf('DELETE FROM chapters WHERE novel_id = ?');
  assert.ok(chaptersDel >= 0, '须先删从表 chapters');
  assert.ok(novelsDel > chaptersDel, 'novels 主行须在从表之后删除');
});

// ---- v1.5.27：RAG 增量索引 idf 污染修复 ----
// buildTfIdf 必须暴露真实 DF 表；appendChunkToIndex 必须从 DF 递增推导、
// 禁止把 idf 当 DF 反推，且新文档向量口径需与全量重建一致（不得产生非有限值）。
test('v186-4 buildTfIdf 返回真实 df 表（增量路径的推导来源）', async () => {
  const { buildTfIdf } = await import('../src/rag.js');
  const idx = buildTfIdf([{ id: 1, text: '龙腾九天' }, { id: 2, text: '龙腾四海' }]);
  assert.ok(idx.df instanceof Map, 'buildTfIdf 必须返回 df（Map）');
  assert.equal(idx.df.get('龙腾'), 2, 'df 应为文档频率（两篇都含“龙腾”）');
});

test('v186-5 appendChunkToIndex 不得把 idf 当 DF 反推（共享 idf 不得被污染）', () => {
  const src = readFileSync(path.join(ROOT, 'src/rag.js'), 'utf-8');
  const start = src.indexOf('export function appendChunkToIndex');
  const end = src.indexOf('export function invalidateIndex');
  assert.ok(start >= 0 && end > start, '须存在 appendChunkToIndex 函数');
  const body = src.slice(start, end);
  // 旧 bug 特征：从 index.idf 读取“计数”再写回 idf
  assert.ok(!/index\.idf\.get\(t\)\s*\|\|\s*0[\s\S]*?index\.idf\.set\(t,\s*df\s*\+\s*1\)/.test(body),
    '禁止用 idf 表反推文档频率');
  // 必须从 DF 表推导
  assert.ok(body.includes('index.df'), '增量路径必须基于 df 推导');
});

test('v186-6 增量追加后 idf 共享口径一致、向量无非有限值、检索可用', async () => {
  const rag = await import('../src/rag.js');
  const { db } = await import('../src/db.js');
  const nid = Number(db.prepare('INSERT INTO novels (title, genre) VALUES (?, ?)').run('RAG修复验证', '玄幻').lastInsertRowid);
  const mk = (s) => ('龙腾' + s + '九天之上风起云涌少年拔剑斩落星辰抬头望向浩瀚苍穹').repeat(4);
  rag.invalidateIndex(nid);
  rag.storeChunks(nid, 1, mk('甲'));
  rag.storeChunks(nid, 2, mk('乙'));
  const before = rag.getCachedIndex(nid);
  const sharedIdf = new Map(before.idf);
  const N0 = before.N;
  // 追加新章：走增量 append 分支
  rag.storeChunks(nid, 3, mk('丙'));
  const after = rag.getCachedIndex(nid);
  assert.equal(after.N, N0 + 1, 'N 应自增 1');
  // 已存在词的 idf 必须作为快照保持（新旧向量共用同一 idf 表）
  for (const [t, v] of sharedIdf) {
    assert.equal(after.idf.get(t), v, `已存在词 ${t} 的 idf 不应在增量追加时被改写`);
  }
  // 所有 idf 与向量权重必须有限
  for (const v of after.idf.values()) assert.ok(Number.isFinite(v), 'idf 不得出现 NaN/Infinity');
  for (const docVec of after.vectors) {
    for (const w of docVec.vec.values()) assert.ok(Number.isFinite(w), '向量权重不得出现 NaN/Infinity');
  }
  const hits = rag.retrieveRelevantCached(nid, '少年拔剑斩落星辰', 3);
  assert.ok(hits.length > 0, '增量追加后检索仍应命中');
  rag.invalidateIndex(nid);
});
