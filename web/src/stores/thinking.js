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
    // v1.5.4（用户实报"查看前几轮思考过程，结果还是显示思考中"）：
    // 跟随最新标志。此前 think_start/snapshot 无条件把 activeId 拉回最新轮——
    // 生成流程的质检/续写循环连续开新思考会话，用户切到历史轮查看时每次都被
    // 拉回正在思考的新轮，历史轮永远"看不到"。用户手动选历史轮后停止跟随，
    // 选回最新轮（或清空）恢复跟随
    followLatest: true,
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
        const prevActiveId = this.activeId;
        const prevFollow = this.followLatest;
        this.sessions = [];
        if (msg.session) this.sessions.push({ ...msg.session, text: capText(msg.session.text) });
        for (const h of msg.history || []) {
          if (h.id !== msg.session?.id) this.sessions.push({ ...h, text: capText(h.text) });
        }
        if (this.sessions.length > MAX_SESSIONS) this.sessions.length = MAX_SESSIONS;
        // v1.5.4：重连 snapshot 不打断用户正在查看的历史轮——用户已选会话仍在
        // 列表中且未跟随最新时保持原选择（此前无条件拉回当前活跃轮）
        const keep = !prevFollow && prevActiveId && this.sessions.some((x) => x.id === prevActiveId);
        this.activeId = keep ? prevActiveId : (msg.session?.id || this.sessions[0]?.id || null);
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
        // v1.5.4：仅跟随模式下才切到新会话——用户停在前几轮时新会话静默入列，
        // 下拉列表里可见但不抢占视图
        if (this.followLatest) this.activeId = msg.id;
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
      // v1.5.4：选回最新轮（或无选择）恢复跟随；选历史轮停止跟随
      this.followLatest = !id || id === (this.sessions[0]?.id ?? null);
    },
    clear() {
      this.sessions = [];
      this.activeId = null;
      this.followLatest = true;
    }
  }
});
