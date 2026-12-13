import { defineStore } from 'pinia';
import api from '../api';
import workspaceEventBus from '../utils/workspaceEventBus';

// Phase 6：总管 AI 独立 store —— 与 editor 分离，跨模型记忆持久在后端
// ChatPanel 不再被 store.busy 阻塞
export const useManagerStore = defineStore('manager', {
  state: () => ({
    messages: [],
    pendingToolCalls: [],   // 当前待授权工具调用列表
    busy: false,
    authBusy: false,
    replyStream: '',
    loadedNovelId: null,
    // v1.4.152 多任务会话：一个会话=一个任务，历史按会话隔离（切换话题点"新任务"）
    sessionId: 'default',
    sessions: [],
    progress: 0,            // 0-100，当前工作进度
    statusText: '',         // 当前状态描述
    currentTool: '',        // 当前正在执行的工具名
    // v1.4.151 聊天→生成闭环：授权 request_generate_ideas 后的粘性待办——
    // 灵感页与聊天页不同路由，事件可能丢（灵感页未挂载），跨路由粘性靠这里传递
    pendingInspiration: null
  }),

  getters: {
    hasPending: (s) => s.pendingToolCalls.length > 0,
    isWorking: (s) => s.busy || s.progress > 0
  },

  actions: {
    async load(novelId) {
      this.loadedNovelId = novelId;
      try {
        const r = await api.managerMessages(novelId, this.sessionId);
        this.messages = (r.messages || []).map((m) => ({
          role: m.role,
          content: m.content,
          toolName: m.tool_name,
          toolCallId: m.tool_call_id,
          createdAt: m.created_at
        }));
      } catch { /* ignore */ }
    },

    // v1.4.152 多任务会话：列出全部会话（按最近活跃排序）
    async loadSessions() {
      try {
        this.sessions = await api.managerSessions();
      } catch { /* ignore */ }
    },

    // 新任务：开全新会话（历史互不污染，聊新书/新点子从这开始）
    async newSession() {
      try {
        const s = await api.managerNewSession();
        this.sessionId = s.id;
        this.messages = [];
        this.pendingToolCalls = [];
        this.replyStream = '';
        await this.loadSessions();
        return s;
      } catch (e) {
        throw new Error('新建任务失败：' + e.message);
      }
    },

    // 切换回其它任务继续聊
    async switchSession(id) {
      if (!id || id === this.sessionId) return;
      this.sessionId = id;
      this.messages = [];
      this.pendingToolCalls = [];
      this.replyStream = '';
      await this.load(this.loadedNovelId);
    },

    async renameSession(id, title) {
      try {
        await api.managerRenameSession(id, title);
        await this.loadSessions();
      } catch (e) {
        throw new Error('重命名失败：' + e.message);
      }
    },

    async deleteSession(id) {
      if (id === 'default') throw new Error('默认任务不可删除');
      try {
        await api.managerDeleteSession(id);
        if (id === this.sessionId) await this.switchSession('default');
        await this.loadSessions();
      } catch (e) {
        throw new Error('删除失败：' + e.message);
      }
    },

    clearLocal() {
      this.messages = [];
      this.pendingToolCalls = [];
      this.replyStream = '';
      this.busy = false;
      this.progress = 0;
      this.statusText = '';
      this.currentTool = '';
    },

    // 发送对话：调 POST /manager/chat（非流式）
    // 同时再把 ChatPanel 老的 store.sendChat 路径继续兼容
    async send(content, novelId) {
      if (this.busy) return;
      const text = String(content || '').trim();
      if (!text) return;
      // 同步 loadedNovelId 防止 watch 异步延迟导致 same 判断失败
      if (novelId != null && this.loadedNovelId !== novelId) {
        this.loadedNovelId = novelId;
      }
      const originId = this.loadedNovelId;
      this.busy = true;
      this.replyStream = '';
      this.progress = 15;
      this.statusText = '正在思考...';
      // optimistic user
      this.messages.push({ role: 'user', content: text });
      try {
        this.progress = 30;
        // v1.4.156：SSE 流式消费——status 事件实时刷状态条（啃书等长操作可见），
        // delta 逐字渲染回复，done 返回 { reply, toolCalls, pendingToolCalls }
        const r = await api.managerChat(novelId, { content: text, novel_id: novelId, session_id: this.sessionId }, {
          onStatus: (msg) => {
            if (!msg) return;
            this.statusText = msg;
            if (this.progress < 55) this.progress = 55;
          },
          onDelta: (d) => {
            // v1.4.160（审查 #9）：replyStream 上限 40000 字（thinking.js capText 同款）——
            // 无上限时超长回复全量重渲染，界面卡死
            const cur = this.replyStream;
            this.replyStream = cur.length > 40000 ? `${cur.slice(-40000)}…` : cur + d;
            if (this.progress < 80) this.progress = 80;
          }
        });
        // v1.4.160（审查 #10）：切书不丢回复——会话消息流本就跨书连续（按 session_id
        // 加载），此前 same=false 时回复被静默丢弃，用户看着窗口回复凭空消失
        // （切回/刷新才能找回）。改为始终 push
        if (r.reply) {
          this.messages.push({ role: 'assistant', content: r.reply });
        }
        if (Array.isArray(r.pendingToolCalls) && r.pendingToolCalls.length) {
          this.pendingToolCalls.push(...r.pendingToolCalls);
        }
        this.progress = 100;
        this.statusText = '';
        this.replyStream = '';
        return r;
      } catch (e) {
        this.messages.push({ role: 'assistant', content: '出错了：' + e.message });
        this.progress = 0;
        this.statusText = '';
        this.replyStream = '';
        throw e;
      } finally {
        // v1.4.114：busy 是全局互斥锁，与当前加载的是哪本书无关——
        // 原实现按 loadedNovelId===originId 才复位，请求期间切书会让 busy 永远为 true，
        // AI 助手面板此后永久转圈无法再发消息
        this.busy = false;
      }
    },

    async authorize(callId) {
      // v1.4.160（审查 #3）：授权防重复点击——双击会发两次 authorize 请求，
      // 联动事件也触发两次（request_generate_plan 链路会建出两本书）
      if (this.authBusy) return;
      this.authBusy = true;
      try {
        return await this._authorize(callId);
      } finally {
        this.authBusy = false;
      }
    },

    async _authorize(callId) {
      try {
        const meta = this.pendingToolCalls.find((c) => c.id === callId);
        this.currentTool = meta?.name || '';
        this.progress = 50;
        this.statusText = `正在执行: ${this.currentTool}`;
        const r = await api.managerAuthorize(callId);
        const args = meta?.args || {};
        this.messages.push({ role: 'tool', content: JSON.stringify(r.result || {}), toolName: meta?.name });
        // v1.5.3：授权执行后总管的确认汇报（后端把执行结果回喂总管生成的回复）——
        // 此前授权完总管毫无动静，用户以为"没开始修改"
        if (r.reply) {
          this.messages.push({ role: 'assistant', content: r.reply });
        }
        this.pendingToolCalls = this.pendingToolCalls.filter((c) => c.id !== callId);
        this.progress = 100;
        this.currentTool = '';
        this.statusText = '';
        // Phase 10：联动总线——授权执行落库后通知工作区 store 刷新
        // v1.5.8（用户实报"授权了但设定方案没改"）：v1.5.3 加 r.reply 展示时误把
        // return r; 插在事件链前，emit 全成死代码——执行已落库但界面不刷新，
        // 用户看到的就是"授权了没修改"。return 移回 emit 链之后
        if (meta?.name === 'update_outline' && args.novel_id) {
          workspaceEventBus.emit('novel:outlineUpdated', { novelId: Number(args.novel_id) });
        } else if (meta?.name === 'update_concept' && args.novel_id) {
          // v1.4.158：灵感想法也是 novels 表字段，编辑器刷新即可带动创作设置页灵感框同步
          workspaceEventBus.emit('novel:outlineUpdated', { novelId: Number(args.novel_id) });
        } else if (meta?.name === 'update_target_chapters' && args.novel_id) {
          // v1.4.152：目标章数已落库，编辑页刷新 novel 显示（章节列表/进度条按新目标走）
          workspaceEventBus.emit('novel:outlineUpdated', { novelId: Number(args.novel_id) });
        } else if (meta?.name === 'update_character' && args.novel_id) {
          workspaceEventBus.emit('novel:characterUpdated', { novelId: Number(args.novel_id), name: args.name });
        } else if (meta?.name === 'request_revise') {
          workspaceEventBus.emit('novel:reviseRequested', { novelId: Number(args.novel_id), feedback: args.feedback });
        } else if (meta?.name === 'request_generate_chapter') {
          workspaceEventBus.emit('novel:generateChapterRequested', { novelId: Number(args.novel_id) });
        } else if (meta?.name === 'request_revise_chapter') {
          workspaceEventBus.emit('novel:reviseChapterRequested', { novelId: Number(args.novel_id), chapterIndex: Number(args.chapter_index), instructions: args.instructions });
        } else if (meta?.name === 'request_generate_ideas') {
          // v1.4.151 聊天→生成闭环：灵感页在别的路由，用粘性待办传递（事件留给恰好激活的灵感页即时消费）
          this.pendingInspiration = { type: 'ideas', seed: args.seed || '', genres: Array.isArray(args.genres) ? args.genres : [], at: Date.now() };
          workspaceEventBus.emit('inspiration:ideasRequested', this.pendingInspiration);
        } else if (meta?.name === 'request_generate_plan') {
          // 建书+方案生成在编辑页闭环（ChatPanel 自己监听处理），事件即可
          // targetChapters：作者聊天中定下的目标章节数（一两千章超长篇不再被压成 20）
          workspaceEventBus.emit('inspiration:planRequested', { seed: args.seed || '', title: args.title || '', genres: Array.isArray(args.genres) ? args.genres : [], targetChapters: Number(args.target_chapters) || 0 });
        }
        return r;
      } catch (e) {
        this.messages.push({ role: 'assistant', content: '授权失败：' + e.message });
        this.progress = 0;
        this.currentTool = '';
        this.statusText = '';
        throw e;
      }
    },

    async clear(novelId) {
      try {
        await api.managerClear(novelId, this.sessionId);
      } catch (e) {
        throw new Error('清空失败：' + e.message);
      }
    },

    async reject(callId) {
      try {
        await api.managerReject(callId);
        this.messages.push({ role: 'tool', content: JSON.stringify({ rejected: true }), toolName: this.pendingToolCalls.find((c) => c.id === callId)?.name });
        this.pendingToolCalls = this.pendingToolCalls.filter((c) => c.id !== callId);
      } catch (e) {
        // v1.4.160（审查 #16）：拒绝失败保留待授权项——服务端该调用仍是 pending，
        // UI 移除会误导用户（以为已拒绝），后续行为与预期脱节
        this.messages.push({ role: 'assistant', content: '拒绝失败：' + e.message + '（该操作仍待授权，请重试）' });
      }
    }
  }
});
