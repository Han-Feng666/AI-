<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useEditorStore } from '../stores/editor';
import { useManagerStore } from '../stores/manager';
import { useSettingsStore } from '../stores/settings';
import { useRoute, useRouter } from 'vue-router';
import api from '../api';
import workspaceEventBus from '../utils/workspaceEventBus';
import { extractChapterTarget } from '../utils/chapterTarget';

const editor = useEditorStore();
const manager = useManagerStore();
const settings = useSettingsStore();
const route = useRoute();
const router = useRouter();
const input = ref('');
const listEl = ref(null);

const novelTitleMap = ref({}); // id -> title，用于工具卡片显示真实书名

async function refreshNovelTitles() {
  try {
    const list = await api.listNovels();
    const map = {};
    for (const n of list || []) map[Number(n.id)] = n.title || `第${n.id}号书`;
    map[Number(editor.novelId)] = editor.novel?.title || map[Number(editor.novelId)] || `第${editor.novelId}号书`;
    novelTitleMap.value = map;
  } catch { /* ignore */ }
}

function novelLabel(id) {
  const nid = Number(id);
  if (novelTitleMap.value[nid]) return `《${novelTitleMap.value[nid]}》`;
  if (nid === Number(editor.novelId) && editor.novel?.title) return `《${editor.novel.title}》`;
  return `第 ${nid} 号书`;
}

const ready = computed(() => settings.isConfigured);
const novelId = computed(() => Number(editor.novelId) || Number(route.params.id) || null);
const currentSessionTitle = computed(() => {
  const s = manager.sessions.find((x) => x.id === manager.sessionId);
  return s ? s.title : '默认任务';
});
const expandedTools = ref(new Set());

function isToolExpanded(idx) { return expandedTools.value.has(idx); }
function toggleTool(idx) {
  if (expandedTools.value.has(idx)) expandedTools.value.delete(idx);
  else expandedTools.value.add(idx);
  // 触发响应
  expandedTools.value = new Set(expandedTools.value);
}

function toolContentLines(content) {
  return String(content || '').split('\n').length;
}

function sendMode() {
  return settings.managerSendBy || 'enter';
}

const quickPrompts = [
  '帮我看下现在的方案',
  '让 AI 把下一章节奏放慢',
  '查一下这本书的进度',
  '建议下一步剧情的转折',
  '搜索：网文反派角色塑造技巧'
];

async function scrollBottom() {
  await nextTick();
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight;
}

// v1.4.160（审查 #9）：流式滚动节流——每 delta 触发 scrollBottom（读 scrollHeight
// 强制同步布局），长回复 O(n²) 卡顿。100ms 合并一次
let _scrollTimer = null;
function scrollBottomThrottled() {
  if (_scrollTimer) return;
  _scrollTimer = setTimeout(() => {
    _scrollTimer = null;
    scrollBottom();
  }, 100);
}

// v1.4.151 全局总管：没进书时（编辑页外/新书架）聊天走全局流（novel_id=null，
// 后端 manager_messages 查询 novel_id IS NULL）——先聊想法再生成灵感/方案的闭环
// 第一步不依赖已有书籍
watch(novelId, (id) => { manager.load(id ?? null); refreshNovelTitles(); }, { immediate: true });
// v1.4.160（审查 #17）：切书/切会话清空工具展开状态（数组下标复用导致展开错位）
watch(novelId, () => { expandedTools.value = new Set(); });
watch(
  () => manager.messages.length + ':' + (manager.replyStream.length || 0) + ':' + manager.pendingToolCalls.length,
  () => { scrollBottomThrottled(); }
);

onMounted(() => { scrollBottom(); refreshNovelTitles(); manager.loadSessions(); });

// Phase 10：监听联动总线——Manager 工具授权完成后刷新 editor 对应 novel
const unsub = workspaceEventBus.on('novel:outlineUpdated', ({ novelId }) => {
  if (Number(novelId) === Number(editor.novelId)) editor.refresh();
});
const unsubChar = workspaceEventBus.on('novel:characterUpdated', ({ novelId }) => {
  if (Number(novelId) === Number(editor.novelId)) editor.refresh();
});

