import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

// ESM 静态 import 会先于模块体执行，db.js 单例必须在 env 设置后动态加载
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mgr-sess-test-'));
process.env.NOVEL_DATA_DIR = dataDir;

const { db } = await import('../src/db.js');
const { default: routes } = await import('../src/routes.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const dbSrc = readFileSync(join(__dirname, '..', 'src', 'db.js'), 'utf8');
const storeSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'stores', 'manager.js'), 'utf8');
const panelSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'components', 'ChatPanel.vue'), 'utf8');
const apiSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'api', 'index.js'), 'utf8');

let baseUrl;
let server;

before(async () => {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', routes);
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}/api`;
      resolve();
    });
  });
});

after(() => {
  server?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function api(method, url, body) {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// v1.4.152 总管多任务会话（用户需求：加"新任务"按钮——点一下开全新语境的总管，
// 可随时切回其它任务继续聊；从数据层根治"聊新书时历史全是上一本书的语境"）
test('v152: 会话表迁移与默认会话', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='manager_sessions'").all();
  assert.ok(tables.length, 'manager_sessions 表须存在');
  const cols = db.prepare('PRAGMA table_info(manager_messages)').all();
  assert.ok(cols.some((c) => c.name === 'session_id'), 'manager_messages 须有 session_id 列');
  const pcols = db.prepare('PRAGMA table_info(pending_tool_calls)').all();
  assert.ok(pcols.some((c) => c.name === 'session_id'), 'pending_tool_calls 须有 session_id 列');
  const def = db.prepare("SELECT * FROM manager_sessions WHERE id = 'default'").get();
  assert.ok(def, '须有默认会话行（老数据归入）');
  assert.ok(dbSrc.includes('idx_manager_msgs_session'), '须建会话索引');
});

test('v152: 会话 CRUD API', async () => {
  const created = await api('POST', '/manager/sessions', { title: '聊新书B' });
  assert.equal(created.status, 200);
  const sid = created.data.id;
  assert.ok(sid && sid !== 'default', '新建须返回新 id');
  assert.equal(created.data.title, '聊新书B');

  const list = await api('GET', '/manager/sessions');
  assert.equal(list.status, 200);
  assert.ok(list.data.sessions.some((s) => s.id === sid), '列表须含新会话');
  assert.ok('message_count' in (list.data.sessions[0] || {}), '会话须带消息数');

  const renamed = await api('POST', `/manager/sessions/${sid}/rename`, { title: 'B书方案' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.ok, true);
  const emptyRename = await api('POST', `/manager/sessions/${sid}/rename`, { title: '  ' });
  assert.equal(emptyRename.status, 400, '空标题须拒绝');

  const del = await api('DELETE', `/manager/sessions/${sid}`);
  assert.equal(del.status, 200);
  const after = await api('GET', '/manager/sessions');
  assert.ok(!after.data.sessions.some((s) => s.id === sid), '删除后会话应消失');

  const guard = await api('DELETE', '/manager/sessions/default');
  assert.equal(guard.status, 400, '默认会话不可删除');
  assert.match(guard.data.error, /不可删除/);
});

test('v152: 聊天历史按会话隔离（话题锚定的数据层根治）', async () => {
  const s1 = (await api('POST', '/manager/sessions', { title: '任务1' })).data.id;
  const s2 = (await api('POST', '/manager/sessions', { title: '任务2' })).data.id;
  // 直接落库模拟两边各聊了一段（绕过 LLM）
  db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?,?,?,?)').run(null, s1, 'user', '聊A书的设定');
  db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?,?,?,?)').run(null, s1, 'assistant', 'A书设定记下了');
  db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?,?,?,?)').run(null, s2, 'user', '聊B书的设定');

  const m1 = await api('GET', '/manager/messages?session_id=' + s1);
  const m2 = await api('GET', '/manager/messages?session_id=' + s2);
  assert.equal(m1.data.messages.length, 2, '会话1 只看到自己的 2 条');
  assert.equal(m2.data.messages.length, 1, '会话2 只看到自己的 1 条');
  assert.ok(m1.data.messages.every((m) => m.content.includes('A书')), '会话1 全是 A 书语境');
  assert.ok(m2.data.messages.every((m) => m.content.includes('B书')), '会话2 全是 B 书语境');

  // 历史查询 SQL 不再按 novel_id 混流（隔离即根治）
  assert.ok(!/manager_messages WHERE \(novel_id = \? OR novel_id IS NULL\)/.test(routesSrc),
    '历史查询不得再按 novel_id 混流');
  assert.ok(/WHERE session_id = \?/.test(routesSrc), '历史查询须按 session_id 隔离');
  assert.ok(/const sessionId = String\(req\.body\?\.session_id \|\| ''\) \|\| 'default'/.test(routesSrc),
    'chat 须接受 session_id 参数（默认 default 兼容旧客户端）');
  assert.ok(/row\.session_id \|\| 'default'/.test(routesSrc), '工具回填须落回原会话');
  assert.ok(/compressManagerMemoryIfNeeded\(sessionId/.test(routesSrc), '记忆压缩须按会话');

  // 清理
  await api('DELETE', `/manager/sessions/${s1}`);
  await api('DELETE', `/manager/sessions/${s2}`);
});

test('v152: 前端会话 UI 与 store', () => {
  assert.ok(storeSrc.includes("sessionId: 'default'"), 'store 须有 sessionId 状态');
  assert.ok(storeSrc.includes('async newSession()'), 'store 须有 newSession');
  assert.ok(storeSrc.includes('async switchSession(id)'), 'store 须有 switchSession');
  assert.ok(storeSrc.includes('async deleteSession(id)'), 'store 须有 deleteSession');
  // v1.4.156：managerChat 改 SSE 流式后调用带第三参 handlers（onStatus/onDelta）
  assert.ok(/managerChat\(novelId, \{ content: text, novel_id: novelId, session_id: this\.sessionId \}, \{/.test(storeSrc),
    'send 须带 session_id');
  assert.ok(/api\.managerMessages\(novelId, this\.sessionId\)/.test(storeSrc), 'load 须带 session_id');
  assert.ok(apiSrc.includes('managerNewSession'), 'API 须有新建会话');
  assert.ok(apiSrc.includes('managerSessions: ()'), 'API 须有会话列表');
  assert.ok(panelSrc.includes('新任务'), '面板须有新任务按钮');
  assert.ok(panelSrc.includes('switchTask'), '面板须有切换任务');
  assert.ok(panelSrc.includes('renameTask'), '面板须有重命名任务');
  assert.ok(panelSrc.includes('deleteTask'), '面板须有删除任务');
  assert.ok(panelSrc.includes('manager.loadSessions()'), '面板挂载须拉会话列表');
});

test('v152: 版本号 bump 到 1.5.0（后续轮次沿用最新版本号断言）', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.27', `${p} 版本须为 1.5.0`);
  }
});
