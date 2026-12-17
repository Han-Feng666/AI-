import { estimateTokens } from './lib.js';
import { getTaskConfig } from './model_router.js';
import { acquire as rateLimitAcquire, onRateLimited } from './rate_limit.js';
import { beginSession as beginThinkSession, pushThinking, endSession as endThinkSession } from './thinkingBus.js';

// content 字段兼容：字符串原样返回；部分网关返回分段数组（[{type:'text',text:...}]），
// 拍平成字符串再进 unescapeUnicode，防 [object Object] 污染正文
export function textOf(v) {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) {
    return v.map((p) => (typeof p === 'string' ? p : (p?.text ?? p?.content ?? ''))).join('');
  }
  return v == null ? '' : String(v);
}

// 任务 → 思考面板中文标签
const THINK_LABELS = {
  writing: '正文生成',
  planning: '方案策划',
  polishing: '润色改写',
  analysis: '文本分析',
  quality: '质量检测',
  research: '联网检索',
  summary: '摘要生成',
  chat: '对话',
  ideas: '灵感构思',
  manager: 'AI 总管'
};
function thinkLabel(task) {
  return THINK_LABELS[task] || '模型调用';
}

// 还原模型/中转站把中文双重转义成的字面 \uXXXX 序列（含代理对）。
// 正常内容里的真实反斜杠+\u（如讲解转义用法的文本）会被一并还原，但小说创作场景不受影响。
export function unescapeUnicode(str) {
  const s = String(str || '');
  if (!s.includes('\\u')) return s;
  // 先处理代理对（\uD83D\uDE00 等），避免被单字符还原拆散
  let out = s.replace(/\\u([0-9a-fA-F]{4})\\u([0-9a-fA-F]{4})/g, (m, h1, h2) => {
    const c1 = parseInt(h1, 16);
    const c2 = parseInt(h2, 16);
    if (c1 >= 0xd800 && c1 <= 0xdbff && c2 >= 0xdc00 && c2 <= 0xdfff) {
      return String.fromCharCode(c1, c2);
    }
    return m;
  });
  out = out.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  return out;
}

// v1.4.151 正文污染修复（用户实报：生成的正文里有乱码和英文等乱七八糟的字）：
// 推理模型经中转网关常把思考过程包在 content 字段的 <think>...</think> 标签里返回
// （而非结构化 reasoning_content 字段）——大段英文思考/自言自语直接污染正文。
// 两层防御：非流式走静态 stripThinkBlocks；流式走 createThinkFilter 状态机
// （标签可能被 delta 帧切开（<thi|nk>），用部分前缀 holdback 保证跨帧识别）。
// 剥出的思考转交 onReason 进思考面板，正文流全程干净。
const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

// 静态剥离：完整 <think>...</think> 块 + 未闭合的截断残段（流被截断时模型没来得及写闭合标签）
export function stripThinkBlocks(s) {
  let out = String(s || '');
  // 完整块：剥块 + 吃闭合侧紧跟的换行分隔（与流式状态机行为一致，避免剥离后留空行）
  out = out.replace(/<think>[\s\S]*?<\/think>(?:\r?\n)?/g, '');
  // 未闭合：从 <think> 起到结尾全部是思考（正文已被截断，保留会污染）
  out = out.replace(/<think>[\s\S]*$/, '');
  // 孤立闭合标签（部分网关只发结尾）：清掉
  out = out.replace(/<\/think>(?:\r?\n)?/g, '');
  return out;
}

// 流式 think 标签过滤状态机：feed(delta) 返回净正文帧（调用方转发给 onDelta），
// think 段经 onReason 回调转思考面板，flush 在流结束时清 holdback 残留。
// holdback 只 hold 标签可能的前缀（≤7字符），下一帧拼接后再判定，保证正文零丢失。
export function createThinkFilter(onReason) {
  let inThink = false;
  let hold = '';
  // 刚翻出 think 块：正文重新开始处紧跟的换行分隔一并吃掉（与静态版对齐，避免剥离后留空行）
  let eatNL = false;
  const tailOverlap = (s, tag) => {
    for (let n = Math.min(s.length, tag.length - 1); n > 0; n--) {
      if (s.endsWith(tag.slice(0, n))) return n;
    }
    return 0;
  };
  const dispatch = (seg) => {
    if (!seg) return;
    if (inThink) {
      try { onReason?.(seg); } catch { /* 思考回调失败不影响正文流 */ }
    }
  };
  const feed = (chunk) => {
    let buf = hold + String(chunk || '');
    hold = '';
    let out = '';
    while (buf) {
      // think 块刚闭合：正文续接处起头的换行分隔吃掉一个
      if (!inThink && eatNL) {
        const m = /^\r?\n/.exec(buf);
        if (m) { buf = buf.slice(m[0].length); }
        eatNL = false;
        if (!buf) break;
      }
      const tag = inThink ? THINK_CLOSE : THINK_OPEN;
      const idx = buf.indexOf(tag);
      if (idx >= 0) {
        const seg = buf.slice(0, idx);
        if (inThink) dispatch(seg); else out += seg;
        inThink = !inThink;
        if (!inThink) eatNL = true;
        buf = buf.slice(idx + tag.length);
        continue;
      }
      // 无完整标签：尾部若是标签前缀则 hold 等下一帧拼接判定
      //（整个 buf 都是前缀时也必须 hold，否则  <thi  这样的半截标签会被当正文吐出）
      const ov = tailOverlap(buf, tag);
      if (ov > 0) {
        const seg = buf.slice(0, buf.length - ov);
        if (inThink) dispatch(seg); else out += seg;
        hold = buf.slice(buf.length - ov);
        buf = '';
      } else {
        if (inThink) dispatch(buf); else out += buf;
        buf = '';
      }
    }
    return out;
  };
  const flush = () => {
    const rest = hold;
    hold = '';
    if (!rest) return '';
    if (inThink) { dispatch(rest); return ''; }
    return rest;
  };
  return { feed, flush };
}