// Manager 授权 request_revise / request_generate_chapter 后真正触发重写任务
const unsubRevise = workspaceEventBus.on('novel:reviseRequested', async ({ novelId, feedback }) => {
  const target = Number(novelId) || Number(editor.novelId);
  const current = Number(editor.novelId);
  let proceed = true;
  if (Number(novelId) && target !== current) {
    try {
      await ElMessageBox.confirm(
        `AI 管家请求对《${novelLabel(target)}》修订方案，当前打开的是另一本书。是否切换过去并执行？`,
        '授权方案修订',
        { confirmButtonText: '切换并执行', cancelButtonText: '取消', type: 'warning' }
      );
      await editor.switchTo(target);
    } catch { proceed = false; }
  }
  if (!proceed || !editor.novelId) return;
  if (editor.busy) { ElMessage.warning('工作区正在生成，请稍后再执行修订'); return; }
  if (!feedback || !String(feedback).trim()) { ElMessage.warning('AI 未提供修改意见，无法修订'); return; }
  try {
    await editor.revisePlan(String(feedback).trim());
    ElMessage.success('方案修订任务已触发，稍后在前方「候选方案」中查看并采纳');
  } catch (e) {
    ElMessage.error('修订失败：' + (e.message || ''));
  }
});
const unsubGen = workspaceEventBus.on('novel:generateChapterRequested', async ({ novelId }) => {
  const target = Number(novelId) || Number(editor.novelId);
  const current = Number(editor.novelId);
  let proceed = true;
  if (Number(novelId) && target !== current) {
    try {
      await ElMessageBox.confirm(
        `AI 管家请求为《${novelLabel(target)}》生成下一章，当前打开的是另一本书。是否切换过去并执行？`,
        '授权章节生成',
        { confirmButtonText: '切换并执行', cancelButtonText: '取消', type: 'warning' }
      );
      await editor.switchTo(target);
    } catch { proceed = false; }
  }
  if (!proceed || !editor.novelId) return;
  if (editor.busy) { ElMessage.warning('工作区正在生成，请稍后再生成章节'); return; }
  try {
    await editor.generateChapter({ mode: 'next' });
    ElMessage.success('章节生成任务已触发');
  } catch (e) {
    ElMessage.error('章节生成失败：' + (e.message || ''));
  }
});
const unsubReviseChapter = workspaceEventBus.on('novel:reviseChapterRequested', async ({ novelId, chapterIndex, instructions }) => {
  const target = Number(novelId) || Number(editor.novelId);
  const current = Number(editor.novelId);
  let proceed = true;
  if (Number(novelId) && target !== current) {
    try {
      await ElMessageBox.confirm(
        `AI 管家请求为《${novelLabel(target)}》修改第 ${chapterIndex} 章，当前打开的是另一本书。是否切换过去并执行？`,
        '授权章节修改',
        { confirmButtonText: '切换并执行', cancelButtonText: '取消', type: 'warning' }
      );
      await editor.switchTo(target);
    } catch { proceed = false; }
  }
  if (!proceed || !editor.novelId) return;
  if (editor.busy) { ElMessage.warning('工作区正在生成，请稍后再修改'); return; }
  if (!instructions || !String(instructions).trim()) { ElMessage.warning('AI 未提供修改要求，无法修改'); return; }
  try {
    // 弹出确认框让作者确认或修改要求
    const { value } = await ElMessageBox.prompt(
      `AI 管家建议修改第 ${chapterIndex} 章。您可以修改下面的要求，确认后执行。`,
      '确认修改要求',
      { inputValue: String(instructions).trim(), inputType: 'textarea', confirmButtonText: '执行修改', cancelButtonText: '取消' }
    );
    if (!String(value).trim()) return;
    // 切换到目标章节
    if (editor.activeChapter?.chapter_index !== chapterIndex) {
      await editor.selectChapter(chapterIndex);
    }
    await editor.reviseChapter(String(value).trim());
    ElMessage.success(`第 ${chapterIndex} 章修改完成`);
  } catch (e) {
    if (e === 'cancel') return;
    ElMessage.error('修改失败：' + (e.message || ''));
  }
});
onBeforeUnmount(() => { unsub?.(); unsubChar?.(); unsubRevise?.(); unsubGen?.(); unsubReviseChapter?.(); unsubIdeas?.(); unsubPlan?.(); });

