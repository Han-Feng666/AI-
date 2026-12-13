import { db } from './db.js';
import { getNovel, getCharacters, getRelationships, getChapters } from './lib.js';

export function nextVersionNo(novelId) {
  const r = db.prepare('SELECT COALESCE(MAX(version_no), 0) AS m FROM plan_versions WHERE novel_id = ?').get(novelId);
  return (r?.m || 0) + 1;
}

export function buildSnapshot(novelId) {
  const novel = getNovel(novelId);
  if (!novel) return null;
  const chars = getCharacters(novelId);
  const rels = getRelationships(novelId);
  const chapters = getChapters(novelId).filter((c) => !c.content);
  const nameMap = {};
  for (const c of chars) nameMap[c.id] = c.name;
  return {
    title: novel.title || '',
    genre: novel.genre || '',
    concept: novel.concept || '',
    world_view: novel.world_view || '',
    outline: novel.outline || '',
    characters: chars.map((c) => ({
      name: c.name, role_type: c.role_type, personality: c.personality,
      background: c.background, description: c.description
    })),
    relationships: rels.map((r) => ({
      a: nameMap[r.source_id] || '', b: nameMap[r.target_id] || '',
      relation_type: r.relation_type, description: r.description
    })),
    chapters: chapters.map((c) => ({
      title: c.title, summary: c.summary || '', chapter_index: c.chapter_index
    }))
  };
}

export function saveVersion(novelId, snapshot, kind = 'revise', feedback = '') {
  const vno = nextVersionNo(novelId);
  const info = db.prepare('INSERT INTO plan_versions (novel_id, version_no, snapshot, kind, feedback) VALUES (?, ?, ?, ?, ?)')
    .run(novelId, vno, JSON.stringify(snapshot), kind, feedback);
  // 每本书只保留最近 20 版（每版全量快照 50-200KB，防止 plan_versions 无限膨胀）
  try {
    const old = db.prepare(
      'SELECT id FROM plan_versions WHERE novel_id = ? ORDER BY version_no DESC LIMIT -1 OFFSET 20'
    ).all(novelId);
    if (old.length) {
      const del = db.prepare('DELETE FROM plan_versions WHERE id = ?');
      for (const row of old) del.run(row.id);
    }
  } catch { /* 清理失败不阻塞保存 */ }
  return db.prepare('SELECT * FROM plan_versions WHERE id = ?').get(info.lastInsertRowid);
}

export function listVersions(novelId) {
  return db.prepare('SELECT id, version_no, kind, feedback, accepted, created_at FROM plan_versions WHERE novel_id = ? ORDER BY version_no DESC').all(novelId);
}

export function getVersion(vid) {
  const v = db.prepare('SELECT * FROM plan_versions WHERE id = ?').get(vid);
  if (!v) return null;
  v.snapshot = JSON.parse(v.snapshot || '{}');
  return v;
}

export function getLatestPending(novelId) {
  const v = db.prepare("SELECT * FROM plan_versions WHERE novel_id = ? AND accepted = 0 ORDER BY version_no DESC LIMIT 1").get(novelId);
  if (!v) return null;
  v.snapshot = JSON.parse(v.snapshot || '{}');
  return v;
}

export function appendChangeLog(novelId, prevNo, nextNo, feedback, summary) {
  db.prepare('INSERT INTO plan_change_log (novel_id, prev_version_no, next_version_no, feedback, summary) VALUES (?, ?, ?, ?, ?)')
    .run(novelId, prevNo ?? null, nextNo ?? null, feedback || '', summary || '');
}

export function acceptVersion(vid) {
  db.prepare('UPDATE plan_versions SET accepted = 1 WHERE id = ?').run(vid);
  return getVersion(vid);
}

export function saveDraft(novelId, form) {
  db.prepare('INSERT INTO plan_drafts (novel_id, form, updated_at) VALUES (?, ?, datetime(\'now\',\'localtime\')) ON CONFLICT(novel_id) DO UPDATE SET form = excluded.form, updated_at = datetime(\'now\',\'localtime\')')
    .run(novelId, JSON.stringify(form));
}

