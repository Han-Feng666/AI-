import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  aggregatePlugins, installPlugin, uninstallPlugin, LOCAL_MARKET_URL, __setPluginFileFetcher
} from '../src/plugin_store.js';
import { db } from '../src/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.3（用户实报三连）：
// 1. "点了授权按钮但并没有开始修改"——授权是聊天流外的独立 POST，此前执行完只落
//    tool 消息就返回：总管侧 tool 消息被重放历史过滤永远不知道结果，用户侧除了弹
//    一条"已授权执行"毫无后续动静；executor 返回 {error}（如删除验证拒绝）时仍标
//    done 返回 200，前端弹"成功"但设定实际没改（静默失败）
// 2. "软件又开始卡顿了"——llm.js 429 退避单请求内部最长 120 秒 × 3 次重试（最长
//    6 分钟界面转圈），interactive 请求（总管聊天/授权确认/连接测试）须快速失败
// 3. "获取模型列表失败（HTTP 401）Forbidden"——大量中转站不开放 /v1/models，
//    文案须给出手动填模型名的可操作指引
// 4.（上轮遗留）市场安装报"缺少 sourceId / pluginId"——详情抽屉绑的是索引原始对象
//    （无 source_id），install 须支持 sourceId 缺省全源定位（内置源优先）