// v1.4.151 聊天→生成闭环：授权 request_generate_ideas / request_generate_plan 后，
// 跳转灵感页自动生成 / 建书后自动生成方案——总管询问、作者授权、生成落地一条线
const unsubIdeas = workspaceEventBus.on('inspiration:ideasRequested', async ({ seed, genres }) => {
  try {
    await ElMessageBox.confirm(
      'AI 管家已把聊天中完善好的想法整理完毕，是否前往灵感生成页开始生成一批灵感想法？',
      '生成灵感想法',
      { confirmButtonText: '前往生成', cancelButtonText: '取消', type: 'info' }
    );
  } catch { return; }
  await router.push('/ideas');
});
const unsubPlan = workspaceEventBus.on('inspiration:planRequested', async ({ seed, title, genres, targetChapters }) => {
  // v1.4.152（用户实报"灵感想法框是空的"）：总管工具调用（尤其 XML 模式）解析长 seed
  // 失败时 args 里 seed 会缺失——空 seed 建书会得到灵感框为空的书，方案层拿不到任何
  // 聊天结论。空 seed 直接拦下，引导回聊天让总管重新整理，不建空书
  const seedText = String(seed || '').trim();
  if (!seedText) {
    ElMessage.error('总管未能整理出完整的想法（种子为空），请回到聊天让总管重新整理一遍再生成');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `AI 管家准备创建《${title || '新书'}》并按聊天中完善好的想法生成创作方案，是否执行？`,
      '生成创作方案',
      { confirmButtonText: '创建并生成方案', cancelButtonText: '取消', type: 'info' }
    );
  } catch { return; }
  try {
    const genreList = Array.isArray(genres) && genres.length ? genres : [];
    const novel = await api.createNovel({
      title: String(title || '').trim() || '未命名作品',
      genre: genreList[0] || '玄幻',
      checkedGenres: genreList,
      // 种子全文进 concept：方案层的约束注入（buildConceptFidelityRule）能看到聊天结论
      concept: seedText,
      chapterWordCount: 2000,
      // v1.4.152（用户实报"聊一两千章固定成20章"）：章数从聊天结论来——
      // 总管工具 target_chapters（作者聊定的目标章节数），不再硬编码 20；
      // 总管没传时从种子原文里提取（"写两千章"），仍提不到才回落 20
      targetChapters: Math.max(1, Math.min(2000, Number(targetChapters) || extractChapterTarget(seed) || 20))
    });
    // v1.4.152（用户实报"总管生成不了方案"）：全局抽屉场景下用户可能在书架/灵感页等
    // 非编辑路由——switchTo 只改 store 状态不跳路由，编辑页 SetupPanel 不挂载，
    // autoPlanPending 永远无人消费，整条链静默断掉。必须显式跳到编辑路由
    editor.autoPlanPending = true;
    await editor.switchTo(novel.id);
    await router.push(`/novel/${novel.id}`);
    editor.setWorkspace('setup');
    ElMessage.success(`已创建《${novel.title || title}》，正在自动生成创作方案…`);
  } catch (e) {
    editor.autoPlanPending = false;
    ElMessage.error('创建失败：' + (e.message || ''));
  }
});