export function getDraft(novelId) {
  const r = db.prepare('SELECT * FROM plan_drafts WHERE novel_id = ?').get(novelId);
  if (!r) return null;
  try { r.form = JSON.parse(r.form); } catch { r.form = {}; }
  return r;
}

// v1.4.150 方案生成断点续跑（用户实报：200+ 章方案生成到 80% 中断——
// 20-50 分钟长任务任何一环断掉全部白跑，重点击只能从第一章重头生成）。
// 每批章节规划成功后落盘骨架+已规划章节；重新生成时 resume 从断点批次继续。
// v1.4.152 并发段落盘为稀疏数组（null 洞=未规划），planned 按实际章数统计
export function savePlanProgress(novelId, skeleton, chapters, target) {
  const planned = (Array.isArray(chapters) ? chapters : []).filter(Boolean).length;
  db.prepare(`INSERT INTO plan_progress (novel_id, skeleton, chapters, target, planned, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(novel_id) DO UPDATE SET skeleton = excluded.skeleton, chapters = excluded.chapters,
      target = excluded.target, planned = excluded.planned, updated_at = datetime('now','localtime')`)
    .run(novelId, JSON.stringify(skeleton), JSON.stringify(chapters), target, planned);
}

export function getPlanProgress(novelId) {
  const r = db.prepare('SELECT * FROM plan_progress WHERE novel_id = ?').get(novelId);
  if (!r) return null;
  try {
    return { skeleton: JSON.parse(r.skeleton), chapters: JSON.parse(r.chapters), target: r.target, planned: r.planned, updatedAt: r.updated_at };
  } catch { return null; }
}

export function deletePlanProgress(novelId) {
  db.prepare('DELETE FROM plan_progress WHERE novel_id = ?').run(novelId);
}

// v1.5.16（用户实报"点生成创作方案从零开始，上次 50 章进度没了"）：从头生成在
// 5119 行先删旧进度——旧版前端无确认弹窗直接从头时，旧快照立即被毁；新一轮再
// 中途失败（402/断网）就真全丢。修复：从头生成前把旧快照备份，本轮失败且备份
// 比本轮更完整时自动还原（保住上一次的可续跑进度），本轮成功应用后清备份。
export function backupPlanProgress(novelId) {
  const r = db.prepare('SELECT * FROM plan_progress WHERE novel_id = ?').get(novelId);
  if (!r) return false;
  db.prepare(`INSERT INTO plan_progress_backup (novel_id, skeleton, chapters, target, planned, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(novel_id) DO UPDATE SET skeleton = excluded.skeleton, chapters = excluded.chapters,
    target = excluded.target, planned = excluded.planned, updated_at = datetime('now','localtime')`)
    .run(r.novel_id, r.skeleton, r.chapters, r.target, r.planned);
  return true;
}

export function restorePlanProgressFromBackup(novelId) {
  const b = db.prepare('SELECT * FROM plan_progress_backup WHERE novel_id = ?').get(novelId);
  if (!b) return false;
  const cur = db.prepare('SELECT planned FROM plan_progress WHERE novel_id = ?').get(novelId);
  // 备份比当前进度更完整（或当前已无进度）才还原——本轮已生成更多章时保留本轮
  if (cur && Number(cur.planned || 0) >= Number(b.planned || 0)) return false;
  db.prepare(`INSERT INTO plan_progress (novel_id, skeleton, chapters, target, planned, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(novel_id) DO UPDATE SET skeleton = excluded.skeleton, chapters = excluded.chapters,
    target = excluded.target, planned = excluded.planned, updated_at = datetime('now','localtime')`)
    .run(b.novel_id, b.skeleton, b.chapters, b.target, b.planned);
  return true;
}

export function deletePlanProgressBackup(novelId) {
  db.prepare('DELETE FROM plan_progress_backup WHERE novel_id = ?').run(novelId);
}
