import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');

// v1.4.156（用户实报"不知道它有没有在啃书"）：/manager/chat 全程 SSE 化——
// 原实现 res.json 一次性返回，r1 思考+啃书工具+r2 组织回复全程黑盒
test('v156: 后端 /manager/chat 在线分支 SSE 化（状态推送+r2 流式）', () => {
  const routes = serverSrc('routes.js');
  // 在线分支须用 startSSE（离线分支早已有，在线分支此前是 res.json）
  const chatStart = routes.indexOf("router.post('/manager/chat'");
  // v1.5.0：路由内新增话题粘性+读书档案逻辑，窗口扩到 16000
  const chatBody = routes.slice(chatStart, chatStart + 16000);
  assert.ok(chatBody.includes("const { send, end } = startSSE(req, res);\n  send({ type: 'status', message: '正在思考…' });"),
    '在线分支须开局 startSSE+思考状态');
  // 各出口须走 end 而非 res.json
  for (const frag of [
    "end({ type: 'done', data: { reply: `出错：${r1.error}`, toolCalls: [] } })",
    "end({ type: 'done', data: { reply: replyContent || '需要你授权以下操作后我才能继续：', pendingToolCalls: pending } })",
    "end({ type: 'done', data: { reply, toolCalls: usedToolCalls } })",
    "end({ type: 'done', data: { reply, toolCalls: [] } })",
    "end({ type: 'error', message: e.message })"
  ]) {
    assert.ok(chatBody.includes(frag), `聊天出口须走 SSE end：${frag.slice(0, 50)}`);
  }
  const jsonTail = chatBody.slice(0, chatBody.indexOf('router.post(\'/manager/tool/'));
  assert.ok(!/res\.json\(/.test(jsonTail), '聊天路由内不得残留 res.json（SSE 头已发，混用必崩）');
  // r2 须 onDelta 流式
  assert.ok(/onDelta: \(d\) => send\(\{ type: 'delta', content: d \}\)/.test(chatBody),
    'r2 回复须逐字 delta 推送');
});

test('v156: 工具执行前推送状态（啃书可见）', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/send\(\{ type: 'status', message: managerToolStatusText\(tc\.name, parsed\) \}\);/.test(routes),
    '每个工具执行前须推送友好状态');
  assert.ok(/function managerToolStatusText/.test(routes), '须有工具状态文案函数');
  for (const frag of ['正在啃书（', '正在读取文件', '正在查询小说进度']) {
    assert.ok(routes.includes(frag), `须有友好文案：${frag}`);
  }
  // 执行工具循环里 send 位置须在 executor 前（执行中可见，执行完才结束）
  const loop = routes.slice(routes.indexOf('for (const tc of usedToolCalls)'));
  assert.ok(loop.indexOf("send({ type: 'status', message: managerToolStatusText") < loop.indexOf('const out = await reg.executor'),
    '状态推送须在工具执行前');
});

test('v156: 前端 SSE 消费+流式气泡', () => {
  const api = webSrc('api/index.js');
  assert.ok(/managerChat: \(novelId, body, handlers\) => streamRequest\('\/manager\/chat', body, \{ idleTimeout: 300000, \.\.\.handlers \}\)/.test(api),
    'managerChat 须改 streamRequest 流式（带 5 分钟空闲超时）');
  const store = webSrc('stores/manager.js');
  assert.ok(/onStatus: \(msg\) =>/.test(store) && /this\.statusText = msg;/.test(store),
    'store 须消费 status 事件实时刷状态条');
  assert.ok(/onDelta: \(d\) =>/.test(store) && (/this\.replyStream \+= d;/.test(store) || /this\.replyStream = cur\.length > 40000/.test(store)),
    'store 须消费 delta 事件逐字累积');
  const panel = webSrc('components/ChatPanel.vue');
  assert.ok(/v-else-if="manager\.busy && manager\.replyStream"/.test(panel),
    '须有流式回复气泡分支（replyStream 渲染+光标）');
  assert.ok(/stream-cursor/.test(panel) && /stream-blink/.test(panel), '须有打字光标动画');
  assert.ok(/this\.replyStream = '';\n        return r;/.test(store), 'done 后须清空 replyStream（内容已入 messages）');
});

test('v156: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.17', `${p} 版本须为 1.5.0`);
  }
});
