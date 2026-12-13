import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import routes, { resumeBeatsInBackground, listBeatsResume } from './src/routes.js';
import { ensureRoot } from './src/storage.js';
import { clearZombieJobs } from './src/jobs.js';
import { pruneIdeaRuns } from './src/ideaRuns.js';
import { db } from './src/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 全局兜底：任何未捕获异常/拒绝都记录日志但保持进程存活，避免"点哪都没反应/Network Error"
const CRASH_LOG = path.join(__dirname, '..', 'server-crash.log');
// 日志轮转：超过 2MB 只保留尾部 100KB，防止异常循环时无限膨胀
function rotateCrashLog() {
  try {
    const st = fs.statSync(CRASH_LOG);
    if (st.size > 2 * 1024 * 1024) {
      const tail = fs.readFileSync(CRASH_LOG).slice(-100 * 1024);
      fs.writeFileSync(CRASH_LOG, tail);
    }
  } catch { /* 文件不存在等情况忽略 */ }
}
process.on('uncaughtException', (err) => {
  const line = `[${new Date().toISOString()}] uncaughtException: ${(err && err.stack) || err}\n`;
  console.error(line);
  try { rotateCrashLog(); fs.appendFileSync(CRASH_LOG, line); } catch {}
});
process.on('unhandledRejection', (reason) => {
  const line = `[${new Date().toISOString()}] unhandledRejection: ${reason}\n`;
  console.error(line);
  try { rotateCrashLog(); fs.appendFileSync(CRASH_LOG, line); } catch {}
});

const app = express();
const PORT = process.env.PORT || 3001;
// v1.4.114 安全收紧：桌面模式（Electron 会传 HOST=127.0.0.1）只监听回环；
// 服务器/容器部署默认监听全部网卡，可用 HOST 环境变量覆盖
const HOST = process.env.HOST || '0.0.0.0';

// v1.4.114：默认不再允许任意站点跨域读取 API（防止恶意网页跨域窃取
// localhost 上的 LLM API Key 与全书内容）。需要跨域访问时用 CORS_ORIGIN 环境变量
// 配置允许的来源（逗号分隔）；前端由本服务同源托管，桌面应用不受影响
const corsOrigins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
if (process.env.VITE_DEV_SERVER_URL) corsOrigins.push(process.env.VITE_DEV_SERVER_URL);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && corsOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(express.json({ limit: '200mb' }));

// v1.4.160（审查 #15）：Host 头校验防 DNS rebinding——CORS 挡不住无 Origin 的
// 直连 POST（/update/apply 可覆盖代码文件）。攻击者把 evil.com 解析到 127.0.0.1
// 后浏览器加载 http://evil.com:3001/ 即绕过同源判断。本服务只服务本机与局域网，
// Host 限定 localhost/127.0.0.1/内网 IP（无 Host 的 HTTP/1.0 与非浏览器客户端放行）
app.use((req, res, next) => {
  const host = String(req.headers.host || '').toLowerCase();
  if (host) {
    const hostname = host.replace(/:\d+$/, '');
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '0.0.0.0' ||
      /^10\.\d+\.\d+\.\d+$/.test(hostname) || /^192\.168\.\d+\.\d+$/.test(hostname) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(hostname);
    if (!isLocal) {
      return res.status(403).json({ error: '拒绝非本机 Host 访问（DNS rebinding 防护）' });
    }
  }
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, name: 'novel-studio-server' }));
app.use('/api', routes);

// 生产模式静态托管前端构建产物（Electron 桌面应用直接加载本机地址）
const distDir = path.join(__dirname, '..', 'web', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use((req, res) => res.status(404).json({ error: '接口不存在' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: '请求体解析失败' });
  }
  console.error(err);
  res.status(500).json({ error: '服务器内部错误' });
});

ensureRoot().then(() => {
  const cleaned = clearZombieJobs();
  if (cleaned) console.log(`[startup] 清理 ${cleaned} 个残留任务`);
  pruneIdeaRuns();
  // 启动清理：改编任务运行态在重启后必然中断（进程内调度已丢失），
  // 不清理会永久卡在 drafting_plan/adapting，409 守卫从此拒绝该书的新改编任务
  try {
    const r = db.prepare(
      "UPDATE adaptation_jobs SET status = 'failed', error = '服务器重启，任务已中断', updated_at = datetime('now','localtime') WHERE status IN ('drafting_plan','adapting')"
    ).run();
    if (r.changes) console.log(`[startup] 清理 ${r.changes} 个残留改编任务`);
  } catch { /* 清理失败不阻塞启动 */ }
  // 启动清理：总管工具调用记录只增不删，清掉 7 天前的终态行
  try {
    db.prepare(
      "DELETE FROM pending_tool_calls WHERE status != 'pending' AND created_at < datetime('now','localtime','-7 days')"
    ).run();
  } catch { /* 清理失败不阻塞启动 */ }
  // v1.4.160（审查 #7）：细纲断点续跑——后台细纲随进程退出即丢，快照保留在 KV，
  // 启动时检测中断书自动续跑剩余章（逐章 beats 落库，续跑只补空章）
  try {
    const pending = listBeatsResume();
    for (const novelId of pending) {
      resumeBeatsInBackground(novelId).catch((e) =>
        console.warn(`[startup] 小说 ${novelId} 细纲续跑失败:`, e?.message || e));
    }
    if (pending.length) console.log(`[startup] ${pending.length} 本书存在中断的后台细纲，已开始续跑`);
  } catch (e) { console.warn('[startup] 细纲续跑检测失败:', e?.message || e); }
  app.listen(PORT, HOST, () => {
    console.log(`Novel Studio server running at http://localhost:${PORT} (bind ${HOST})`);
  });
});
