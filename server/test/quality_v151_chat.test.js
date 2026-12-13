import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');

// v1.4.151 聊天→生成闭环（用户需求：和总管聊完想法、总管主动询问是否生成灵感/方案、
// 作者同意授权后触发；不满意继续聊继续完善，可再次触发）。
// 链路：总管调用 request_generate_ideas / request_generate_plan（写类需授权）→
// 作者点授权 → 前端联动（灵感页自动生成 / 建书+方案页自动开跑）→ 不满意回聊天继续完善
test('v151: 聊天→生成闭环后端工具与提示词', () => {
  const tools = serverSrc('tools.js');
  // 两个写类工具：须授权 + seed 全文保留约束 + executor 轻量标记（真实任务由前端既有通道触发）
  for (const name of ['request_generate_ideas', 'request_generate_plan']) {
    assert.ok(tools.includes(`${name}: {`), `${name} 工具须注册`);
    const seg = tools.slice(tools.indexOf(`${name}: {`));
    const head = seg.slice(0, seg.indexOf('web_search:'));
    assert.ok(/needsAuth: true/.test(head), `${name} 须为写类需授权`);
  }
  assert.ok(/request_generate_ideas[\s\S]{0,600}required: \['seed'\]/.test(tools), '灵感工具 seed 须必填');
  assert.ok(/request_generate_plan[\s\S]{0,800}required: \['seed', 'title'\]/.test(tools), '方案工具 seed/title 须必填');
  assert.ok(/全文保留，不要压缩省略/.test(tools), 'seed 须要求全文保留（聊天结论逐条整理）');

  const routes = serverSrc('routes.js');
  // 系统提示词：工具清单 12/13 + 想法成型主动询问行为准则
  assert.ok(routes.includes('12. request_generate_ideas（写类·需授权）'), '工具清单须含灵感生成工具');
  assert.ok(routes.includes('13. request_generate_plan（写类·需授权）'), '工具清单须含方案生成工具');
  assert.ok(routes.includes('就主动询问作者"要不要现在生成一批灵感想法，还是直接生成创作方案？"'), '行为准则须要求想法成型后主动询问');
  assert.ok(routes.includes('作者还没同意前不要擅自调用'), '未同意严禁擅自调用');
  assert.ok(routes.includes('继续和作者一起完善想法，完善后可再次触发'), '不满意须可继续完善再次触发');
});

test('v151: 聊天→生成闭环前端联动', () => {
  const managerStore = webSrc('stores/manager.js');
  // 粘性待办（灵感页与聊天页跨路由，事件可能丢，pending 兜底）
  assert.ok(managerStore.includes('pendingInspiration: null'), 'manager store 须有粘性待办字段');
  assert.ok(/request_generate_ideas'[^}]*pendingInspiration = \{ type: 'ideas'/.test(managerStore) || /meta\?\.name === 'request_generate_ideas'/.test(managerStore), '授权灵感工具须写粘性待办');
  assert.ok(managerStore.includes("workspaceEventBus.emit('inspiration:ideasRequested'"), '须发射灵感页事件');
  assert.ok(managerStore.includes("workspaceEventBus.emit('inspiration:planRequested'"), '须发射方案生成事件');

  const chat = webSrc('components/ChatPanel.vue');
  assert.ok(chat.includes("workspaceEventBus.on('inspiration:ideasRequested'"), '聊天面板须监听灵感事件');
  assert.ok(chat.includes("workspaceEventBus.on('inspiration:planRequested'"), '聊天面板须监听方案事件');
  assert.ok(/inspiration:planRequested[\s\S]{0,900}api\.createNovel\(/.test(chat), '方案事件须建书');
  assert.ok(chat.includes('editor.autoPlanPending = true;'), '建书后须置自动开跑方案标记');

  const editorStore = webSrc('stores/editor.js');
  assert.ok(editorStore.includes('autoPlanPending: false'), 'editor store 须有自动开跑标记');

  const setup = webSrc('components/SetupPanel.vue');
  assert.ok(/onMounted\(\(\) => \{[\s\S]{0,700}store\.autoPlanPending/.test(setup), 'SetupPanel 挂载须消费自动开跑标记');
  assert.ok(/autoPlanPending = false;[\s\S]{0,200}startPlan\(\)/.test(setup), '消费标记后须自动 startPlan');

  const ideas = webSrc('views/InspirationGenerator.vue');
  assert.ok(ideas.includes('onActivated(() => { consumeManagerInspiration(); })'), '灵感页须在激活钩子消费待办（keep-alive）');
  assert.ok(ideas.includes('function consumeManagerInspiration()'), '须有待办消费函数');
  assert.ok(/consumeManagerInspiration[\s\S]{0,600}seedIdea\.value = String\(pending\.seed\)/.test(ideas), '聊天结论须灌入想法框');
  assert.ok(/consumeManagerInspiration[\s\S]{0,700}generate\(\);/.test(ideas), '须自动开始生成');
});

// v1.4.151 全局总管入口（用户实报：总管只能在书籍编辑页里交流，外面没有入口——
// 但先聊想法再建书的闭环第一步恰恰发生在没有书的场景）。
// 治理：ChatPanel 从编辑页右栏迁出为 App.vue 全局抽屉 + 侧栏"AI 总管"按钮；
// 没书时聊天走全局流（novel_id=null，后端本就支持），进书后自动带书上下文
test('v151: 总管聊天全局入口（书架/灵感页等无书场景可聊）', () => {
  const app = webSrc('App.vue');
  assert.ok(app.includes("import ChatPanel from './components/ChatPanel.vue'"), 'App.vue 须引入 ChatPanel');
  assert.ok(app.includes('<ChatPanel />'), '全局抽屉须挂 ChatPanel');
  assert.ok(/managerOpen = ref\(false\)/.test(app), '须有抽屉开关状态');
  assert.ok(/managerOpen = true/.test(app), '侧栏须有打开入口');
  // 编辑页旧实例须移除（双实例会导致授权事件被处理两次：confirm 弹两次）
  const editor = webSrc('views/Editor.vue');
  assert.ok(!editor.includes('<ChatPanel'), '编辑页不得再挂 ChatPanel 实例');
  // 没书时走全局消息流（novel_id=null），而非不加载
  const chat = webSrc('components/ChatPanel.vue');
  assert.ok(/manager\.load\(id \?\? null\)/.test(chat), '无书时须加载全局消息流');
});