// 部分模型/中转网关在支持 function-calling 但协议不完整时，会在 content 里以 XML 文本
// 形式输出工具调用（<function_calls><invoke name="X"><parameter name="k">v</parameter>...</invoke></function_calls>），
// 而非 OpenAI 结构化 message.tool_calls。此函数把这类文本解析成 {name,args} 列表，供上层当 toolCalls 使用。
export function parseTextToolCalls(content) {
  const s = String(content || '');
  const out = [];
  // v1.5.14（用户实报 DeepSeek 官方 API）：deepseek 系模型偶发把工具调用以官方
  // DSML 内部标记写进 content（如 <｜｜DSML｜｜ invoke name="outline_doctor">…），
  // 结构同 <invoke> XML 但分隔符是全角竖线（U+FF5C）+ "DSML" 字样。识别并解析成
  // toolCalls，否则工具不执行、内部标记原文泄漏进聊天界面。
  // 宽容各变体：竖线数量 0~n、半角/全角混用、标记与关键字之间可有空格
  const DSML_TAG = '[｜|]*\\s*DSML\\s*[｜|]*\\s*';
  const dsmlInvokeRe = new RegExp(`<${DSML_TAG}invoke\\s+name\\s*=\\s*"([^"]+)"([\\s\\S]*?)</${DSML_TAG}invoke>`, 'gi');
  let dm;
  while ((dm = dsmlInvokeRe.exec(s)) !== null) {
    const name = dm[1].trim();
    const body = dm[2] || '';
    const args = {};
    const dsmlParamRe = new RegExp(`<${DSML_TAG}parameter\\s+name\\s*=\\s*"([^"]+)"([^>]*)>([\\s\\S]*?)</${DSML_TAG}parameter>`, 'gi');
    let pm;
    let hasParam = false;
    while ((pm = dsmlParamRe.exec(body)) !== null) {
      hasParam = true;
      const key = pm[1].trim();
      let val = pm[3].trim();
      // string="false" 表示非字符串类型：尝试 JSON 解析（数字/布尔/对象），失败回退字符串
      try { val = JSON.parse(val); } catch { /* keep as string */ }
      args[key] = val;
    }
    if (!hasParam) {
      const jsonM = body.match(/(\{(?:[^{}]|\{[^{}]*\})*\}|\[(?:[^\[\]]|\[[^\[\]]*\])*\])/);
      if (jsonM) {
        try { Object.assign(args, JSON.parse(jsonM[1])); } catch { /* ignore */ }
      }
    }
    out.push({
      id: `dsml_${out.length}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      args: JSON.stringify(args)
    });
  }
  const invokeRe = /<invoke\s+name\s*=\s*"([^"]+)"([\s\S]*?)<\/invoke>/gi;
  let m;
  while ((m = invokeRe.exec(s)) !== null) {
    const name = m[1].trim();
    const body = m[2] || '';
    const args = {};
    const paramRe = /<parameter\s+name\s*=\s*"([^"]+)"\s*>([\s\S]*?)<\/parameter>/gi;
    let pm;
    let hasParam = false;
    while ((pm = paramRe.exec(body)) !== null) {
      hasParam = true;
      const key = pm[1].trim();
      let val = pm[2].trim();
      try { val = JSON.parse(val); } catch { /* keep as string */ }
      args[key] = val;
    }
    if (!hasParam) {
      // 兜底：<invoke name="X">{json}</invoke> 或 body 里裸 JSON 参数
      const jsonM = body.match(/(\{(?:[^{}]|\{[^{}]*\})*\}|\[(?:[^\[\]]|\[[^\[\]]*\])*\])/);
      if (jsonM) {
        try { Object.assign(args, JSON.parse(jsonM[1])); } catch { /* ignore */ }
      }
    }
    out.push({
      id: `txt_${out.length}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      args: JSON.stringify(args)
    });
  }
  return out;
}

const PROVIDER_PRESETS = {
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    note: '支持 GPT-4o / GPT-4.1 等'
  },
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-v4-pro',
    note: '推理能力强，性价比高，适合长文创作（deepseek-chat 已停用，改用 v4 系列）'
  },
  moonshot: {
    name: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-32k',
    note: '长上下文，支持 32k-128k'
  },
  qwen: {
    name: '通义千问 (Qwen)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    note: '阿里云百炼，兼容模式'
  },
  zhipu: {
    name: '智谱 (GLM)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-plus',
    note: 'GLM-4 系列'
  },
  ollama: {
    name: 'Ollama (本地)',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:14b',
    note: '本地模型，无需 API Key，可离线创作'
  },
  custom: {
    name: '自定义 (OpenAI 兼容)',
    baseUrl: '',
    model: '',
    note: '任意 OpenAI 兼容端点'
  }
};

const DEFAULT_CONFIG = {
  provider: 'custom',
  baseUrl: '',
  apiKey: '',
  model: '',
  temperature: 0.9,
  maxTokens: 8192,
  contextLength: 32768,
  reasoning: 'off',
  autoPolish: false,
  autoCompress: true,
  compressThreshold: 0.5,
  forceNonStreaming: false
};

// 模型上下文长度推荐值（按模型名关键字匹配），用户未设置时自动使用
const MODEL_CONTEXT_LENGTHS = [
  { pattern: /kimi-k3|kimi-k2\.6|moonshot-v1-(32k|128k)|moonshot-kimi-k2\.6/, length: 131072 },
  { pattern: /kimi-k2|kimi-k1\.5|moonshot-v1-32k/, length: 32768 },
  { pattern: /deepseek-v4-(pro|flash)|deepseek-v3/, length: 65536 },
  { pattern: /deepseek-v2|deepseek-chat|deepseek-reasoner/, length: 32768 },
  { pattern: /glm-5\.[23]-flash|glm-5\.[23]/, length: 131072 },
  { pattern: /glm-4-(plus|air|flash)/, length: 32768 },
  { pattern: /qwen3|qwen-plus|qwen-max|qwen2\.5/, length: 32768 },
  { pattern: /gpt-4o-mini|gpt-4o/, length: 131072 },
  { pattern: /gpt-4\.1|gpt-4\.5/, length: 131072 },
  { pattern: /gpt-3\.5|gpt-4/, length: 16384 },
  { pattern: /claude-3\.5|claude-3\.7|claude-4/, length: 200000 },
  { pattern: /llama-3|llama-4|qwen2\.5:14b|qwen2\.5:72b/, length: 32768 },
  { pattern: /o1|o3|o4|gpt-5/, length: 131072 }
];

// 根据模型名自动推荐上下文长度
export function getRecommendedContextLength(model) {
  const m = String(model || '').toLowerCase();
  for (const { pattern, length } of MODEL_CONTEXT_LENGTHS) {
    if (pattern.test(m)) return length;
  }
  return 32768;
}

