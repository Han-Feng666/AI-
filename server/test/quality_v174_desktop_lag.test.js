import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v1.5.10（用户实报"软件卡顿"）：Electron 主进程两处同步 IO 卡顿源——
// ①渲染进程每条 console 都 fs.appendFileSync 同步写盘（阻塞主进程事件循环，
// 任何库警告/流式日志都让窗口周期性卡顿）→ 改内存缓冲+200ms 批量异步写；
// ②每次页面加载 3 秒后 capturePage 全屏截图 + writeFileSync 写 PNG（诊断
// 遗留）→ 移除。

const mainSrc = readFileSync(new URL('../../desktop/electron/main.cjs', import.meta.url), 'utf8');

test('v174: console-message 不再逐条同步写盘（批量异步缓冲）', () => {
  const idx = mainSrc.indexOf("on('console-message'");
  assert.ok(idx > 0, 'console-message 监听存在');
  const seg = mainSrc.slice(idx, idx + 900);
  assert.ok(!/appendFileSync/.test(seg), 'console-message 路径无同步追加写盘');
  assert.ok(/renderLogBuf\.push\(line\)/.test(seg), '日志进内存缓冲');
  assert.ok(/setTimeout\(flushRenderLog, 200\)/.test(seg), '200ms 定时批量刷盘');
  assert.ok(/fs\.appendFile\(renderLog, lines/.test(mainSrc), '异步 appendFile 落盘');
});

test('v174: capturePage 全屏截图诊断遗留已移除', () => {
  const codeLines = mainSrc.split('\n').filter((l) => !/^\s*\/\//.test(l));
  const code = codeLines.join('\n');
  assert.ok(!/capturePage/.test(code), '不再每次页面加载截图');
  assert.ok(!/screen\.png/.test(code), '不再写 screen.png');
});

test('v174: 退出前刷盘残余缓冲', () => {
  const idx = mainSrc.indexOf("app.on('will-quit'");
  assert.ok(idx > 0, 'will-quit 钩子存在');
  const seg = mainSrc.slice(idx, idx + 400);
  assert.ok(/renderLogBuf/.test(seg) && /appendFileSync/.test(seg), '退出时同步写入剩余缓冲（此时无性能压力）');
});
