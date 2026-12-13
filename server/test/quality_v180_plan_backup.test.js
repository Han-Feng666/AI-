// v1.5.16（用户实报"点生成创作方案直接从零开始，上次的 50 章进度没了"）：
// 根因——从头生成在路由 5119 行先删旧 plan_progress；旧版前端「重新生成」无确认
// 弹窗直接 resume=false，旧进度被立即销毁；新一轮再中途 402 就真全丢。
// 修复三件套：①从头前 backupPlanProgress；②失败 catch 里 restorePlanProgressFromBackup
// （备份比本轮更完整才还原，内建判断）；③applyPlan 成功后清备份。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const pv = await import(path.join(ROOT, 'src/planVersions.js'));
const dbmod = await import(path.join(ROOT, 'src/db.js'));
const db = dbmod.db;
const NID = 990516;

const clean = () => {
  pv.deletePlanProgress(NID);
  pv.deletePlanProgressBackup(NID);
  try { db.prepare('DELETE FROM novels WHERE id = ?').run(NID); } catch { /* ignore */ }
};

test('v180-1 备份-作废-还原往返：丢钱事故的核心防线', () => {
  clean();
  db.prepare('INSERT INTO novels (id, title, genre, target_chapters) VALUES (?, ?, ?, ?)').run(NID, 'v180 测试书', '玄幻', 60);
  // 上次进度：50 章
  pv.savePlanProgress(NID, { title: '旧骨架' }, Array.from({ length: 50 }, (_, i) => ({ title: `第${i + 1}章` })), 60);
  // 从头生成：备份后作废
  assert.ok(pv.backupPlanProgress(NID), '应备份成功');
  pv.deletePlanProgress(NID);
  // 本轮零进度失败：还原旧进度
  assert.ok(pv.restorePlanProgressFromBackup(NID), '零进度时应还原备份');
  const rp = pv.getPlanProgress(NID);
  assert.equal(rp.planned, 50, '还原后应有 50 章');
  assert.equal(rp.target, 60);
  clean();
});

test('v180-2 本轮更完整时不还原（内建判断）', () => {
  clean();
  db.prepare('INSERT INTO novels (id, title, genre, target_chapters) VALUES (?, ?, ?, ?)').run(NID, 'v180 测试书2', '玄幻', 60);
  pv.savePlanProgress(NID, { title: '旧' }, Array.from({ length: 50 }, (_, i) => ({ title: `章${i}` })), 60);
  pv.backupPlanProgress(NID);
  pv.deletePlanProgress(NID);
  // 本轮已生成 55 章（比备份 50 更完整）：不还原
  pv.savePlanProgress(NID, { title: '新' }, Array.from({ length: 55 }, (_, i) => ({ title: `新章${i}` })), 60);
  assert.ok(!pv.restorePlanProgressFromBackup(NID), '本轮更完整时不应还原');
  assert.equal(pv.getPlanProgress(NID).planned, 55, '保留本轮 55 章');
  clean();
});

test('v180-3 路由三处挂接（源码断言）', () => {
  assert.ok(routesSrc.includes('backupPlanProgress(novel.id)'), '从头前应备份');
  assert.ok(routesSrc.includes('restorePlanProgressFromBackup(novel.id)'), '失败 catch 应尝试还原');
  assert.ok(routesSrc.includes('deletePlanProgressBackup(novel.id)'), '成功后应清备份');
  // 从头生成分支：备份在删除前
  const m = routesSrc.match(/if \(!resumedChapters\) \{ try \{ backupPlanProgress\(novel\.id\); \} catch[\s\S]{0,80}?deletePlanProgress\(novel\.id\)/);
  assert.ok(m, '备份应先于删除');
});

test('v180-4 备份表已建（db.js 源码断言）', () => {
  const dbSrc = readFileSync(path.join(ROOT, 'src/db.js'), 'utf-8');
  assert.ok(dbSrc.includes('CREATE TABLE IF NOT EXISTS plan_progress_backup'), '应有备份表');
});