function send(text) {
  if (!ready.value) {
    ElMessage.warning('请先在「设置」中配置大模型 API');
    return;
  }
  if (manager.busy) {
    ElMessage.warning('总管 AI 正在回复中，请稍候');
    return;
  }
  // 不再受 store.busy 阻塞：工作区 AI 工作时仍可对话（REQ-04）
  const content = (text ?? input.value).trim();
  if (!content) return;
  input.value = '';
  manager.send(content, novelId.value).catch((e) => {
    ElMessage.error(e?.message || 'AI总管响应失败');
  });
}

async function clear() {
  try {
    await ElMessageBox.confirm('清空后丢失当前任务的全部对话历史，确定吗？', '清空对话', { type: 'warning' });
  } catch { return; }
  try {
    await manager.clear(novelId.value);
    manager.clearLocal();
    ElMessage.success('已清空');
  } catch (e) {
    ElMessage.error(e.message || '清空失败');
  }
}

// v1.4.152 多任务会话：新任务开全新语境（历史互不污染），可切回其它任务继续聊
async function newTask() {
  if (manager.busy) { ElMessage.warning('总管正在处理中，请稍候'); return; }
  try {
    await manager.newSession();
    ElMessage.success('已开启新任务');
  } catch (e) {
    ElMessage.error(e.message || '新建任务失败');
  }
}

async function switchTask(id) {
  if (manager.busy) { ElMessage.warning('总管正在处理中，请稍候'); return; }
  try {
    await manager.switchSession(id);
    // v1.4.160（审查 #17）：切会话清工具展开状态（数组下标 key 复用导致展开错位）
    expandedTools.value = new Set();
  } catch (e) {
    ElMessage.error(e.message || '切换失败');
  }
}

async function renameTask(s) {
  try {
    const { value } = await ElMessageBox.prompt('任务名称', '重命名任务', { inputValue: s.title });
    await manager.renameSession(s.id, value);
  } catch { /* ignore cancel */ }
}

async function deleteTask(s) {
  try {
    await ElMessageBox.confirm(`删除任务「${s.title}」及其全部对话历史？`, '删除任务', { type: 'warning' });
  } catch { return; }
  try {
    await manager.deleteSession(s.id);
    ElMessage.success('已删除');
  } catch (e) {
    ElMessage.error(e.message || '删除失败');
  }
}

function toolDescription(name, args) {
  const a = args || {};
  const map = {
    get_novel_progress: `查询 ${novelLabel(a.novel_id)} 的进度`,
    list_shared_characters: '列出共享角色池',
    introduce_shared_character: `把共享角色 ${a.shared_id || ''} 引入 ${novelLabel(a.novel_id)}`,
    update_outline: `修改 ${novelLabel(a.novel_id)} 剧情大纲：${(a.new_outline || '').slice(0, 24)}…`,
    update_concept: `更新 ${novelLabel(a.novel_id)} 灵感想法：${(a.new_concept || '').slice(0, 24)}…`,
    update_character: `修改 ${novelLabel(a.novel_id)} 角色「${a.name || ''}」`,
    request_revise: `让 ${novelLabel(a.novel_id)} AI 按"${(a.feedback || '').slice(0, 30)}…"修订方案`,
    request_generate_chapter: `让 ${novelLabel(a.novel_id)} 生成下一章`,
    request_revise_chapter: `让 ${novelLabel(a.novel_id)} 修改第 ${a.chapter_index} 章：${(a.instructions || '').slice(0, 30)}…`,
    request_generate_ideas: `用聊天完善好的想法生成一批灵感`,
    request_generate_plan: `创建《${a.title || '新书'}》并生成创作方案`,
    update_target_chapters: `把 ${novelLabel(a.novel_id)} 的目标章数改为 ${a.target_chapters} 章`,
    list_chapters: `查看 ${novelLabel(a.novel_id)} 的章节目录`,
    read_chapter: `阅读 ${novelLabel(a.novel_id)} 第 ${a.chapter_index} 章正文`,
    web_search: `联网搜索：${a.query || ''}`
  };
  return map[name] || name;
}