// 计算单次请求的上下文预算（token）：窗口 - 输出预留 - 余量
export function contextBudget(config) {
  const ctx = Number(config?.contextLength) || getRecommendedContextLength(config?.model) || 32768;
  const out = Number(config?.maxTokens) || 8192;
  return Math.max(4096, Math.floor(ctx - out - 4096));
}

// 根据模型上下文长度动态调整系统提示预算
export function sysBudgetForConfig(config) {
  const ctx = Number(config?.contextLength) || getRecommendedContextLength(config?.model) || 32768;
  // 小模型 28000 字，大模型按比例提升，最高 100000 字
  return Math.min(100000, Math.max(28000, Math.floor(ctx * 1.5)));
}

// 基于预算裁剪历史消息：保留首条（system）与末条（最新 user），从最旧开始丢中间历史
function trimMessagesToBudget(messages, budget) {
  if (!budget || budget <= 0 || messages.length <= 2) return messages;
  const total = messages.reduce((s, m) => s + estimateTokens(m.content || ''), 0);
  if (total <= budget) return messages;
  const drop = [];
  let current = total;
  for (let i = 1; i < messages.length - 1; i++) {
    if (current <= budget || messages.length - drop.length <= 2) break;
    current -= estimateTokens(messages[i].content || '');
    drop.push(i);
  }
  return messages.filter((_, i) => !drop.includes(i));
}

function normalizeEndpoint(baseUrl) {
  let u = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!u) throw new Error('未配置 API Base URL');
  if (/\/chat\/completions$/i.test(u)) return u;
  return `${u}/chat/completions`;
}

function buildHeaders(config) {
  const headers = {
    'Content-Type': 'application/json'
  };
  const apiKey = (config.apiKey || '').trim();
  if (apiKey) {
    headers['Authorization'] = config.noBearer ? apiKey : `Bearer ${apiKey}`;
  }
  return headers;
}

