import { db } from './db.js';

// 内存 pub/sub：Job 状态变化时推给订阅者（/jobs/stream SSE 与多书并行通知用）
const subscribers = new Set();
function emit(ev) {
  for (const cb of subscribers) {
    try { cb(ev); } catch { /* ignore */ }
  }
}

// 内存任务中断控制器：jobId -> AbortController。
// 长任务（方案/章节生成）与 SSE 连接解耦后，连接断开任务继续后台跑完；
// 用户「停止生成」通过 abort 路由触发这里的 ctrl.abort()，生成循环内
// 所有 ctrl.signal.aborted 检查点无需任何改动即可感知中止。
const jobCtrls = new Map();
export function registerJobCtrl(jobId, ctrl) {
  jobCtrls.set(jobId, ctrl);
}
export function unregisterJobCtrl(jobId) {
  jobCtrls.delete(jobId);
}

// 批量中止匹配前缀/整键的任务控制器。改编任务用字符串键注册
// （adapt_${jobId} / adapt_next_${jobId}_${chapterIdx}），无法走数字 id 的 abortJob。
export function abortCtrlsByPrefix(prefix) {
  let n = 0;
  for (const [k, ctrl] of jobCtrls.entries()) {
    if (k === prefix || k.startsWith(`${prefix}_`)) {
      try { ctrl.abort(); } catch { /* ignore */ }
      jobCtrls.delete(k);
      n++;
    }
  }
  return n;
}

export function subscribeJobEvents(cb) {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}

export function createJob(novelId, stage, params = '') {
  const info = db.prepare(
    `INSERT INTO generation_jobs (novel_id, stage, status, params) VALUES (?, ?, 'running', ?)`
  ).run(novelId, stage, typeof params === 'string' ? params : JSON.stringify(params));
  const job = getJob(info.lastInsertRowid);
  emit({ kind: 'created', job });
  return job;
}

export function updateJob(id, patch = {}) {
  const fields = [];
  const vals = [];
  for (const [k, v] of Object.entries(patch)) {
    if (['status', 'progress', 'word_count', 'stream_cursor', 'error', 'result_ref'].includes(k)) {
      fields.push(`${k} = ?`);
      vals.push(v);
    }
  }
  if (!fields.length) return getJob(id);
  fields.push(`updated_at = datetime('now','localtime')`);
  vals.push(id);
  db.prepare(`UPDATE generation_jobs SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
  const job = getJob(id);
  emit({ kind: 'updated', job });
  // 终态自动注销中断控制器：ctrl 经 SSE 闭包持有 res/socket 引用，不注销会永久滞留 Map（内存泄漏）
  if (['done', 'failed', 'aborted'].includes(patch.status)) {
    jobCtrls.delete(id);
  }
  return job;
}

// 长任务心跳：生成循环内周期调用刷新 updated_at。tryCreateJob 的过期判断基于
// updated_at——有心跳的合法长任务不会被新请求误判为卡死，真正卡死（无心跳）的才会
export function heartbeatJob(id) {
  try {
    db.prepare(`UPDATE generation_jobs SET updated_at = datetime('now','localtime') WHERE id = ?`).run(id);
  } catch { /* 心跳失败不阻塞生成 */ }
}

export function getJob(id) {
  return db.prepare('SELECT * FROM generation_jobs WHERE id = ?').get(id);
}

export function listJobsByNovel(novelId, limit = 20) {
  return db.prepare('SELECT * FROM generation_jobs WHERE novel_id = ? ORDER BY id DESC LIMIT ?').all(novelId, limit);
}

export function getActiveJobByNovel(novelId) {
  return db.prepare("SELECT * FROM generation_jobs WHERE novel_id = ? AND status = 'running' ORDER BY id DESC LIMIT 1").get(novelId);
}

export function listActiveJobs() {
  return db.prepare("SELECT * FROM generation_jobs WHERE status = 'running' ORDER BY id DESC").all();
}

// 服务器启动时调用：把残留的 running job 全部标记为 aborted。
// 服务器重启后进程内调度已丢失，任何 running 都是僵尸记录，会误导前端恢复 busy 状态。
// 顺带：清空残留 ctrl 映射、清理 7 天前的终态记录（防止任务表无限增长）
export function clearZombieJobs() {
  const rows = db.prepare("SELECT id FROM generation_jobs WHERE status = 'running'").all();
  for (const r of rows) {
    jobCtrls.delete(r.id);
    db.prepare("UPDATE generation_jobs SET status = 'aborted', error = '服务器重启，任务已中断', updated_at = datetime('now','localtime') WHERE id = ?").run(r.id);
    emit({ kind: 'updated', job: getJob(r.id) });
  }
  try {
    db.prepare("DELETE FROM generation_jobs WHERE status != 'running' AND updated_at < datetime('now','localtime','-7 days')").run();
  } catch { /* 清理失败不阻塞启动 */ }
  return rows.length;
}

// 将指定 job 标记为 aborted（用户点击停止/清理僵尸任务）。
// 若任务已注册中断控制器，先 abort 让生成循环立即退出（含进行中的 LLM 请求）。
export function abortJob(id) {
  const ctrl = jobCtrls.get(id);
  if (ctrl) {
    try { ctrl.abort(); } catch { /* ignore */ }
    jobCtrls.delete(id);
  }
  const job = getJob(id);
  if (!job) return null;
  if (job.status !== 'running') return job;
  db.prepare("UPDATE generation_jobs SET status = 'aborted', error = '用户手动停止', updated_at = datetime('now','localtime') WHERE id = ?").run(id);
  emit({ kind: 'updated', job: getJob(id) });
  return getJob(id);
}

// 切入：若该 novel 该 stage 已有 running job，拒绝新建，返回 null 由调用方决定（409）
// 超过 30 分钟没有心跳（updated_at 停止刷新）的 running job 视为卡死：
// 先 abort 旧任务的中断控制器（防止它后台跑完后把本行改回 done、与新任务并发双写），
// 再标记 failed 并允许新建。合法长任务靠 heartbeatJob 周期刷新 updated_at 自证存活。
const STALE_JOB_MINUTES = 30;
export function tryCreateJob(novelId, stage, params = '') {
  const existing = db.prepare(
    `SELECT id, created_at, updated_at FROM generation_jobs WHERE novel_id = ? AND stage = ? AND status = 'running' ORDER BY id DESC LIMIT 1`
  ).get(novelId, stage);
  if (existing) {
    // SQLite datetime('now','localtime') 返回本地时间字符串，直接解析为本地时间（不加 Z）
    const ts = String(existing.updated_at || existing.created_at || '').replace(' ', 'T');
    const lastActive = new Date(ts).getTime();
    const elapsed = Number.isFinite(lastActive) ? (Date.now() - lastActive) / 60000 : STALE_JOB_MINUTES + 1;
    if (elapsed > STALE_JOB_MINUTES) {
      const oldCtrl = jobCtrls.get(existing.id);
      if (oldCtrl) {
        try { oldCtrl.abort(); } catch { /* ignore */ }
        jobCtrls.delete(existing.id);
      }
      db.prepare("UPDATE generation_jobs SET status = 'failed', error = '任务超时（超过 30 分钟无进展，自动清理）', updated_at = datetime('now','localtime') WHERE id = ?").run(existing.id);
      emit({ kind: 'updated', job: getJob(existing.id) });
      return { conflict: false, job: createJob(novelId, stage, params) };
    }
    return { conflict: true, jobId: existing.id };
  }
  return { conflict: false, job: createJob(novelId, stage, params) };
}
