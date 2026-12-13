const { app, BrowserWindow, shell, dialog } = require('electron');
const { fork } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');

// 兼容性检查：内置数据库依赖 Electron 运行时中的 node:sqlite
try {
  require('node:sqlite');
} catch (e) {
  dialog.showErrorBox(
    '无法启动',
    '当前 Electron 运行时不支持内置 SQLite（node:sqlite），请升级到 Electron 37 及以上版本。'
  );
  app.quit();
  process.exit(1);
}

const isDev = !!process.env.VITE_DEV_SERVER_URL;

let PORT = Number(process.env.PORT) || 3001;
let serverProc = null;
let mainWindow = null;

// v1.5.10：渲染日志缓冲（批量异步写，防每条 console 同步 IO 卡顿主进程）——
// 模块级声明供 createWindow 写入与 will-quit 退出刷盘共用
let renderLog = '';
let renderLogBytes = 0;
let renderLogBuf = [];
let renderLogTimer = null;

// 找一个空闲端口，避免与用户其他程序冲突
function isPortFree(p) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(p, '127.0.0.1');
  });
}

async function pickPort() {
  for (let p = PORT; p < PORT + 10; p++) {
    if (await isPortFree(p)) return p;
  }
  return PORT;
}

// 作品存放目录默认放到「文档/AI小说工坊/作品」，用户仍可在设置里自定义到任意盘
function defaultNovelsRoot() {
  try {
    return path.join(app.getPath('documents'), 'AI小说工坊', '作品');
  } catch {
    return '';
  }
}

// 后端入口：开发态为仓库内 server/index.js；打包态为 extraResources 中的 resources/server/index.js
function serverEntry() {
  if (isDev) return path.join(__dirname, '..', '..', 'server', 'index.js');
  return path.join(process.resourcesPath, 'server', 'index.js');
}