async function authorize(callId) {
  try {
    const r = await manager.authorize(callId);
    // v1.5.3：执行失败（executor 返回 error，如删除验证拒绝）不再弹"已授权执行"
    // ——此前 HTTP 200+成功提示但设定实际没改，完全静默失败
    if (r && r.ok === false) ElMessage.error(r.error || '执行失败，详情见对话消息');
    else ElMessage.success('已授权执行');
  }
  catch (e) { ElMessage.error(e.message); }
}

async function reject(callId) {
  try { await manager.reject(callId); }
  catch { /* ignore */ }
}

// 回车发送处理：默认 Enter 直接发；若用户设置 ctrlEnter 则 Enter 换行、Ctrl/Cmd+Enter 发送
function onKeydown(e) {
  const mode = sendMode();
  if (mode === 'ctrlEnter') {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send(); return; }
    return;  // 普通 Enter 走默认换行
  }
  // mode === 'enter'
  if (e.key === 'Enter' && !e.shiftKey && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send(); }
}
</script>

<template>
  <div class="chat-panel">
    <div class="chat-head">
      <div class="chat-title">
        <el-icon :size="16"><ChatDotRound /></el-icon>
        <span>总管 AI</span>
        <span class="chat-sub">最高权限 · 跨书管理</span>
      </div>
      <el-button link size="small" type="danger" @click="clear">
        <el-icon><Delete /></el-icon>
      </el-button>
    </div>

    <div class="chat-sessions">
      <el-button size="small" type="primary" plain class="new-task-btn" @click="newTask">
        <el-icon><Plus /></el-icon>&nbsp;新任务
      </el-button>
      <el-dropdown trigger="click" @command="switchTask">
        <span class="session-current">
          {{ currentSessionTitle }}<el class="session-arrow"><el-icon><ArrowDown /></el-icon></el>
        </span>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="s in manager.sessions" :key="s.id" :command="s.id"
              :class="{ 'session-active': s.id === manager.sessionId }">
              <div class="session-item">
                <span class="session-item-title">{{ s.title }}<em v-if="s.id === manager.sessionId">（当前）</em></span>
                <span class="session-item-ops">
                  <el-icon class="op-icon" @click.stop="renameTask(s)"><Edit /></el-icon>
                  <el-icon v-if="s.id !== 'default'" class="op-icon danger" @click.stop="deleteTask(s)"><Delete /></el-icon>
                </span>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <div ref="listEl" class="chat-list">
      <template v-for="(m, i) in manager.messages" :key="i">
        <div v-if="m.role === 'user'" class="msg user">
          <div class="bubble user-bubble">{{ m.content }}</div>
        </div>
        <div v-else-if="m.role === 'assistant'" class="msg ai">
          <div class="ai-avatar"><el-icon :size="13"><MagicStick /></el-icon></div>
          <div class="bubble ai-bubble">{{ m.content }}</div>
        </div>
        <div v-else-if="m.role === 'tool'" class="msg ai">
          <div class="ai-avatar tool-avatar"><el-icon :size="13"><Tools /></el-icon></div>
          <div class="bubble tool-bubble">
            <div class="tool-tag">{{ m.toolName || '工具' }} 返回 <span class="tool-toggle" @click="toggleTool(i)">{{ isToolExpanded(i) ? '收起' : '展开' }}</span></div>
            <pre v-if="isToolExpanded(i) || toolContentLines(m.content) <= 3" class="tool-result">{{ m.content }}</pre>
            <pre v-else class="tool-result collapsed">{{ (m.content || '').split('\n').slice(0, 3).join('\n') }}<span class="collapsed-hint">…（共 {{ toolContentLines(m.content) }} 行，点击展开）</span></pre>
          </div>
        </div>
      </template>
      <div v-if="manager.busy && !manager.replyStream" class="msg ai">
        <div class="ai-avatar"><el-icon :size="13"><MagicStick /></el-icon></div>
        <div class="bubble ai-bubble">
          <div class="manager-progress">
            <el-progress
              :percentage="manager.progress"
              :stroke-width="6"
              :show-text="false"
              class="progress-bar"
            />
            <span class="progress-text">{{ manager.statusText || '正在处理...' }}</span>
            <span v-if="manager.currentTool" class="progress-tool">正在执行: {{ manager.currentTool }}</span>
          </div>
        </div>
      </div>
      <!-- v1.4.156：r2 回复流式渲染——逐字蹦字+打字光标，长回复不再死等 -->
      <div v-else-if="manager.busy && manager.replyStream" class="msg ai">
        <div class="ai-avatar"><el-icon :size="13"><MagicStick /></el-icon></div>
        <div class="bubble ai-bubble">
          <div class="stream-text">{{ manager.replyStream }}<span class="stream-cursor">▊</span></div>
          <div class="stream-status">{{ manager.statusText || '正在回复…' }}</div>
        </div>
      </div>

      <!-- 待授权工具调用行动卡片 -->
      <div v-for="tc in manager.pendingToolCalls" :key="tc.id" class="pending-card">
        <div class="pending-icon"><el-icon><Tools /></el-icon></div>
        <div class="pending-body">
          <div class="pending-title">AI 准备执行操作</div>
          <div class="pending-desc">{{ toolDescription(tc.name, tc.args) }}</div>
          <div class="pending-args" v-if="Object.keys(tc.args || {}).length">
            <code v-for="(v, k) in tc.args" :key="k">{{ k }}: {{ String(v).slice(0, 40) }}</code>
          </div>
          <div class="pending-actions">
            <el-button size="small" type="primary" :loading="manager.authBusy" @click="authorize(tc.id)">授权执行</el-button>
            <el-button size="small" @click="reject(tc.id)">拒绝</el-button>
          </div>
        </div>
      </div>

      <el-empty
        v-if="!manager.messages.length && !manager.busy && !manager.pendingToolCalls.length"
        description="和总管 AI 聊天，它可查任意书进度、修改大纲/角色、触发修订"
        :image-size="70"
      />
    </div>

    <div class="quick-row">
      <el-tag
        v-for="(p, i) in quickPrompts"
        :key="i"
        class="quick-tag"
        effect="plain"
        @click="send(p)"
      >{{ p }}</el-tag>
    </div>

    <div class="chat-input">
      <el-input
        v-if="ready"
        v-model="input"
        type="textarea"
        :rows="2"
        resize="none"
        :placeholder="sendMode() === 'ctrlEnter' ? 'Ctrl/Cmd+Enter 发送，Enter 换行' : '回车直接发送，Shift+Enter 换行'"
        @keydown="onKeydown"
      />
      <div v-else class="chat-tip-banner">
        未配置大模型 API，请先到「设置」配置地址与密钥后再开始对话
      </div>
      <el-button
        type="primary"
        :loading="manager.busy"
        :disabled="!ready || !input.trim()"
        class="send-btn"
        @click="send()"
      >
        <el-icon><Promotion /></el-icon>
      </el-button>
    </div>
  </div>