/**
 * 底层对话调用，支持流式与非流式。
 * @param {object} opts
 * @param {string} [opts.task] - 多模型路由任务类型（writing/planning/chat/summary/analysis/research）
 * @param {object} [opts.config] - LLM 配置 {baseUrl, apiKey, model, temperature, maxTokens}
 *                                未传时按 task 从多模型路由解析；也未解析到时使用默认配置
 * @param {Array<{role:string,content:string}>} opts.messages
 * @param {number} [opts.temperature]
  * @param {number} [opts.maxTokens]
  * @param {(delta:string)=>void} [opts.onDelta] - 流式增量回调
  * @param {AbortSignal} [opts.signal]
  * @returns {Promise<{content:string, finishReason:string}>}
  */
  // chat 是对外统一入口：解析路由后包一层「思考会话」，
  // reasoning 增量推给 thinkingBus（/api/thinking/stream 的 SSE 客户端实时消费）。
  // 会话级 sid 串接 begin/push/end，多路并发时旧会话迟到的增量会被丢弃，防串台。
  export async function chat(opts) {
    if (opts.skipThinking) return chatInner(opts);
    const routed = opts.task ? getTaskConfig(opts.task) : null;
    const model = routed?.model || opts.config?.model || DEFAULT_CONFIG?.model || '';
    if (!model) {
      // 未配置模型：chatInner 会抛「未配置模型名称」，无需制造一条失败思考记录
      return chatInner(opts);
    }
    const sid = beginThinkSession({ label: thinkLabel(opts.task), model: String(model) });
    try {
      const r = await chatInner({ ...opts, __onReason: (t) => pushThinking(t, sid) });
      endThinkSession(sid, 'done');
      return r;
    } catch (e) {
      // 用户主动取消不算失败；其余（4xx/超时/网关错）标记调用失败
      const cancelled = e?.name === 'AbortError' && opts.signal?.aborted;
      endThinkSession(sid, cancelled ? 'done' : 'error');
      throw e;
    }
  }

  async function chatInner(opts) {
  const {
    config,
    task,
    messages,
    temperature,
    maxTokens,
    onDelta,
    signal,
    tools,
    toolChoice,
    wantsJson
  } = opts;

  let cfg = { ...DEFAULT_CONFIG, ...config };
  // 多模型路由：仅当未显式传 config 或显式传了 task 时，尝试按任务解析
  if (task) {
    const routed = getTaskConfig(task);
    if (routed) cfg = { ...cfg, ...routed };
  }
  if (!cfg.model) throw new Error('未配置模型名称');

  // 分析类批量请求限速排队：AI 味检测/可读性/一致性/文笔/摘要等在质检阶段会连续高频调用，
  // 不经限速时容易瞬间打满中转站的 RPM/TPM 触发 HTTP 429（"tpm exhausted"）。
  // 这里对分析/摘要/质量/联网类请求统一走滑动窗口限速器，把请求平滑排布；正文生成等低频请求不受影响。
  const isThrottledTask = task === 'analysis' || task === 'summary' || task === 'quality' || task === 'research';
  if (isThrottledTask) {
    await rateLimitAcquire(signal);
  }

  if (!cfg.baseUrl && cfg.provider !== 'ollama') {
    const preset = PROVIDER_PRESETS[cfg.provider];
    if (preset?.baseUrl) cfg.baseUrl = preset.baseUrl;
  }
  if (!cfg.baseUrl) throw new Error('未配置 API Base URL');

  const endpoint = normalizeEndpoint(cfg.baseUrl);
  // 规范化数值字段：配置里可能因历史数据/手输存成字符串（如 temperature='0.9'、maxTokens='8192'），统一转回 Number；非法值给默认
  const safeNum = (v, def) => {
    if (v === null || v === undefined || v === '') return def;
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  };
  // v1.5.26（用户实报"云端模型方案输出格式错误"，1484 章骨架三次同点位截断）：
  // 调用方显式传入的 maxTokens 是任务算出的输出预算（骨架 12288/章节批按章数/
  // 截断重试递增 1.5x/修订递增 1+attempt），此前被"调用方与用户配置取小"的
  // min 逻辑静默封回用户配置值——cfg.maxTokens=8192 时骨架 12288 与全部重试递增失效，
  // 三次重试同点位截断、格式全败停止。改为调用方显式值优先，cfg.maxTokens 仅作
  // 未传时的默认值；上限保护改用 contextLength×0.8（与思考模型重试路径同款），防超网关硬限
  const ctxCap = Math.floor(safeNum(cfg.contextLength, 32768) * 0.8);
  const effectiveMax = Math.min(safeNum(maxTokens || cfg.maxTokens, 0), ctxCap);
  const isStream = typeof onDelta === 'function';
  // JSON 模式：DeepSeek/OpenAI 兼容接口的 response_format=json_object 从解码层面强制合法 JSON，
  // 从源头减少格式错误重试。网关不支持时 400 参数自愈链自动剔除（与 thinking 参数同机制）
  // JSON 任务同时降温（默认 0.9 偏高，随机性是坏格式来源之一）
  const effectiveTemp = temperature !== undefined
    ? safeNum(temperature, 0.9)
    : (wantsJson ? 0.4 : safeNum(cfg.temperature, 0.9));
  const body = {
    model: String(cfg.model || ''),
    messages,
    stream: isStream,
    temperature: effectiveTemp
  };
  if (wantsJson) body.response_format = { type: 'json_object' };
  if (effectiveMax) body.max_tokens = effectiveMax;
  // Phase 5：tool-use 透传（非流式）
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
  }

  // 思考功能：按 provider/模型注入对应参数（不支持的环境静默忽略，避免 400）
  // thinkingFor()：先看该任务是否有独立思考档位（cfg.thinkingTasks[task]），
  // 未配置时回退全局 cfg.reasoning；'inherit' 表示跟随全局
  const resolveEffort = () => {
    const perTask = cfg.thinkingTasks && typeof cfg.thinkingTasks === 'object'
      ? cfg.thinkingTasks : null;
    if (perTask && task && perTask[task] && perTask[task] !== 'inherit') {
      return String(perTask[task]).toLowerCase();
    }
    return String(cfg.reasoning || 'off').toLowerCase();
  };
  const reasoning = resolveEffort();
  const model = String(cfg.model || '').toLowerCase();
  // DeepSeek V4 系列（deepseek-v4-pro / deepseek-v4-flash）：思考参数为 extra_body.thinking + reasoning_effort
  const isDeepSeekV4 = /deepseek[-._]?v4[-._]?(pro|flash)?/.test(model);
  // 旧版模型名：deepseek-chat（非思考）/ deepseek-reasoner（思考）
  const isDeepSeekLegacy = /deepseek-chat|deepseek[-._]?reasoner/.test(model);
  // 档位映射：off → 显式关闭思考；low/medium/high/xhigh → 开启并映射 effort 档位。
  // DeepSeek V4 的 thinking.type 取值是 enabled/disabled（官方开关），reasoning_effort 取档位；
  // OpenAI 兼容网关通用参数是 reasoning_effort（low/medium/high），DeepSeek V3.1+ 与多数新网关兼容。
  // 不在 {off,low,medium,high,xhigh} 里的值按 'off' 处理（防御历史脏数据）
  const effort = reasoning === 'xhigh' ? 'high' : reasoning;
  const EFFORT_RANK = new Set(['low', 'medium', 'high']);
  if (reasoning === 'off' || !EFFORT_RANK.has(effort)) {
    if (cfg.provider === 'ollama') {
      body.think = false;
    } else if (cfg.provider === 'qwen') {
      body.enable_thinking = false;
    } else if (isDeepSeekV4) {
      body.thinking = { type: 'disabled' };
      // reasoning_effort=none 与 thinking.type=disabled 一致，API 规则要求两者搭配
      // 若严格网关 400 拒绝 thinking 参数，自愈剔除 thinking 后仅剩 reasoning_effort=none 仍合法生效
      body.reasoning_effort = 'none';
    } else if (isDeepSeekLegacy) {
      body.enable_thinking = false;
    }
  } else {
    if (cfg.provider === 'ollama') {
      body.think = true;
    } else if (cfg.provider === 'qwen') {
      body.enable_thinking = true;
    } else if (isDeepSeekV4) {
      body.thinking = { type: 'enabled' };
      // xhigh 归一到 high（DeepSeek effort 只有 low/medium/high 三档）
      body.reasoning_effort = effort;
    } else if (isDeepSeekLegacy && /reasoner/.test(model)) {
      // deepseek-reasoner 恒开思考；deepseek-chat 不支持思考参数（注入反而 400）
      body.reasoning_effort = effort;
    } else if (!isDeepSeekLegacy) {
      // 其他 OpenAI 兼容网关（如 new-api 变体）：reasoning_effort 通用参数，
      // 不支持的网关走 400 参数自愈链剔除，不影响请求
      body.reasoning_effort = effort;
    }
  }

  let resp;
  // 流式调用：响应头超时（connectTimeout，默认 180s）防止 fetch 无限挂起；拿到响应后交给 consumeStream 的 idle 超时（默认 300s）
  // 非流式调用：整体超时（默认 180s）
  const connectTimeoutMs = isStream ? (Number(opts.connectTimeout) || 180000) : (Number(opts.timeout) || 180000);
  const timeoutMs = isStream ? 0 : connectTimeoutMs;
  let timeoutCtrl = null;
  let timer = null;
  let totalTimer = null; // 流式会话总超时定时器（响应头到达后仍生效）
  let combined = signal;
  let cleanup = () => {};
  if (timeoutMs > 0) {
    timeoutCtrl = new AbortController();
    const doAbort = () => timeoutCtrl.abort();
    if (signal?.aborted) timeoutCtrl.abort();
    else if (signal) signal.addEventListener('abort', doAbort);
    timer = setTimeout(() => timeoutCtrl.abort(), timeoutMs);
    combined = timeoutCtrl.signal;
    cleanup = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', doAbort);
    };
  } else if (isStream && connectTimeoutMs > 0) {
    // 流式：仅对「等待响应头」阶段设超时，避免 LLM API 不响应时永久挂起
    timeoutCtrl = new AbortController();
    const doAbort = () => timeoutCtrl.abort();
    if (signal?.aborted) timeoutCtrl.abort();
    else if (signal) signal.addEventListener('abort', doAbort);
    timer = setTimeout(() => timeoutCtrl.abort(), connectTimeoutMs);
    // 流式会话总超时：响应头到达后 connect 定时器会被清除（不限制整个流式会话），
    // 但慢速滴流的模型/网关可能让会话无限拖长（实测可挂 1-2 小时）。给整条流式会话
    // 设独立总上限（默认 30 分钟），到点中止连接并按超时报错，由上层重试或降级。
    const streamTotalMs = Number(opts.streamTotalTimeout) > 0 ? Number(opts.streamTotalTimeout) : 1800000;
    totalTimer = setTimeout(() => timeoutCtrl.abort(), streamTotalMs);
    combined = timeoutCtrl.signal;
    cleanup = () => {
      if (timer) clearTimeout(timer);
      if (totalTimer) clearTimeout(totalTimer);
      if (signal) signal.removeEventListener('abort', doAbort);
    };
  }
  let cachedDetail = null; // 循环内已读取的错误响应体（body 已消费，外层复用）
  try {
    // 429 自动重试：单次请求瞬时命中限流/配额不足时，进入服务商冷却并退避后重试，
    // 而不是直接把 429 抛给上层导致整条生成链路中断。最多重试 3 次，仍失败才抛错。
    // v1.5.3（用户实报"软件又开始卡顿"）：interactive 请求（总管聊天/授权确认/模型测试
    // 等用户在线等回复的场景）最多重试 1 次——退避等待上限 15 秒，快速把"网关限流中"
    // 反馈给用户，避免单请求内部退避最长 120 秒 × 3 次重试（= 最长 6 分钟界面转圈无响应）
    const MAX_429_RETRY = opts.interactive ? 1 : 3;
    // 400 Unsupported parameter 自愈：部分严格网关（如 hcnsec、one-api 变体）对不认识的参数
    // 直接 400 拒绝（如 enable_thinking / thinking / top_k）。收到此类错误时自动剔除被点名的
    // 参数并立即重发，最多剔除 3 次，让任意 OpenAI 兼容端点都能跑通。
    let unsupportedStripped = 0;
    let connectRetryCount = 0; // 连接超时自愈重试计数
    for (let attempt = 0; ; attempt++) {
      try {
        resp = await fetch(endpoint, {
          method: 'POST',
          headers: buildHeaders(cfg),
          body: JSON.stringify(body),
          signal: combined
        });
      } catch (e) {
        // 连接超时自愈：网关过载时 fetch 在 connectTimeout 内拿不到响应头即 AbortError，退避后重试
        if (e.name === 'AbortError' && !signal?.aborted && connectRetryCount < 2) {
          connectRetryCount++;
          const backoff = connectRetryCount === 1 ? 5000 : 12000;
          await new Promise((resolve) => setTimeout(resolve, backoff));
          continue;
        }
        cleanup();
        if (e.name === 'AbortError') {
          if (signal?.aborted) throw e;
          throw new Error(`请求超时（${Math.round(connectTimeoutMs / 1000)} 秒）：模型 API 无响应，请检查 Base URL 是否正确、模型名称是否存在、网络是否可达。`);
        }
        throw new Error(`网络请求失败：${e.message}（请检查 Base URL 或网络连接）`);
      }
      if (resp.status !== 429 || attempt >= MAX_429_RETRY) {
        if (resp.status === 400 && unsupportedStripped < 3) {
          cachedDetail = await resp.text().catch(() => '');
          // 提取被网关点名的参数名，兼容两种错误格式：
          // 1) Unsupported parameter(s): `xxx`（one-api 严格模式）
          // 2) "xxx" is not supported on ... / "param":"xxx"（DeepSeek 官方网关格式）
          let bad = null;
          const m1 = String(cachedDetail).match(/Unsupported parameter\(s\):\s*`?([A-Za-z_][\w.]*)/);
          if (m1) bad = m1[1];
          if (!bad) {
            const m2 = String(cachedDetail).match(/"param"\s*:\s*"([A-Za-z_][\w.]*)"/)
              || String(cachedDetail).match(/"([A-Za-z_][\w.]*)" is not supported/);
            if (m2) bad = m2[1];
          }
          if (bad) {
            bad = bad.includes('.') ? bad.split('.').pop() : bad;
            if (bad && bad in body) {
              delete body[bad];
              unsupportedStripped++;
              continue; // 剔除被拒参数后立即重发
            }
          }
        }
        break;
      }
      // 命限流：记录冷却并退避（Retry-After 优先，否则按限速器计算），等待服务商窗口恢复
      onRateLimited(Number(resp.headers?.get?.('retry-after')));
      const retryAfterSec = Number(resp.headers?.get?.('retry-after'));
      const retryCapMs = opts.interactive ? 15000 : 120000;
      const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, retryCapMs)
        : opts.interactive
          ? 5000
          : Math.max(8000, 1000 * (attempt + 1) * 4);
      const doAbortSleep = new Promise((resolve) => {
        const t = setTimeout(resolve, waitMs);
        if (signal) signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
      });
      await doAbortSleep;
      if (signal?.aborted) { try { resp.body?.cancel?.()?.catch?.(() => {}); } catch { /* ignore */ } break; }
    }
  } catch (e) {
    // 外层兜底：循环内未处理的异常（如 429 退避/400 剔除逻辑内抛出），直接清理后上抛
    cleanup();
    throw e;
  }

  if (!resp.ok) {
    cleanup();
    let detail = cachedDetail;
    if (detail === null) {
      try {
        const j = await resp.json();
        detail = j?.error?.message || j?.message || JSON.stringify(j);
      } catch {
        detail = await resp.text().catch(() => '');
      }
    }
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(`认证失败（HTTP ${resp.status}）：API Key 无效或无权限。${detail}`);
    }
    if (resp.status === 402) {
      throw new Error(`账户余额不足（HTTP 402）：API 服务返回「${detail}」，请到模型服务商后台充值或检查套餐用量。`);
    }
    if (resp.status === 404) {
      throw new Error(`接口不存在（HTTP 404）：请检查 Base URL 与模型名是否拼写正确。${detail}`);
    }
    if (resp.status === 429) {
      // v1.5.6（用户实报"总管对话一直 429，其他功能正常"）：429 三种常见成因与自助路径——
      // RPM/TPM 限流（该模型渠道对请求频率/单请求 token 数有配额）、日配额用完、并发超限。
      // 只有部分功能 429 时基本是渠道对该模型限流：到设置→模型路由给对应任务换模型即可
      const err429ScopeHint = (o) => `：模型「${cfg.model}」所在渠道限流或当日额度用完。等 1-2 分钟再试；若反复出现且其他功能正常，说明该渠道对此模型限流（频率/单请求大小/日配额），请到设置→模型路由把${o?.task === 'chat' ? '「总管对话」' : '该任务'}换到另一个模型或渠道。`;
      // v1.5.12（用户实报"inference exceeds tpm/rpm limit"）：网关明确说单次推理
      // token 超令牌 TPM 配额——等再久也没用，唯一出路是提高网关令牌的 TPM 限额或换渠道
      const tpmHit = /exceeds\s*(?:the\s*)?tpm|exceeds\s*tpm\/rpm|tpm\s*limit/i.test(detail);
      const err = tpmHit
        ? new Error(`请求被限流（HTTP 429）：你的 API 网关返回「${detail}」——这个令牌的 TPM（每分钟 token 数）配额低于单次请求所需的 token 量，总管对话这类大请求会被限死（测试连接等小请求正常）。解决办法：1）到网关（中转站）后台把该令牌的 TPM 限额调大（比如 32 万以上）；2）或到设置→模型路由把「总管对话」换到 TPM 配额更宽的模型或渠道。`)
        : new Error(`请求被限流（HTTP 429）${err429ScopeHint(opts)}${detail}`);
      const retryAfter = Number(resp.headers?.get?.('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfter = retryAfter;
      // v1.5.13：报错带本次请求实测 token 量——用户报 429 时即可对照网关 TPM 配额定位
      // （请求 1.4 万 vs 配额 8 千 = 必限；请求 3 千也限 = 频率/日配额问题）
      const reqEstTok = Math.round(JSON.stringify(body).length / 1.4);
      err.message += `（本次请求约 ${reqEstTok} tokens）`;
      throw err;
    }
    if (resp.status === 503 && /model_not_found|no available channel/i.test(detail)) {
      throw new Error(`模型不可用（HTTP 503）：当前 API 网关没有渠道提供「${cfg.model}」这个模型。模型名大小写敏感、且中转站模型名可能与官方不同（如 Kimi-K2.6 / DeepSeek-V4-Flash）。请到设置页点击“获取模型列表”，选择列表中的准确名称。${detail}`);
    }
    if (resp.status >= 400 && resp.status < 500) {
      // v1.5.1（用户实报）：new-api 系网关 400「matched user group has no available
      // model instance」——令牌所在用户分组下没有该模型的可用渠道。翻译成人话指引
      if (/no available model instance|user group/i.test(detail)) {
        throw new Error(`模型 API 拒绝请求（HTTP 400）：你使用的 API 网关（中转站）在当前令牌分组下没有「${cfg.model}」的可用渠道。解决办法：1）到设置页点击“获取模型列表”，改选列表里实际存在的模型名（大小写敏感）；2）到网关后台检查令牌所属分组的渠道是否包含此模型、渠道是否被禁用或耗尽；3）或换一个可用的模型。${detail}`);
      }
      // 4xx 为确定性错误，重试不会成功，直接抛出
      throw new Error(`模型 API 拒绝请求（HTTP ${resp.status}）：${detail || resp.statusText}`);
    }
    throw new Error(`调用失败（HTTP ${resp.status}）：${detail || resp.statusText}`);
  }

   if (isStream) {
     // 响应头已收到，说明连接成功：释放仅用于「等待响应头」的 connect 超时定时器，
     // 避免它一直挂着，把整个流式会话也限制在 connectTimeout 内（慢速流式模型会因此被误杀）。
     if (timer) { clearTimeout(timer); timer = null; }
     // 包装 onDelta 以追踪是否已吐出内容——过载重试仅在零内容时安全（已吐内容时重试会重复拼接）
     const rawOnDelta = onDelta;
     let emittedAny = false;
     const countingDelta = rawOnDelta ? ((d) => { emittedAny = true; rawOnDelta(d); }) : undefined;
      const runStreamOnce = async (responseToUse) => {
        const streamIdleTimeout = Number(opts.streamIdleTimeout) || 300000;
        return consumeStream(responseToUse, countingDelta, combined, streamIdleTimeout, opts.__onReason);
      };
     try {
       let r0;
       try {
         r0 = await runStreamOnce(resp);
       } catch (e0) {
         // 启动即过载（零内容时）安全重试：网关 503/529/overload 等瞬时故障，退避后重发
           if (!emittedAny && isOverloadError(e0) && !signal?.aborted) {
             await new Promise((resolve) => setTimeout(resolve, 3000));
             // 原 resp 连接已由 consumeStream finally 内的 reader.cancel 释放，直接重发
             // （用 combined 而非裸 signal：让流式总超时定时器继续覆盖重试会话）
             const retryResp = await fetch(endpoint, {
              method: 'POST',
              headers: buildHeaders(cfg),
              body: JSON.stringify(body),
              signal: combined ?? undefined
            });
           if (!retryResp.ok) throw e0;
           r0 = await runStreamOnce(retryResp);
         } else {
           throw e0;
         }
       }
       const content0 = unescapeUnicode(r0.content);
       // 启动即中断（没收到有效正文）且非用户主动取消 → 短时重试 1 次
       const userCancelled = !!signal?.aborted;
       const retriable = r0.finishReason === 'length' && !userCancelled && (!content0 || content0.trim().length < 10);
       if (!retriable) {
         return { ...r0, content: content0, finishReason: r0.finishReason || 'stop' };
       }
        // 重试：重新发起流式请求（丢弃本次空响应，原连接已由 consumeStream finally 释放）
        const retryResp = await fetch(endpoint, {
          method: 'POST',
          headers: buildHeaders(cfg),
          body: JSON.stringify(body),
          signal: combined ?? undefined
        });
       if (!retryResp.ok) {
         // 重试仍失败：保留 original 标 length，交给上层续写兜底
         return { ...r0, content: content0, finishReason: 'length' };
       }
        const r1 = await runStreamOnce(retryResp);
        const content1 = unescapeUnicode(r1.content);
        return { ...r1, content: content1, finishReason: r1.finishReason || 'length' };
      } catch (eS) {
        // 流式总超时（totalTimer 触发的 AbortError，用户未取消）转成可读的超时报错
        if (eS?.name === 'AbortError' && !signal?.aborted) {
          throw new Error('流式会话超时，已自动中止：模型响应过慢或连接异常。请重试、更换模型，或检查 API 网关状态。');
        }
        throw eS;
      } finally {
        cleanup();
      }
    }

  try {
    const data = await resp.json();
    const choice = data?.choices?.[0] || {};
    // 非流式 reasoning：DeepSeek/Kimi 系 message.reasoning_content，少数网关 message.reasoning/thinking_content
    const pickReasoning = (msg) => {
      if (!msg) return '';
      for (const k of ['reasoning_content', 'reasoning', 'thinking_content', 'thinking']) {
        const v = msg[k];
        if (typeof v === 'string' && v) return unescapeUnicode(v);
      }
      return '';
    };
    let content = textOf(choice.message?.content ?? '');
    content = content ? unescapeUnicode(content) : '';
    let reasonOut = pickReasoning(choice.message);
    // v1.4.151 正文污染修复：剥掉包在 content 里的 think 标签块（推理模型经中转网关的
    // 常见返回形态），剥出的思考并进 reasoning 输出（思考面板可见，信息不丢）
    if (content.includes(THINK_OPEN)) {
      const rc = textOf(choice.message?.content ?? '');
      const stripped = stripThinkBlocks(content);
      if (stripped !== content) {
        const re = new RegExp(`${THINK_OPEN}[\\s\\S]*?(?:${THINK_CLOSE}|$)`, 'g');
        const parts = [];
        let mm;
        while ((mm = re.exec(rc)) !== null) parts.push(mm[0].replace(/<\/?think>/g, ''));
        if (parts.length) reasonOut = `${reasonOut}\n${parts.join('\n')}`.trim();
        content = stripped;
      }
    }
    let finishReason = choice.finish_reason || 'stop';
    let toolCalls = Array.isArray(choice.message?.tool_calls) ? choice.message.tool_calls.map((tc) => ({
      id: tc.id,
      name: tc.function?.name,
      args: tc.function?.arguments || '{}'
    })) : [];
    // v1.5.7：原生 tool_calls 标志（区别于 <invoke> XML 文本解析）——总管链路据此
    // 探测模型 FC 能力，FC 可用时省掉系统提示里的 XML 完整工具文档（省 ~3.3K tokens/请求）
    let nativeToolCalls = Array.isArray(choice.message?.tool_calls) && choice.message.tool_calls.length > 0;

    // 思考模型（如 glm-5.2）在小 max_tokens 下会全部消耗在 reasoning 上，content 为空
    // 检测到这种情况时自动用更大的 max_tokens 重试一次
    if (!content && finishReason === 'length' && !toolCalls.length && effectiveMax < 4000) {
      cleanup();
      // 限制重试 max_tokens 不超过模型上下文窗口的 80%，避免部分模型硬上限返回 400
      const ctxMax = Number(cfg?.contextLength) || 32768;
      const retryMax = Math.min(Math.max(4000, effectiveMax * 4), Math.floor(ctxMax * 0.8));
      const retryBody = { ...body, max_tokens: retryMax };
      const retryResp = await fetch(endpoint, {
        method: 'POST',
        headers: buildHeaders(cfg),
        body: JSON.stringify(retryBody),
        signal: signal ?? undefined
      });
      if (retryResp.ok) {
        const retryData = await retryResp.json();
        const retryChoice = retryData?.choices?.[0] || {};
        content = textOf(retryChoice.message?.content ?? '');
        content = content ? unescapeUnicode(content) : '';
        // v1.4.151：重试响应同样剥 think 块（剥出的思考并进 reasoning）
        if (content.includes(THINK_OPEN)) {
          const rc = textOf(retryChoice.message?.content ?? '');
          const stripped = stripThinkBlocks(content);
          if (stripped !== content) {
            const re = new RegExp(`${THINK_OPEN}[\\s\\S]*?(?:${THINK_CLOSE}|$)`, 'g');
            const parts = [];
            let mm;
            while ((mm = re.exec(rc)) !== null) parts.push(mm[0].replace(/<\/?think>/g, ''));
            if (parts.length) reasonOut = `${reasonOut}\n${parts.join('\n')}`.trim();
            content = stripped;
          }
        }
        reasonOut = pickReasoning(retryChoice.message) || reasonOut;
        finishReason = retryChoice.finish_reason || 'stop';
        toolCalls = Array.isArray(retryChoice.message?.tool_calls) ? retryChoice.message.tool_calls.map((tc) => ({
          id: tc.id,
          name: tc.function?.name,
          args: tc.function?.arguments || '{}'
        })) : [];
        nativeToolCalls = Array.isArray(retryChoice.message?.tool_calls) && retryChoice.message.tool_calls.length > 0;
      }
    }

    // 兼容"XML/DSML 文本形式的工具调用"：模型没走结构化 tool_calls，而是把调用写进 content。
    // v1.5.14：DSML（DeepSeek 官方内部标记）与 <invoke> XML 都解析进 toolCalls 并从
    // content 剥离，避免调用片段当回答回显给用户、工具也不执行
    if (!toolCalls.length && (/<function_calls>|<invoke\s+name/i.test(content) || /<[｜|]*\s*DSML\s*[｜|]*\s*(calls|invoke|parameter)/i.test(content))) {
      const txtCalls = parseTextToolCalls(content);
      if (txtCalls.length) {
        toolCalls = txtCalls;
        // DSML 块先行剥离（整块+残余散标签），再剥 <invoke> XML 形态
        const dsmlTag = '[｜|]*\\s*DSML\\s*[｜|]*\\s*';
        content = content
          .replace(new RegExp(`<${dsmlTag}calls\\s*>[\\s\\S]*?</${dsmlTag}calls\\s*>`, 'gi'), '')
          .replace(new RegExp(`</?${dsmlTag}(calls|invoke|parameter)[^>]*>`, 'gi'), '')
          .replace(/<function_calls>[\s\S]*?<\/function_calls>/gi, '')
          .replace(/<invoke\s+name\s*=\s*"[^"]+"[\s\S]*?<\/invoke>/gi, '')
          .replace(/<\/?function_calls>/gi, '')
          .trim();
      }
    }

    if (reasonOut) opts.__onReason?.(reasonOut);
    return { content: unescapeUnicode(content), finishReason, toolCalls, nativeToolCalls };
  } catch (e) {
    if (e.name === 'AbortError') {
      if (signal?.aborted) throw e;
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）：模型响应过慢，请检查网络、模型负载或增大超时。`);
    }
    throw e;
  } finally {
    cleanup();
  }
}

async function consumeStream(resp, onDelta, signal, idleTimeoutMs = 120000, onReason) {
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let full = '';
  // v1.4.151 正文污染修复：推理模型经中转站常把思考包在 content 的
  // <think>...</think> 标签里流式返回——每个 delta 先过 think 过滤状态机，
  // think 段转 onReason，净正文才进 full/onDelta
  const thinkFilter = createThinkFilter(onReason);
  let finishReason = '';
  let idleTimer = null;
  let signalAbortCleanup = null;
  // 空闲超时专用 AbortController：超时后 abort，使 reader.read() 抛出 AbortError 并被外层 catch 捕获
  const idleAbort = new AbortController();

  const cancelReader = () => {
    // cancel() 返回 promise；流已 errored（如 abort 后）时会 reject，必须挂 catch 防未处理拒绝
    try { reader.cancel().catch(() => {}); } catch { /* ignore */ }
  };

  if (signal && !signal.aborted) {
    signal.addEventListener('abort', cancelReader, { once: true });
    signalAbortCleanup = () => signal.removeEventListener('abort', cancelReader);
  }

  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleTimeoutMs > 0) {
      idleTimer = setTimeout(() => {
        idleAbort.abort(new Error(`流式响应超时（${Math.round(idleTimeoutMs / 1000)} 秒无新数据）：模型可能卡住或网络中断。`));
        cancelReader();
      }, idleTimeoutMs);
    }
  };
  resetIdleTimer();

  try {
    while (true) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      // 空闲超时时 idleAbort 触发，reader.read() 随之拒绝；Promise.race 确保超时错误优先传递
      const rawRead = reader.read();
      // 立即挂 catch：无论后续走哪条路径（正常返回/超时抛出/用户取消），reader 取消产生的拒绝都不会成为未处理 rejection
      rawRead.catch(() => {});
      const readPromise = Promise.race([
        rawRead,
        new Promise((_, reject) => {
          if (idleAbort.signal.aborted) reject(idleAbort.signal.reason);
          else idleAbort.signal.addEventListener('abort', () => reject(idleAbort.signal.reason), { once: true });
        })
      ]);
      const { done, value } = await readPromise;
      // 竞态兜底：若 reader.read() 因 cancel 先返回 {done: true}，但空闲超时已触发，仍抛出超时错误
      if (done && idleAbort.signal.aborted) {
        throw idleAbort.signal.reason || new Error('流式响应超时');
      }
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop();
      let gotData = false;
      for (const line of lines) {
        const trimmed = line.trim();
        // 跳过 keepalive 行（部分中转站会发送 :keepalive 注释行）
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (!trimmed.startsWith('data:')) continue;
        gotData = true;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') { finishReason = 'stop'; continue; }
        try {
          const json = JSON.parse(payload);
          // 中间帧出现 error 字段（如网关 503/限流/余额不足），直接抛出，避免静默返回空内容
          if (json?.error) {
            const msg = json.error.message || JSON.stringify(json.error).slice(0, 300);
            cancelReader();
            const err = new Error(`模型流式响应出错：${msg}`);
            throw err;
          }
          // content 兼容分段数组（[{type:'text',text:...}]），拍平防 [object Object]
          const delta = unescapeUnicode(textOf(json?.choices?.[0]?.delta?.content ?? ''));
          // v1.4.151：delta 先过 think 过滤状态机（中转站把思考过程包在 content
          // 的 think 标签里流式返回的场景），净正文才进 full/onDelta
          const cleanDelta = delta ? thinkFilter.feed(delta) : '';
          if (cleanDelta) {
            full += cleanDelta;
            try {
              onDelta(cleanDelta);
            } catch (deltaErr) {
              // onDelta 回调抛异常（如 SSE 写入失败），终止流并抛出
              cancelReader();
              throw new Error(`流式输出回调失败：${deltaErr.message}`);
            }
          }
          // 思考增量：DeepSeek/Kimi/GLM 系用 reasoning_content，部分网关用 reasoning/thinking
          const d = json?.choices?.[0]?.delta;
          const rawReason = d?.reasoning_content ?? d?.reasoning ?? d?.thinking;
          if (typeof rawReason === 'string' && rawReason) {
            try {
              onReason?.(unescapeUnicode(rawReason));
            } catch { /* 思考回调失败不影响正文流 */ }
          }
          if (json?.choices?.[0]?.finish_reason) {
            finishReason = json.choices[0].finish_reason;
          }
        } catch (e) {
          if (e instanceof Error && !(e instanceof SyntaxError) && e.message?.startsWith('模型流式响应出错')) {
            throw e;
          }
          // 忽略无法解析的中间帧
        }
      }
      // 仅在收到真实数据帧时重置空闲计时器——网关发 keepalive 注释流时不重置，确保空闲超时能正确触发
      if (gotData) resetIdleTimer();
    }
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    // 网关在流中返回的明确错误（如 503 过载/限流/余额不足）原样抛出，不能静默吞掉
    if (e.message?.startsWith('模型流式响应出错')) throw e;
    // 空闲超时错误：原样抛出，让上层重试机制处理
    if (e.message?.startsWith('流式响应超时')) throw e;
    // 其他异常：流中断时尽量保留已生成内容，但标记为 length 防止调用方误认为模型已自然收尾
    finishReason = 'length';
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    if (signalAbortCleanup) signalAbortCleanup();
    // 统一释放底层连接：正常结束/异常抛出路径都取消 reader（流已关闭时 cancel 为无害空操作）
    try { reader.cancel().catch(() => {}); } catch { /* ignore */ }
  }

  // 流末残留帧处理 + think 过滤器 holdback 清空（未闭合残段进思考面板/正文残字照常透出）
  if (buffer.trim()) {
    const payload = buffer.trim().replace(/^data:/, '').trim();
    if (payload && payload !== '[DONE]') {
      try {
        const json = JSON.parse(payload);
        const delta = unescapeUnicode(json?.choices?.[0]?.delta?.content ?? '');
        const cleanDelta = delta ? thinkFilter.feed(delta) : '';
        if (cleanDelta) { full += cleanDelta; onDelta(cleanDelta); }
      } catch { /* ignore */ }
    }
  }
  const tail = thinkFilter.flush();
  if (tail) { full += tail; try { onDelta(tail); } catch { /* ignore */ } }

  return { content: full, finishReason };
}

export { PROVIDER_PRESETS, DEFAULT_CONFIG };
