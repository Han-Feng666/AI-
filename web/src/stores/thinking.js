import { defineStore } from 'pinia';

// 会话与文本上限：限制内存占用与巨型 DOM 节点，避免长时间运行后思考面板越积越大、
// 每次增量渲染整段文本造成卡顿。超出时保留最近内容。
const MAX_SESSIONS = 20;
const MAX_TEXT_PER_SESSION = 40000;
function capText(t) {
  const s = typeof t === 'string' ? t : '';
  return s.length > MAX_TEXT_PER_SESSION ? s.slice(s.length - MAX_TEXT_PER_SESSION) : s;
}

// AI 思考过程：订阅 /api/thinking/stream SSE，
// 维护会话列表（新→旧），跟随最新会话；晚接入时靠服务端 snapshot 拿已有内容。
export const useThinkingStore = defineStore('thinking', {
  state: () => ({
    sessions: [],
    activeId: null,
    connected: false,
    _es: null
  }),
  getters: {
    active: (s) => s.sessions.find((x) => x.id === s.activeId) || s.sessions[0] || null
  },
  actions: {
    connect() {
      if (this._es) return;
      try {
        this._es = new EventSource('/api/thinking/stream');
      } catch {
        return;
      }
      this._es.onopen = () => { this.connected = true; };
      this._es.onerror = () => { this.connected = false; };
      this._es.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        this._handle(msg);
      };
    },
    // v1.4.114：关闭 SSE 连接并允许重连——原实现连接永不关闭，
    // 离开编辑器页面后连接与消息处理常驻（EventSource 还会自动重连）
    close() {
      if (this._es) {
        try { this._es.close(); } catch { /* 忽略 */ }
        this._es = null;
      }
      this.connected = false;
    },
    _handle(msg) {
      if (msg.type === 'snapshot') {
        this.sessions = [];
        if (msg.session) this.sessions.push({ ...msg.session, text: capText(msg.session.text) });
        for (const h of msg.history || []) {
          if (h.id !== msg.session?.id) this.sessions.push({ ...h, text: capText(h.text) });
        }
        if (this.sessions.length > MAX_SESSIONS) this.sessions.length = MAX_SESSIONS;
        this.activeId = msg.session?.id || this.sessions[0]?.id || null;
        return;
      }
      if (msg.type === 'think_start') {
        this.sessions.unshift({
          id: msg.id,
          label: msg.label,
          model: msg.model,
          text: '',
          status: 'thinking',
          startedAt: msg.startedAt,
          updatedAt: msg.startedAt
        });
        if (this.sessions.length > MAX_SESSIONS) this.sessions.length = MAX_SESSIONS;
        this.activeId = msg.id;
        return;
      }
      if (msg.type === 'think_delta') {
        const s = this.sessions.find((x) => x.id === msg.id);
        // 找不到会话时直接丢弃：正常链路 think_start 一定先于 delta 到达，
        // 自动重建会复活用户已清空/已淘汰的"幽灵"会话并抢占 activeId；
        // SSE 重连漏帧由服务端 snapshot 补齐
        if (!s) return;
        s.text = capText(s.text + msg.text);
        s.updatedAt = Date.now();
        return;
      }
      if (msg.type === 'think_end') {
        const s = this.sessions.find((x) => x.id === msg.id);
        if (s) {
          s.status = msg.status;
          s.updatedAt = msg.updatedAt || Date.now();
        }
      }
    },
    setActive(id) {
      this.activeId = id;
    },
    clear() {
      this.sessions = [];
      this.activeId = null;
    }
  }
});