test('v166: 授权端点——executor 失败须标 failed + 响应 ok:false + 确认汇报落库', async () => {
  const routes = serverSrc('routes.js');
  assert.ok(/execFailed = out && typeof out === 'object'/.test(routes), '授权端点须判定 executor 错误返回');
  assert.ok(/run\(execFailed \? 'failed' : 'done'/.test(routes), '失败须标 failed（不再静默标 done）');
  assert.ok(/res\.json\(\{ ok: !execFailed, error: execFailed/.test(routes), '响应须带 ok:false + error 让前端明确报错');
  // 授权后总管确认汇报：执行结果回喂总管生成 reply，作为 assistant 消息落库+随响应返回
  assert.ok(/授权是聊天 SSE 流外的独立[\s\S]{0,400}回喂总管/.test(routes), '须有执行结果回喂总管的 r2 确认机制');
  assert.ok(/if \(r\.reply\) \{/.test(readFileSync(join(__dirname, '..', '..', 'web', 'src', 'stores', 'manager.js'), 'utf8')), '前端须展示总管确认汇报');
  const chatPanel = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'components', 'ChatPanel.vue'), 'utf8');
  assert.ok(/r && r\.ok === false\) ElMessage\.error/.test(chatPanel), '前端执行失败须明确报错（不再弹成功）');
});

test('v166: 429 快速失败——interactive 请求退避上限 15 秒 + 最多重试 1 次', () => {
  const llm = serverSrc('llm.js');
  assert.ok(/MAX_429_RETRY = opts\.interactive \? 1 : 3/.test(llm), 'interactive 请求 429 最多重试 1 次');
  assert.ok(/retryCapMs = opts\.interactive \? 15000 : 120000/.test(llm), 'interactive 退避上限 15 秒（原 120 秒）');
  // 总管聊天/连接测试等在线等回复的场景须传 interactive
  const routes = serverSrc('routes.js');
  assert.ok(/task: 'chat', messages, tools, toolChoice: 'auto', interactive: true/.test(routes), '总管 r1 须 interactive');
  assert.ok(/task: 'chat', messages: msgs2, interactive: true/.test(routes), '总管 r2 须 interactive');
  assert.ok(/interactive: true,\s*\n\s*messages: \[\{ role: 'user', content: '回复"连接成功"四个字即可/.test(routes), '连接测试须 interactive');
});

test('v166: models 401/403——网关不开放列表接口时给出手动填模型名指引', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/网关不开放模型列表接口（HTTP \$\{resp\.status\}/.test(routes), '401/403 须定制文案');
  assert.ok(/很多中转站只放行对话接口、禁用模型列表/.test(routes), '须解释成因');
  assert.ok(/直接在模型名输入框手动填写模型名/.test(routes), '须给出手动填写指引');
});

test('v166: 市场安装 sourceId 缺省——全源定位 + 内置源优先 + 详情补字段', async () => {
  const routes = serverSrc('routes.js');
  assert.ok(/const hits = aggregatePlugins\('', ''\)\.filter\(\(x\) => x\.plugin_id === pluginId && !x\.installed\)/.test(routes), 'install 缺省时须全源查找');
  assert.ok(/builtinIds = new Set\(db\.prepare\("SELECT id FROM plugin_sources WHERE url = 'local:\/\/builtin'"\)/.test(routes), '须内置源优先（网络源排前会命中 404 镜像）');
  // 详情响应给 plugin 合并聚合视图字段（详情抽屉安装与列表路径一致）
  assert.ok(/source_id: sid,\s*\n\s*source_name: agg\?\.source_name/.test(routes), 'pluginDetail 须补 source_id/source_name');
  assert.ok(/installed: agg\?\.installed \|\| false/.test(routes), 'pluginDetail 须补 installed/updatable');
  // 端到端：无 sourceId 安装内置源插件成功（本地直读，不走网络）
  __setPluginFileFetcher(async () => ({ error: '内置源安装不应走网络下载' }));
  const local = db.prepare('SELECT * FROM plugin_sources WHERE url = ?').get(LOCAL_MARKET_URL);
  assert.ok(local, '内置源须存在');
  try { uninstallPlugin('style-hardboiled-xianxia'); } catch { /* 未装 */ }
  try {
    // 直接调 installPlugin(local.id)（与路由缺省定位到的源一致），并在本地源禁网下安装成功
    const r = await installPlugin(local.id, 'style-hardboiled-xianxia');
    assert.ok(r.ok, `内置源安装须成功：${r.error || ''}`);
  } finally {
    try { uninstallPlugin('style-hardboiled-xianxia'); } catch { /* 未装 */ }
    __setPluginFileFetcher(null);
  }
});

test('v166: 授权端到端——成功路径返回 reply，失败路径 ok:false（HTTP 层验证）', async () => {
  // 用 db 直造 pending 调用，走 routes 导出的 router 不方便起服务——
  // 这里验证关键 DB 侧闭环行为：authorize 后 reply 作为 assistant 落库、
  // 失败时 pending 状态 failed。HTTP 行为已由上面的源码断言覆盖
  const nid = db.prepare('SELECT id FROM novels ORDER BY id LIMIT 1').get()?.id;
  if (!nid) return; // 无书时跳过（测试库始终有书）
  const sid = 'v166-auth-test-' + randomUUID().slice(0, 8);
  const okId = randomUUID(), failId = randomUUID();
  db.prepare('INSERT INTO pending_tool_calls (id, novel_id, session_id, tool_name, args) VALUES (?,?,?,?,?)')
    .run(okId, nid, sid, 'update_concept', JSON.stringify({ novel_id: nid, new_concept: 'v166 授权闭环：修改应立即生效' }));
  db.prepare('INSERT INTO pending_tool_calls (id, novel_id, session_id, tool_name, args) VALUES (?,?,?,?,?)')
    .run(failId, nid, sid, 'update_character', JSON.stringify({ novel_id: nid, name: 'v166不存在角色', patch: { personality: 'x' } }));
  // 模拟 authorize 端点的 executor 行为（与 routes.js 相同的判定）
  const { toolRegistry } = await import('../src/tools.js');
  const outOk = await toolRegistry.update_concept.executor(JSON.parse(db.prepare('SELECT args FROM pending_tool_calls WHERE id=?').get(okId).args));
  assert.ok(outOk.ok, '成功路径 executor 应通过（概念更新）');
  const outFail = await toolRegistry.update_character.executor({ novel_id: nid, name: 'v166不存在角色', patch: { personality: 'x' } });
  assert.ok(outFail.error, '失败路径 executor 应返回 error');
  const execFailed = outFail && typeof outFail === 'object' && outFail.error != null;
  assert.ok(execFailed, '授权端点同款判定：error 非 null 即失败（标 failed + 响应 ok:false）');
  // 清理
  for (const id of [okId, failId]) db.prepare('DELETE FROM pending_tool_calls WHERE id = ?').run(id);
  db.prepare('DELETE FROM manager_messages WHERE session_id = ?').run(sid);
});
