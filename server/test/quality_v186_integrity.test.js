// v1.5.23 全功能体检发现的完整性缺陷回归锁定：
// ①TXT 导入事务边界错误——原实现先 INSERT novels 再 BEGIN，novel 行落在事务外，
//   章节写入失败回滚时会残留一本空书（与"整体回滚"注释矛盾）。锁死 BEGIN 必须先于 novels INSERT。
// ②删书级联遗漏——manager_sessions 存 novel_id 却无 FK/级联、也不在原手工删除清单，
//   删书后残留孤儿会话。锁死删除清单必须包含 manager_sessions。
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
  assert.equal(pkg.version, '1.5.23', `${p} 版本须为 1.5.23`);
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
