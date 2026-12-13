import axios from 'axios';

const http = axios.create({
  baseURL: '/api',
  timeout: 120000
});

http.interceptors.response.use(
  (r) => r.data,
  (err) => {
    const msg = err?.response?.data?.error || err.message || '请求失败';
    return Promise.reject(new Error(msg));
  }
);

// 流式请求：解析后端 SSE，返回 AbortController 以便取消
export async function streamRequest(url, body, { onStatus, onDelta, onError, onProgress, onReset, onEvent, idleTimeout = 300000 } = {}) {
  const ctrl = new AbortController();
  let timer;
  let idleAborted = false;
  const resetTimer = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      idleAborted = true;
      ctrl.abort();
    }, idleTimeout);
  };
  resetTimer();
  let resp;
  try {
    resp = await fetch(`/api${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(idleAborted ? '请求超时，请重试' : '已停止');
    throw new Error('网络请求失败，请检查后端服务是否运行');
  }

  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    try {
      const j = await resp.json();
      msg = j.error || msg;
    } catch { /* ignore */ }
    throw new Error(msg);
  }

  if (!resp.body) {
    clearTimeout(timer);
    throw new Error('响应内容为空');
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let doneReceived = false;
  let errorReceived = false;
  let lastErrorMessage = '';
  const cleanup = () => clearTimeout(timer);

  const parse = async () => {
    try {
      while (true) {
        let chunk;
        try {
          chunk = await reader.read();
        } catch (e) {
          if (e.name === 'AbortError') throw new Error(idleAborted ? '请求超时，请重试' : '已停止');
          throw new Error('连接中断');
        }
        resetTimer();
        const { done, value } = chunk;
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const t = line.trim();
          if (!t.startsWith('data:')) {
            // 非 data 行（如 :keepalive 心跳注释）也重置定时器，避免 idle 超时误杀
            resetTimer();
            continue;
          }
          let obj;
          try {
            obj = JSON.parse(t.slice(5).trim());
          } catch { continue; }
          if (obj.type === 'done') { doneReceived = true; try { reader.cancel(); } catch { /* v1.4.160 done 后关流防半开连接 */ } return obj.data; }
          if (obj.type === 'status' && onStatus) onStatus(obj.message);
          else if (obj.type === 'delta' && onDelta) onDelta(obj.content);
          else if (obj.type === 'progress' && onProgress) onProgress(obj.progress, obj.message);
          // v1.4.113：错误事件必须始终记录（无论调用方是否传 onError），流结束没有 done 时要抛真实原因，
          // 否则失败会被上层当成功处理（本地模型失败仍提示"生成完成"、聊天报"连接中断"掩盖真实原因）
          else if (obj.type === 'error') { errorReceived = true; if (obj.message) lastErrorMessage = obj.message; if (onError) onError(obj.message); }
          else if (obj.type === 'reset' && onReset) onReset();
          else if (obj.type === 'aborted') throw new Error('已停止');
          else if (onEvent) onEvent(obj);
        }
      }
      // 尾行 flush：最后一帧若以无换行的残余字节结束，这里补一次解析，防止丢帧
      const tail = buffer.trim();
      if (tail.startsWith('data:')) {
        try {
          const obj = JSON.parse(tail.slice(5).trim());
          if (obj.type === 'done') { doneReceived = true; try { reader.cancel(); } catch { /* v1.4.160 done 后关流防半开连接 */ } return obj.data; }
          if (obj.type === 'status' && onStatus) onStatus(obj.message);
          else if (obj.type === 'delta' && onDelta) onDelta(obj.content);
          else if (obj.type === 'progress' && onProgress) onProgress(obj.progress, obj.message);
          else if (obj.type === 'error') { errorReceived = true; if (obj.message) lastErrorMessage = obj.message; if (onError) onError(obj.message); }
          else if (obj.type === 'reset' && onReset) onReset();
          else if (obj.type === 'aborted') throw new Error('已停止');
          else if (onEvent) onEvent(obj);
        } catch { /* 残余字节不完整，忽略 */ }
      }
      if (!doneReceived) {
        if (ctrl.signal.aborted) throw new Error(idleAborted ? '请求超时，请重试' : '已停止');
        if (errorReceived) throw new Error(lastErrorMessage || '生成失败');
        throw new Error('连接中断');
      }
    } finally {
      cleanup();
    }
  };

  const promise = parse();
  promise.abort = () => {
    clearTimeout(timer);
    // 先 abort 再 cancel：顺序颠倒会让挂起的 read() 以 done 正常返回，
    // 导致停止被误报为"连接中断"（editor 多处按 message==='已停止' 判定）
    ctrl.abort();
    try { reader.cancel(); } catch { /* ignore */ }
  };
  return promise;
}

export const api = {
  // 小说
  listNovels: () => http.get('/novels'),
  getNovel: (id) => http.get(`/novels/${id}`),
  createNovel: (data) => http.post('/novels', data),
  updateNovel: (id, data) => http.put(`/novels/${id}`, data),
  deleteNovel: (id) => http.delete(`/novels/${id}`),

  // 大纲
  generatePlan: (id, data, handlers) => streamRequest(`/novels/${id}/plan`, data, handlers),
  getPlanProgress: (id) => http.get(`/novels/${id}/plan/progress`),
  revisePlan: (id, data, handlers) => streamRequest(`/novels/${id}/plan/revise`, data, handlers),

  // 方案版本化（Phase 3）
  listPlanVersions: (id) => http.get(`/novels/${id}/plan/versions`),
  getPendingPlan: (id) => http.get(`/novels/${id}/plan/pending`),
  acceptPlanVersion: (id, vid) => http.post(`/novels/${id}/plan/versions/${vid}/accept`),
  rollbackPlanVersion: (id, vid) => http.post(`/novels/${id}/plan/versions/${vid}/rollback`),
  getPlanDraft: (id) => http.get(`/novels/${id}/plan/draft`),
  savePlanDraft: (id, data) => http.put(`/novels/${id}/plan/draft`, data),

  // 生成任务 Job（Phase 2）
  getActiveJob: (id) => http.get(`/novels/${id}/job`).then((r) => ({ ...r.job, age_minutes: r.age_minutes })),
  listActiveJobs: () => http.get('/jobs/active').then((r) => r.jobs),
  abortJob: (id) => http.post(`/novels/${id}/job/abort`).then((r) => r.job),

  // Manager 总管 AI（Phase 5 / Phase 6 / v1.4.152 多任务会话）
  // v1.4.156：SSE 化（原 http.post 一次性返回，总管啃书/思考全程黑盒）
  managerChat: (novelId, body, handlers) => streamRequest('/manager/chat', body, { idleTimeout: 300000, ...handlers }),
  managerAuthorize: (callId) => http.post(`/manager/tool/${callId}/authorize`),
  managerReject: (callId) => http.post(`/manager/tool/${callId}/reject`),
  managerMessages: (novelId, sessionId) => http.get('/manager/messages', { params: { novel_id: novelId || undefined, session_id: sessionId || undefined } }),
  managerClear: (novelId, sessionId) => http.delete('/manager/messages', { params: { novel_id: novelId || undefined, session_id: sessionId || undefined } }),
  managerSessions: () => http.get('/manager/sessions').then((r) => r.sessions),
  managerNewSession: (title) => http.post('/manager/sessions', { title }),
  managerRenameSession: (id, title) => http.post(`/manager/sessions/${id}/rename`, { title }),
  managerDeleteSession: (id) => http.delete(`/manager/sessions/${id}`),

  // Phase 8：关系节点坐标
  getRelNodes: (id) => http.get(`/novels/${id}/relationship-nodes`).then((r) => r.nodes),
  saveRelNode: (id, cid, x, y) => http.put(`/novels/${id}/relationship-nodes/${cid}`, { x, y }),
  saveRelNodes: (id, nodes) => http.put(`/novels/${id}/relationship-nodes`, { nodes }),

  // 共享角色池（Phase 增强 1）
  listSharedCharacters: () => http.get('/shared-characters').then((r) => r.characters),
  createSharedCharacter: (body) => http.post('/shared-characters', body),
  updateSharedCharacter: (sid, body) => http.put(`/shared-characters/${sid}`, body),
  deleteSharedCharacter: (sid) => http.delete(`/shared-characters/${sid}`),
  introduceSharedCharacter: (novelId, sid) => http.post(`/novels/${novelId}/shared-characters/${sid}/introduce`),
  promoteToShared: (novelId, cid) => http.post(`/novels/${novelId}/characters/${cid}/promote`).then((r) => r),

  // Manager 长期记忆（Phase 增强 2）
  listManagerMemory: (novelId) => http.get('/manager/memory', { params: { novel_id: novelId || undefined } }).then((r) => r.memories),
  createManagerMemory: (body) => http.post('/manager/memory', body),
  updateManagerMemory: (mid, body) => http.put(`/manager/memory/${mid}`, body),
  deleteManagerMemory: (mid) => http.delete(`/manager/memory/${mid}`),

  // 章节
  getChapters: (id) => http.get(`/novels/${id}/chapters`),
  getChapter: (id, idx) => http.get(`/novels/${id}/chapters/${idx}`),
  // v1.4.114：跨章节全局搜索
  searchChapters: (id, q, limit) => http.get(`/novels/${id}/chapters/search`, { params: { q, limit }, timeout: 20000 }),
  updateChapter: (id, idx, data) => http.put(`/novels/${id}/chapters/${idx}`, data),
  deleteChapter: (id, idx) => http.delete(`/novels/${id}/chapters/${idx}`),
  generateChapter: (id, data, handlers) => streamRequest(`/novels/${id}/chapters/generate`, data, { ...handlers, idleTimeout: 300000 }),
  batchStart: (id, total) => http.post(`/novels/${id}/chapters/batch/start`, { total }),
  batchProgress: (id, action, done) => http.post(`/novels/${id}/chapters/batch/progress`, { action, done }),
  batchState: (id) => http.get(`/novels/${id}/chapters/batch/state`),
  polishChapter: (id, idx, handlers) => streamRequest(`/novels/${id}/chapters/${idx}/polish`, {}, { ...handlers, idleTimeout: 300000 }),
  reviseChapter: (id, idx, instructions, handlers) => streamRequest(`/novels/${id}/chapters/${idx}/revise`, { instructions }, { ...handlers, idleTimeout: 300000 }),

   // 导出
   exportNovel: (id) => http.get(`/novels/${id}/export`, { responseType: 'text' }),

   // 角色
  getCharacters: (id) => http.get(`/novels/${id}/characters`),
  createCharacter: (id, data) => http.post(`/novels/${id}/characters`, data),
  updateCharacter: (id, cid, data) => http.put(`/novels/${id}/characters/${cid}`, data),
  deleteCharacter: (id, cid) => http.delete(`/novels/${id}/characters/${cid}`),
  analyzeCharacters: (id) => http.post(`/novels/${id}/characters/analyze`),

  // 势力
  getFactions: (id) => http.get(`/novels/${id}/factions`),
  createFaction: (id, data) => http.post(`/novels/${id}/factions`, data),
  updateFaction: (id, fid, data) => http.put(`/novels/${id}/factions/${fid}`, data),
  deleteFaction: (id, fid) => http.delete(`/novels/${id}/factions/${fid}`),

  // 关系
  getRelationships: (id) => http.get(`/novels/${id}/relationships`),
  createRelationship: (id, data) => http.post(`/novels/${id}/relationships`, data),
  updateRelationship: (id, rid, data) => http.put(`/novels/${id}/relationships/${rid}`, data),
  deleteRelationship: (id, rid) => http.delete(`/novels/${id}/relationships/${rid}`),

  // 伏笔追踪
  getForeshadowings: (id) => http.get(`/novels/${id}/foreshadowings`),
  createForeshadowing: (id, data) => http.post(`/novels/${id}/foreshadowings`, data),
  updateForeshadowing: (id, fid, data) => http.put(`/novels/${id}/foreshadowings/${fid}`, data),
  deleteForeshadowing: (id, fid) => http.delete(`/novels/${id}/foreshadowings/${fid}`),
  analyzeForeshadowings: (id) => http.post(`/novels/${id}/foreshadowings/analyze`),
  // 逾期伏笔（v1.4.106 D3）：超过预计回收章节仍未回收的伏笔清单
  getOverdueForeshadows: (id) => http.get(`/novels/${id}/foreshadows/overdue`),
  // 世界观硬矛盾检测（v1.4.106 D4）：AI 逐条比对设定，找出互相冲突的条目
  detectWorldConflicts: (id) => http.post(`/novels/${id}/world-conflicts`),
  // 质量指标（v1.4.106 C4/C3）：逐章生成质量与整体统计
  getQualityMetrics: (id) => http.get(`/novels/${id}/quality-metrics`),

  // AI 味检测 / 文风基准
  detectChapter: (id, idx) => http.post(`/novels/${id}/chapters/${idx}/detect`),
  extractStyle: (id) => http.post(`/novels/${id}/extract-style`),
  getAiTrend: (id) => http.get(`/novels/${id}/ai-trend`),
  saveStyleSamples: (id, samples) => http.post(`/novels/${id}/style-samples`, { samples }),

  // 生成质量观测（Phase 增强 3）
  getGenerationStats: () => http.get('/stats/generation'),
  getAiDetectStats: () => http.get('/stats/ai-detect'),

  // 世界观设定
  getWorldSettings: (id) => http.get(`/novels/${id}/world-settings`),
  createWorldSetting: (id, data) => http.post(`/novels/${id}/world-settings`, data),
  updateWorldSetting: (id, sid, data) => http.put(`/novels/${id}/world-settings/${sid}`, data),
  deleteWorldSetting: (id, sid) => http.delete(`/novels/${id}/world-settings/${sid}`),
  importWorldSettingsFromPlan: (id) => http.post(`/novels/${id}/world-settings/import-from-plan`),

  // 章节历史备份
  getBackups: (id, idx) => http.get(`/novels/${id}/chapters/${idx}/backups`),
  restoreBackup: (id, idx, bid) => http.post(`/novels/${id}/chapters/${idx}/backups/${bid}/restore`),

  // 上下文压缩
  compressContext: (id, handlers) => streamRequest(`/novels/${id}/compress`, {}, handlers),
  restoreContext: (id) => http.post(`/novels/${id}/compress/restore`),
  getContextReport: (id) => http.get(`/novels/${id}/context-report`),

  // 风格库
  listStyles: () => http.get('/styles'),
  getStyle: (id) => http.get(`/styles/${id}`),
  createStyle: (data, handlers) => streamRequest('/styles', data, handlers),
  updateStyle: (id, data) => http.put(`/styles/${id}`, data),
  deleteStyle: (id) => http.delete(`/styles/${id}`),
  getStyleSlices: (id, tag) => http.get(`/styles/${id}/slices`, { params: tag ? { tag } : {} }),
  retagStyle: (id, handlers) => streamRequest(`/styles/${id}/retag`, {}, handlers),

  // 风格 DNA 偏差与重润
  polishByDNA: (id, idx, handlers) => streamRequest(`/novels/${id}/chapters/${idx}/polish-by-dna`, {}, { ...handlers, idleTimeout: 600000 }),

  // 灵感生成器：按题材+风格批量产出小说创意大纲
  generateIdeas: (data, handlers) => streamRequest('/ideas', data, handlers),
  // 断线续跑：凭 requestId 查询灵感生成运行状态与结果
  getIdeaRun: (requestId) => http.get(`/ideas/result/${encodeURIComponent(requestId)}`),
  abortIdeaRun: (requestId) => http.post(`/ideas/abort/${encodeURIComponent(requestId)}`),
  // 定制面板：AI 按题材/风格为「主角信息/剧情走向」字段生成候选建议
  getIdeaSuggestions: (data) => http.post('/ideas/suggestions', data, { timeout: 180000 }),

  // 设置
  getSettings: () => http.get('/settings'),
  saveSettings: (data) => http.put('/settings', data),
  testLLM: (llm_config) => http.post('/settings/test', { llm_config }, { timeout: 180000 }),
  fetchModels: (llm_config) => http.post('/settings/models', { llm_config }),

  // LLM 预设
  getLLMPresets: () => http.get('/settings/llm-presets').then((r) => r.presets),
  saveLLMPreset: (name, llm_config) => http.post('/settings/llm-presets', { name, llm_config }),
  updateLLMPreset: (pid, data) => http.put(`/settings/llm-presets/${pid}`, data),
  deleteLLMPreset: (pid) => http.delete(`/settings/llm-presets/${pid}`),
  applyLLMPreset: (pid) => http.post(`/settings/llm-presets/${pid}/apply`).then((r) => r.llm_config),

  // 多 AI 大模型（同时启用多个，按任务路由）
  getLLMModels: () => http.get('/settings/llm-models'),
  createLLMModel: (model) => http.post('/settings/llm-models', model),
  updateLLMModel: (mid, patch) => http.put(`/settings/llm-models/${mid}`, patch),
  deleteLLMModel: (mid) => http.delete(`/settings/llm-models/${mid}`),
  testLLMRoute: (task) => http.post('/settings/llm-models/route-test', { task }, { timeout: 180000 }),
  healthCheckModel: (mid) => http.post(`/settings/llm-models/${mid}/health-check`, {}, { timeout: 20000 }),

  // 技能库
  listSkills: () => http.get('/skills'),
  getSkill: (id) => http.get(`/skills/${id}`),
  createSkill: (data) => http.post('/skills', data),
  importSkills: (files) => http.post('/skills/import', { files }),
  updateSkill: (id, data) => http.put(`/skills/${id}`, data),
  deleteSkill: (id) => http.delete(`/skills/${id}`),
  getGlobalSkills: () => http.get('/skills/global'),
  setGlobalSkills: (ids) => http.put('/skills/global', { ids }),

  // v1.5.0 插件市场
  listMarketSources: () => http.get('/plugin-market/sources'),
  addMarketSource: (data) => http.post('/plugin-market/sources', data),
  updateMarketSource: (id, data) => http.put(`/plugin-market/sources/${id}`, data),
  removeMarketSource: (id) => http.delete(`/plugin-market/sources/${id}`),
  refreshMarketSource: (id) => http.post(`/plugin-market/sources/${id}/refresh`),
  listMarketPlugins: (params) => http.get('/plugin-market/plugins', { params }),
  listInstalledPlugins: () => http.get('/plugin-market/installed'),
  marketPluginDetail: (sid, pid) => http.get(`/plugin-market/plugins/${sid}/${encodeURIComponent(pid)}`),
  installMarketPlugin: (sourceId, pluginId) => http.post('/plugin-market/install', { sourceId, pluginId }),
  uninstallMarketPlugin: (pluginId) => http.post('/plugin-market/uninstall', { pluginId }),

  // v1.5.0 毒点规则
  listPoisonRules: () => http.get('/poison-rules'),
  createPoisonRule: (data) => http.post('/poison-rules', data),
  updatePoisonRule: (id, data) => http.put(`/poison-rules/${id}`, data),
  deletePoisonRule: (id) => http.delete(`/poison-rules/${id}`),

  // 知识学习库
  importKnowledge: (data, handlers) => streamRequest('/knowledge/import', data, handlers),
  listKnowledge: (genre) => http.get('/knowledge/corpora', { params: genre ? { genre } : {} }),
  getKnowledge: (id) => http.get(`/knowledge/corpora/${id}`),
  getKnowledgeSamples: (id) => http.get(`/knowledge/corpora/${id}/samples`),
  getKnowledgeSlices: (id, tag) => http.get(`/knowledge/corpora/${id}/slices`, { params: tag ? { tag } : {} }),
  retagKnowledge: (id, handlers) => streamRequest(`/knowledge/corpora/${id}/retag`, {}, handlers),
  deleteKnowledge: (id) => http.delete(`/knowledge/corpora/${id}`),
  listKnowledgeByGenres: (genres) => http.get('/knowledge/by-genres', { params: { genres } }),
  relearnKnowledge: (id, handlers) => streamRequest(`/knowledge/corpora/${id}/relearn`, {}, handlers),
  deriveStyleFromKnowledge: (id, handlers) => streamRequest(`/knowledge/corpora/${id}/derive-style`, {}, handlers),
  exportKnowledgeUrl: (id) => `${http.defaults.baseURL}/knowledge/corpora/${id}/export`,

  // 番茄小说批量导入
  parseFanqieInputs: (inputs) => http.post('/import/fanqie/parse', { inputs }, { timeout: 120000 }),
  createFanqieBatch: (items, target, genre) => http.post('/import/fanqie/batch', { items, target, genre }),
  getFanqieJobs: () => http.get('/import/fanqie/jobs'),
  cancelFanqieJobs: () => http.post('/import/fanqie/cancel'),
  retryFanqieJob: (id) => http.post(`/import/fanqie/jobs/${id}/retry`),
  deleteFanqieJob: (id) => http.delete(`/import/fanqie/jobs/${id}`),

  // 书源（Legado 兼容）导入与搜索
  importSources: (json) => http.post('/sources', { json }, { timeout: 30000 }),
  listSources: () => http.get('/sources'),
  updateSource: (id, status) => http.patch(`/sources/${id}`, { status }),
  deleteSource: (id) => http.delete(`/sources/${id}`),
  searchSources: (keyword) => http.post('/sources/search', { keyword }, { timeout: 300000 }),
  importFromSource: (payload) => http.post('/import/source', payload),
  // v1.4.138 书城：书源分类浏览（Legado exploreUrl 发现规则）
  exploreCategories: (sourceId) => http.post(`/sources/${sourceId}/explore`, {}),
  exploreBooks: (sourceId, url, page) => http.post(`/sources/${sourceId}/explore/list`, { url, page }, { timeout: 60000 }),

  // 本地大模型
  getLocalModelStatus: () => http.get('/local-model/status'),
  detectOllama: () => http.post('/local-model/detect-ollama', {}),
  setOllamaUrl: (url) => http.post('/local-model/ollama/url', { url }),
  selectOllamaModel: (model, url) => http.post('/local-model/ollama/select', { model, url }),
  setLocalMode: (mode) => http.post('/local-model/mode', { mode }),
  setHfEndpoint: (endpoint) => http.post('/local-model/hf-endpoint', { endpoint }),
  offlineLearnCorpus: (id) => http.post(`/knowledge/corpora/${id}/offline-learn`, {}),
  autoLearn: (novelId) => http.post('/local-model/auto-learn', { novelId }),

  // 自主学习系统
  startAutoLearn: () => http.post('/local-model/auto-learn/start', {}),
  stopAutoLearn: () => http.post('/local-model/auto-learn/stop', {}),
  getAutoLearnStatus: () => http.get('/local-model/auto-learn/status'),
  triggerPendingTasks: () => http.post('/local-model/auto-learn/trigger', {}),
  enqueueAutoLearnTask: (task) => http.post('/local-model/auto-learn/enqueue', task),

  // 本地知识图谱
  getKnowledgeGraph: (novelId) => http.get(`/knowledge-graph/${novelId}`),
  analyzeTextGraph: (text) => http.post('/knowledge-graph/analyze', { text }),

  // RAG 缓存
  getRagCacheStatus: (novelId) => http.get(`/rag-cache/${novelId}`),
  clearRagCache: () => http.post('/rag-cache/clear', {}),
  searchRag: (novelId, query, topK) => http.post('/rag-cache/search', { novelId, query, topK }),

  // 本地对话测试
  localChatTest: (messages, sessionKey) => http.post('/local-model/chat-test', { messages, sessionKey }, { timeout: 180000 }),

  // Ollama 内置安装器
  getOllamaInstallStatus: () => http.get('/ollama-installer/status'),
  getRecommendedModels: () => http.get('/ollama-installer/models'),
  installOllama: () => http.post('/ollama-installer/install', {}),
  pullModel: (model) => http.post('/ollama-installer/pull', { model }),

  // 内置推理引擎（transformers.js）
  getTransformersStatus: () => http.get('/transformers/status'),
  getBuiltinModels: () => http.get('/transformers/models'),
  installTransformers: (model, handlers) =>
    streamRequest('/transformers/install', { model }, handlers),

  // 本地模型生成章节（离线模式）
  localGenerateChapter: (novelId, chapterNumber, targetWords, handlers) =>
    streamRequest(`/local-model/generate-chapter`, { novelId, chapterNumber, targetWords }, handlers),

  // 取名系统
  namegen: (genre, type = 'character', count = 5) => http.get(`/namegen`, { params: { genre, type, count } }),
  namegenAI: (genre, type, count, context) => http.post('/namegen/ai', { genre, type, count, context }),

  // 章节大纲细化（场景级 beat）
  getChapterBeats: (novelId, chapterIndex) => http.post(`/novels/${novelId}/chapters/${chapterIndex}/beats`, {}),

  // 章节摘要自动生成
  autoSummary: (novelId, chapterIndex) => http.post(`/novels/${novelId}/chapters/${chapterIndex}/auto-summary`, {}),

  // 情节连贯性检查
  consistencyCheck: (novelId, chapterIndex) => http.post(`/novels/${novelId}/consistency-check`, { chapterIndex }),

  // 文笔风格学习
  styleLearn: (novelId, sampleText) => http.post(`/novels/${novelId}/style-learn`, { sampleText }, { timeout: 180000 }),
  styleLearnFromChapters: (novelId, chapterCount) => http.post(`/novels/${novelId}/style-learn-from-chapters`, { chapterCount }, { timeout: 180000 }),
  styleLearnOffline: (novelId) => http.post(`/novels/${novelId}/style-learn-offline`, {}),

  // 题材模板查询
  getGenreTemplates: (genre) => http.get(`/genre-templates/${genre}`),

  // 角色台词生成
  generateCharDialog: (novelId, characterName) => http.post(`/novels/${novelId}/character-dialog`, { characterName }),

  // 剧情弧线规划
  arcPlan: (novelId) => http.post(`/novels/${novelId}/arc-plan`),

  // 世界设定细化
  worldExpand: (novelId) => http.post(`/novels/${novelId}/world-expand`),

  // 章节情绪曲线分析
  emotionCurve: (novelId, start, end) => http.post(`/novels/${novelId}/emotion-curve`, { start, end }),

  // 联网搜索
  search: (query, opts = {}) => http.post('/search', { query, ...opts }),
  referenceSearch: (id) => http.post(`/novels/${id}/reference-search`),
  analyzeMergeNovels: (id, novels) => http.post(`/novels/${id}/adaptation/analyze-merge`, { novels }),
  getSearchSettings: () => http.get('/search/settings'),
  saveSearchSettings: (data) => http.put('/search/settings', data),

  // TXT 导入 + 整本改编
  importTxt: (data) => http.post('/novels/import-txt', data, { timeout: 180000 }),
  importTxtPreview: (data) => http.post('/novels/import-txt/preview', data, { timeout: 180000 }),
  adaptationPlan: (id, intent, handlers) => streamRequest(`/novels/${id}/adaptation/plan`, { intent }, handlers),
  adaptationFromSong: (id, data, handlers) => streamRequest(`/novels/${id}/adaptation/from-song`, data, handlers),
  getAdaptation: (id) => http.get(`/novels/${id}/adaptation`),
  selectAdaptationPlan: (id, planId) => http.post(`/novels/${id}/adaptation/select-plan`, { planId }),
  adaptationStart: (id) => http.post(`/novels/${id}/adaptation/start`, {}),
  adaptationNext: (id, handlers) => streamRequest(`/novels/${id}/adaptation/next`, {}, handlers),
  acceptCandidate: (cid) => http.post(`/adaptation-candidates/${cid}/accept`, {}),
  skipCandidate: (cid) => http.post(`/adaptation-candidates/${cid}/skip`, {}),
  retryCandidate: (cid) => http.post(`/adaptation-candidates/${cid}/retry`, {}),
  batchAdaptationCandidates: (body) => http.post('/adaptation-candidates/batch', body),

  // 增量热更新
  getUpdateInfo: () => http.get('/update/info'),
  applyUpdate: (patch) => http.post('/update/apply', patch),
  restartApp: () => http.post('/update/restart'),
};

export default api;