function startBackend() {
  return new Promise((resolve, reject) => {
    // 后端日志写入 userData/server.log，便于排查启动失败
    const logFile = path.join(app.getPath('userData'), 'server.log');
    // 启动时轮转：超过 4MB 只保留末尾 512KB，防止长期使用无限增长
    try {
      const st = fs.statSync(logFile);
      if (st.size > 4 * 1024 * 1024) {
        const buf = Buffer.alloc(512 * 1024);
        const rfd = fs.openSync(logFile, 'r');
        fs.readSync(rfd, buf, 0, buf.length, st.size - buf.length);
        fs.closeSync(rfd);
        fs.writeFileSync(logFile, `--- [轮转 ${new Date().toISOString()}] 旧日志已截断，保留末尾 512KB ---\n` + buf.toString('utf8'));
      }
    } catch { /* 文件不存在等情况直接跳过 */ }
    let logFd = null;
    try {
      logFd = fs.openSync(logFile, 'a');
    } catch (e) {
      logFd = null;
    }
    // v1.4.160（审查 #13）：会话内日志轮转——原逻辑只在 startBackend 开头轮转一次，
    // 运行中崩溃自动重启（spawn 复用旧 logFd）后不再轮转，挂机数天日志无限增长。
    // 每次 spawn 前检查 fd 对应文件大小，超 4MB 重开（截断保留末尾 512KB）
    const rotateLogIfNeeded = () => {
      try {
        if (!logFd) return;
        const st = fs.fstatSync(logFd);
        if (st.size <= 4 * 1024 * 1024) return;
        try { fs.closeSync(logFd); } catch {}
        const buf = Buffer.alloc(512 * 1024);
        const rfd = fs.openSync(logFile, 'r');
        fs.readSync(rfd, buf, 0, buf.length, st.size - buf.length);
        fs.closeSync(rfd);
        fs.writeFileSync(logFile, `--- [轮转 ${new Date().toISOString()}] 旧日志已截断，保留末尾 512KB ---\n` + buf.toString('utf8'));
        logFd = fs.openSync(logFile, 'a');
      } catch { /* 轮转失败继续用旧 fd */ }
    };
    let settled = false;
    let restarts = 0;
    const fail = (msg) => {
      if (settled) return;
      settled = true;
      reject(new Error(`${msg}\n\n后端日志文件：${logFile}`));
    };

    const spawn = () => {
      rotateLogIfNeeded();
      serverProc = fork(serverEntry(), [], {
        env: {
          ...process.env,
          PORT: String(PORT),
          HOST: '127.0.0.1', // 桌面模式只监听本机回环，避免局域网内其他设备直接访问内置服务与用户 API Key
          NOVEL_DATA_DIR: app.getPath('userData'),
          NOVELS_ROOT_DEFAULT: defaultNovelsRoot()
        },
        // 自定义 stdio 时 Node 强制要求 fork 必须含 'ipc' 通道
        stdio: logFd ? ['ignore', logFd, logFd, 'ipc'] : 'inherit'
      });
      serverProc.on('error', (err) => {
        fail(`内置服务进程启动失败：${err.message}\n\n可能是安全软件拦截了内置服务，请把本应用加入白名单后重试。`);
      });
      serverProc.on('exit', (code) => {
        const wasSettled = settled;
        const proc = serverProc;
        serverProc = null;
        // 增量更新后主动重启：server 以约定码 43 退出 → 重启整个 Electron 应用
        // （server 与前端 dist 文件已被覆盖，需要重新 fork server 并重新加载页面）
        if (code === 43) {
          try { fs.appendFileSync(logFile, '[main] update restart requested (exit 43), relaunching app\n'); } catch {}
          app.relaunch();
          app.exit(0);
          return;
        }
        if (!wasSettled) {
          fail(`内置服务进程异常退出（code=${code ?? '未知'}）。\n\n请打开上面的日志文件，把内容发给我排查。`);
          return;
        }
        // 后端运行中崩溃：自动重启，最多尝试 3 次，避免反复崩溃刷屏
        if (proc && restarts < 3) {
          restarts += 1;
          console.log(`[main] 后端进程退出（code=${code}），${restarts}/3 次自动重启…`);
          try {
            fs.appendFileSync(logFile, `[main] backend exited code=${code}, auto restart ${restarts}/3\n`);
          } catch {}
          setTimeout(() => {
            spawn();
            // v1.4.160（审查 #13）：重启后健康确认——就绪即清零重启预算
            // （原实现预算只增不减，数小时前累计的 3 次耗尽后后端永久死亡）
            const confirm = () => {
              const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 500 }, (res) => {
                res.resume();
                if (restarts > 0) {
                  restarts = 0;
                  try { fs.appendFileSync(logFile, '[main] backend healthy, restart budget reset\n'); } catch {}
                }
              });
              req.on('error', () => { setTimeout(confirm, 1000); });
              req.on('timeout', () => { req.destroy(); });
            };
            setTimeout(confirm, 1000);
          }, 500);
          // 通知渲染进程：接口暂不可用，马上自动恢复
          try {
            mainWindow && mainWindow.webContents.send('backend-restarting', { attempt: restarts });
          } catch {}
        } else {
          console.log(`[main] 后端进程退出（code=${code}），自动重启次数已用尽`);
          try {
            fs.appendFileSync(logFile, `[main] backend exited code=${code}, restart budget exhausted\n`);
          } catch {}
          try {
            mainWindow && mainWindow.webContents.send('backend-crashed', { code });
          } catch {}
        }
      });
      return serverProc;
    };

    spawn();

    // 轮询健康检查，后端就绪后继续
    const deadline = Date.now() + 20000;
    const poll = () => {
      const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 500 }, (res) => {
        res.resume();
        if (!settled) { settled = true; resolve(); }
      });
      req.on('error', () => {
        if (Date.now() > deadline) {
          fail('内置服务启动超时（20 秒未响应）。\n\n请检查 3001-3010 端口是否被占用，或安全软件是否拦截。');
          return;
        }
        setTimeout(poll, 300);
      });
      req.on('timeout', () => { req.destroy(); });
    };
    poll();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: 'AI 小说工坊',
    backgroundColor: '#f4f5fb',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.setMenuBarVisibility(false);

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadURL(`http://127.0.0.1:${PORT}`);
  }

  // 渲染诊断：页面加载失败时给出明确提示（避免静默白屏）
  // v1.5.10（用户实报"软件卡顿"）：render.log 此前对渲染进程每条 console 都
  // fs.appendFileSync 同步写盘——同步 IO 阻塞 Electron 主进程事件循环，渲染层
  // 任何库警告/流式日志都会让整个窗口（含页面加载/菜单/事件响应）周期性卡顿。
  // 改为内存缓冲 + 定时异步批量写（appendFile 回调式），轮转阈值逻辑保留
  renderLog = path.join(app.getPath('userData'), 'render.log');
  renderLogBytes = 0;
  renderLogBuf = [];
  renderLogTimer = null;
  const flushRenderLog = () => {
    renderLogTimer = null;
    if (!renderLogBuf.length) return;
    const lines = renderLogBuf.join('');
    renderLogBuf = [];
    fs.appendFile(renderLog, lines, () => { /* 异步写失败静默：诊断日志不阻塞应用 */ });
  };
  try {
    const st = fs.statSync(renderLog);
    renderLogBytes = st.size;
    if (st.size > 2 * 1024 * 1024) {
      const tail = fs.readFileSync(renderLog).slice(-200 * 1024).toString('utf8');
      fs.writeFileSync(renderLog, `--- [轮转 ${new Date().toISOString()}] ---\n` + tail);
      renderLogBytes = 200 * 1024;
    }
  } catch { /* 文件不存在等情况直接跳过 */ }
  mainWindow.webContents.on('console-message', (event) => {
    try {
      const line = `[${event.level}] ${event.message} (${event.sourceId}:${event.lineNumber})\n`;
      renderLogBytes += Buffer.byteLength(line);
      renderLogBuf.push(line);
      // 200ms 批量异步落盘：不逐条同步写，也不无限积压
      if (!renderLogTimer) renderLogTimer = setTimeout(flushRenderLog, 200);
      // 内存计数超阈值即截断，避免每次写日志都 stat 文件
      if (renderLogBytes > 2 * 1024 * 1024) {
        const tail = fs.readFileSync(renderLog).slice(-200 * 1024).toString('utf8');
        fs.writeFileSync(renderLog, `--- [轮转 ${new Date().toISOString()}] ---\n` + tail);
        renderLogBytes = 200 * 1024;
      }
    } catch {}
  });
  mainWindow.webContents.on('render-process-gone', (e, details) => {
    dialog.showErrorBox('页面进程异常', `渲染进程已退出（原因：${details.reason}）。\n\n请把日志文件发我排查：\n${renderLog}`);
  });
  // v1.5.10：did-finish-load 3 秒后 capturePage 全屏截图写 PNG 的诊断遗留已移除——
  // 每次页面加载都同步编码整屏 PNG 并写盘，是启动/切换卡顿源之一
  mainWindow.webContents.on('did-fail-load', (e, code, desc, validatedURL) => {
    if (code === -3) return; // ERR_ABORTED：导航被新请求替代，属正常
    const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>加载失败</title></head>
<body style="font-family:system-ui;background:#f4f5fb;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<div style="text-align:center;max-width:560px;padding:24px">
<h2 style="color:#303133;margin:0 0 8px">页面加载失败</h2>
<p style="color:#909399;line-height:1.7">${String(desc || '未知错误')}</p>
<p style="color:#c0c4cc;font-size:13px;word-break:break-all">${String(validatedURL || '')}</p>
<a href="${String(validatedURL || '')}" style="display:inline-block;margin-top:16px;padding:10px 24px;border-radius:6px;background:#409eff;color:#fff;text-decoration:none">重试</a>
</div></body></html>`;
    mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
  });

  // 外部链接用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  PORT = await pickPort();
  try {
    await startBackend();
  } catch (err) {
    dialog.showErrorBox('启动失败', String(err.message || err));
    app.exit(1);
    return;
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
  // v1.5.10：退出前把渲染日志缓冲同步刷盘（批量写改异步后防丢最后一批）
  try { if (renderLogBuf && renderLogBuf.length) fs.appendFileSync(renderLog, renderLogBuf.join('')); } catch {}
});