</template>

<style scoped>
.chat-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 1px 3px rgba(20,24,80,.06);
  overflow: hidden;
}
.chat-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid #eef0f6;
}
.chat-sessions {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  border-bottom: 1px solid #eef0f6;
  background: #fafbfd;
}
.new-task-btn {
  flex-shrink: 0;
}
.session-current {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 220px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 13px;
  color: #5a5f72;
  cursor: pointer;
  outline: none;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid #e4e7f0;
  background: #fff;
}
.session-current:hover { color: #3b82f6; border-color: #c5dbff; }
.session-arrow { display: inline-flex; align-items: center; }
.session-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 180px;
  max-width: 260px;
}
.session-item-title {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.session-item-title em { font-style: normal; color: #3b82f6; font-size: 12px; }
.session-item-ops { display: inline-flex; gap: 8px; flex-shrink: 0; }
.op-icon { color: #9aa0b4; cursor: pointer; }
.op-icon:hover { color: #3b82f6; }
.op-icon.danger:hover { color: #f56c6c; }
.session-active { background: #f0f6ff; }
.chat-title { display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 14px; color: #1e1b4b; }
.chat-sub { font-size: 11px; color: #9ca3af; font-weight: 400; margin-left: 4px; }
.chat-list {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  background: #fafbff;
}
.msg { display: flex; margin-bottom: 12px; }
.msg.user { justify-content: flex-end; }
.msg.ai { justify-content: flex-start; align-items: flex-start; }
.bubble {
  max-width: 82%;
  padding: 10px 13px;
  border-radius: 12px;
  font-size: 13.5px;
  line-height: 1.75;
  white-space: pre-wrap;
  word-break: break-word;
}
.user-bubble {
  background: #4f46e5;
  color: #fff;
  border-top-right-radius: 3px;
}
.ai-bubble {
  background: #fff;
  border: 1px solid #e5e7f0;
  border-top-left-radius: 3px;
  color: #374151;
}
.ai-avatar {
  width: 24px; height: 24px;
  border-radius: 50%;
  background: #eef0ff;
  color: #4f46e5;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 8px;
  margin-top: 4px;
  flex-shrink: 0;
}
.tool-avatar { background: #fef3c7; color: #d97706; }
.tool-bubble {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #78350f;
  border-top-left-radius: 3px;
  font-size: 12px;
}
.tool-tag { font-weight: 700; font-size: 12.5px; color: #b45309; margin-bottom: 4px; display: flex; justify-content: space-between; align-items: center; }
.tool-toggle { font-weight: 400; color: #6366f1; cursor: pointer; padding: 0 4px; user-select: none; }
.tool-toggle:hover { color: #4f46e5; text-decoration: underline; }
.tool-result {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.7;
  max-height: 260px;
  overflow-y: auto;
}
.tool-result.collapsed { max-height: 68px; overflow: hidden; }
.collapsed-hint { display: block; color: #9ca3af; font-size: 12px; padding-top: 4px; }
.manager-progress {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 180px;
}
.progress-bar { width: 100%; }
.progress-text { font-size: 13px; color: #6b7280; }
.progress-tool { font-size: 12.5px; color: #9ca3af; font-style: italic; }
/* v1.4.156 流式回复气泡 */
.stream-text {
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
.stream-cursor {
  animation: stream-blink 0.9s step-start infinite;
  color: #8b5cf6;
  font-weight: bold;
}
@keyframes stream-blink { 50% { opacity: 0; } }
.stream-status { font-size: 12.5px; color: #9ca3af; margin-top: 6px; }
.pending-card {
  margin: 10px 0;
}
.pending-icon { width: 26px; height: 26px; border-radius: 50%; background: #fed7aa; color: #c2410c; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.pending-title { font-weight: 700; font-size: 13.5px; color: #9a3412; }
.pending-desc { font-size: 13.5px; color: #7c2d12; margin-top: 4px; line-height: 1.7; }
.pending-args { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px 8px; }
.pending-args code { font-size: 12.5px; padding: 2px 6px; background: #ffedd5; color: #9a3412; border-radius: 4px; }
.pending-actions { margin-top: 8px; display: flex; gap: 8px; }
.quick-row {
  display: flex;
  gap: 6px;
  padding: 8px 12px;
  overflow-x: auto;
  border-top: 1px solid #eef0f6;
  background: #fff;
}
.quick-tag {
  cursor: pointer;
  flex-shrink: 0;
  font-size: 12px;
}
.chat-input {
  display: flex;
  gap: 8px;
  padding: 10px 12px 12px;
  border-top: 1px solid #eef0f6;
  background: #fff;
}
.chat-input :deep(.el-textarea__inner) { font-size: 13.5px; }
.chat-tip-banner {
  flex: 1;
  align-self: stretch;
  display: flex;
  align-items: center;
  font-size: 12px;
  color: #9ca3af;
  background: #f5f6fd;
  border-radius: 8px;
  padding: 0 12px;
  height: 56px;
}
.send-btn { align-self: flex-end; height: 56px; }
</style>
