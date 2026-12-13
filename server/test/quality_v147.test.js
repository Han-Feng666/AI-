import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 必须在 import db 相关模块前设置独立数据目录（同 import_queue.test.js）
process.env.NOVEL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'iq-watchdog-test-'));

const { enqueue, getJob, listJobs, setImportRunner } = await import('../src/import_queue.js');
const { db } = await import('../src/db.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iqSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'import_queue.js'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeoutMs = 8000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await sleep(50);
  }
  throw new Error(`等待超时: ${label}`);
}

/** 与 datetime('now','localtime') 同格式的本地时间字符串（N 分钟前） */
function localTimeAgo(minutes) {
  const d = new Date(Date.now() - minutes * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function insertJob(fields) {
  db.prepare(
    `INSERT INTO import_jobs (${Object.keys(fields).join(',')}) VALUES (${Object.keys(fields).map(() => '?').join(',')})`
  ).run(...Object.values(fields));
}

// 用户实报："参考库导入小说有时候会莫名其妙的中断停止"——
// 队列循环异常退出/挂起后，任务冻结在 fetching/analyzing：无错误、无进展、永不恢复。
// v1.4.147 listJobs 看门狗（队列死亡立即恢复 + 心跳超时恢复）+ runLoop 加固，逐项回归。

test('v1.4.147 队列死亡看门狗：循环不在运行时孤儿任务立即恢复', () => {
  // 两根桩：updated_at 全新鲜——心跳看门狗不会碰它们，
  // 但队列循环不在运行（running=false）而任务卡在 fetching/analyzing，必为循环异常死亡，立即判死
  insertJob({
    book_id: 'wd-d1', target: 'style', source_type: 'booksource',
    book_url: 'http://x/3', source_site: 'http://x', title: '孤儿书C',
    status: 'fetching', progress: 10, message: '抓取章节 3/200',
    updated_at: localTimeAgo(0)
  });
  insertJob({
    book_id: 'wd-d2', target: 'knowledge', source_type: 'booksource',
    book_url: 'http://x/4', source_site: 'http://x', title: '孤儿书D',
    status: 'analyzing', progress: 70, message: '分析入库…', content: '全书内容',
    updated_at: localTimeAgo(0)
  });
  const jobs = listJobs();
  const f = jobs.find((x) => x.book_id === 'wd-d1');
  const a = jobs.find((x) => x.book_id === 'wd-d2');
  assert.equal(f.status, 'failed', 'fetching 孤儿任务应立即恢复');
  assert.ok(f.error.includes('队列异常退出'), `应说明队列异常退出，实际: ${f.error}`);
  assert.equal(a.status, 'failed', 'analyzing 孤儿任务应立即恢复');
  assert.ok(a.error.includes('队列异常退出') && a.error.includes('内容已保留'), `analyzing 应说明内容已保留，实际: ${a.error}`);
});

test('v1.4.147 心跳看门狗 + 防误伤：队列存活时卡死任务按心跳判死，正常任务不受影响', async () => {
  setImportRunner(async () => ({ styleId: 42 }));
  const chapters = Array.from({ length: 3 }, (_, i) => ({
    itemId: `item_${i + 1}`, title: `第${i + 1}章`, needPay: 0, isChapterLock: false
  }));
  const pageState = { page: { bookName: '慢书', author: '作者', description: '', wordNumber: 3000, chapterListWithVolume: [chapters] } };
  globalThis.fetch = async (url) => {
    await sleep(150); // 慢站点：任务在 fetching 阶段停留足够久
    const u = String(url);
    if (u.includes('/page/')) return { status: 200, ok: true, text: async () => `__INITIAL_STATE__=${JSON.stringify(pageState)}` };
    const idx = chapters.findIndex((c) => u.includes(c.itemId));
    const state = { reader: { chapterData: { title: chapters[idx].title, content: '<p>正文内容，用来凑字数。'.repeat(40) } } };
    return { status: 200, ok: true, text: async () => `__INITIAL_STATE__=${JSON.stringify(state)}` };
  };
  try {
    // 队列占位：一个正常慢任务（心跳新鲜，看门狗不得动它）
    const { job } = enqueue({ bookId: 'wd-ok1', target: 'style' });
    await waitFor(() => getJob(job.id).status === 'fetching', 5000, '进入 fetching');

    // 队列存活（running=true）时插入两根心跳枯竭的卡死桩：
    // fetching 超 30 分钟阈值、analyzing 超 120 分钟阈值
    insertJob({
      book_id: 'wd-f1', target: 'style', source_type: 'booksource',
      book_url: 'http://x/1', source_site: 'http://x', title: '卡死书A',
      status: 'fetching', progress: 30, message: '抓取章节 120/500',
      updated_at: localTimeAgo(40)
    });
    insertJob({
      book_id: 'wd-a1', target: 'knowledge', source_type: 'booksource',
      book_url: 'http://x/2', source_site: 'http://x', title: '卡死书B',
      status: 'analyzing', progress: 70, message: '分析入库…', content: '全书内容',
      updated_at: localTimeAgo(180)
    });

    const jobs = listJobs();
    const staleF = jobs.find((x) => x.book_id === 'wd-f1');
    const staleA = jobs.find((x) => x.book_id === 'wd-a1');
    const live = jobs.find((x) => x.id === job.id);
    assert.equal(staleF.status, 'failed', '心跳枯竭的 fetching 任务应判失败');
    assert.ok(staleF.error.includes('自动中断'), `fetching 应说明自动中断，实际: ${staleF.error}`);
    assert.equal(staleA.status, 'failed', '心跳枯竭的 analyzing 任务应判失败');
    assert.ok(staleA.error.includes('自动中断') && staleA.error.includes('内容已保留'), `analyzing 应说明内容已保留，实际: ${staleA.error}`);
    assert.notEqual(live.status, 'failed', '心跳新鲜的正常任务不得被误杀');

    // 继续轮询若干轮：正常任务全程不得被看门狗收割，直至完成
    for (let i = 0; i < 3; i++) {
      const j = listJobs().find((x) => x.id === job.id);
      assert.notEqual(j.status, 'failed', '正常任务不得被判失败');
      await sleep(100);
    }
    await waitFor(() => getJob(job.id).status === 'done', 8000, 'job done');
    assert.equal(getJob(job.id).result_ref, 'style:42');
  } finally {
    delete globalThis.fetch;
  }
});

test('v1.4.147 结构断言：runLoop 加固与看门狗必须存在于源码', () => {
  assert.ok(iqSrc.includes('(e && e.message) || String(e)'), 'runLoop catch 必须兜底非 Error 抛出');
  assert.ok(iqSrc.includes('写入失败状态出错（队列继续）'), 'touch 写库失败不得杀死循环');
  assert.ok(iqSrc.includes('function reapStalledJobs()'), '看门狗函数必须存在');
  assert.ok(iqSrc.includes('reapStalledJobs();'), 'listJobs 必须调用看门狗');
  assert.ok(iqSrc.includes("status IN ('fetching','analyzing')"), '队列死亡看门狗必须覆盖两种活动状态');
  assert.ok(iqSrc.includes('FETCH_STALL_MINUTES') && iqSrc.includes('ANALYZE_STALL_MINUTES'), '心跳阈值常量必须存在');
});
