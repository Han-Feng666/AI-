import { db, getSetting, setSetting } from './db.js';
import { toSimplified } from './t2s.js';

export function countWords(text) {
  if (!text) return 0;
  const noWs = String(text).replace(/\s+/g, '');
  const cjk = (noWs.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  const other = noWs.length - cjk;
  return cjk + Math.round(other / 2);
}

export function getLLMConfig() {
  try {
    const cfg = JSON.parse(getSetting('llm_config') || '{}');
    return normalizeLLMConfig(cfg);
  } catch {
    return {};
  }
}

// 规范化 LLM 配置的数值字段：防历史数据/手输把 temperature/maxTokens/contextLength 存成字符串，
// 导致部分服务商严格类型校验时报 400（如 'temperature' must be Float）
export function normalizeLLMConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return {};
  const out = { ...cfg };
  const toNum = (v, def) => {
    if (v === null || v === undefined || v === '') return def;
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  };
  if (out.temperature !== undefined) out.temperature = Math.min(1.99, Math.max(0, toNum(out.temperature, 0.9)));
  if (out.maxTokens !== undefined) out.maxTokens = toNum(out.maxTokens, 8192);
  if (out.contextLength !== undefined) out.contextLength = toNum(out.contextLength, 32768);
  if (out.max_tokens !== undefined) out.max_tokens = toNum(out.max_tokens, 8192);
  if (out.compressThreshold !== undefined) out.compressThreshold = Math.min(0.95, Math.max(0.1, toNum(out.compressThreshold, 0.5)));
  // 分阶段思考强度：{ planning, writing, analysis, summary } 每项 'off'|'low'|'medium'|'high'|'xhigh'|'inherit'
  // 非法键与非法档位值直接丢弃，防御前端传脏数据
  if (out.thinkingTasks && typeof out.thinkingTasks === 'object' && !Array.isArray(out.thinkingTasks)) {
    const VALID = new Set(['off', 'low', 'medium', 'high', 'xhigh', 'inherit']);
    const clean = {};
    for (const [k, v] of Object.entries(out.thinkingTasks)) {
      if (VALID.has(String(v))) clean[k] = String(v);
    }
    if (Object.keys(clean).length) out.thinkingTasks = clean;
    else delete out.thinkingTasks;
  } else {
    delete out.thinkingTasks;
  }
  return out;
}

export function saveLLMConfig(config) {
  setSetting('llm_config', JSON.stringify(normalizeLLMConfig(config)));
}

export function getNovel(id) {
  const n = db.prepare('SELECT * FROM novels WHERE id = ?').get(id);
  if (n) {
    try { n.style_ids = JSON.parse(n.style_ids || '[]'); } catch { n.style_ids = []; }
    try { n.style_presets = parseStylePresets(n); } catch { n.style_presets = []; }
    try { n.skill_ids = JSON.parse(n.skill_ids || '[]'); } catch { n.skill_ids = []; }
    try { n.story_arcs = n.story_arcs ? JSON.parse(n.story_arcs) : null; } catch { n.story_arcs = null; }
    try { n.expanded_world = n.expanded_world ? JSON.parse(n.expanded_world) : null; } catch { n.expanded_world = null; }
    try { n.plan_extras = n.plan_extras ? JSON.parse(n.plan_extras) : null; } catch { n.plan_extras = null; }
  }
  return n;
}

export function parseStylePresets(novel) {
  if (!novel) return [];
  return String(novel.style_presets || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getStyles(ids) {
  if (!ids || !ids.length) return [];
  const unique = [...new Set(ids.map(Number).filter(Boolean))];
  if (!unique.length) return [];
  const placeholders = unique.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM styles WHERE id IN (${placeholders})`).all(...unique);
}

export function getStyle(id) {
  return db.prepare('SELECT * FROM styles WHERE id = ?').get(id);
}

// v1.4.111 从风格库学习结果提取原作人物名/称谓黑名单（analysis JSON 的 characters 字段）
export function getStylesBorrowedNames(ids) {
  const styles = getStyles(ids);
  const names = [];
  for (const s of styles) {
    try {
      let parsed = JSON.parse(s.analysis || '');
      // 兼容 {"object": {...}} 包装结构（与 formatKnowledgeBlock 同款防护）
      if (parsed && typeof parsed === 'object' && parsed.object && typeof parsed.object === 'object') parsed = parsed.object;
      if (parsed && Array.isArray(parsed.characters)) names.push(...parsed.characters);
    } catch { /* analysis 是纯文本或为空 */ }
  }
  // v1.4.154 繁体源风格书人名名单简体化（与知识库名单同款治理）
  return names.map((n) => toSimplified(String(n || '').trim())).filter((n) => n.length >= 2);
}

// v1.4.111 参考作品人名清洗：把参考文本中的原作人名/称谓替换为"原作角色N"，
// 让模型在输入侧就看不到原人名（想抄都没得抄），与输出侧 scanBorrowedNames 形成双保险。
// 长名优先替换，避免短名先替换破坏长名匹配
export function scrubNames(text, names) {
  let s = String(text || '');
  if (!s || !names || !names.length) return s;
  const uniq = [...new Set(names.map((n) => String(n || '').trim()).filter((n) => n.length >= 2))];
  uniq.sort((a, b) => b.length - a.length);
  uniq.forEach((n, i) => { s = s.split(n).join(`原作角色${i + 1}`); });
  return s;
}

// v1.4.111 参考作品人物名挪用检测：黑名单子串匹配，零 LLM 成本。
// 命中即硬伤——学习库只允许借鉴情节/世界观/地名/势力，人物名与称谓严禁进本书
export function scanBorrowedNames(text, names) {
  const s = String(text || '');
  if (!s || !names || !names.length) return [];
  const hits = [];
  const seen = new Set();
  for (const raw of names) {
    const n = String(raw || '').trim();
    if (n.length < 2 || seen.has(n)) continue;
    seen.add(n);
    let count = 0;
    let idx = s.indexOf(n);
    while (idx !== -1) {
      count++;
      idx = s.indexOf(n, idx + n.length);
    }
    if (count > 0) {
      hits.push({ word: `挪用参考人物「${n}」`, count, template: true });
    }
  }
  return hits;
}

export function parseStyleIds(novel) {
  if (!novel) return [];
  const v = novel.style_ids;
  if (Array.isArray(v)) return v.map(Number).filter(Boolean);
  try { return JSON.parse(v || '[]').map(Number).filter(Boolean); } catch { return []; }
}

// 超长文本抽样：保留开头、均匀抽取中段、保留结尾，用于风格分析等大文本场景
export function sampleText(text, budget = 60000) {
  if (!text) return '';
  const total = text.length;
  if (total <= budget) return text;
  const KEEP_START = Math.floor(budget * 0.2);
  const KEEP_END = Math.floor(budget * 0.2);
  const middleBudget = budget - KEEP_START - KEEP_END;
  const pieces = [text.slice(0, KEEP_START)];
  const middle = text.slice(KEEP_START, total - KEEP_END);
  if (middleBudget > 0 && middle.length) {
    const pieceLen = 3000;
    const count = Math.max(1, Math.min(12, Math.floor(middleBudget / pieceLen)));
    for (let i = 0; i < count; i++) {
      const start = Math.floor(((i + 0.5) / count) * middle.length);
      pieces.push(middle.slice(start, Math.min(start + pieceLen, middle.length)));
    }
  }
  pieces.push(text.slice(total - KEEP_END));
  return pieces.join('\n\n……（此处省略，下接原文抽样）……\n\n');
}

// 伏笔清单
export function getForeshadowings(novelId) {
  return db.prepare(
    "SELECT * FROM foreshadowings WHERE novel_id = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, id DESC"
  ).all(novelId);
}

export function getOpenForeshadowings(novelId, limit = 30, beforeIndex = null) {
  if (beforeIndex !== null) {
    return db.prepare(
      'SELECT * FROM foreshadowings WHERE novel_id = ? AND status = ? AND chapter_index < ? ORDER BY id ASC LIMIT ?'
    ).all(novelId, 'open', beforeIndex, limit);
  }
  return db.prepare(
    'SELECT * FROM foreshadowings WHERE novel_id = ? AND status = ? ORDER BY id ASC LIMIT ?'
  ).all(novelId, 'open', limit);
}

export function formatForeshadowList(items) {
  if (!items || !items.length) return '';
  return items
    .map((f, i) => `${i + 1}. ${f.content}（第${f.chapter_index || '?'}章埋下${f.note ? '；备注：' + f.note : ''}）`)
    .join('\n');
}

// 关键剧情事实锚点：长期连载中防止设定冲突与关键信息遗忘。
// v1.4.112 千章锚点采样：默认只取最近 limit 条时，千章后前期事实永远不露出。
// 改为两级：最近 60% 名额给最新事实，其余名额按每 50 章一个锚点从更早事实中采样，
// 保证"开篇设定/中期转折"在超长篇中仍可见。
export function getKeyMoments(novelId, limit = 80, beforeIndex = null) {
  const ANCHOR_EVERY = 50;
  const total = beforeIndex !== null
    ? db.prepare('SELECT COUNT(*) c FROM novel_key_moments WHERE novel_id = ? AND chapter_index < ?').get(novelId, beforeIndex)?.c || 0
    : db.prepare('SELECT COUNT(*) c FROM novel_key_moments WHERE novel_id = ?').get(novelId)?.c || 0;
  if (total <= limit) {
    return beforeIndex !== null
      ? db.prepare('SELECT * FROM novel_key_moments WHERE novel_id = ? AND chapter_index < ? ORDER BY id DESC LIMIT ?').all(novelId, beforeIndex, limit).reverse()
      : db.prepare('SELECT * FROM novel_key_moments WHERE novel_id = ? ORDER BY id DESC LIMIT ?').all(novelId, limit).reverse();
  }
  const recentN = Math.max(Math.floor(limit * 0.6), 10);
  const recent = beforeIndex !== null
    ? db.prepare('SELECT * FROM novel_key_moments WHERE novel_id = ? AND chapter_index < ? ORDER BY id DESC LIMIT ?').all(novelId, beforeIndex, recentN)
    : db.prepare('SELECT * FROM novel_key_moments WHERE novel_id = ? ORDER BY id DESC LIMIT ?').all(novelId, recentN);
  const recentIds = new Set(recent.map((r) => r.id));
  const minRecentCh = recent.length ? Math.min(...recent.map((r) => r.chapter_index)) : 0;
  const anchorQuota = limit - recent.length;
  const anchors = [];
  if (anchorQuota > 0) {
    const older = beforeIndex !== null
      ? db.prepare('SELECT * FROM novel_key_moments WHERE novel_id = ? AND chapter_index < ? ORDER BY chapter_index').all(novelId, beforeIndex)
      : db.prepare('SELECT * FROM novel_key_moments WHERE novel_id = ? ORDER BY chapter_index').all(novelId);
    const bucket = new Map();
    for (const r of older) {
      if (recentIds.has(r.id) || r.chapter_index >= minRecentCh) continue;
      const b = Math.floor(Number(r.chapter_index || 0) / ANCHOR_EVERY);
      if (!bucket.has(b)) bucket.set(b, []);
      bucket.get(b).push(r);
    }
    // 每桶取 1 条（内容最长的优先，信息量更大）
    for (const items of bucket.values()) {
      items.sort((a, b) => String(b.content).length - String(a.content).length);
      anchors.push(items[0]);
    }
    anchors.sort((a, b) => a.chapter_index - b.chapter_index);
  }
  return [...anchors.slice(-anchorQuota), ...recent].sort((a, b) => (a.chapter_index || 0) - (b.chapter_index || 0));
}

export function formatKeyMoments(items) {
  if (!items || !items.length) return '';
  return items
    .map((m) => `- ${m.content}${m.chapter_index ? `（第${m.chapter_index}章）` : ''}`)
    .join('\n');
}

export function addKeyMomentUnique(novelId, content, chapterIndex) {
  const text = String(content || '').trim();
  if (!text) return null;
  const exists = db.prepare(
    "SELECT id FROM novel_key_moments WHERE novel_id = ? AND (content = ? OR instr(?, content) > 0 OR instr(content, ?) > 0)"
  ).get(novelId, text, text, text.slice(0, 20));
  if (exists) return null;
  const info = db.prepare(
    'INSERT INTO novel_key_moments (novel_id, content, chapter_index) VALUES (?,?,?)'
  ).run(novelId, text, chapterIndex || 0);
  return db.prepare('SELECT * FROM novel_key_moments WHERE id = ?').get(info.lastInsertRowid);
}

// 阶段记忆（卷快照）：每 50 章浓缩一条，超长连载中早期剧情不丢
export function getStageMemories(novelId, beforeIndex = null) {
  if (beforeIndex !== null) {
    return db.prepare(
      'SELECT * FROM novel_stage_memories WHERE novel_id = ? AND stage_end < ? ORDER BY stage_no'
    ).all(novelId, beforeIndex);
  }
  return db.prepare(
    'SELECT * FROM novel_stage_memories WHERE novel_id = ? ORDER BY stage_no'
  ).all(novelId);
}

export function upsertStageMemory(novelId, stageNo, start, end, content) {
  const exists = db.prepare(
    'SELECT id FROM novel_stage_memories WHERE novel_id = ? AND stage_no = ?'
  ).get(novelId, stageNo);
  const text = String(content || '').trim();
  if (!text) return null;
  if (exists) {
    db.prepare(
      "UPDATE novel_stage_memories SET stage_start = ?, stage_end = ?, content = ?, updated_at = datetime('now','localtime') WHERE id = ?"
    ).run(start, end, text, exists.id);
    return db.prepare('SELECT * FROM novel_stage_memories WHERE id = ?').get(exists.id);
  }
  const info = db.prepare(
    'INSERT INTO novel_stage_memories (novel_id, stage_no, stage_start, stage_end, content) VALUES (?,?,?,?,?)'
  ).run(novelId, stageNo, start, end, text);
  return db.prepare('SELECT * FROM novel_stage_memories WHERE id = ?').get(info.lastInsertRowid);
}

export function formatStageMemories(items, limit = 3) {
  if (!items || !items.length) return '';
  return items
    .slice(-limit)
    .map((s) => `【第${s.stage_no}阶段 · 第${s.stage_start}-${s.stage_end}章】${s.content}`)
    .join('\n\n');
}

// 角色档案：确保长篇连载中角色性格、言行、目标前后一致
export function getCharacterProfiles(novelId) {
  return db.prepare(
    'SELECT * FROM novel_character_profiles WHERE novel_id = ? ORDER BY id'
  ).all(novelId);
}

export function upsertCharacterProfile(novelId, name, profile, chapterIndex) {
  const text = String(profile || '').trim();
  const cname = String(name || '').trim();
  if (!text || !cname) return null;
  const exists = db.prepare(
    'SELECT id FROM novel_character_profiles WHERE novel_id = ? AND char_name = ?'
  ).get(novelId, cname);
  if (exists) {
    db.prepare(
      "UPDATE novel_character_profiles SET profile = ?, chapter_index = ?, updated_at = datetime('now','localtime') WHERE id = ?"
    ).run(text, chapterIndex || 0, exists.id);
    return db.prepare('SELECT * FROM novel_character_profiles WHERE id = ?').get(exists.id);
  }
  const info = db.prepare(
    'INSERT INTO novel_character_profiles (novel_id, char_name, profile, chapter_index) VALUES (?,?,?,?)'
  ).run(novelId, cname, text, chapterIndex || 0);
  return db.prepare('SELECT * FROM novel_character_profiles WHERE id = ?').get(info.lastInsertRowid);
}

export function formatCharacterProfiles(items) {
  if (!items || !items.length) return '';
  return items.map((c) => `- ${c.char_name}：${c.profile}`).join('\n');
}

export function getRecentChapters(novelId, n = 2, beforeIndex = null) {
  if (beforeIndex !== null) {
    return db.prepare('SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != \'\' AND chapter_index < ? ORDER BY chapter_index DESC LIMIT ?').all(novelId, beforeIndex, n).reverse();
  }
  return db.prepare('SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != \'\' ORDER BY chapter_index DESC LIMIT ?').all(novelId, n).reverse();
}

export function getCharacters(novelId) {
  return db.prepare('SELECT * FROM characters WHERE novel_id = ? ORDER BY id').all(novelId);
}

export function getFactions(novelId) {
  return db.prepare('SELECT * FROM factions WHERE novel_id = ? ORDER BY id').all(novelId);
}

export function getRelationships(novelId) {
  return db.prepare('SELECT * FROM relationships WHERE novel_id = ?').all(novelId);
}

export function getChapters(novelId) {
  return db.prepare('SELECT id, novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, word_count, status, ai_score, created_at, updated_at FROM chapters WHERE novel_id = ? ORDER BY chapter_index').all(novelId);
}

export function getChapter(novelId, chapterIndex) {
  return db.prepare('SELECT * FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novelId, chapterIndex);
}

export function getMaxChapterIndex(novelId) {
  const row = db.prepare('SELECT MAX(chapter_index) m FROM chapters WHERE novel_id = ?').get(novelId);
  return row ? (row.m || 0) : 0;
}

// 判定是否应自动首次压缩：未启用压缩时，最近已写章节注入下章的字符数超过模型上下文预算的阈值比例
export function shouldAutoCompress(novel, config, recentChars) {
  if (config && config.autoCompress === false) return false;
  if (novel && novel.context_compressed == 1) return false;
  const ctx = Number(config?.contextLength) || 32768;
  const out = Number(config?.maxTokens) || 8192;
  const budget = Math.max(4096, Math.floor(ctx - out - 4096));
  const threshold = Number(config?.compressThreshold) || 0.5;
  // token 近似换字符：×1.5（中文），下限 4000 字避免短篇过早压缩
  const charLimit = Math.max(4000, Math.round(budget * threshold * 1.5));
  return Number(recentChars) >= charLimit;
}

export function getChapterBackups(novelId, chapterIndex) {
  return db.prepare('SELECT id, novel_id, chapter_index, title, content, reason, created_at FROM chapter_backups WHERE novel_id = ? AND chapter_index = ? ORDER BY id DESC').all(novelId, chapterIndex);
}

export function getWorldSettings(novelId) {
  return db.prepare("SELECT * FROM world_settings WHERE novel_id = ? ORDER BY CASE category WHEN '人物' THEN 0 WHEN '地点' THEN 1 WHEN '势力' THEN 2 WHEN '物品' THEN 3 WHEN '时间线' THEN 4 WHEN '其他' THEN 5 END, id").all(novelId);
}

// v1.4.112 预算截断：千章后 world_settings 累积巨大，超预算按类目优先级
// （人物>地点>势力>物品>时间线>其他）保留，整类省略并注明。
export function formatWorldSettings(items, budget = 6000) {
  if (!items || !items.length) return '';
  const groups = {};
  for (const s of items) {
    (groups[s.category || '其他'] = groups[s.category || '其他'] || []).push(s);
  }
  const PRIORITY = ['人物', '地点', '势力', '物品', '时间线', '其他'];
  const lines = [];
  let used = 0, omittedCats = [];
  for (const cat of PRIORITY) {
    const list = groups[cat];
    if (!list || !list.length) continue;
    const catLines = [`【${cat}】`, ...list.map((s) => `- ${s.name}：${s.content}`)];
    const catLen = catLines.join('\n').length;
    if (used + catLen > budget) {
      // 类目本身超预算：逐条装入直到放不下
      let partial = [`【${cat}】`];
      for (const s of list) {
        const l = `- ${s.name}：${s.content}`;
        if (used + partial.join('\n').length + l.length > budget) { omittedCats.push(cat); break; }
        partial.push(l);
      }
      if (partial.length > 1) { lines.push(...partial); used += partial.join('\n').length + 1; }
      continue;
    }
    lines.push(...catLines);
    used += catLen + 1;
  }
  const extraCats = Object.keys(groups).filter((c) => !PRIORITY.includes(c));
  for (const cat of extraCats) {
    const list = groups[cat];
    const catLines = [`【${cat}】`, ...list.map((s) => `- ${s.name}：${s.content}`)];
    if (used + catLines.join('\n').length > budget) { omittedCats.push(cat); continue; }
    lines.push(...catLines);
    used += catLines.join('\n').length + 1;
  }
  if (!lines.length) return '';
  const note = omittedCats.length ? `\n（另有 ${omittedCats.join('、')} 类设定因篇幅未列出，完整内容见设定面板，引用时不得与其冲突）` : '';
  return lines.join('\n') + note;
}

// 逐章摘要链：按 token 预算保留摘要，最近优先（预算不足时丢最老摘要）
export function buildHistorySummaries(novelId, budgetTokens, beforeIndex = null) {
  const sql = beforeIndex !== null
    ? "SELECT chapter_index, title, summary FROM chapters WHERE novel_id = ? AND summary != '' AND chapter_index < ? ORDER BY chapter_index"
    : "SELECT chapter_index, title, summary FROM chapters WHERE novel_id = ? AND summary != '' ORDER BY chapter_index";
  const rows = beforeIndex !== null ? db.prepare(sql).all(novelId, beforeIndex) : db.prepare(sql).all(novelId);
  if (!budgetTokens || budgetTokens <= 0 || rows.length <= 1) return rows;
  const kept = [];
  let used = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const t = estimateTokens(`第${rows[i].chapter_index}章 ${rows[i].title}：${rows[i].summary}`) + 1;
    if (kept.length && used + t > budgetTokens) break;
    kept.unshift(rows[i]);
    used += t;
  }
  return kept;
}

// 千章锚点采样（v1.4.112）：预算不足丢最老摘要时，中间剧情会出现"记忆断层"——
// 最近 N 章很细、更早全部消失。改为两级保留：最近优先 + 每 25 章强制保留 1 条锚点
// （卷首/重大转折大概率落在锚点上），断层从"几百章"缩到"最多 25 章"。
// 腾位策略：从已保留的非锚点中挑成本足够、离锚点最近的牺牲者，保护最新 2 条与全书首章。
const HISTORY_ANCHOR_EVERY = 25;
export function buildHistorySummariesAnchored(novelId, budgetTokens, beforeIndex = null) {
  const rows = buildHistorySummaries(novelId, 0, beforeIndex);
  if (!budgetTokens || budgetTokens <= 0 || rows.length <= 1) return rows;
  const lineOf = (r) => `第${r.chapter_index}章 ${r.title}：${r.summary}`;
  const cost = (r) => estimateTokens(lineOf(r)) + 1;
  const isAnchor = (r) => (Number(r.chapter_index) - 1) % HISTORY_ANCHOR_EVERY === 0;
  const kept = [];
  let used = 0;
  let brokeAt = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const t = cost(rows[i]);
    if (used + t > budgetTokens) { brokeAt = i; break; }
    kept.unshift(rows[i]);
    used += t;
  }
  if (brokeAt < 0) return kept;
  const keptSet = new Set(kept.map((r) => r.chapter_index));
  for (let i = brokeAt; i >= 0; i--) {
    const r = rows[i];
    if (!isAnchor(r)) continue;
    const t = cost(r);
    if (used + t <= budgetTokens) { kept.unshift(r); used += t; keptSet.add(r.chapter_index); continue; }
    // 腾位：从已保留的非锚点里找成本 >= 锚点、离锚点最近、避开首章的牺牲者。
    // 保护最新 2 条（预算极小时保护数降为 0，锚点优先于"最后一条摘要"）。
    const protectNewest = Math.min(2, Math.floor(kept.length / 2));
    const candidates = kept
      .filter((x) => !isAnchor(x)
        && x.chapter_index !== rows[0].chapter_index
        && kept.filter((y) => y.chapter_index > x.chapter_index).length >= protectNewest
        && cost(x) >= t)
      .sort((a, b) => Math.abs(a.chapter_index - r.chapter_index) - Math.abs(b.chapter_index - r.chapter_index));
    const victim = candidates[0];
    if (!victim) continue;
    kept.splice(kept.indexOf(victim), 1);
    used = used - cost(victim) + t;
    kept.unshift(r);
    keptSet.add(r.chapter_index);
  }
  kept.sort((a, b) => a.chapter_index - b.chapter_index);
  return kept;
}

export function getNovelProgressText(novel, recentChapters) {
  const lines = [];
  lines.push(`书名：${novel.title || '未命名'}`);
  lines.push(`类型：${novel.genre || '未设定'}`);
  if (novel.world_view) lines.push(`世界观：${novel.world_view.slice(0, 500)}`);
  if (novel.outline) lines.push(`大纲：${novel.outline.slice(0, 800)}`);
  if (recentChapters.length) {
    lines.push('最近剧情：');
    for (const c of recentChapters) {
      lines.push(`第${c.chapter_index}章 ${c.title}：${String(c.content).slice(0, 600)}`);
    }
  }
  return lines.join('\n');
}

// ---------- v1.4.112: 上下文压缩质量与超长篇连续性 ----------

// 中文专有名词候选提取（用于简报实体追踪）：不追求精确 NER——只要新旧简报
// 用同一套规则，覆盖率对比就有意义。策略：书名号/引号内容 + 2 字窗口(频次>=3)
// + 3 字窗口(频次>=2)，再用"包含归属"去重（片段属于更长的已收录实体时剔除）。
export function extractBriefEntities(brief) {
  const text = String(brief || '');
  if (!text) return new Set();
  const found = new Set();
  // 1. 书名号/引号内的词（功法/地名/物品等）
  for (const m of text.matchAll(/[《“]([^《》”]{2,8})[》”]/g)) found.add(m[1]);
  // 2. 滑动窗口频次统计
  const cn = text.replace(/[^\u4e00-\u9fa5]/g, '|'); // 非中文字符作分隔，防跨标点串词
  const freq2 = new Map();
  const freq3 = new Map();
  for (const seg of cn.split('|')) {
    for (let i = 0; i + 2 <= seg.length; i++) {
      const w2 = seg.slice(i, i + 2);
      freq2.set(w2, (freq2.get(w2) || 0) + 1);
      if (i + 3 <= seg.length) {
        const w3 = seg.slice(i, i + 3);
        freq3.set(w3, (freq3.get(w3) || 0) + 1);
      }
    }
  }
  for (const [w, n] of freq2) if (n >= 3) found.add(w);
  for (const [w, n] of freq3) if (n >= 2) found.add(w);
  // 3. 去重归属：2 字窗口若是某个已收录 3 字实体的子串且频次相近，剔除片段
  for (const w2 of [...found]) {
    if (w2.length !== 2) continue;
    for (const [w3, n3] of freq3) {
      if (n3 >= 2 && w3.includes(w2)) { found.delete(w2); break; }
    }
  }
  // 4. 过滤常见虚词/通用词
  const STOP = new Set(['他们', '自己', '一个', '什么', '没有', '这个', '已经', '但是', '可是', '因为', '所以', '如果', '现在', '知道', '觉得', '然后', '之后', '这些', '那些', '一下', '起来', '出来', '时候', '东西', '地方', '样子', '如何', '成为', '出现', '发现', '开始', '继续', '决定', '准备', '为了', '而且', '还是', '不是', '就是', '也是', '都是', '一阵', '一声', '有些', '一点', '一起', '起来']);
  for (const w of [...found]) if (STOP.has(w)) found.delete(w);
  return found;
}

// 简报健康度：字数区间 + 状态卡存在 + 悬念/伏笔要素 + 实体密度
export function estimateBriefHealth(brief) {
  const text = String(brief || '').trim();
  const issues = [];
  if (!text) return { score: 0, issues: ['简报为空'] };
  const len = text.length;
  if (len < 300) issues.push(`简报过短（${len} 字，信息量不足）`);
  if (len > 8000) issues.push(`简报过长（${len} 字，占用上下文过多）`);
  const hasStateCard = /【?当前状态卡】?|当前状态[:：]/.test(text);
  if (!hasStateCard) issues.push('缺少【当前状态卡】（主角状态/位置/活跃悬念等结构化要素）');
  const suspenseHits = (text.match(/悬念|伏笔|未解|待查|谜团|下落不明|尚未/g) || []).length;
  if (suspenseHits === 0) issues.push('未提及任何悬念/伏笔状态，长篇续写易丢线');
  const entities = extractBriefEntities(text);
  if (entities.size < 5) issues.push(`关键实体过少（${entities.size} 个），专名可能被压缩丢失`);
  let score = 100;
  score -= Math.max(0, 300 - len) / 3;            // 过短惩罚
  score -= Math.max(0, len - 8000) / 100;          // 过长惩罚
  if (!hasStateCard) score -= 25;
  if (suspenseHits === 0) score -= 20;
  if (entities.size < 5) score -= 15;
  return { score: Math.max(0, Math.round(score)), issues, length: len, entityCount: entities.size };
}

// 新旧简报连续性校验：旧简报的关键实体在新简报中的留存率。
// 返回 { coverage, lost }；coverage < 阈值说明增量压缩丢信息，剧情可能断线。
export function validateBriefContinuity(oldBrief, newBrief) {
  const oldEnts = extractBriefEntities(oldBrief);
  if (!oldEnts.size) return { coverage: 1, lost: [] };
  const newText = String(newBrief || '');
  let hit = 0;
  const lost = [];
  for (const e of oldEnts) {
    if (newText.includes(e)) hit++;
    else lost.push(e);
  }
  return { coverage: hit / oldEnts.size, lost: lost.slice(0, 30) };
}

// 压缩模式衔接块：简报只覆盖到 compressed_upto_chapter，之后新写章节靠
// "滞后章节摘要 + 上一章末尾原文"无缝续写。三段全空返回空串。
export function buildContinuityBlock(novelId, idx, compressedUpto, { tailChars = 1200, briefLagSummaryChapters = 5 } = {}) {
  const parts = [];
  const upto = Number(compressedUpto) || 0;
  // 1. 简报截止后新写章节的摘要（简报未覆盖的剧情缝隙）
  if (upto > 0 && idx - 1 > upto) {
    const rows = db.prepare(
      "SELECT chapter_index, title, summary FROM chapters WHERE novel_id = ? AND chapter_index > ? AND chapter_index < ? AND summary != '' ORDER BY chapter_index DESC LIMIT ?"
    ).all(novelId, upto, idx, briefLagSummaryChapters);
    if (rows.length) {
      const lines = rows.reverse().map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary}`);
      parts.push(`【简报滞后章节摘要（故事状态简报截止第${upto}章，以下为之后新写章节的剧情，必须无缝衔接）】\n${lines.join('\n')}`);
    }
  }
  // 2. 上一章末尾原文（文风与场景的无缝接口）
  const prev = db.prepare("SELECT content FROM chapters WHERE novel_id = ? AND chapter_index = ? AND content != ''").get(novelId, idx - 1);
  if (prev) {
    const tail = String(prev.content).slice(-tailChars);
    parts.push(`【上一章结尾原文（紧接此场景续写，人称/时间/地点必须连贯）】\n${tail}`);
  }
  return parts.join('\n\n');
}

// 上下文装配报告：生成前统计各记忆块体量，用于监控与告警
export function summarizeContextParts(parts) {
  const detail = [];
  let total = 0;
  for (const [name, text] of parts) {
    const t = String(text || '');
    if (!t) continue;
    detail.push({ name, chars: t.length, tokens: estimateTokens(t) });
    total += t.length;
  }
  return { total, tokens: detail.reduce((s, d) => s + d.tokens, 0), detail };
}

// ---------- AI 高频词黑名单硬过滤 ----------
// 这些词是 AI 写作的高频指纹。真人小说偶尔也会用个别词，
// 但同一章出现过多即为"AI 味信号"，作为质量门的硬性判定依据。
export const AI_BLACKLIST = [
  '仿佛', '宛如', '犹如', '好似', '不禁', '微微一怔', '喃喃自语', '呢喃',
  '心底涌起', '眸底', '眸子', '眼底深处', '五味杂陈', '若有所思', '氤氲',
  '缱绻', '旖旎', '潋滟', '时光荏苒', '岁月如梭', '岁月静好', '感慨万千',
  '深吸一口气', '久久不能平静', '嘴角勾起一抹', '闪过一丝精光', '绽放出',
  '熠熠生辉', '袅袅', '流淌着', '诉说着', '仿佛能听到', '似乎一切',
  // 2026-08 扩充：真人写作几乎不用的 AI 腔词汇（泛 AI 时代高频）
  '眼眸中', '眼底闪过一丝', '刹那间', '瞬时间', '下一刻', '下一瞬', '下一秒',
  '与此同时', '在这一刻', '那一瞬间', '话锋一转', '轻声细语', '低声呢喃',
  '不由自主地', '下意识地', '不经意间', '猛然间', '倏然', '赫然', '骤然间',
  '心中一惊', '心头一紧', '面色微变', '脸色微变', '眼中闪过一丝', '眼神微眯',
  '淡淡开口', '缓缓开口', '嘴角微微扬起', '嘴角勾起', '露出一丝', '露出一抹',
  '浮现出一丝', '涌上一股', '涌过一丝', '掠过一丝', '拂过一丝', '一股无名火',
  '微微一叹', '轻叹一声', '长叹一口气', '呼出一口浊气', '平复了一下心情',
  '深吸了口气', '深呼一口气', '陷入了沉思', '沉默片刻', '沉吟片刻', '顿了顿',
  '似乎在思考', '像是在思考', '若有所思地', '意味深长地', '意有所指', '弦外之音',
  '氛围一下子', '气氛瞬间', '空气突然安静', '画面感极强', '镜头一转', '时间仿佛静止',
  '一切仿佛', '似乎一切', '仿佛回到了', '仿佛置身于', '似曾相识', '一股暖流',
  '心头一暖', '心里暖暖的', '感慨道', '喃喃道', '轻声道', '低声道', '沉声道',
  '冷冷道', '淡漠道', '平静道', '淡然道', '缓缓道', '一字一句道', '开口道',
  // 2026-09 扩充：情绪反应模板词（AI 让角色用同一套身体反应表达震惊/紧张）
  '如遭雷击', '大脑一片空白', '心脏漏了一拍', '呼吸一窒', '浑身一僵', '瞳孔骤缩',
  '喉结滚动', '指节捏得发白', '指节泛白', '周身一寒', '遍体生寒', '头皮发麻',
  // 2026-10 扩充：影视分镜腔 / 解释旁白 / 说明书介绍
  '这一幕', '这一画面', '镜头拉近', '镜头推进', '特写', '慢镜头',
  '目光落在', '视线落在', '声音响起', '画面定格',
  '这意味着', '这代表着', '这预示着', '这说明他',
  '年约', '约莫二十', '约莫三十',
  // 2026-10 二次扩充（v1.4.107）：微动作/笑声/气势反应模板词——AI 让角色用同一套身体反应演戏
  '浑身一震', '神色一凛', '目光灼灼', '杀意顿生', '心头火起', '眼皮一跳',
  '眉心紧蹙', '喉头一哽', '冷笑一声', '嗤笑一声', '轻笑一声', '声音一冷',
  '指腹摩挲', '眸光一闪', '眸色微沉', '眼神一厉', '气息一变', '气势暴涨',
  // 2026-10 三次扩充（v1.4.108 形容词专项）：套版形容修饰——AI 凑描写密度的招牌搭配
  '说不清道不明', '难以言喻', '无与伦比', '死一般的寂静', '落针可闻',
  '眼底闪过一抹', '眼中闪过一丝讶异', '如释重负', '若有所思地看着',
  '意味深长地看', '恰到好处的', '职业化的笑容', '标准的假笑',
  '锋利的棱角', '坚毅的轮廓', '冷峻的面容', '苍白的纸', '刺骨的寒意',
  '钻心的疼', '森然的杀意', '狰狞的伤疤', '黝黑的肌肤', '白皙修长的手指',
  // 2026-11 扩充（v1.4.161 用户实报"正文仍有明显 AI 味"）：高频动作模板词——
  // AI 让角色用同一套小动作演戏（摇头/点头/挑眉/耸肩/倒吸凉气），一章内反复出现即模板化
  '摇了摇头', '点了点头', '耸了耸肩', '摊了摊手', '挑了挑眉', '揉了揉太阳穴',
  '倒吸一口凉气', '倒吸了一口凉气', '咽了咽口水', '咽了口唾沫', '握紧了拳头',
  '攥紧了拳头', '松了口气', '长舒一口气', '舒了口气', '眨了眨眼', '眯了眯眼',
  '清了清嗓子', '咬了咬牙', '抿了抿唇', '扯了扯嘴角', '挽了挽袖子',
  '揉了揉眉心', '敲了敲桌子', '敲了敲桌面', '抱起了双臂', '环住了双臂',
  '整理了一下情绪', '定了定神', '稳了稳心神', '压下心中的', '按捺住心中的'
];

// ---------- AI 高频句式模板（正则级，比词级黑名单更能抓"AI 腔调"） ----------
// 这些是中文生成模型最常复用的句式骨架，真人偶尔用但密度绝不会高。
// 每命中一处计 1 次，纳入质量门判定。
export const AI_SENTENCE_TEMPLATES = [
  { re: /不由(?:自主|自|得)?(?:地|的)?(?:\s*)/g, label: '不由自主句式' },
  { re: /仿佛[\s\S]{0,10}?(?:静止|凝固|是个梦|什么也没发生)/g, label: '仿佛凝固句式' },
  { re: /就在(?:这个)?(?:时候|时(?:候)?|这时)/g, label: '就在这个时候' },
  { re: /时间过.{0,6}(?:飞快|飞快地|如(?:同)?(?:白驹过隙|流水))|光阴如梭/g, label: '时间飞逝句式' },
  { re: /(?:紧|紧地|紧紧)地?(?:攥紧|握住|抓住|抱着|勒紧)/g, label: '紧紧-句式' },
  { re: /一声(?:轻(?:响|轻)?|低哼|闷响|冷哼)/g, label: '一声XX句式' },
  { re: /(?:似乎|好像)想起了什么/g, label: '似乎想起什么' },
  { re: /(?:这股|那)?股(?:寒意|暖流|怒火|杀意)(?:从|自).{0,6}(?:升起|涌起|蔓延|窜起|袭来)/g, label: '一股XX从X升起' },
  { re: /心底(?:深处|里)?(?:闪过|涌起|泛起|升腾起)/g, label: '心底涌起句式' },
  { re: /心中(?:一动|一紧|一沉|大震|涌起|掀起)/g, label: '心中XX句式' },
  { re: /(?:他|她|我)的(?:瞳孔|眼眸|眸子|眼睛)(?:微微|不由|骤然)/g, label: '瞳孔骤缩句式' },
  { re: /(?:像是|好像|仿佛)要把/g, label: '像是要把句式' },
  { re: /(?:不由|忍不住)(?:抬头|低头|抬头望向|摇了摇头)/g, label: '不由抬头句式' },
  { re: /空气(?:中)?(?:仿佛|似乎)?(?:都)?(?:凝固|安静|寂静)(?:了)?(?:数|几)?(?:秒|息)?/g, label: '空气凝固句式' },
  { re: /(?:脑海中|脑海里)(?:不禁|不由|突然)?(?:浮现|闪过|涌出)/g, label: '脑海浮现句式' },
  { re: /(?:这个词|这三个字)(?:还)?(?:在|盘旋)(?:在)?(?:他|她)?(?:脑海里|脑中)/g, label: '四字盘旋句式' },
  { re: /(?:他|她)(?:深吸一口气|呼出一口气)(?:，|,)(?:然后|随即|缓缓)/g, label: '深呼一口气句式' },
  { re: /(?:嘴角|唇边)(?:却|不由|微微)(?:勾起|扬起|浮现)/g, label: '嘴角勾起句式' },
  { re: /(?:一阵|一股)(?:微风|冷风|寒风吹来|暖风)/g, label: '一阵X风句式' },
  { re: /(?:迎着|迎着风|面向|朝着)(?:朝阳|夕阳|夕阳)|(?:(?:夕阳|阳光)(?:下|中|里))(?:他的身影|影子)/g, label: '迎着夕阳句式' },
  { re: /(?:渐渐|逐渐|慢慢)(?:地|的)?(?:合拢|闭合|消散|消失|模糊)/g, label: '渐渐消散句式' },
  { re: /(?:一切|所有|全部)(?:都)?(?:仿佛|像是|似乎)?(?:陷入|归于|化作)(?:了)?(?:虚无|沉寂|平静|寂静)/g, label: '一切归于寂语句式' },
  { re: /(?:命运|宿命)(?:的)?(?:的)?(?:轮回|齿轮|嘲弄)|(?:在(?:这|那)一刻)。{0,8}命运/g, label: '命运齿轮句式' },
  // 2026-08 扩充：泛 AI 时代高频句式骨架
  { re: /(?:(?:空气|气氛|氛围|场面)(?:中)?|(?:整个)?(?:空间|房间|教室|大殿|街道))(?:仿佛|似乎|突然|骤然)?(?:安静|寂静|凝固|凝重|压抑)(?:了)?(?:下来)?(?:。|，)/g, label: '空气凝固句式2' },
  { re: /时间(?:仿佛|似乎|好像)?(?:在此刻|一瞬间|在这一刻|戛然)?(?:静止|停滞|定格)(?:了)?/g, label: '时间静止句式' },
  { re: /(?:这句|这句话|这几个字|方才那句话)(?:仿佛|似乎|像)(?:有着)?(?:千钧之重|万钧之力|无尽的重量|难以名状的)/g, label: '话语沉重句式' },
  { re: /(?:可是|但是|然而)(?:，|,)?(?:下一秒|下一瞬|下一刻|紧接着)/g, label: '但是下一秒句式' },
  { re: /(?:心底|心里|心头)(?:深处|最深处)?(?:某个|一块|一处)的/g, label: '心底某处句式' },
  { re: /(?:莫名的|一种说不清道不明的|难以抑制的|抑制不住的)(?:情绪|感觉|冲动|恐慌|愤怒|悲伤|心慌)/g, label: '莫名情绪句式' },
  { re: /(?:眼中|眼底|眼眸|眸中)(?:忽然|突然|骤然|倏然)?(?:闪|闪过一丝|掠过|泛起|浮现|沉下)/g, label: '眼底闪光句式' },
  { re: /(?:这一瞬|这一刹那|电光火石之间|电光石火间)/g, label: '一瞬之间句式' },
  { re: /(?:仿佛|似乎|好像)(?:在|是)(?:说|诉说着|低语着|喃喃着)/g, label: '仿佛在说句式' },
  { re: /(?:他|她|我)?(?:缓缓|慢慢|一点点|一寸寸)(?:睁开了眼睛|闭上眼睛|睁开眼)/g, label: '缓缓睁眼句式' },
  { re: /(?:那|这)(?:一刻|一瞬).{0,12}(?:注定|改变|扭转|揭开)/g, label: '那一刻注定句式' },
  { re: /(?:一种|一丝|一抹)(?:难以言说|无法言喻|莫名的)的/g, label: '难以言说句式' },
  { re: /(?:嘴角|唇|脸上)(?:带着|挂着|浮现出)(?:一丝|一抹)(?:浅浅的|淡淡地)/g, label: '带着一丝浅笑句式' },
  { re: /(?:深深地|深深)?(?:看了|望了|瞧了)(?:一眼|两眼).{0,6}(?:仿佛|像是)要/g, label: '深深看了一眼句式' },
  // 2026-10 三次扩充（v1.4.107）：说教对仗/接话反应/状态反应模板
  { re: /不是[^。！？\n]{1,10}(?:，|,)而是[^。！？\n]{1,18}/g, label: '不是而是对仗句式' },
  { re: /(?:话音(?:刚|一)?落下?|话语(?:刚)?落下?|声音(?:刚)?)落下/g, label: '话音落下句式' },
  { re: /(?:四周|周围|整个)(?:的)?(?:空间|空气|世界)(?:都)?(?:安静|静得|死寂|陷入沉默)/g, label: '四周安静句式' },
  { re: /呼吸(?:都)?(?:为之一?滞|随之一?滞|一?窒)/g, label: '呼吸一滞句式' },
  { re: /(?:心|心口)(?:里|中|口)?(?:咯噔|猛地一缩|一阵发紧|一凉)/g, label: '心里咯噔句式' },
  { re: /(?:任谁|换作是谁|换成任何人)(?:看了|听了)?(?:都|也会|也要)/g, label: '任谁都句式' },
  { re: /越想越(?:觉得|心惊|后怕|来气|不对劲|害怕)/g, label: '越想越句式' },
  { re: /(?:一|这)(?:声|句话)(?:像|如|仿佛)(?:一)?(?:记|柄|把|道)?(?:闷雷|惊雷|重锤|耳光)/g, label: '如遭重锤句式' },
  { re: /(?:某种|一丝)(?:微妙|说不清道不明)(?:的)?(?:情绪|意味|气氛|感觉)/g, label: '某种微妙句式' }
];

export function scanAiSentenceTemplates(text) {
  const s = String(text || '');
  const hits = [];
  for (const tpl of AI_SENTENCE_TEMPLATES) {
    const m = s.match(tpl.re);
    if (m && m.length) hits.push({ word: tpl.label, count: m.length, template: true });
  }
  return hits;
}

// 段落节奏检测：真人文字段落长短错落；AI 易连续多段同样长度（过短或过匀）
export function scanParagraphRhythm(text) {
  const s = String(text || '');
  // 按空行分段，并剥离纯对话段（对话短段是正常写法）
  const paras = s.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 0)
    .filter((p) => !/^["""''「『【（][^""""''」』】）]*["""''」』】）]?$/.test(p));
  const hits = [];
  if (paras.length < 5) return hits;
  // 1) 连续 ≥5 段都 < 30 字（鸡零狗碎的碎片化）
  let shortRun = 0;
  for (const p of paras) {
    if (p.length < 30) { shortRun++; if (shortRun >= 5) break; }
    else shortRun = 0;
  }
  if (shortRun >= 5) hits.push({ word: '段落过于碎片化(连续多段<30字)', count: shortRun, template: true });
  // 2) 连续 ≥6 段都 > 150 字（大段压得人喘不过气，AI 长文常见）
  let longRun = 0;
  for (const p of paras) {
    if (p.length > 150) { longRun++; if (longRun >= 6) break; }
    else longRun = 0;
  }
  if (longRun >= 6) hits.push({ word: '段落过长过匀(连续多段>150字)', count: longRun, template: true });
  return hits;
}

// 句首重复检测：AI 极易连续多句以同一词/同一代词开头（"他…他…他…""然后…然后…"）
export function scanSentenceOpeners(text) {
  const s = String(text || '');
  const sentences = stripDialogue(s).split(/[。！？!?；\n]+/).map((x) => x.trim()).filter((x) => x.length >= 2);
  if (sentences.length < 10) return [];
  const hits = [];
  // 连续 ≥5 句以相同 1-2 字开头
  let prevKey = null;
  let run = 0;
  for (const sent of sentences) {
    const key = sent.slice(0, 2);
    if (key === prevKey) { run++; if (run >= 5) break; }
    else { prevKey = key; run = 1; }
  }
  if (run >= 5) hits.push({ word: `句首连续重复（"${prevKey}"开头的句子连了 ${run} 句）`, count: run, template: true });
  // 全章句首同字占比过高：超过 45% 的句子以同一单字开头
  const firstChars = sentences.map((x) => x.slice(0, 1));
  const freq = {};
  for (const c of firstChars) freq[c] = (freq[c] || 0) + 1;
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 8 && top[1] / firstChars.length > 0.45) {
    hits.push({ word: `句首用字单调（"${top[0]}"开头占 ${Math.round((top[1] / firstChars.length) * 100)}%）`, count: top[1], template: true });
  }
  return hits;
}

// 明喻密度检测（AI 最大特征）：AI 爱给每个画面配一个"像/好像/如同/宛如/仿佛…一样/似的"明喻，
// 真人只会在关键处偶尔用。按密度判定——整章明喻超过一定数量即判 AI 味。
// 需排除非明喻的"像"字用法（"像他这样的人""相像""像样""好像=也许"）。
export function scanSimileOveruse(text) {
  const s = String(text || '');
  const hits = [];
  if (s.length < 100) return hits;
  // 抓"像/好像/如同/宛如/仿佛/犹如/好似 + … + 一样/似的/般"的完整明喻结构，以及"像只/像个/像一+量词/名"的短明喻
  const simileRe = /(?:像|好像|如同|宛如|仿佛|犹如|好似)[\u4e00-\u9fff]{0,8}(?:一样|似的|一般|般|那样|那样地)/g;
  const shortSimileRe = /(?:像|宛如|犹如|如同|仿佛)(?:只|个|一|被|是|在|从|把|将|条|根|块|张|片|团|座|头|双|只眼|盏|扇|阵|股|层|面|个)[\u4e00-\u9fff]{0,4}/g;
  // 捕捉"像+定语+名词"式明喻（如"像某种动物的肋骨""像一只睁着的眼睛""像一张揉皱了的纸"），
  // 这些没有"一样/似的"但仍是明喻。前缀词控制避免误伤"相像/好像=也许/象征"。
  const nounSimileRe = /(?:轻?得)?像(?:一只|一个|一?种|一张|一根|一?块|一片|一条|一头|一座|一?双|一?枚|一?捧|一?截|一?团|一?层|一?道|一?缕|一?把|一?阵|一?股|一?个|他|她|它|被|在|有人|某种|什么)[\u4e00-\u9fff]{0,6}(?:的|一样|似的)/g;
  const nounSimile2 = /(?:声音|脸|指|眼|眉|唇|手|背|影|光|色|味|气|泪|汗|血|骨|皮)(?:却)?(?:像|如)[\u4e00-\u9fff]{0,10}/g;
  const long = s.match(simileRe) || [];
  const short = s.match(shortSimileRe) || [];
  const noun = s.match(nounSimileRe) || [];
  const noun2 = s.match(nounSimile2) || [];
  // 合并去重（按起始位置去重，避免同一比喻被两个正则都抓到）
  const seen = new Set();
  const total = [];
  for (const m of [].concat(long, short, noun, noun2)) {
    const idx = s.indexOf(m);
    // 排除否定式"不像/不像是/不似/并非像/不像装的"——"不像=否定"不是明喻
    const before = s.slice(Math.max(0, idx - 2), idx);
    if (/不|非|没|别|未/.test(before)) continue;
    if (idx >= 0 && !seen.has(idx)) { seen.add(idx); total.push(m); }
  }
  if (total.length === 0) return hits;
  const chars = s.replace(/\s/g, '').length;
  const per1k = chars > 0 ? (total.length * 1000) / chars : 0;
  // 阈值：真人偶用几个好比喻也正常（4 处以内），但 AI 腔是"每段一个、总量明显偏多"。
  // 按总量判（≥6 处必是 AI 腔），密度仅作辅助参考，避免误伤少量但精妙的好比喻。
  if (total.length >= 6) {
    const sample = total.slice(0, 5).map((x) => `「${x}」`).join('、');
    hits.push({ word: `明喻过密(全文 ${total.length} 处"像/仿佛…一样/似的"，密度 ${per1k.toFixed(1)}/千字：${sample}…，AI 最大特征，每段一个比喻。真人不这么写，绝大多数画面应白描)`, count: total.length, template: true });
  }
  return hits;
}

// 静态凝视/定格感检测：AI 爱让角色"盯着X看了很久/凝视着X发呆"来假装有戏。
export function scanFrozenGaze(text) {
  const s = String(text || '');
  const hits = [];
  if (s.length < 100) return hits;
  const count = (re) => { const m = s.match(re); return m ? m.length : 0; };
  const gaze = count(/(?:他|她|我|它|对方|那人)(?:直勾勾|怔怔|呆呆)?(?:盯着|凝视着|望着|瞧着|看着|注视着|盯着看)[\u4e00-\u9fff]{0,10}(?:很久|许久|良久|发了呆|出神|了半天|一动不动|没动)/g);
  const wanLe = count(/看了(?:很|许|良)久|盯了(?:很|许|良)久|看了半天|发了半天呆|望着(?:他|她|它)很久|凝视了很久/g);
  const total = gaze + wanLe;
  if (total >= 3) hits.push({ word: `定格凝视滥用(全文 ${total} 处"盯着/凝视…看了很久"，AI 用静态凝视假装有戏，全章至多一次)`, count: total, template: true });
  return hits;
}

// 转折/连接词过密：AI 叙事爱堆"然而/但是/不过/却/忽然/突然/于是/然后"制造转折感
export function scanTransitionOveruse(text) {
  const s = String(text || '');
  const hits = [];
  const count = (re) => {
    const m = s.match(re);
    return m ? m.length : 0;
  };
  const transCount = count(/然而|但是|不过|可是|却|忽然|突然|顿时|于是|随即|紧接着/g);
  if (transCount >= 12) hits.push({ word: `转折连词过密(全文 ${transCount} 处"然而/但是/却/突然"等)`, count: transCount, template: true });
  const soCount = count(/(?:于是|然后|接着|随即|紧接着|便|就)\s*(?:他|她|我|他们|她们|它)/g);
  if (soCount >= 8) hits.push({ word: `"于是/然后+人称"句式过密(${soCount} 处)`, count: soCount, template: true });
  return hits;
}

// 镜头逐一扫描检测：AI 把每个动作的每一帧都拍一遍（"伸出手…够到…端起…送到嘴边"）
export function scanVerboseFrames(text) {
  const s = String(text || '');
  const hits = [];
  // 连续 3+ 个短动作句（每句 <12 字，动词开头），如"他伸出手。够到杯子。端起来。送到嘴边。"
  const sentences = s.split(/[。！？!?；\n]+/).map((x) => x.trim()).filter((x) => x.length >= 2 && x.length < 14);
  if (sentences.length >= 4) {
    let run = 0;
    let bestRun = 0;
    for (const sent of sentences) {
      const isShortAction = /^(?:他|她|我|它|你|对方|那人)?(?:从|把|将|一|就|便|又|顺手|随手)?(?:伸|抬|低|转|站|坐|拿|端|够|放|推|开|关|抓|握|捡|接|递|凑|退|停|回|望|看|瞥|扫|掀|翻|摸|拍|压|拎|背|扛|踢|踩|蹲|跳|扑|冲|点|摆|摇|收|拢|送|喝|吃|咬|咽|指|戳|拔|抽|塞|放|甩|扔|丢|套|穿|解|系|拉|拽|扯|按|捏|掐|挠|擦|拭|盖|掀|敲|叩|踹|蹬|迈|跨|走|跑|退|靠|贴|整|理|侧|偏|垂|仰|低|皱|眯|瞪|眨|拢|含|抿|舔|咽|呼|吸|叹|吐|咳)/.test(sent);
      if (isShortAction) { run++; bestRun = Math.max(bestRun, run); }
      else run = 0;
    }
    if (bestRun >= 4) hits.push({ word: `动作逐帧扫描(连续 ${bestRun} 个短动作句，"伸手-够到-端起"式流水账)`, count: bestRun, template: true });
  }
  // "了"字句尾过载：一页内超过 35% 的句子以"了。"结尾
  const allSents = s.split(/[。！？!?；\n]+/).filter((x) => x.trim().length >= 2);
  if (allSents.length >= 10) {
    const leCount = allSents.filter((x) => /了$/.test(x.trim())).length;
    if (leCount / allSents.length > 0.35) {
      hits.push({ word: `句尾"了"过载(${leCount}/${allSents.length} 句以"了"收尾，流水账感)`, count: leCount, template: true });
    }
  }
  return hits;
}

// 软副词堆砌检测：AI 爱给每个动作都套"缓缓/轻轻/微微/淡淡/悄悄"，真人只在关键处用。
// 密度超过阈值才判定，避免误伤正常使用。
export function scanSoftAdverbOveruse(text) {
  const s = String(text || '');
  const hits = [];
  const countRe = (re) => { const m = s.match(re); return m ? m.length : 0; };
  const wei = countRe(/微微/g);
  const huan = countRe(/缓缓/g);
  const qing = countRe(/轻轻/g);
  const dan = countRe(/淡淡(?:地|的)?/g);
  const qiao = countRe(/悄悄/g);
  const total = wei + huan + qing + dan + qiao;
  if (wei >= 5) hits.push({ word: `"微微"滥用(${wei} 处，AI 最爱用"微微一愣/微微点头/微微勾唇")`, count: wei, template: true });
  if (huan >= 4) hits.push({ word: `"缓缓"滥用(${huan} 处，"缓缓开口/缓缓抬起/缓缓吐出一口气"AI 流水线）`, count: huan, template: true });
  if (qing >= 5) hits.push({ word: `"轻轻"滥用(${qing} 处)`, count: qing, template: true });
  if (dan >= 4) hits.push({ word: `"淡淡"滥用(${dan} 处，"淡淡地说/淡淡地扫了一眼")`, count: dan, template: true });
  if (total >= 12) hits.push({ word: `软副词总量超限(全文 ${total} 处"微微/缓缓/轻轻/淡淡/悄悄"，动作过于"轻拿轻放")`, count: total, template: true });
  return hits;
}

// 抽象情绪量词堆砌：AI 爱把情绪抽象成"一丝/一抹/一股+情绪词"（一丝慌乱、一抹冷笑、一股寒意）。
// 真人更常写具体的身体反应。密度超限即判定。
export function scanAbstractEmotionQuant(text) {
  const s = String(text || '');
  const hits = [];
  const pats = [
    { re: /一(?:丝|抹|缕|股|点|分|层)(?:紧张|慌乱|不安|恐惧|凉意|寒意|杀意|怒意|苦涩|酸楚|惊讶|错愕|尴尬|担忧|心虚|悔意|倦意|疲惫|笑意|讥诮|嘲讽|戏谑|温柔|暖意|窃喜)/g, label: '一丝XX式情绪抽象' },
    { re: /(?:一丝|一抹|一股|一缕)(?:不易察觉|难以掩饰|若有若无|稍纵即逝|转瞬即逝)/g, label: '不易察觉式修饰' }
  ];
  for (const p of pats) {
    const m = s.match(p.re);
    if (m && m.length >= 3) hits.push({ word: `${p.label}堆砌(${m.length} 处，情绪应写成具体身体反应而非抽象量词)`, count: m.length, template: true });
  }
  // "眼里闪过一丝XX"整句式
  const yanse = s.match(/(?:眼(?:中|里|底)|眸(?:中|里|底))闪过.{0,4}(?:一丝|一抹|一道)/g) || [];
  if (yanse.length >= 2) hits.push({ word: `"眼里闪过一丝XX"句式(${yanse.length} 处，AI 高频套路)`, count: yanse.length, template: true });
  return hits;
}

// 排比/对仗堆砌：AI 爱连续三连/四连排比（"不是…而是…""既…又…""没有…也没有…"），
// 一页内出现 3 组以上即判定。
export function scanParallelOveruse(text) {
  const s = String(text || '');
  const hits = [];
  const countRe = (re) => { const m = s.match(re); return m ? m.length : 0; };
  const buShi = countRe(/不是[^。！？]{2,16}[，,]\s*(?:而是|不是)[^。！？]{2,16}(?:[，,]|。)/g);
  const jiYou = countRe(/(?:既|又|也|还|更)[^。！？]{2,10}[，,]\s*(?:又|也|还|更)[^。！？]{2,10}/g);
  const meiYou = countRe(/没有[^。！？]{2,14}[，,]\s*没有[^。！？]{2,14}/g);
  const run = countRe(/似乎[^。！？]{2,12}[，,]\s*(?:似乎|好像)[^。！？]{2,12}/g);
  const total = buShi + jiYou + meiYou + run;
  if (total >= 4) hits.push({ word: `排比对仗堆砌(全文 ${total} 组"不是…而是/既…又…/没有…没有…"，真人不会连用)`, count: total, template: true });
  return hits;
}

// 段落尾"总结句/升华句"：AI 爱在段落或章节末突然拔高（"从这一刻起…""这注定…""仿佛一切都…"）。
export function scanElevationClosers(text) {
  const s = String(text || '');
  const hits = [];
  const pats = [
    { re: /(?:从)?(?:这|那)一刻起[^。！？]{0,20}/g, label: '"从这一刻起"升华' },
    { re: /(?:这|那|此)时[^。！？]{0,6}(?:注定|终将|终于|再也)?[^。！？]{0,4}(?:一切|命运|人生)/g, label: '"此时…一切/命运"拔高' },
    { re: /仿佛(?:整个|一切|整个世界|所有的)[^。！？]{0,16}/g, label: '"仿佛整个世界"式' },
    { re: /(?:他|她|我)?(?:知道|明白)[^。！？]{0,8}(?:再也|终将|终究|迟早)[^。！？]{0,12}/g, label: '"知道…再也/终将"预判' }
  ];
  for (const p of pats) {
    const m = s.match(p.re);
    if (m && m.length >= 2) hits.push({ word: `${p.label}句式(${m.length} 处，段落末/章末不宜拔高总结)`, count: m.length, template: true });
  }
  return hits;
}

// 语气感叹句堆砌：AI 爱用"啊/呀/吧/呢"配合感叹号制造情绪，真人只在真激动处用。
export function scanExclamationFlavor(text) {
  const s = String(text || '');
  const hits = [];
  const countRe = (re) => { const m = s.match(re); return m ? m.length : 0; };
  const excl = countRe(/[^。！？]！/g);
  const softExcl = countRe(/(?:啊|呀|吧|呢|哦|噢)[！!]/g);
  if (excl >= 15) hits.push({ word: `感叹号过密(全文 ${excl} 个"！"，情绪在尖叫不克制)`, count: excl, template: true });
  if (softExcl >= 5) hits.push({ word: `语气词+叹号堆砌(${softExcl} 处"啊!/呀!/吧!"，口语情绪被 AI 加满)`, count: softExcl, template: true });
  return hits;
}

// 叙述句"我看见/他看到/她发现"引导过多：AI 爱用"他看到…""他发现…"把每件事都过一遍眼睛。
export function scanPerceptionLed(text) {
  const s = String(text || '');
  const hits = [];
  const countRe = (re) => { const m = s.match(re); return m ? m.length : 0; };
  const kan = countRe(/(?:他|她|我|它)(?:一?眼)?(?:看到|看见|瞥见|瞧见|望见|发觉|发现)/g);
  if (kan >= 6) hits.push({ word: `"他看到/她发现"引导句过密(${kan} 处，视角透出太多"眼睛")`, count: kan, template: true });
  return hits;
}

// 年代/题材串戏意象检测：AI 生成长篇时易在非古代题材中顽固混入市井古代元素
const TOPIC_DRIFT_WORDS = ['老六', '烟锅', '烟杆', '门槛', '铜钱', '镖局', '镖师', '客栈', '青石板', '扁担', '水缸', '红绳', '布衫', '当铺', '账房', '前清', '抽屉凳', '油灯芯', '纺车', '租子', '佃户'];
// 现代/都市/悬疑/恐怖等题材不应出现这些元素；玄幻/仙侠/都市修仙等题材的"老江湖"意象判断交给 prompt 与人工
const MODERN_GENRES = ['都市', '悬疑', '恐怖', '惊悚', '刑侦', '灵异', '现代', '职场', '科幻', '校园', '网游', '都市异能'];

// 古代/仙侠/玄幻/历史等题材不应混入现代元素（模型无关的题材串戏反向检测）
const ANCIENT_GENRES = ['古代', '古言', '历史', '架空', '宫廷', '宅斗', '权谋', '武侠', '仙侠', '玄幻', '修真', '古风', '王朝', '争霸', '宫斗', '文臣', '将军', '世子', '穿越古代'];
const MODERN_INTRUSION_WORDS = ['手机', '微信', '微博', '电脑', '互联网', '网络', '空调', '电梯', '冰箱', '出租车', '外卖', '快递', '快递员', '便利店', '超市', '地铁', '公交', '扫码', '支付', '支付宝', '微信支付', 'WiFi', 'Wi-Fi', '无线网', '蓝牙', '充电器', '充电宝', '耳机', '蓝牙耳机', '智能', '芯片', '二维码', '朋友圈', '刷视频', '刷剧', '打车', '叫车', '点外卖', '直播间', '弹幕', '网友', '餐厅', '咖啡馆', '办公室', '上班', '老板', '同事', '加班', 'KPI', 'PPT', '会议', '邮件', '邮箱'];

export function scanTopicDrift(text, genre) {
  if (!text) return [];
  const g = String(genre || '');
  const isModern = !g || MODERN_GENRES.some((m) => g.includes(m));
  const isAncient = !!g && ANCIENT_GENRES.some((m) => g.includes(m));
  const hits = [];
  if (isModern) {
    for (const w of TOPIC_DRIFT_WORDS) {
      let count = 0, from = 0;
      while ((from = text.indexOf(w, from)) !== -1) { count++; from += w.length; }
      if (count > 0) hits.push({ word: w, count });
    }
    if (hits.length) {
      hits.push({ word: `跑题：现代题材中混入古代市井元素(${hits.map(h=>h.word).join('、')})`, count: Math.max(...hits.map(h=>h.count)) });
    }
  }
  if (isAncient) {
    for (const w of MODERN_INTRUSION_WORDS) {
      let count = 0, from = 0;
      while ((from = text.indexOf(w, from)) !== -1) { count++; from += w.length; }
      if (count > 0) hits.push({ word: w, count });
    }
    if (hits.length) {
      hits.push({ word: `跑题：古代/仙侠题材中混入现代元素(${hits.map(h=>h.word).join('、')})`, count: Math.max(...hits.map(h=>h.count)) });
    }
  }
  return hits;
}

// ===== v1.4.107 新增密度型检测器（每千字量化，比"出现即报"更贴合真人写作波动） =====

function densityPer1000(text, n) {
  return text.length > 0 ? (n * 1000) / text.length : 0;
}

// A6 承接副词滥用：AI 推进剧情全靠"随即/顿时/旋即/当即"这些机械承接词，
// 真人靠动作与因果自然衔接。>5 处/千字即机械感明显。
export function scanConjunctionAbuse(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/随即|顿时|旋即|当即|立时|霎时|立刻之间/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 5) {
    return [{ word: `承接副词过密(${m.length} 处/${(s.length / 1000).toFixed(1)} 千字)——"随即/顿时/旋即"是 AI 的机械推进器，真人靠动作因果衔接。保留最有力的 1-2 处，其余改成具体动作或直接省略`, count: m.length, template: true }];
  }
  return [];
}

// A7 时间套话垫场：AI 过渡场景全用"不知过了多久/半晌/片刻之后"，
// 真人用具体事件锚定时间。>3 处/千字即垫场感明显。
export function scanTimeFiller(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/不知过了多久|不知多久|半晌|片刻之后|片刻后|许久之后|良久|一炷香(?:的)?(?:时间)?|一盏茶(?:的)?(?:时间)?|过了(?:好)?(?:一)?(?:会儿|阵)/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 3) {
    return [{ word: `时间套话垫场(${m.length} 处)——"不知过了多久/半晌/片刻之后"是 AI 的万能过渡栓。改用具体事件锚定时间："第二锅水烧开时""等他把三张纸都写完"`, count: m.length, template: true }];
  }
  return [];
}

// A8 微表情密度：挑眉/勾唇/眯眼是 AI 让角色"演戏"的固定道具，
// 真人写作一章最多两三次。>2.5 处/千字即面具化。
export function scanMicroExpressionDensity(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/挑(?:了挑)?眉|皱(?:了皱)?眉|蹙(?:起)?眉|勾(?:起)?(?:了)?唇|扬(?:起)?(?:了)?唇|撇(?:了)?嘴|抿(?:了)?唇|眯(?:起|了)?(?:起)?眼|眨(?:了眨)?眼|挑了挑眉梢/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 2.5) {
    return [{ word: `微表情过密(${m.length} 处)——挑眉/勾唇/眯眼是 AI 的固定演戏道具，用多了角色像戴面具。保留最关键的 1-2 处，其余用语言与行动刻画情绪`, count: m.length, template: true }];
  }
  return [];
}

// A9 力量形容词通胀："恐怖的/可怕的/骇人的/无法想象的"是 AI 渲染实力的偷懒法，
// 真人写力量用具体后果（墙裂了/人飞出去了）。≥3 处即通胀。
export function scanPowerInflation(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/恐怖的|可怕的|骇人的|惊人的|无法想象的|难以想象的|不可名状的|毁灭性的/g) || [];
  if (m.length >= 3) {
    return [{ word: `力量形容通胀(${m.length} 处)——"恐怖的/可怕的/无法想象的"是空转形容词，说了等于没说。改成具体后果：墙裂了几道缝、人被气浪掀出几步、铜壶被捏成了饼`, count: m.length, template: true }];
  }
  return [];
}

// A10 情绪直告密度："心中一喜/暗惊/大惊失色"直接报情绪名词，
// 真人写情绪用行为泄露。>3 处/千字即报告腔。
export function scanEmotionLabeling(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/心中一喜|暗暗心惊|大惊失色|又惊又喜|悲喜交加|心中暗道不好|心里发虚|心里发慌|心中冷笑|暗自庆幸/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 3) {
    return [{ word: `情绪直告过密(${m.length} 处)——"心中一喜/暗道不好"是把情绪贴标签念给读者听。改成动作泄露：手指停了半拍、把刚拿起的茶碗又放下了`, count: m.length, template: true }];
  }
  return [];
}

// A12 模糊限定词密度："似乎/仿佛/好像/大概/也许"是 AI 的免责声明，
// 全章用多了叙述会失去笃定感。>5 处/千字即虚浮。
export function scanHedgeDensity(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/似乎|仿佛|好像|像是|大概|也许|或许|约莫|估摸着/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 5) {
    return [{ word: `模糊限定词过密(${m.length} 处)——"似乎/仿佛/好像"是 AI 的免责声明，叙述失去笃定感。砍掉一半：确定的观察直接写结论，不确定的让角色去验证`, count: m.length, template: true }];
  }
  return [];
}

// A14 被字句密度：AI 中文输出"被"字句比例远超真人（英语被动语态迁移）。
// >4 处/千字翻译腔明显。
export function scanBeiPassive(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/被[^，。！？\n]{1,8}(?:了|着|住)/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 4) {
    return [{ word: `被动句过密(${m.length} 处)——"被…了"句式密度像翻译腔。中文叙事多用主动与意念被动："碗被他摔了"改"他把碗摔了"或"碗摔了"`, count: m.length, template: true }];
  }
  return [];
}

// B5 对话标签单调：连续 ≥3 个对话都用"XX说/XX道"引导，
// 真人会让动作接管说话人指示。
export function scanDialogueTagMonotony(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const hits = [];
  const re = /(?:[\u4e00-\u9fff]{1,4})(?:说|道|开口|问道|答道|笑道|说道)[:：，]?/g;
  let m;
  let run = 0;
  let lastTag = null;
  while ((m = re.exec(s)) !== null) {
    if (m[0] === lastTag) { run++; } else { run = 1; lastTag = m[0]; }
    if (run >= 3) { hits.push({ word: `对话标签单调（"${lastTag}"连续 ${run} 次）——连续用同一"说/道"引导对话像剧本。让动作接管说话人指示：把茶碗一磕"……"，或干脆省略`, count: run, template: true }); break; }
  }
  return hits;
}

// B6 破折号密度："——"是 AI 中文输出的高频标点癖，真人一章最多两三处。
export function scanEmDashDensity(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const m = s.match(/——/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 3) {
    return [{ word: `破折号过密(${m.length} 处)——"——"是 AI 的标点口头禅。改用逗号、句号或省略号，保留真正需要声音延宕的 1-2 处`, count: m.length, template: true }];
  }
  return [];
}

// B7 排比反问说教："何为…？何为…？不过是…"是 AI 议论文腔渗入小说的标志。
export function scanRhetoricalStack(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const hits = [];
  const m = s.match(/(?:何为|什么才是|什么叫做|难道说)[^。！？\n]{2,20}？/g) || [];
  if (m.length >= 2) {
    hits.push({ word: `排比反问说教(${m.length} 处，如"${m[0].slice(0, 14)}")——连续反问+自答是议论文腔，小说里只在人物真正质问时用一次`, count: m.length, template: true });
  }
  return hits;
}

// A13 句长均匀度：AI 的句子长度分布极窄（多数 15-35 字），
// 真人会有 5 字短句也有 60 字长句。连续 10 句都落在 12-35 字区间即均匀异常。
export function scanSentenceLengthUniform(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const body = stripDialogue(s);
  const sentences = body.split(/[。！？；]/).map((x) => x.trim()).filter((x) => x.length >= 2);
  if (sentences.length < 12) return [];
  let maxRun = 0;
  let run = 0;
  for (const sent of sentences) {
    if (sent.length >= 12 && sent.length <= 35) { run++; if (run > maxRun) maxRun = run; }
    else run = 0;
  }
  if (maxRun >= 10) {
    return [{ word: `句长过于均匀(连续 ${maxRun} 句都在 12-35 字)——句长分布像流水线。插几个三五字的短句（"没有。""他停了。"）和一个一口气读完的长句，让节奏有呼吸`, count: maxRun, template: true }];
  }
  return [];
}

// B15 引号闭合校验：LLM 输出偶发引号不闭合（引号奇数），后续章节会把上一章的
// 悬念风格带偏。检查全章直角引号与弯引号各自是否成对；不成对标记问题。
export function scanQuoteBalance(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const hits = [];
  const curlyOpen = (s.match(/[\u201c\u300c\u300e]/g) || []).length;
  const curlyClose = (s.match(/[\u201d\u300d\u300f]/g) || []).length;
  if (curlyOpen !== curlyClose) {
    hits.push({ word: `引号不闭合(开 ${curlyOpen} 个 / 闭 ${curlyClose} 个)——存在未闭合的对话引号，会串到下一段。检查对话起止，把引号配平`, count: Math.abs(curlyOpen - curlyClose), template: true });
  }
  return hits;
}

// A11 章头景物开场检测：CHAPTER_SYSTEM 明令禁止天气/景物开场，
// 这里做自动兜底——前 150 字若以天气/天色/光线描写起笔且无人物动作即报。
export function scanWeatherOpening(text) {
  const s = String(text || '').trim();
  if (s.length < 300) return [];
  const head = s.slice(0, 150);
  const hasScenery = /(?:天空|天色|晨光|朝阳|夕阳|阳光|月光|夜色|乌云|细雨|大雨|风|雾|雪)[\u4e00-\u9fff]{0,8}(?:洒|照|照进|落|铺|弥漫|笼罩|吹|掠|倾泻)/.test(head);
  const hasAction = /(?:他|她|它|我)[\u4e00-\u9fff]{0,6}(?:跑|走|冲|抓|推|踢|砸|喊|叫|翻|爬|跳|挥|拽|坐|站|蹲|躺|迈|闯|撞|掀|拧|拍|敲|蹬)/.test(head);
  if (hasScenery && !hasAction) {
    return [{ word: `章头景物开场——前 150 字以天气/光线描写起笔且无人物动作，是 AI 开场模板。删掉景物铺垫，第一句就让主角在一个具体动作或异常事件里出场`, count: 1, template: true }];
  }
  return [];
}

export function scanAiPatterns(text) {
  if (!text) return [];
  const hits = [];
  const seen = new Set();
  for (const w of AI_BLACKLIST) {
    if (seen.has(w)) continue;
    seen.add(w);
    let count = 0;
    let from = 0;
    while ((from = text.indexOf(w, from)) !== -1) {
      count++;
      from += w.length;
    }
    if (count > 0) hits.push({ word: w, count });
  }
  hits.push(...scanAiPunctuation(text));
  hits.push(...scanAiSentenceTemplates(text));
  hits.push(...scanParagraphRhythm(text));
  hits.push(...scanSentenceOpeners(text));
  hits.push(...scanTransitionOveruse(text));
  hits.push(...scanEssayConnectives(text));
  hits.push(...scanFalseRange(text));
  hits.push(...scanNegationElevation(text));
  hits.push(...scanOlfactoryOverload(text));
  hits.push(...scanVerboseFrames(text));
  hits.push(...scanSoftAdverbOveruse(text));
  hits.push(...scanAbstractEmotionQuant(text));
  hits.push(...scanParallelOveruse(text));
  hits.push(...scanElevationClosers(text));
  hits.push(...scanExclamationFlavor(text));
  hits.push(...scanPerceptionLed(text));
  hits.push(...scanSimileOveruse(text));
  hits.push(...scanFrozenGaze(text));
  hits.push(...scanDialogueEllipsis(text));
  hits.push(...scanClicheMoodWords(text));
  hits.push(...scanSensoryList(text));
  hits.push(...scanObservationPipeline(text));
  hits.push(...scanQuantifierStack(text));
  hits.push(...scanNearbyRepeat(text));
  hits.push(...scanClauseMonotony(text));
  hits.push(...scanAdverbStack(text));
  hits.push(...scanEmptyAdjective(text));
  hits.push(...scanPunchlineExpand(text));
  // v1.4.114：scanSimileOveruse 在上方已调用过，重复调用会让明喻惩罚分双倍计入
  hits.push(...scanShortSentenceChop(text));
  hits.push(...scanCinematicNarration(text));
  hits.push(...scanExplainAside(text));
  hits.push(...scanResumeIntro(text));
  hits.push(...scanProgressiveCouple(text));
  hits.push(...scanForcedAntithesis(text));
  hits.push(...scanInsightAside(text));
  hits.push(...scanHedgeFiller(text));
  hits.push(...scanClockPrecision(text));
  hits.push(...scanPredictConfirm(text));
  hits.push(...scanParagraphWordRepeat(text));
  hits.push(...scanIdiomStack(text));
  hits.push(...scanNaiveNarration(text));
  hits.push(...scanMicroActionRepeat(text));
  hits.push(...scanSimileEcho(text));
  hits.push(...scanLaboredSimile(text));
  hits.push(...scanClicheSimile(text));
  hits.push(...scanStockDialogueLine(text));
  hits.push(...scanPreachyDialogue(text));
  hits.push(...scanBodySensoryTemplate(text));
  hits.push(...scanSuddenAdverb(text));
  hits.push(...scanNegationParallel(text));
  hits.push(...scanDeParticleMisuse(text));
  // v1.4.107 新增密度型检测器
  hits.push(...scanConjunctionAbuse(text));
  hits.push(...scanTimeFiller(text));
  hits.push(...scanMicroExpressionDensity(text));
  hits.push(...scanPowerInflation(text));
  hits.push(...scanEmotionLabeling(text));
  hits.push(...scanHedgeDensity(text));
  hits.push(...scanBeiPassive(text));
  hits.push(...scanDialogueTagMonotony(text));
  hits.push(...scanEmDashDensity(text));
  hits.push(...scanRhetoricalStack(text));
  hits.push(...scanSentenceLengthUniform(text));
  // v1.4.108 形容词专项
  hits.push(...scanDeAdjChain(text));
  hits.push(...scanErPairDensity(text));
  hits.push(...scanShiAdjJudge(text));
  hits.push(...scanAdjNounCliche(text));
  hits.push(...scanDiAdverbChain(text));
  hits.push(...scanAdjDensity(text));
  hits.push(...scanFeelAdjTemplate(text));
  hits.push(...scanTripleEr(text));
  hits.push(...scanYouPairDensity(text));
  hits.push(...scanAdjSimileStack(text));
  // v1.4.110 剧情/场景/对话逻辑专项
  hits.push(...scanSceneTeleport(text));
  hits.push(...scanTimelineConflict(text));
  hits.push(...scanFlatDialogue(text));
  hits.push(...scanDialogueInfoDump(text));
  hits.push(...scanDialogueLengthUniform(text));
  hits.push(...scanPronounRun(text));
  hits.push(...scanNakedDialogueOpen(text));
  hits.push(...scanEmotionNounTold(text));
  // 段落碎片化检测：一段文字超过 5 个段落且平均每段 < 50 字，判定为碎片化
  // 剥离对话段（对话短段是正常写法），只统计叙述段
  const allParas = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 0);
  const narrParas = allParas.filter((p) => !/^["""''「『【（][^""""''」』】）]*["""''」』】）]?$/.test(p));
  if (narrParas.length >= 6) {
    const avgLen = narrParas.reduce((s, p) => s + p.length, 0) / narrParas.length;
    if (avgLen < 40) {
      hits.push({ word: `段落碎片化(叙述段平均每段${Math.round(avgLen)}字，共${narrParas.length}段，应合并短段)`, count: Math.round(50 / avgLen) });
    }
  }
  return hits.sort((a, b) => b.count - a.count);
}

// 对话省略号占比检测：AI 让角色每两句对话就塞一个"……"表示欲言又止/沉默，真人只在关键处用。
// 按对话中含省略号的比例判定（≥35% 对话带省略号即 AI 腔）。
export function scanDialogueEllipsis(text) {
  const s = String(text || '');
  const hits = [];
  const dialogues = s.match(/["""''「『【（][^""""''」』】）]{1,80}["""''」』】）]/g) || [];
  if (dialogues.length < 6) return hits;
  let withEll = 0;
  for (const d of dialogues) if (d.includes('…') || d.includes('...')) withEll++;
  const ratio = withEll / dialogues.length;
  if (ratio >= 0.35) {
    hits.push({ word: `对话省略号过密(${withEll}/${dialogues.length} 句对话带"……"(${Math.round(ratio * 100)}%)，AI 让角色频繁用省略号表示欲言又止/沉默，真人只在关键处用。删去大部分省略号，让停顿由内容和场景带出)`, count: withEll, template: true });
  }
  return hits;
}

// 句式单调检测：连续多句使用相同句式结构（如"他X了，他Y了，他Z了"），AI 标志性写法
export function scanClauseMonotony(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const hits = [];
  const sentences = s.split(/[。！？\n]+/).map(x => x.trim()).filter(x => x.length > 3);
  if (sentences.length < 6) return hits;
  // 检测"X了Y了Z了"句式
  let lianxuLe = 0;
  for (const sent of sentences) {
    const leCount = (sent.match(/了/g) || []).length;
    if (leCount >= 3 && sent.length / leCount < 8) lianxuLe++;
  }
  if (lianxuLe >= 4) {
    hits.push({ word: `句式单调("…了…了…了"连续${lianxuLe}句，AI 标志性句式重复，真人句式长短错落)`, count: lianxuLe, template: true });
  }
  // 检测"他/她+动词"连续开头
  let sameStart = 1, bestStart = 1;
  for (let i = 1; i < sentences.length; i++) {
    const prev = sentences[i - 1].slice(0, 2);
    const curr = sentences[i].slice(0, 2);
    if (prev === curr && /^[他她它那这]/.test(prev)) {
      sameStart++;
      bestStart = Math.max(bestStart, sameStart);
    } else {
      sameStart = 1;
    }
  }
  if (bestStart >= 5) {
    hits.push({ word: `句式单调(连续${bestStart}句以相同字开头，AI 标志性句式重复，真人句式多样)`, count: bestStart, template: true });
  }
  return hits;
}

// 副词堆叠检测：AI 爱用"非常/十分/特别/极其/异常/相当"等程度副词堆砌，真人用得更少
export function scanAdverbStack(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const hits = [];
  const adverbs = ['非常', '十分', '特别', '极其', '异常', '相当', '格外', '越发', '更加', '最为', '极度', '超', '太', '很'];
  let total = 0;
  const parts = [];
  for (const adv of adverbs) {
    let count = 0;
    let from = 0;
    while ((from = s.indexOf(adv, from)) !== -1) { count++; from += adv.length; }
    if (count >= 3) { total += count; parts.push(`${adv}×${count}`); }
  }
  const perK = (total / s.length) * 1000;
  if (total >= 10 && perK > 4) {
    hits.push({ word: `程度副词堆砌(${parts.join('、')}，每千字${perK.toFixed(1)}处；AI 爱用程度副词堆砌，真人用词更克制。删去大半，只留关键处)`, count: total, template: true });
  }
  return hits;
}

// 空泛形容词检测：AI 爱写"深邃的目光""沉重的步伐""温暖的笑容"等空套搭配
export function scanEmptyAdjective(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const hits = [];
  const emptyPairs = [
    /深邃的?(目光|眼神|眼眸|眼睛)/, /沉重的?(步伐|脚步|心情|叹気)/,
    /温暖的?(笑容|阳光|怀抱|目光|话语)/, /冰冷的?(目光|语气|空气|手指)/,
    /锐利的?(目光|眼神|视线)/, /迷茫的?(目光|眼神|表情)/,
    /沧桑的?(面容|脸庞|眼神|背影)/, /瘦削的?(身影|脸庞|肩膀)/,
    /高大?的?(身影|背影|男人|身躯)/, /柔软的?(长发|发丝|身体)/,
    /明亮?的?(眼睛|目光|眼眸)/, /颤抖的?(声音|手指|身体|肩膀)/,
    /沙哑的?(声音|嗓音|语气)/, /低沉的?(声音|嗓音|语气)/,
    /急促的?(呼吸|脚步|心跳)/, /缓慢的?(步伐|动作|转身)/,
    /轻轻?地?(叹|笑|说|摇头|点头|抚摸|推开|关上|放下)/,
    /默默?地?(注视|看着|走|站|坐|流泪|承受|付出)/
  ];
  let total = 0;
  const samples = [];
  for (const re of emptyPairs) {
    const m = s.match(re);
    if (m) {
      total++;
      if (samples.length < 3) samples.push(m[0]);
    }
  }
  if (total >= 4) {
    hits.push({ word: `空泛形容词堆砌(套用"${samples.join('"、"')}…"等AI高频搭配共${total}种；真人描写更具体更个人化，不依赖这些空套搭配。替换为具体细节描写)`, count: total, template: true });
  }
  return hits;
}

// "短句+展开"句式检测：AI 标志性写法——先写一个极短句（1-4字），下一句展开解释。
// 真人偶尔用，但连续 3 次以上即为 AI 味。例："疼。""不是某个地方疼，是整架骨头散了架那种疼。"
export function scanPunchlineExpand(text) {
  const s = String(text || '');
  if (s.length < 200) return [];
  const hits = [];
  const lines = s.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  let pairs = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    if (line.length >= 1 && line.length <= 5 && /[。！？]$/.test(line) && next.length > line.length + 8) {
      pairs.push({ short: line, expand: next });
    }
  }
  if (pairs.length >= 1) {
    hits.push({ word: `AI短句展开句式(${pairs.length}次"短句+展开"结构，如"${pairs[pairs.length-1].short}${pairs[pairs.length-1].expand.slice(0, 12)}…"，属AI标志性写法，连续使用即为AI痕迹`, count: pairs.length, template: true });
  }
  return hits;
}

// 模糊量词「一X」堆叠检测：一丝/一抹/一股/一阵/一缕 是 AI 垫描写的标志性拐杖，
// 真人也用但密度远低。整章密度超过每千字 3.5 处且总量足够大时判 AI 腔。
const QUANTIFIER_WORDS = ['一丝', '一抹', '一股', '一阵', '一缕', '一丝丝', '一缕缕',
  '几分', '些许', '少许', '些许的', '半点', '一点', '一点点', '某种'];

// v1.4.108 形容词专项：AI 高频"形容词+名词"惯用搭配（网文腔的重灾区）。
// 真人也用这些词，但密度远低；超过阈值说明整章都在贴标签式描写。
const ADJ_NOUN_CLICHES = [
  /深邃的(?:目光|眼神|眼眸|眼睛|眼底|眸光)/, /冰冷的(?:目光|语气|声音|手指|笑意|视线)/,
  /温暖的(?:笑容|阳光|怀抱|目光|话语|掌心)/, /沉重的(?:步伐|脚步|心情|叹息|呼吸)/,
  /锐利的(?:目光|眼神|视线|刀锋|目光如炬)/, /修长的(?:手指|手指白皙|身形|双腿|指节)/,
  /清冷的(?:嗓音|声音|气质|目光|眉眼)/, /凌厉的(?:气势|目光|眼神|杀意|攻势)/,
  /苍白的(?:脸色|面孔|嘴唇|纸|脸)/, /精致的(?:眉眼|五官|侧脸|下巴|妆容)/,
  /锋利的(?:目光|眼神|刀锋|爪子|棱角)/, /沙哑的(?:声音|嗓音|开口|嗓)/,
  /低沉的(?:声音|嗓音|嗓|语调)/, /急促的(?:呼吸|脚步|心跳|喘息)/,
  /缓慢的(?:动作|步伐|转身|睁眼|摇头)/, /颤抖的(?:声音|手指|身体|肩膀|指尖)/,
  /温柔的(?:目光|笑容|声音|注视|语气)/, /冰凉的(?:触感|指尖|金属|手|河水)/,
  /滚烫的(?:泪水|眼泪|血液|呼吸|掌心)/, /坚硬的(?:地面|墙壁|冰面|石壁|桌沿)/,
  /复杂的(?:情绪|神色|目光|心情|意味)/, /莫名的(?:情绪|感觉|心慌|熟悉|不安)/,
  /说不清(?:道不明)?的(?:情绪|感觉|滋味|意味)/, /说不出的(?:诡异|怪异|压抑|滋味|感觉)/,
  /难以言喻的(?:感觉|情绪|压迫感|恐惧)/, /无与伦比的(?:力量|美丽|气势)/,
  /炽热的(?:目光|眼神|信念|感情|目光)/, /疯狂地?(?:生长|蔓延|涌动|翻涌)/,
  /浓烈的?(?:血腥味|血腥气|消毒水味|火药味)/, /刺鼻的(?:气味|血腥味|味道)/,
  /刺骨的(?:寒意|寒冷|冷|疼痛)/, /钻心的(?:疼|疼痛|痛)/,
  /压抑的(?:气氛|空气|沉默|低吼)/, /诡异的(?:气氛|寂静|安静|微笑)/,
  /死一般的?(?:寂静|沉默)/, /落针可闻的(?:安静|寂静)/,
  /坚毅的(?:面容|侧脸|轮廓|目光)/, /冷峻的(?:面容|脸庞|轮廓|目光)/,
  /疏离的(?:语气|声音|目光|态度)/, /礼貌的(?:微笑|点头|笑容)/,
  /标准的(?:微笑|营业假笑|笑容)/, /职业化的?(?:笑容|假笑)/,
  /恰到好处的?(?:距离|微笑|时机)/, /如释重负地?(?:松了?口?气|叹)/,
  /若有所思地?(?:看|望|盯着?)/, /意味深长地?(?:看|笑|瞥)/,
  /眼底闪过一(?:丝|抹|股|瞬)?(?:精光|异色|复杂)/, /眼中(?:闪过|划过|掠过)一(?:丝|抹)(?:讶异|惊讶|了然|嘲弄)/,
  /清瘦的(?:身影|背影|轮廓)/, /单薄的(?:身影|肩膀|背脊|衣衫)/,
  /挺拔的(?:身姿|身影|背影)/, /佝偻的(?:背影|身形|身躯)/,
  /干裂的(?:嘴唇|唇)/, /通红的(?:眼眶|眼睛|眼)/,
  /泛白的(?:指节|指关节|手背|脸)/, /青筋暴起的手?(?:背|臂)/,
  /凌乱的(?:头发|桌面|房间|思绪)/, /拥挤的(?:人群|街道|车厢)/,
  /嘈杂的(?:人声|环境|背景音)/, /刺眼的(?:白光|阳光|灯光|红色)/
];

// 形容词总表（v1.4.108）：高频修饰词，用于密度总控——真人写作每千字 6-10 个，
// AI 密度常到 15-25。只统计出现次数，配合密度阈值判定
const ADJ_DENSITY_WORDS = [
  '深邃', '冰冷', '温暖', '沉重', '锐利', '修长', '清冷', '凌厉', '苍白', '精致',
  '锋利', '沙哑', '低沉', '急促', '缓慢', '颤抖', '温柔', '冰凉', '滚烫', '坚硬',
  '炽热', '压抑', '诡异', '坚毅', '冷峻', '疏离', '刺骨', '刺鼻', '刺眼', '嘈杂',
  '拥挤', '凌乱', '单薄', '挺拔', '佝偻', '干裂', '通红', '泛白', '复杂', '莫名',
  '森然', '狰狞', '嶙峋', '皲裂', '黝黑', '白皙', '清瘦', '憔悴', '倦怠',
  '慵懒', '漫不经心', '若无其事', '不动声色', '小心翼翼', '如释重负', '意味深长',
  // v1.4.108 扩充：通用高频修饰词（正文+创意文案共用密度统计）
  '残酷', '孤独', '坚韧', '神秘', '漫长', '艰难', '绝望', '疯狂', '冷漠', '深沉',
  '隐秘', '浩瀚', '渺小', '庞大', '荒凉', '破碎', '扭曲', '沸腾', '咆哮', '阴冷',
  '潮湿', '干燥', '闷热', '灼热', '刺耳', '轰鸣', '死寂', '安静', '破旧', '崭新',
  '陌生', '熟悉', '诡异莫测', '深不见底', '高不可攀', '遥不可及', '万籁俱寂',
  '无处可逃', '无可挽回', '不寒而栗', '毛骨悚然'
];

export function scanQuantifierStack(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  let total = 0;
  const parts = [];
  for (const w of QUANTIFIER_WORDS) {
    let count = 0;
    let from = 0;
    while ((from = s.indexOf(w, from)) !== -1) { count++; from += w.length; }
    if (count > 0) { total += count; parts.push(`${w}×${count}`); }
  }
  const hits = [];
  const perK = (total / s.length) * 1000;
  if (total >= 8 && perK > 3.5) {
    hits.push({
      word: `模糊量词堆叠(${parts.join('、')}，共 ${total} 处，每千字 ${perK.toFixed(1)} 处；AI 爱用「一丝/一抹/一股」垫描写，真人密度远低。删掉大半，只留最有效的一两处，其余直接白描)`,
      count: total,
      template: true
    });
  }
  return hits;
}

// ===== v1.4.108 形容词专项（用户重点：AI 频繁密集使用形容词）=====

// A-dj1 "的"字定语链：单句内 ≥3 个"的"字修饰（"冰冷的锋利的刀"/"高大的苍白的沉默的背影"）。
// 真人单句定语一般 ≤2 层，AI 靠堆定语凑描写密度。
export function scanDeAdjChain(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const hits = [];
  // 按"X的Y的Z的N"形式抓 ≥3 连定语（每个定语 1-6 字）
  const chains = s.match(/[\u4e00-\u9fff]{1,6}的[\u4e00-\u9fff]{1,6}的[\u4e00-\u9fff]{1,6}的[\u4e00-\u9fff]{1,4}/g) || [];
  if (chains.length >= 2) {
    hits.push({
      word: `定语链×${chains.length}（如"${chains[0]}"）——单句堆三层"的"字修饰是 AI 凑密度的招牌。每个名词最多留一层定语，其余改动作/环境/后果（"刀口卷了刃，血顺着指缝淌"比"锋利的冰冷的刀"有力）`,
      count: chains.length, template: true
    });
  }
  return hits;
}

// A-dj2 "X而Y" 形容词并列密度：'温暖而明亮'/'冰冷而坚硬' 式连体形容。
// 真人偶尔用；AI 每段来一对。>3.5 处/千字即密集。
export function scanErPairDensity(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const raw = s.match(/[\u4e00-\u9fff]{2}而[\u4e00-\u9fff]{2}/g) || [];
  // 排除"而是/而非/反而/因而/从而/然而/进而/继而"等虚词连接（Y 为虚词首字的连词不算形容并列）
  const m = raw.filter((w) => !/^(?:.){2}而(?:是|非|反|因|从|然|进|继|立|言|已|来|去|上|下|论|后|前|且|不|又|再|无|更|尤|未|且)/.test(w));
  const d = densityPer1000(s, m.length);
  if (d > 3.5) {
    return [{ word: `"X而Y"式形容词并列×${m.length}（如"${m[0] || ''}"，每千字 ${d.toFixed(1)} 处）——对偶形容是修饰脸面，删掉一半，靠动词与细节立画面`, count: m.length, template: true }];
  }
  return [];
}

// A-dj3 "是……的"判断式形容：'目光是深邃的'/'声音是沙哑的'。
// 真人极少这样说话，AI 爱用。≥4 处/千字即判定。
// 用形容词词表锚定"的"前的核心词，避免"这碗面是家里最热的"这类正常句误伤
export function scanShiAdjJudge(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const adjAlt = ADJ_DENSITY_WORDS.filter((w) => w.length <= 4).join('|');
  const m = s.match(new RegExp(`(?:是|显得)[\u4e00-\u9fff]{0,2}(?:${adjAlt})(?:的)(?=[。，！？\\s]|$)`, 'g')) || [];
  const d = densityPer1000(s, m.length);
  if (d > 4) {
    return [{ word: `"是……的"判断句×${m.length}（如"${(m[0] || '').slice(0, 16)}"，每千字 ${d.toFixed(1)} 处）——"目光是深邃的"要改成动作："他盯着人看，不眨眼"`, count: m.length, template: true }];
  }
  return [];
}

// A-dj4 形容词+名词惯用搭配命中（ADJ_NOUN_CLICHES 60+ 条）。
// ≥4 处/千字或总数 ≥8 即密集——这些词组真人偶尔用，AI 高频复用。
export function scanAdjNounCliche(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  let total = 0;
  const found = [];
  for (const re of ADJ_NOUN_CLICHES) {
    const m = s.match(new RegExp(re.source, 'g'));
    if (m) { total += m.length; found.push(m[0]); }
  }
  const d = densityPer1000(s, total);
  if (total >= 8 || d > 4) {
    return [{ word: `套版修饰×${total}（如"${[...new Set(found)].slice(0, 3).join('、')}"，每千字 ${d.toFixed(1)} 处）——"深邃的目光/修长的手指"这类搭配是模型肌肉记忆。换具体化写法：谁的眼睛、多大年纪的手指、什么场合让它显眼`, count: total, template: true }];
  }
  return [];
}

// A-dj5 "X地" 副词状语密度：'慢慢地走''冷冷地说''缓缓地开口'。
// 白名单法：只统计"副词/形容词+地"（避免"贴着地皮""地板"等名词性"地"误伤）。
// >3 处/千字即动作被修饰词架空。
const DI_ADVERBS = [
  '缓缓', '慢慢', '轻轻', '狠狠', '冷冷', '淡淡', '静静', '默默', '紧紧', '死死',
  '稳稳', '微微', '悄悄', '匆匆', '仔细', '认真', '熟练', '机械', '平静', '温和',
  '警惕', '试探', '迟疑', '利落', '干脆', '利索', '不耐烦', '下意识', '不由自主',
  '意味深长', '若有所思', '小心翼翼', '漫不经心', '如释重负', '心不在焉', '鬼使神差'
];
export function scanDiAdverbChain(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const m = s.match(new RegExp(`(?:${DI_ADVERBS.join('|')})地[\u4e00-\u9fff]{1,4}`, 'g')) || [];
  const d = densityPer1000(s, m.length);
  if (d > 3) {
    return [{ word: `"地"字状语×${m.length}（如"${(m[0] || '').slice(0, 12)}"，每千字 ${d.toFixed(1)} 处）——状语堆多了动作变软。删掉大半，让动词自己站住："他站起来"优于"他缓缓地站了起来"`, count: m.length, template: true }];
  }
  return [];
}

// A-dj6 形容词总密度（ADJ_DENSITY_WORDS 词表）：>14/千字即修饰过载。
// 这是形容词专项的总阀门——单项检测可以漏，总量不会。
export function scanAdjDensity(text) {
  const s = String(text || '');
  if (s.length < 1200) return [];
  let total = 0;
  for (const w of ADJ_DENSITY_WORDS) {
    let from = 0;
    while ((from = s.indexOf(w, from)) !== -1) { total++; from += w.length; }
  }
  const d = densityPer1000(s, total);
  if (d > 14) {
    return [{ word: `形容词密度超标（${total} 处，每千字 ${d.toFixed(1)}）——修饰词过载。目标：每千字 ≤10。每段留 1 个最准的形容词，其余全部换成动作、数字、后果（"墙皮剥落"优于"破旧的墙"）`, count: total, template: true }];
  }
  return [];
}

// A-dj7 "感到/觉得/似乎+形容词" 直告变体：'感到一阵莫名的慌乱'。
// scanToldEmotion 覆盖情绪词，这里抓"感到+修饰"结构。>3/千字即判定。
export function scanFeelAdjTemplate(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const m = s.match(/(?:感到|觉得|感觉到)(?:一阵|一种|些许|几分)?[\u4e00-\u9fff]{2,8}/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 3) {
    return [{ word: `"感到+修饰"×${m.length}（如"${(m[0] || '').slice(0, 14)}"，每千字 ${d.toFixed(1)} 处）——内心直告。改成身体反应与行为变化：手心出汗、把话咽回去、站的位置退了半步`, count: m.length, template: true }];
  }
  return [];
}

// A-dj8 三连"而"：'冰冷而坚硬而锋利'。出现即报（真人几乎不这样写）。
export function scanTripleEr(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const m = s.match(/[\u4e00-\u9fff]{2}而[\u4e00-\u9fff]{2}而[\u4e00-\u9fff]{2}/g) || [];
  if (m.length) {
    return [{ word: `三连"而"形容（如"${m[0]}"）——形容词叠罗汉，留一个就够`, count: m.length, template: true }];
  }
  return [];
}

// A-dj9 "对仗形容对"：'又X又Y'/'越X越Y' 密度。>3/千字即判定。
export function scanYouPairDensity(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const m = s.match(/又[\u4e00-\u9fff]{1,4}又[\u4e00-\u9fff]{1,4}/g) || [];
  const d = densityPer1000(s, m.length);
  if (d > 3) {
    return [{ word: `"又X又Y"×${m.length}（每千字 ${d.toFixed(1)} 处）——对举形容模板化，删一半改成具体单点`, count: m.length, template: true }];
  }
  return [];
}

// A-dj11 创意文案形容词超标：hook/logline 是给用户扫一眼的卖点句，
// 应该是动词驱动的实体句。形容词字数占比 >15% 且命中 ≥3 处即判"形容堆砌创意"。
export function scanIdeaAdjHeavy(text) {
  const s = String(text || '').trim();
  if (s.length < 10) return null;
  let count = 0;
  for (const w of ADJ_DENSITY_WORDS) {
    let from = 0;
    while ((from = s.indexOf(w, from)) !== -1) { count++; from += w.length; }
  }
  const ratio = count / Math.max(1, s.length);
  if (count >= 3 && ratio > 0.15) {
    return { count, ratio: Math.round(ratio * 100) / 100 };
  }
  return null;
}

// A-dj10 比喻中的形容词过载：'像X般Y的Z'。与 scanLaboredSimile 互补，抓
// "如同/仿佛/像 + 形容词堆叠" 结构。≥3 处即判定。
export function scanAdjSimileStack(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const m = s.match(/(?:像|如同|仿佛|宛如|犹如)(?:[\u4e00-\u9fff]{1,4}的?){2,}[\u4e00-\u9fff]{1,6}般?的?[\u4e00-\u9fff]{1,6}/g) || [];
  if (m.length >= 3) {
    return [{ word: `比喻内堆形容词×${m.length}（如"${(m[0] || '').slice(0, 18)}"）——比喻本体喻体各留一个词，把形容词删干净："像被人掐住脖子"优于"像被一只冰冷的看不见的大手狠狠地掐住脖子"`, count: m.length, template: true }];
  }
  return [];
}

// ============ v1.4.110 剧情/场景/对话逻辑专项检测器 ============
// 目标：生成的正文"剧情/场景/对话缺乏逻辑"三类硬伤，用本地正则零成本拦截，
// 命中转入 iteratePolish/iteratePlotFix 定向修复，与 CHAPTER_SYSTEM 铁律形成闭环。

// L1 场景瞬移链：单章"来到/走进/到了/出现在/赶往/来到…前/抵达"等空间跳转动词
// 密度过高（≥6 次/千字级），说明场景切换全靠"瞬移动词"，没有位移过渡。
// 22i/19 号铁律的检测落地。
export function scanSceneTeleport(text) {
  const s = String(text || '');
  if (s.length < 1200) return [];
  const m = s.match(/(?:来到|走进了?|赶到|赶往|抵达|出现在|回到了?|踏进|迈进|走进|走入)(?:了)?/g) || [];
  const perK = (m.length / s.length) * 1000;
  if (m.length >= 6 && perK > 3.5) {
    const uniq = [...new Set(m)].slice(0, 4).join('、');
    return [{
      word: `场景瞬移链×${m.length}（${uniq}…）——场景切换全靠"来到/走进"硬切，没有位移过渡。两处之间补一笔路上状态（走路时想什么/手在抖），或空行跳切后第一句先锚定新场景`,
      count: m.length,
      template: true
    }];
  }
  return [];
}

// L2 时刻倒流：提取全章具体时刻（X点X分/X点整/X点半），按出现顺序检查递进。
// 后一时刻早于前一时刻且中间无回溯标记（回忆/前一天/想起/昨日/那天）→ 时间倒流硬伤。
// 22b 号铁律的检测落地。
export function scanTimelineConflict(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  // 归一化中文数字时刻
  const cn = { 零: 0, 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const cn2num = (str) => {
    if (/^\d+$/.test(str)) return parseInt(str, 10);
    if (str.length === 1) return cn[str] ?? null;
    if (str === '十') return 10;
    if (str.startsWith('十')) return 10 + (cn[str[1]] || 0);
    if (str.endsWith('十')) return (cn[str[0]] || 1) * 10;
    if (str.includes('十')) {
      const [a, b] = str.split('十');
      return (cn[a] || 1) * 10 + (cn[b] || 0);
    }
    return null;
  };
  const re = /([零〇一二三四五六七八九十两\d]{1,3})点(?:([零〇一二三四五六七八九十\d]{1,3})分|半|整|(?=[，。！？；\s\n]|$))/g;
  const marks = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    const h = cn2num(m[1]);
    const min = m[2] ? cn2num(m[2]) : (m[0].endsWith('半') ? 30 : 0);
    if (h == null || h > 24 || min == null) continue;
    marks.push({ h, min, idx: m.index, raw: m[0] });
  }
  if (marks.length < 2) return [];
  const hits = [];
  for (let i = 1; i < marks.length; i++) {
    const prev = marks[i - 1];
    const cur = marks[i];
    const prevMin = prev.h * 60 + prev.min;
    const curMin = cur.h * 60 + cur.min;
    if (curMin < prevMin) {
      // 回溯标记必须紧邻当前时刻（前 14 字内）才算回溯，
      // 全区间宽泛匹配会被"想起/记得"等常见词误豁免
      const near = s.slice(Math.max(prev.idx, cur.idx - 14), cur.idx);
      if (/回忆|想起|记得|前一天|昨日|昨天|当年|回溯|倒回|回到那天/.test(near)) continue;
      hits.push({
        word: `时刻倒流（"${prev.raw}"之后又出现"${cur.raw}"，中间无回忆/回溯标记）——正文具体时刻必须按叙述顺序递进，确需回溯必须写明"前一天/想起"等标记`,
        count: 1,
        template: true
      });
      break;
    }
  }
  return hits;
}

// L3 纯对话长跑：连续 ≥8 段全是对话（引号段），中间无任何叙述/动作/环境插入。
// 真人对话场景每隔几句就有动作和反应，纯乒乓球式对话是 AI 最大的场景感缺失。
export function scanFlatDialogue(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const paras = s.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  let run = 0;
  let maxRun = 0;
  for (const p of paras) {
    // 段落以引号内容为主（对话段）或为短动作标签（"他说"）
    const quoteChars = (p.match(/[\u201c\u201d]/g) || []).length;
    if (quoteChars >= 2 || (quoteChars >= 1 && p.length < 60)) run++;
    else run = 0;
    if (run > maxRun) maxRun = run;
  }
  if (maxRun >= 8) {
    return [{
      word: `纯对话长跑（连续 ${maxRun} 段全是对话，无动作/环境穿插）——对话不是乒乓球，每 3-4 句插一个动作或反应（倒茶/擦刀/看窗外/沉默），让读者看见说话的人在做什么`,
      count: maxRun,
      template: true
    }];
  }
  return [];
}

// L4 对话信息倾倒：单条对话超长（≥150 字）且全章 ≥2 条——角色把对话当演讲稿/说明书，
// 一次性吐出大段设定或解释。真人说话被打断、有停顿、有内容外的动作。
export function scanDialogueInfoDump(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const quotes = s.match(/[\u201c][^\u201d]{150,}[\u201d]/g) || [];
  if (quotes.length >= 2) {
    const preview = quotes[0].slice(0, 24);
    return [{
      word: `对话信息倾倒×${quotes.length}（如"${preview}…"超 150 字）——长篇独白式对话像说明书。拆成几段，中间插对方反应/打断/动作，或把设定内容挪到叙述与细节里`,
      count: quotes.length,
      template: true
    }];
  }
  return [];
}

// L5 对话长度均匀：≥8 条对话，长度高度接近（标准差/均值 < 0.25 且极差/均值 < 0.5）——
// 真人对话长短悬殊（有人惜字如金有人滔滔不绝），均匀对话是 AI 乒乓球节奏。
export function scanDialogueLengthUniform(text) {
  const s = String(text || '');
  if (s.length < 1000) return [];
  const quotes = (s.match(/[\u201c]([^\u201d]{2,})[\u201d]/g) || []).map((q) => q.slice(1, -1).trim()).filter((q) => q.length >= 2);
  if (quotes.length < 8) return [];
  const lens = quotes.map((q) => q.length);
  const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
  const variance = lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length;
  const cv = Math.sqrt(variance) / mean;
  const range = Math.max(...lens) - Math.min(...lens);
  if (cv < 0.22 && range / mean < 0.5) {
    return [{
      word: `对话长度均匀（${quotes.length} 句对话长短几乎一致，标准差/均值 ${cv.toFixed(2)}）——真人对话长短悬殊：关键句一个字顶十句，寒暄可以拉长。把一半对话砍到 5 字内，留一句拉长`,
      count: quotes.length,
      template: true
    }];
  }
  return [];
}

// L6 指代连跑：连续 ≥5 句以"他/她"开头——多角色场景指代不清，
// 读者分不清"他"是谁。22h 在场追踪的辅助检测。
export function scanPronounRun(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const sentences = s.split(/(?:。|！|？|\n)/).map((x) => x.trim()).filter((x) => x.length >= 4);
  let run = 0;
  let maxRun = 0;
  for (const sent of sentences) {
    if (/^[他她它]/.test(sent)) {
      run++;
    } else {
      run = 0;
    }
    if (run > maxRun) maxRun = run;
  }
  if (maxRun >= 5) {
    return [{
      word: `指代连跑（连续 ${maxRun} 句以"他/她"开头，无名字锚定）——多角色场景里读者分不清"他"是谁。隔几句用名字/称谓重新锚定一次说话人`,
      count: maxRun,
      template: true
    }];
  }
  return [];
}

// L7 裸对话开场：章节前 5 段内出现对话且其前面无一句环境/动作叙述——
// 读者不知道"现在在哪、谁在说话"。22m 场景锚点的检测落地。
export function scanNakedDialogueOpen(text) {
  const s = String(text || '');
  if (s.length < 500) return [];
  const paras = s.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (paras.length < 3) return [];
  const head = paras.slice(0, 5);
  const isPureDialogue = (p) => {
    const quoteChars = (p.match(/[\u201c\u201d]/g) || []).length;
    const outside = p.replace(/[\u201c][^\u201d]*[\u201d]/g, '').trim();
    return quoteChars >= 2 && outside.length < 15;
  };
  let hasNarration = false;
  for (const p of head) {
    if (!isPureDialogue(p) && p.length >= 20) { hasNarration = true; break; }
  }
  const firstDialogueIdx = head.findIndex((p) => (p.match(/[\u201c\u201d]/g) || []).length >= 2);
  if (!hasNarration && firstDialogueIdx >= 0) {
    return [{
      word: `裸对话开场（前 ${firstDialogueIdx + 1} 段直接进入对话，无环境/动作铺垫）——读者不知道在哪、谁在说话。先给 1-2 句空间锚点（在哪/光线/声音）或说话人的动作，再让角色开口`,
      count: 1,
      template: true
    }];
  }
  return [];
}

export function scanEmotionNounTold(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const m = s.match(/(?:感到|觉得|涌起|袭来|心头|心中|心里)(?:一阵|一丝|种)?(?:愤怒|悲伤|恐惧|喜悦|委屈|震惊|绝望|狂喜|悲凉|酸楚|无力|荒谬|苦涩|不安|惶恐|庆幸|得意|懊悔|愧疚|羞愤|恼怒|欣慰|心寒|心酸)/g) || [];
  const perK = (m.length / s.length) * 1000;
  if (m.length >= 4 && perK > 2.5) {
    const uniq = [...new Set(m)].slice(0, 3).join('、');
    return [{
      word: `情绪名词直报×${m.length}（${uniq}…）——情绪全靠贴标签。改成身体反应与动作："感到愤怒"→"他把杯子捏碎了"；"心中涌起悲伤"→"他别过脸，半天没出声"`,
      count: m.length,
      template: true
    }];
  }
  return [];
}

// 句号过度切割检测：连续多个超短句以句号分隔（如"疼。不是某个地方疼，是整架骨头散了架那种疼。"），
// AI 标志性写法——用一个极短句开头，下一句展开。偶尔用可以，连续3次以上即属 AI 腔。
export function scanShortSentenceChop(text) {
  const s = String(text || '');
  if (s.length < 500) return [];
  const hits = [];
  const lines = s.split(/\n/).map(l => l.trim()).filter(l => l.length > 0);
  let consecutive = 0;
  let maxConsecutive = 0;
  let samples = [];
  for (const line of lines) {
    // 超短句：≤6字，以句号/感叹号/问号结尾
    if (line.length <= 6 && /[。！？]$/.test(line)) {
      consecutive++;
      if (consecutive >= 3 && samples.length < 3) samples.push(line);
    } else {
      maxConsecutive = Math.max(maxConsecutive, consecutive);
      consecutive = 0;
    }
  }
  maxConsecutive = Math.max(maxConsecutive, consecutive);
  if (maxConsecutive >= 3) {
    hits.push({ word: `句号过度切割短句(连续${maxConsecutive}个超短句${samples.length ? `，如"${samples.join('、')}…"` : ''}，应改用逗号衔接，将短句合并为自然长句)`, count: maxConsecutive, template: true });
  }
  return hits;
}
// 全章出现超 15 次的词大概率是主角名等专名，自动排除；常见功能词走停用表。
const NEARBY_STOPWORDS = new Set([
  '他们', '她们', '自己', '什么', '没有', '一个', '这个', '那个', '已经', '就是',
  '还是', '知道', '时候', '东西', '起来', '出来', '过来', '一下', '有些', '一点',
  '这样', '那样', '这么', '那么', '现在', '地方', '身体', '声音', '眼睛', '看着',
  '说道', '的话', '一声', '也不', '也是', '都是', '只是', '但是', '如果', '因为',
  '所以', '不过', '似乎', '像是', '好像', '然后', '突然', '顿时', '终于', '竟然',
  '居然', '真的', '开始', '继续', '直接', '慢慢', '轻轻', '缓缓', '进来', '出去',
  '回去', '下来', '上来', '所有', '每次', '有时', '两个', '三个', '第一', '他的',
  '她的', '我的', '自己', '一是', '不能', '不会', '不是', '不知', '就是', '一人'
]);

export function scanNearbyRepeat(text) {
  const s = String(text || '').replace(/\s+/g, '');
  if (s.length < 1500) return [];
  const hits = [];
  const reported = new Set();
  const globalFreq = new Map();
  const WINDOW = 300;
  const STEP = 150;
  for (let start = 0; start + WINDOW <= s.length; start += STEP) {
    const win = s.slice(start, start + WINDOW);
    const local = new Map();
    for (let i = 0; i + 2 <= win.length; i++) {
      const g = win.slice(i, i + 2);
      local.set(g, (local.get(g) || 0) + 1);
    }
    for (const [g, c] of local) {
      if (c < 4 || reported.has(g) || NEARBY_STOPWORDS.has(g)) continue;
      if (!globalFreq.has(g)) {
        let gf = 0;
        let from = 0;
        while ((from = s.indexOf(g, from)) !== -1) { gf++; from += g.length; }
        globalFreq.set(g, gf);
      }
      if (globalFreq.get(g) > 15) continue; // 全章高频词大概率是主角名等专名
      reported.add(g);
      hits.push({
        word: `近距离重复用词("${g}"在相邻 300 字内出现 ${c} 次；同词近距离高频复现是 AI 机械感来源，真人会换近义表达或删减。替换其中两处或直接删一处)`,
        count: c,
        template: true
      });
    }
  }
  return hits;
}

// 剥离引号内对话内容，避免"对话短句/短段"干扰短句切割与碎片化检测（对话短句是正常写作）
function stripDialogue(text) {
  return String(text || '').replace(/["""''「『【（][^""""''」』】）]*["""''」』】）]/g, '');
}

// 对话"直说情绪/意图"检测：角色在对话里直接宣布自己的情绪或意图（on-the-nose dialogue），
// 是 AI 对话最大破绽之一。真人对话有潜台词、有回避、有答非所问。
// 检测模式：引号内出现"我+情绪词"（"我生气了""我害怕"）或意图宣告（"我一定要去"）
export function scanDialogueOnTheNose(text) {
  const s = String(text || '');
  if (s.length < 500) return [];
  const hits = [];
  const dialogues = s.match(/[""''「][^""''」]{2,120}[""''」]/g) || [];
  if (dialogues.length < 4) return hits;
  const emotionRe = /[我你他她]?(很|真的|真的好)?(生气|害怕|难过|开心|高兴|喜欢|讨厌|失望|紧张|担心|后悔|委屈|心寒|心烦|心疼|不甘)/;
  const intentRe = /我(一定要|必须要|肯定会|一定会|绝不会|绝对不会|就是想|本来想|其实想)/;
  let onNose = 0;
  const examples = [];
  for (const d of dialogues) {
    const inner = d.slice(1, -1);
    if (emotionRe.test(inner) || intentRe.test(inner)) {
      onNose++;
      if (examples.length < 2) examples.push(inner.slice(0, 30));
    }
  }
  if (onNose >= 3) {
    hits.push({
      word: `对话直说情绪/意图(${onNose}处，如"${examples[0] || ''}"。角色在对话里直接宣布"我生气了""我一定要去"是 AI 对话最大破绽，真人说话有潜台词——"挺好的"可能是"糟透了"，把情绪藏在动作和语气里)`,
      count: onNose,
      template: true
    });
  }
  return hits;
}

// 说教式对话检测（v1.5.21）：用户实报"人物总喜欢以说教式对话"——角色在对话里讲
// 人生道理/价值观宣言/道德总结，替作者发议论。真人对话带私心与偏见，会自私、会
// 说错、会呛人，不负责政治正确。检出对话中的"讲道理"句式：第二人称训诫 + 格言
// 化概括 + 命令式大道理。阈值 ≥2 处才报，避免偶发一句误伤。
export function scanPreachyDialogue(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const dialogues = s.match(/["\u201C\u2018\u300C\u300E][^"\u201D\u2019\u300D\u300F\n]{2,200}["\u201D\u2019\u300D\u300F]/g) || [];
  if (dialogues.length < 3) return [];
  const preachAddr = /[你您](?:要|得|应该|必须|可要|千万|记住|别忘了)[^。！？!?]{0,16}(?:道理|底线|良心|责任|原则|尊严|善良|善恶|对错|长进|强大|为人|做人|分寸)/;
  const preachMaxim = /(?:这世上|世界上|人这一辈子|人活(?:一世|着|在世上)|人生(?:在(?:世|于)|就是)|世间(?:万物|事)|真正的(?:强者|男人|勇敢|爱)|所谓[^。！？!?]{0,6})[^。！？!?]{0,20}(?:就是|不过|总要|都得|从来|永远|只有|无非)/;
  const preachImperative = /(?:记住|别忘了|你要知道|你得明白|你听好)[，,、][^。！？!?]{6,60}/;
  let preach = 0;
  const examples = [];
  for (const d of dialogues) {
    const inner = d.slice(1, -1);
    if (preachAddr.test(inner) || preachMaxim.test(inner) || preachImperative.test(inner)) {
      preach++;
      if (examples.length < 2) examples.push(inner.slice(0, 34));
    }
  }
  if (preach >= 2) {
    return [{
      word: `说教式对话(${preach}处，如"${examples[0] || ''}")——角色在对话里讲人生道理/价值观宣言/道德总结，替作者发议论是 AI 对话的典型破绽。真人对话带私心与偏见，会自私、会说错、会呛人，不负责正确。把这些台词改成符合角色当下利害的话`,
      count: preach,
      template: true
    }];
  }
  return [];
}

// 抽象描写检测：叙述中使用模糊量词/泛指词（"很多""各种""一些""之类"），
// 缺乏具体性。真人写作用具体数字或具象物件。
export function scanVagueDescription(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const hits = [];
  const narrOnly = s.replace(/[""''「][^""''」]{1,120}[""''」]/g, '');
  const vagueWords = ['很多', '许多', '不少', '若干', '各种', '种种', '一些', '之类', '什么的', '之类的', '这一类', '那一类', '许许多多'];
  let total = 0;
  const found = [];
  for (const w of vagueWords) {
    const c = (narrOnly.match(new RegExp(w, 'g')) || []).length;
    if (c > 0) { total += c; found.push(`${w}×${c}`); }
  }
  if (total >= 4) {
    hits.push({
      word: `叙述模糊量词过多(${found.join('、')}。真人用具体数字或具象物件——"三本书"而非"很多书"，"两把旧椅子"而非"一些椅子"。模糊词堆砌是 AI 缺乏想象力的标志)`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 对话标签过载检测：连续对话中"X道/X说/X问"出现过于频繁，
// 真人写作常用动作替代或直接省略标签
export function scanDialogueTagOverload(text) {
  const s = String(text || '');
  if (s.length < 800) return [];
  const hits = [];
  const tagRe = /[\u4e00-\u9fa5]{1,4}(道|说(了|道)?|问(道)?|笑道|冷笑|苦笑|喊道|低声|轻声|沉声|冷声|怒道|叹道|答道)/g;
  const tags = s.match(tagRe) || [];
  const dialogues = s.match(/[""''「][^""''」]{2,120}[""''」]/g) || [];
  if (dialogues.length < 6) return hits;
  const ratio = tags.length / dialogues.length;
  if (ratio >= 0.6 && tags.length >= 6) {
    hits.push({
      word: `对话标签过密(${tags.length}个标签/${dialogues.length}句对话，占比${Math.round(ratio * 100)}%。真人常用动作替代标签——"他头也不回往外走"代替"他说"，或直接省略。同段对话"道/说"超三次即删多余)`,
      count: tags.length,
      template: true
    });
  }
  return hits;
}

// 对白/叙述结构失衡检测：全章零对话=流水账旁白体，全章近乎全对话=剧本化。
// 正常章节对白与叙述交织，两类失衡都显著降低可读性。返回人类可读的问题描述数组，供润色定向修复。
export function scanStructureBalance(text) {
  const s = String(text || '');
  const issues = [];
  if (s.length < 1200) return issues;
  // 引号集覆盖中文弯引号与英文直引号，兼容不同模型的输出习惯
  const dialogues = s.match(/["""“”''‘’「『][^""""“”''‘’」』]{1,200}["""“”''‘’」』]/g) || [];
  const dialogueChars = dialogues.reduce((sum, d) => sum + d.length, 0);
  const plainLen = s.replace(/\s/g, '').length;
  if (dialogues.length === 0 || dialogueChars < 60) {
    issues.push('全章几乎无人物对话（通篇旁白叙述），像剧情梗概而非小说——至少安排两三处角色开口的对话场面，用台词交锋推进信息与冲突');
  } else if (plainLen > 0 && dialogueChars / plainLen > 0.85) {
    issues.push('全章几乎全是对话（剧本化），缺少动作、环境、心理等叙述层描写——压缩对话量或穿插行为细节，让文字有画面');
  }
  return issues;
}

// 对白比例量化（v1.4.106 B4）：scanStructureBalance 只抓极端（零对话/>85%），
// 这里输出连续比例值供质量指标落库，并对次极端（<12% 或 >65%）给出定向润色提示。
// 返回 { ratio, hint }：hint 为 null 表示比例健康。
export function scanDialogueRatio(text) {
  const s = String(text || '');
  if (s.length < 1500) return { ratio: 0, hint: null };
  const dialogues = s.match(/["“”‘’「『][^"“”‘’」』]{1,200}["“”‘’」』]/g) || [];
  const dialogueChars = dialogues.reduce((sum, d) => sum + d.length, 0);
  const plainLen = s.replace(/\s/g, '').length;
  if (plainLen <= 0) return { ratio: 0, hint: null };
  const ratio = dialogueChars / plainLen;
  if (ratio < 0.12 && dialogues.length < 8) {
    return { ratio, hint: `对白占比仅 ${Math.round(ratio * 100)}%（健康区间 15%-60%）：全章以旁白叙述为主，读起来像剧情梗概。请把关键信息冲突改成角色开口的对话交锋，至少补两三处有来有回的对话场面（对话里带动作与表情，不要站桩报信息）` };
  }
  if (ratio > 0.65) {
    return { ratio, hint: `对白占比高达 ${Math.round(ratio * 100)}%（健康区间 15%-60%）：对话过密呈剧本化，画面感弱。请压缩对话总量，把部分信息转入动作、环境与心理描写，让说话的人"边做事情边说"` };
  }
  return { ratio, hint: null };
}

// 段落长度均匀度检测（v1.4.106 B5，与上方 scanParagraphRhythm 的碎片化/长段检测互补）：
// AI 生成正文的段落长度高度均匀（每段都差不多字数），真人写作长短段交错。
// 用段落长度变异系数（CV）量化：CV < 0.35 判节奏单一，提示做长短段交错。返回字符串（问题提示）。
export function scanParagraphUniformity(text) {
  const s = String(text || '').trim();
  if (s.length < 2000) return null;
  const paras = s.split(/\n+/).map((p) => p.trim()).filter((p) => p.length > 20);
  if (paras.length < 6) return null;
  const lens = paras.map((p) => p.length);
  const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
  if (avg <= 0) return null;
  const variance = lens.reduce((a, b) => a + (b - avg) ** 2, 0) / lens.length;
  const cv = Math.sqrt(variance) / avg;
  if (cv < 0.35) {
    return `段落节奏单一：全章 ${paras.length} 个段落长度高度均匀（离散度 ${(cv * 100).toFixed(0)}%），像按模板机械切分。请做长短段交错：关键冲突场景拆成短促小段（一行一段加速），过渡与回味处合并成沉稳长段，让版面出现明显疏密变化`;
  }
  return null;
}

// 章尾钩子校验（v1.4.106 B6）：scanEndingHookCliche 只抓"模板假钩子"，
// 这里抓"完全没有钩子"——章尾 220 字以平静收束陈述自然结束、无任何悬念信号，
// 读者没有翻下一章的理由。命中给定向补写提示。
export function scanChapterEndHook(text) {
  const s = String(text || '').trim();
  if (s.length < 1200) return null;
  const tail = s.slice(-220);
  const signals = [
    /？\s*[”』]?$/, // 结尾是问句或停在问句后
    /["”][^“"]{0,60}$/, // 结尾停在未闭合的对话中
    /突然|忽然|骤然|竟然|却发现|赫然|猛地|倏地|陡然|竟/, // 突转
    /盯上|逼近|找上门|出现在|站着一个|走了进来|传来|响起|推门|敲门/, // 新人物/声响进场
    /发现|注意到|看见|瞧见|意识到|认出/, // 新信息
    /还没|未等|来不及|话音未落|话没说完|刚要|正要/, // 未完成动作
    /下一[秒刻瞬]|就在这时|这时|此刻|与此同时/, // 时刻紧迫
    /决定|下定决心|答应了|拒绝|咬[着了]?牙|攥紧|起身|站起身/ // 决策与动作启动
  ];
  for (const re of signals) {
    if (re.test(tail)) return null;
  }
  return '章尾无钩子：最后两百字以收束陈述平静结束，没有任何悬念信号。请把章尾改成让读者必须点开下一章的钩子——一句没说完的对话、一个突然响起的声响或出现的人、一个刚发现却来不及反应的反常、一个未完成的动作。删除章尾的总结性/抒情性收束句';
}

// 跨章口癖固化检测：长篇连载最隐蔽的 AI 破绽是"每章同款小动作/小表情"——
// 单章内看每处都正常，跨章看就是"主角每一章都要挑眉一次、勾一次嘴角"。
// 提取本章高频四字汉字片段，检查其在最近数章是否同样高频复现；命中说明该写法已固化成模板，需替换为多样的表达。
export function scanCrossChapterRepeats(current, priorTexts, { minCurrent = 3, minPriorTotal = 4, minChapters = 2 } = {}) {
  const cur = String(current || '').replace(/[^\u4e00-\u9fff]/g, '');
  if (cur.length < 800) return [];
  const priors = (Array.isArray(priorTexts) ? priorTexts : [priorTexts])
    .map((t) => String(t || '').replace(/[^\u4e00-\u9fff]/g, ''))
    .filter((t) => t.length >= 500);
  if (!priors.length) return [];

  const counts = new Map();
  for (let i = 0; i + 4 <= cur.length; i++) {
    const g = cur.slice(i, i + 4);
    counts.set(g, (counts.get(g) || 0) + 1);
  }

  // 功能搭配过滤：高频虚词组合是自然语言现象，不构成口癖
  const functionalHead = /^(一个|是的|没有|什么|自己|这个|那个|就是|还是|但是|所以|因为|时候|知道|觉得|已经|可能|一样|似的|于是|然后|这样|那样|起来|下去|过来|出来|地上|人的|的时候)/;
  const tailStop = /[的了着是在和与就把被很也又都再还便才向从对着说地得个这那他她它你我不没]/;

  const results = [];
  for (const [gram, cnt] of counts) {
    if (cnt < minCurrent) continue;
    // 短语必须是连续实义片段：尾部含停用字时去掉尾字仍成立才更稳；此处简单要求四个字里最多一个虚词
    let stopCount = 0;
    for (const ch of gram) if (tailStop.test(ch)) stopCount++;
    if (stopCount >= 2 || functionalHead.test(gram)) continue;

    let total = 0, chapters = 0;
    for (const p of priors) {
      let c = 0, from = 0;
      while ((from = p.indexOf(gram, from)) !== -1) { c++; from += gram.length; }
      if (c > 0) chapters++;
      total += c;
    }
    const needTotal = priors.length >= minChapters ? minPriorTotal : minPriorTotal - 1;
    const needChapters = Math.min(minChapters, priors.length);
    if (total >= needTotal && chapters >= needChapters) {
      results.push({ phrase: gram, current: cnt, priorTotal: total, chapters });
    }
  }
  results.sort((a, b) => (b.chapters * b.priorTotal) - (a.chapters * a.priorTotal));
  // 去重：4 字滑窗会把同一个固化长短语切成多个重叠片段（"说话时指""话时指节""指节泛白"），
  // 共享任一 3 连字即视为同一来源，只保留频次最高的代表
  const tri = (g) => new Set([0, 1].map((i) => g.slice(i, i + 3)));
  const kept = [];
  for (const r of results) {
    const ks = tri(r.phrase);
    if (kept.some((k) => [...tri(k.phrase)].some((t) => ks.has(t)))) continue;
    kept.push(r);
    if (kept.length >= 5) break;
  }
  return kept.map((r) =>
    `"${r.phrase}"在本章出现 ${r.current} 次、近几章共出现 ${r.priorTotal} 次（${r.chapters} 章）——写法已固化成模板，请把重复处换成不同角度的动作/神态/表达`
  );
}

// 跨章自我复述检测：求两段文本的最长公共子串长度（滚动数组 DP，内存 O(m)，时间 O(n*m)）
// 用于发现"本章大段重写上一章已发生的内容"。正常承接最多复述结尾一两句，≥100 连续字基本必是复述。
export function longestDuplicateLength(a, b) {
  const aa = String(a || '').replace(/\s+/g, '');
  const bb = String(b || '').replace(/\s+/g, '');
  const n = aa.length, m = bb.length;
  if (!n || !m) return 0;
  let prev = new Uint32Array(m + 1);
  let cur = new Uint32Array(m + 1);
  let best = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(0);
    const ai = aa[i - 1];
    for (let j = 1; j <= m; j++) {
      if (ai === bb[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return best;
}

// 跨章对话复读检测：上一章出现过的原句对话（≥8 字）在本章原样再现的条数。
// 长公共子串只能抓连续大段复述，短对话逐句复读（上一章场景在本章重演）由这里兜底。
export function findDuplicateDialogues(prevContent, content, minLen = 8) {
  const quoteRe = new RegExp(`[「"『]([^「」"』『"]{${minLen},})[」"』]`, 'g');
  const prevQuotes = new Set();
  for (const m of String(prevContent || '').matchAll(quoteRe)) prevQuotes.add(m[1]);
  if (!prevQuotes.size) return [];
  const dups = new Set();
  for (const m of String(content || '').matchAll(quoteRe)) {
    if (prevQuotes.has(m[1])) dups.add(m[1]);
  }
  return [...dups];
}

// 时间线自洽检测：文中出现的具体时刻按叙述顺序必须递进。
// 若后文出现的时刻早于前文（如先写"凌晨三点"守夜、后写"凌晨两点四十七分"死亡），
// 且两处之间没有"前一天/回忆/当时/想起/与此同时"等回溯或并行标记，即判定时间倒置。
// 这是 LLM 生成最容易犯、读者一眼看穿的硬伤，纯正则即可拦截。支持汉字与阿拉伯数字。
export function scanTimelineContradiction(text) {
  const s = String(text || '');
  if (s.length < 200) return [];
  const D = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '半': 30 };
  // 汉字/阿拉伯数字互转：小时 1-12（一~十二），分钟 0-59（含"四十七""五十""十五"等）
  const parseNum = (str) => {
    if (!str) return NaN;
    if (/^\d+$/.test(str)) return Number(str);
    const m = str.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
    if (m) return (m[1] ? D[m[1]] * 10 : 10) + (m[2] ? D[m[2]] : 0);
    return D[str] !== undefined ? D[str] : NaN;
  };
  // 捕获 (前缀)(N)点(M分)，前缀决定半日区间；不同前缀之间不做比较（保守防误报）
  const timeRe = /(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里|深夜)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,2})\s*[点时:：]\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})?\s*分?/g;
  const PREFIX = { '凌晨': 0, '清晨': 0, '早上': 0, '上午': 0, '中午': 1, '下午': 1, '傍晚': 1, '晚上': 1, '夜里': 1, '深夜': 1 };
  const marks = [];
  for (const m of s.matchAll(timeRe)) {
    const hour = parseNum(m[2]);
    const minute = parseNum(m[3] || '') || 0;
    if (!Number.isFinite(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59) continue;
    // 排除非时刻上下文（"三个月""四点起床的班"这类误匹配）
    const before = s.slice(Math.max(0, m.index - 6), m.index);
    if (/个月|年头|岁|年代|号|日|周|星期|点钟的/.test(before)) continue;
    marks.push({ half: PREFIX[m[1]] ?? null, minutes: hour * 60 + minute, index: m.index, label: m[0].trim() });
  }
  // 两时刻之间的文本若有回溯/并行/预约标记，则这对比较无效
  const flashbackRe = /(前一天|前一晚|头一天|昨晚|昨日|昨天|那天|当日|当时|想起|记得|回忆|曾经|以前|此前|与此同时|另一边|镜头一转|这时|此刻|约的?是|说好|订的?是|提前|一晃|过了.{0,6}(天|年|月)|第二天|翌日|次[日晨])/;
  const issues = [];
  for (let i = 0; i < marks.length; i++) {
    for (let j = i + 1; j < Math.min(marks.length, i + 6); j++) {
      const a = marks[i], b = marks[j];
      // 只比较同为无前缀或同半日区间（凌晨对凌晨、晚上对晚上）；跨区间保守跳过
      if (a.half !== b.half) continue;
      const diff = a.minutes - b.minutes; // >0 表示后文时刻更早 = 倒流
      if (diff < 10) continue; // <10 分钟的微小抖动放过
      const between = s.slice(a.index + a.label.length, b.index);
      if (flashbackRe.test(between)) continue;
      // 场景跳切（空行 + 新场景）也可能合法回拨时间；两处相隔超过 800 字保守放过
      if (b.index - a.index > 800) continue;
      issues.push(`时间倒置：先写"${a.label}"，后文又出现更早的"${b.label}"（早了约${diff}分钟），中间没有任何回忆/前一天/并行场景等回溯标记——后文时刻应晚于前文，或补上明确的时间回溯交代`);
      break;
    }
    if (issues.length >= 3) break;
  }
  return issues;
}

// 称呼与身份一致性检测：叫"爹/娘/爷/奶"等亲属称谓的角色，介绍语必须与称谓相称。
// 如"老爹已经把灵台撤了。……他是爷爷的老伙计，在铺子里帮了几十年忙"——称呼是父亲、
// 介绍是雇员，读者立刻会问"这到底是他爹还是伙计"。收养/义亲（继/养/干/义/过继/入赘）除外。
// 称呼与身份介绍常分属前后两句，故按段落内 160 字窗口检测，而非单句内共现。
export function scanKinshipTitleConflict(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const issues = [];
  const kinRe = /(老爹|老爸|老娘|老妈|我爹|我娘|他爹|她爹|他娘|她娘|我父亲|我母亲|他父亲|她母亲|亲爹|亲娘|生父|生母|父亲大人|娘亲|我爸|我妈|他爸|他妈|她爸|她妈)/;
  const outsiderRe = /(老伙计|的伙计|帮工|雇[员工]|学徒|打工|做工|做事的|手下|部下|店里人手|老搭档|老相识)/;
  const guardRe = /(继父|继母|养父|养母|干爹|干娘|义父|义母|过继|入赘|拜把|认的|名义上|前夫|前妻|岳父|岳母|公公|婆婆|师傅|师徒|收养|认作|当年|那时候|年轻时|以前在|早年间)/;
  for (const para of s.split(/\n+/)) {
    let searchFrom = 0;
    while (searchFrom < para.length) {
      const kinMatch = para.slice(searchFrom).match(kinRe);
      if (!kinMatch) break;
      const kinIdx = searchFrom + kinMatch.index;
      // 称呼之后 160 字窗口（跨句）内查外人身份词；窗口内出现收养/义亲/时间缓冲词则跳过
      const window = para.slice(kinIdx, kinIdx + 160);
      const outsiderMatch = window.match(outsiderRe);
      if (outsiderMatch && !guardRe.test(window)) {
        issues.push(`称呼与身份矛盾："${kinMatch[0]}"是亲属称谓，但其后介绍出现"${outsiderMatch[0]}"（外人/雇员身份），两者冲突——请统一该人物的称呼与身份（若是亲缘就改为继承/跟随一辈子的表述；若是伙计就改用姓名或"陈叔/福伯"式称呼）`);
        if (issues.length >= 3) return issues;
      }
      searchFrom = kinIdx + kinMatch[0].length;
    }
  }
  return issues;
}

// 场景元素错位检测：A 场景出现 B 场景专属元素（如殡仪馆走廊里出现监护仪、病房里出现纸扎）。
// 常见错位对：医院元素 vs 殡仪/法事元素；现代元素 vs 古代元素（后者已由世界观锚定覆盖，此处防场景级混搭）。
export function scanSceneElementMismatch(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const issues = [];
  const pairs = [
    {
      scene: /(殡仪馆|灵堂|告别室|守灵|灵棚|挽联|寿衣店|纸扎铺|太平间|停尸房|火化炉|焚化炉)/,
      alien: /(监护仪|心电图|点滴|输液管|住院部|查房|值班医生|门诊|挂号|手术台|无影灯|病床|查体|听诊器|护士站|急诊)/,
      bridge: /(从医院|从病房|医院运来|转到|送来|抬来|回忆|想起|生前|住院那会儿|当时|昨天|前一天|救护车|运到|遗体|太平间|曾经|之前|以前|那时|转运|运送|拉来|接来)/,
      sceneName: '殡仪/丧仪场景', alienName: '医院元素'
    },
    {
      scene: /(病房|住院|门诊|点滴|急诊|手术|ICU|重症监护|病危|病重)/,
      alien: /(纸扎|寿衣|挽联|花圈|骨灰|灵位|道场|超度|经幡|灵堂|守灵|出殡|下葬|火化)/,
      bridge: /(回忆|想起|生前|母亲|父亲|爷爷|奶奶|去世|老人提起|柜里|库房|旁边|隔壁|楼下|陪护|带来的|去世前|临终|遗嘱|告别|最后|最后时光|以前|从前|过去)/,
      sceneName: '医院场景', alienName: '丧仪元素'
    }
  ];
  for (const p of pairs) {
    if (p.scene.test(s) && p.alien.test(s) && !p.bridge.test(s)) {
      const alienHit = s.match(p.alien);
      issues.push(`场景元素错位：本章存在${p.sceneName}，却出现${p.alienName}（"${alienHit[0]}"），且没有转运/回忆/并存合理性交代——请确认场景设定，把不属于该场景的元素替换或补上合理来由`);
      if (issues.length >= 3) break;
    }
  }
  return issues;
}

// 官职/等级身份漂移检测：同一头衔在章内出现两种不同的品级/等级/段位修饰，
// 且中间没有修正性表述（"其实""原来""准确地说"等），判定为设定漂移硬伤。
// 案例：先写"太史令（从六品）"，后文又写"太史令，正五品的官儿"。
export function scanRankDrift(text) {
  const s = String(text || '');
  if (s.length < 200) return [];
  const issues = [];
  // 捕获 "头衔，/是 + 品级" 或 "品级 + 的 + 头衔" 两种表述（品级词：正/从/副 + 数字 + 品；或 X级/阶/段/星）
  const rankRe = /(正|从|副)?\s*([一二三四五六七八九十]{1,2}|[0-9]{1,2})\s*(品|级|阶|段|星)\s*(?:的|官儿|官员)?/g;
  const titleRe = /(太史令|尚书|侍郎|御史|知府|知县|将军|都尉|校尉|提督|总兵|统领|掌门|长老|宗主|殿主|阁主|城主|院长|会长|队长|团长|祭酒|司业)/;
  // 策略：找每个"品级短语"出现处，检查其前后 40 字窗口内的头衔，配对成 (头衔, 品级)
  const rankMarks = [];
  for (const m of s.matchAll(rankRe)) {
    const ctx = s.slice(Math.max(0, m.index - 40), m.index + m[0].length + 10);
    const t = ctx.match(titleRe);
    if (t) rankMarks.push({ title: t[0], rank: m[0].replace(/的|官儿|官员|\s/g, ''), index: m.index, label: `${t[0]}·${m[0].trim()}` });
  }
  for (let i = 0; i < rankMarks.length; i++) {
    for (let j = i + 1; j < rankMarks.length; j++) {
      const a = rankMarks[i], b = rankMarks[j];
      if (a.title !== b.title) continue;
      if (a.rank === b.rank) continue;
      const between = s.slice(a.index + a.label.length, b.index);
      // 有修正表述则放过（作者自己改口是有意的）
      if (/(其实|原来|准确(来|地)说|确切(来|地)说|应该说|严格来(讲|说)|也就是说|换句话说|后来|升|贬|擢|降为|改授|调任)/.test(between)) continue;
      const msg = `身份品级漂移：${a.title} 既是「${a.rank}」又是「${b.rank}」（中间无升贬/改授/修正表述）——全章统一为同一品级`;
      if (!issues.includes(msg)) issues.push(msg);
      break;
    }
    if (issues.length >= 3) break;
  }
  return issues;
}

// 章内设定条款漂移检测：系统/规则/契约类设定，首次出现时写明条款（任务内容/时限/惩罚），
// 后文复述时参数变了（任务变简单、时限变宽、惩罚从"爆毙/抹除"降级为"惩罚"）且无剧情内理由。
// 策略：检测同一规则被复述时惩罚措辞强度降级——首次出现硬惩罚（爆毙/抹除等）+ 明确触发条件，
// 后文复述同一规则时只剩模糊惩罚（"要他的命"算转述放过）或完全丢失触发条件且中间无剧情内解除。
export function scanRuleDrift(text) {
  const s = String(text || '');
  if (s.length < 200) return [];
  const issues = [];
  // 模式一：惩罚词降级。强惩罚（爆毙/抹除/处死）先出现，其后又出现"惩罚：X"或"惩罚是X"且 X 为弱词，
  // 中间无剧情内解除理由（升级/豁免/完成/更新）→ 判漂移
  const strongRe = /(爆毙|抹除|魂飞魄散|形神俱灭|灰飞烟灭|形销魄散)/g;
  const weakDeclRe = /惩罚(?:是|为|：|:)\s*([^(爆毙|抹除|魂飞魄散|形神俱灭|灰飞烟灭)]{1,12})(?=[。！？\s]|$)/g;
  let strongPos = -1;
  for (const m of s.matchAll(strongRe)) { strongPos = m.index; break; }
  if (strongPos !== -1) {
    for (const m of s.matchAll(weakDeclRe)) {
      if (m.index <= strongPos) continue;
      const weakWord = (m[1] || '').trim();
      if (!weakWord) continue;
      if (/(爆毙|抹除|死|亡|毁灭|消失)/.test(weakWord)) continue; // 弱声明里实际是强词，放过
      const between = s.slice(strongPos, m.index);
      if (/(系统(空间|面板|升级|更新)|任务(完成|达成)|豁免|解除|升级|更新|新规则)/.test(between)) continue;
      issues.push(`设定条款漂移：前文系统的惩罚是硬性致命条款（爆毙/抹除类），后文写"惩罚：${weakWord}"且无剧情内交代——系统规则前后必须一致`);
      break;
    }
  }
  return issues;
}

// 节拍复读检测（Beat Echo）：同一个"感官/情绪节拍"在章内反复出现 4 次以上，
// 是 LLM 无意识复读的最大来源。检测两类：
//   ① 同一自然意象词（雨/风/雪/雾/灯/火/夜色 等）作为节拍反复被提及
//   ② 同一身体感受词（凉/冷/热/暖/麻/疼/酸/僵）作为节拍反复被提及
// 判定：组内任一词 ≥5 次，或组内 ≥2 个词各 ≥3 次（如"凉×4 + 冰凉×1"按词根归并计数）。
export function scanBeatEcho(text) {
  const s = String(text || '');
  if (s.length < 500) return [];
  const hits = [];
  const IMAGERY = [['雨'], ['风'], ['雪'], ['雾'], ['灯'], ['火光', '火苗'], ['夜色'], ['月光', '月色'], ['蝉鸣', '蝉声']];
  const BODY = [['凉', '冰凉', '凉飕飕', '凉丝丝', '发凉'], ['冷', '冰冷', '发冷'], ['热', '燥热', '发烫', '发热'], ['麻', '发麻'], ['疼', '疼得'], ['僵', '发僵']];
  // 词根归并计数：组内变体都累加到该组；但要排除长包含词被短词重复计（"冰凉"也含"凉"→ 组计数时先数长的）
  const countGroup = (groups) => {
    let consumed = s;
    const counts = [];
    for (const variants of groups) {
      // 按长度降序数变体，数过的片段从文本中移除避免重复计数
      const sorted = [...variants].sort((a, b) => b.length - a.length);
      let c = 0;
      for (const w of sorted) {
        let from = 0;
        while ((from = consumed.indexOf(w, from)) !== -1) { c++; from += w.length; }
        consumed = consumed.split(w).join('□'.repeat(w.length));
      }
      counts.push({ name: variants[0], count: c });
    }
    return counts;
  };
  const report = (groups, label) => {
    const counts = countGroup(groups);
    // 单组 ≥5 次，或 ≥2 个组各 ≥3 次 → 报
    const heavy = counts.filter((c) => c.count >= 5);
    const mid = counts.filter((c) => c.count >= 3);
    if (heavy.length || mid.length >= 2) {
      const detail = counts.filter((c) => c.count >= 3).map((c) => `${c.name}×${c.count}`).join('、');
      hits.push(`${label}节拍复读：${detail}——同一意象/体感全章反复出现，是 AI 无意识复读。开头一次建立氛围即可，其余删掉或换成别的感官通道`);
    }
  };
  report(IMAGERY, '意象');
  report(BODY, '体感');
  return hits.slice(0, 2);
}

// 章内动作回环检测：同一段"准备做X"的动作被写两遍（如"更衣，上朝"后文又写翻柜子找袍子更衣），
// 或同一确认动作反复发生（掐大腿确认不是梦出现两次）。
// 策略：找"动词短语 + 了/着/完 + 后续"的最小动作对，同窗口内同一动作短语出现两次且第二次无"再次/又"等显式标记。
export function scanActionLoop(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const issues = [];
  const LOOPS = [
    { re: /掐了?[^。]{0,4}(一)?(把|下)[^。]{0,6}(大腿|胳膊|脸|自己)|掐(?:了|一把|一下)?(?:大腿|胳膊|自己)/g, name: '掐自己确认' },
    { re: /(整|理)了?(整|理)?衣(领|冠|袍|襟)/g, name: '整理衣领' },
    { re: /(翻|找出?|换了?)[^。]{0,10}(袍子|衣服|朝服|衣裳)[^。]{0,8}(穿|换|套)/g, name: '翻找更衣' },
    { re: /(把|将)?[^。]{0,6}纸(条|片)[^。]{0,6}(掏|抽|拿|塞)[^。]{0,4}(出|回|进)/g, name: '纸条掏塞' },
    { re: /深?吸了?一口气/g, name: '深吸一口气' },
    { re: /咬(了|了一口)?(?:舌尖|舌尖|嘴唇)/g, name: '咬舌确认' }
  ];
  for (const p of LOOPS) {
    const ms = [...s.matchAll(p.re)];
    if (ms.length >= 2) {
      issues.push(`动作回环：同一动作「${p.name}」出现 ${ms.length} 次（如"${ms[0][0]}"、"${ms[1][0]}"）——同一确认/准备动作只写一次，重复的删掉或改为推进剧情的新动作`);
      if (issues.length >= 3) break;
    }
    if (issues.length >= 3) break;
  }
  return issues;
}

// 否定改口腔检测（Deny-Reframe）：陈述A后立刻用破折号/逗号收回重说（"一个都不认识——不是不认识，是认不全"
// "不是不X，是Y"），或堆叠"不是A，而是B"定义式对照、"与其说A不如说B"机灵总结。
// 这是 LLM 假装机智/制造"深刻感"的标志性修辞，真人偶尔用一次，AI 当万能工具反复用。
// 只做定向润色信号（≥2 处才报，保留 1 处有信息量的改口空间），不触发重生成。
export function scanDenyReframe(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const issues = [];
  const count = (re) => (s.match(re) || []).length;
  // ① 破折号自我改口："X——不是(不)X" 陈述后立刻收回
  const dashRetract = count(/——\s*(不是|并非|也不是|而是)/g);
  // ② 双重否定改口："不是不X，是/而是Y"
  const doubleNeg = count(/不是[^。！？\n]{0,6}不[^。！？\n]{0,10}[，,]\s*(是|而是|应该?是)/g);
  // ③ "不是A，而是B"定义式对照密度
  const denyReframe = count(/(不是|并非|并不是)[^。！？\n；]{1,15}(，|,)\s*(而是|反倒(是)?|是)/g);
  // ④ "与其说A，不如说B"
  const rather = count(/与其说[^。！？\n]{1,20}不如说/g);
  const perK = denyReframe / Math.max(1, s.length / 1000);
  if (dashRetract + doubleNeg >= 2 || denyReframe >= 4 || perK >= 2.5 || rather >= 2) {
    const detail = [
      dashRetract ? `破折号改口×${dashRetract}` : '',
      doubleNeg ? `双重否定改口×${doubleNeg}` : '',
      denyReframe ? `"不是…是…"对照×${denyReframe}` : '',
      rather ? `"与其说…不如说"×${rather}` : ''
    ].filter(Boolean).join('、');
    issues.push(`否定改口腔（${detail}）——"陈述A，立刻收回说其实是B"的自我改口句式是 AI 假装机智的标志性修辞。全章最多保留 1 处真正有信息量的改口，其余改成直接陈述最终事实（如"书脊上的字他认不全，繁体字混着更古的写法"与"一个都不认识——不是不认识，是认不全"同样达意且更干净）`);
  }
  return issues;
}

// 修辞堆砌检测（Rhetoric Pileup）：真人写作修辞点缀情节，AI 把修辞当正文主体。
// 四类独立计数，各自有独立阈值，合并输出——
// ① 明喻密度："像/仿佛/如同/好似/宛如/像是/就像"每千字超过 4 处为堆砌
// ② 段末升华：段落最后一句突然拔高总结（"这一刻他明白了…"/"他忽然觉得，这就是…"/"或许，这就是…",
//    含"原来…不过/不过就是"式顿悟总结），≥3 处为堆砌
// ③ 排比三连："有X，有Y，还有Z"/"没有X，没有Y，也没有Z"/"X的，Y的，Z的"式三连排比 ≥3 组为堆砌
// ④ 程度副词滥用："几乎/仿佛/似乎/显得/颇为/格外/异常/极其"每千字超过 6 处为滥用
export function scanRhetoricPileup(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const count = (re) => (s.match(re) || []).length;
  const perK = (n) => n / Math.max(1, s.length / 1000);
  const detail = [];

  const simile = count(/(像是?|仿佛|如同|好似|宛如|恍如|恰似|犹如)/g);
  if (perK(simile) > 4) detail.push(`明喻×${simile}（${perK(simile).toFixed(1)}/千字）`);

  // 段末升华：以"明白了/懂得/意识到/忽然觉得/或许这就是/这就是/原来…不过是"收束的句子
  const elevate = count(/[。！？\n]\s*[^。！？\n]{0,25}(这(一)?刻(他|她)?(忽然|突然)?(明白|懂|意识)|忽然(觉得|明白)|突然(觉得|明白)|或许[，,]?这就是|这就是(所谓|真正|生活|人生|长大|命运)|原来[^。]{0,12}(不过是|只是)|一切都(值得|不一样了|不同了))/g);
  if (elevate >= 3) detail.push(`段末升华×${elevate}`);

  // 排比三连："有X有Y有Z/没有…没有…也没有/一边…一边"式与顿号三连式
  const triplet = count(/(有的?[^，。\n]{1,8}[，,]有的?[^，。\n]{1,8}[，,]还有的?|没有[^，。\n]{1,8}[，,]没有[^，。\n]{1,8}[，,](也)?没有|一边[^，。\n]{1,10}[，,]一边[^，。\n]{1,10}[，,]一边)/g);
  if (triplet >= 3) detail.push(`排比三连×${triplet}`);

  const hedge = count(/(几乎|似乎|显得|颇为|格外|异常|极其|莫名地?|无端地?)/g);
  if (perK(hedge) > 6) detail.push(`程度副词×${hedge}（${perK(hedge).toFixed(1)}/千字）`);

  if (detail.length) {
    issues.push(`修辞堆砌（${detail.join('、')}）——修辞密度是 AI 文最直观的指纹：真人用比喻服务于具体场景，AI 每段都要来一个明喻；真人段落结束时情节往前走，AI 段落结束时总要升华总结一下。请把明喻删到全章每千字 2 个以内、段末升华清零（让情节本身收尾），排比三连拆散，程度副词能删则删`);
  }
  return issues;
}

// 情绪直给检测（Told Emotion）：直接命名情绪词而不写身体反应与行为——
// "他感到愤怒/一阵委屈涌上心头/她心里一暖/恐惧攫住了他"。
// 展示优于讲述（show, don't tell）是小说基本功，AI 默认直给情绪词因为它最快最稳。
// ≥4 处才报（真人偶尔也会用），只做定向润色信号。
export function scanToldEmotion(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const emotion = /(感到(愤怒|委屈|害怕|恐惧|紧张|欣慰|心酸|愧疚|沮丧|绝望|愤怒|愤怒|高兴|开心|踏实|庆幸|后怕)|一阵(委屈|愤怒|酸楚|暖意|寒意|恐惧|失落|欣慰|愧疚|恶心)(涌上|袭来|爬上|掠过|涌遍|传遍|从)[^。]{0,8}|心里一(暖|酸|沉|紧|凉|软|颤)|心头一(暖|酸|沉|紧|凉|软)|(愤怒|恐惧|委屈|悲伤|绝望|嫉妒)攫住(了)?|被(愤怒|恐惧|悲伤|喜悦)淹没|(涌起|升起)一股(无名火|酸楚|暖意|寒意))/g;
  const hits = s.match(emotion) || [];
  if (hits.length >= 4) {
    issues.push(`情绪直给×${hits.length}（如"${hits.slice(0, 3).join('"、"')}"）——直接命名情绪是讲述，写出身体反应和行为才是展示："他感到愤怒"可改成"他把杯子墩在桌上，茶水溅出来烫了手背也没管"。请把命名的情绪改写为可观察的动作、生理反应或对话变化，每处单独处理，保留情节原样`);
  }
  return issues;
}

// 转折词滥用检测（Over-Butting）：真人转折有节制，AI 平均每段都要"但是/可是/然而/却"一下。
// 每千字超过 5 个转折连词为滥用，只做定向润色信号。
export function scanOverBut(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const but = (s.match(/(但是|可是|然而|却|不过)[，,]?/g) || []).length;
  const perK = but / Math.max(1, s.length / 1000);
  if (perK > 5) {
    issues.push(`转折词滥用×${but}（${perK.toFixed(1)}/千字）——"但是/可是/然而/却"是 AI 制造戏剧感最偷懒的工具，真人写作大量语句直接顺承推进。请删掉一半以上的转折词：能顺承的就直接顺下去，真有反转的保留转折`);
  }
  return issues;
}

// 上帝视角剧透腔检测（Omniscient Foreshadow）：网文 AI 最浓的指纹——叙述者跳出场景替读者剧透：
// "他不知道的是，…"/"此时的X还不知道…"/"他更不会想到…"/"命运的齿轮开始转动"/"一切才刚刚开始"/
// "这个故事要从…说起"。真人网文偶尔在卷首用一次，AI 每章结尾都要拽一句。
// ≥2 处才报（保留卷首 1 次的合法用法），只做定向润色信号。
export function scanOminousForeshadow(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const hits = s.match(/(他|她|它|他们)?(还)?不知道的是|此时的?[^。！？\n]{1,10}(还|并)?不知道|更(不会|不曾)(想到|知道|料到)|万万没有想到|命运(?:的)?(?:齿轮|车轮|罗盘)(?:开始|缓缓|悄悄)?(转动|滚动|转向)?|一切(?:才)?刚刚开始|故事(?:要)?(?:得)?从[^。！？\n]{1,12}说起|(?:这|那)是(?:后话|后来[^。]{0,6}的事)了|多年(?:以)?后[^。！？\n]{0,12}(?:他|她|才|回|仍|再|常|记得|想起|依然)|后来[^。！？\n]{0,8}才(?:知道|明白|懂|反应过来|发现)|(?:那|当)时(?:的)?(?:他|她|他们)?(?:还)?(?:不|未)(?:明白|知道|意识到|发觉)/g) || [];
  if (hits.length >= 2) {
    issues.push(`上帝视角剧透腔×${hits.length}（如"${hits.slice(0, 3).join('"、"')}"）——"他不知道的是""命运齿轮""一切才刚刚开始"是叙述者跳出故事替读者剧透，全知视角的陈词滥调。视角必须钉在当前场景人物身上：他不知道的事就别写，悬念靠场景内的信息差自然形成。请删除这些剧透句，改用场景内具体动作或对话收尾`);
  }
  return issues;
}

// 俗套神态动作检测（Cliche Gesture）：词级黑名单抓不到的变体形态——
// "眸中掠过一丝X""唇角噙着笑""挑了挑眉""空气仿佛凝固""手指摩挲着杯壁""似笑非笑"。
// 单一俗套出现 1 次可容忍，≥4 处说明整章神态描写全是模板拼装。
export function scanClicheGesture(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const count = (re) => (s.match(re) || []).length;
  const detail = [];
  const eye = count(/(眸(子|中|光|底)|眼眸|眼底|目光)([^。！？\n]{0,8})(闪|掠|浮|泛|漾|凝|染)/g);
  if (eye >= 3) detail.push(`眼神闪动×${eye}`);
  const lip = count(/(唇角|嘴角|薄唇|唇边)([^。！？\n]{0,6})(噙|勾|扬|浮|漾|翘)/g);
  if (lip >= 3) detail.push(`唇角微动作×${lip}`);
  const brow = count(/(挑了挑眉|扬了扬眉|皱了皱眉|蹙起眉|拧起眉|眉梢微挑|眉眼弯弯)/g);
  if (brow >= 3) detail.push(`眉部模板×${brow}`);
  const air = count(/空气([^。！？\n]{0,6})(凝固|安静|寂静|凝滞|沉重|稠)/g);
  if (air >= 2) detail.push(`空气凝固×${air}`);
  const stroke = count(/(摩挲|摩挲着|把玩着|捻着|转着)(笔|杯|茶杯|戒指|打火机|手机|钥匙)/g);
  if (stroke >= 2) detail.push(`手中把玩×${stroke}`);
  const halfsmile = count(/似笑非笑|笑意(不达眼底|渐深|更深)|玩味(的|地)(笑|看)|意味不明(的|地)(笑|看)/g);
  if (halfsmile >= 2) detail.push(`玩味笑×${halfsmile}`);
  if (detail.length >= 2 || (detail.length === 1 && (eye >= 5 || lip >= 5))) {
    issues.push(`俗套神态模板（${detail.join('、')}）——神态描写全是网文模板拼装，真人给角色动作会绑定具体场景（他在做什么、面对谁、此刻手边有什么）。请把模板神态替换为与当前场景绑定的具体动作：让角色在做事的过程中流露情绪，而不是停下来摆表情`);
  }
  return issues;
}

// 章尾钩子模板检测（Ending Hook Cliche）：AI 收尾三板斧——
// ① 伪景语收尾："风，更冷了。""夜，深了。"用一个独立成段的短景句假装余韵；
// ② 伪悬念收尾："他知道，真正的考验才刚刚开始""这不是结束，而是开始"；
// ③ 伪剪影收尾："夜色中，他的背影渐渐拉长/消失在……"。
// 只扫章尾 300 字（钩子模板是章级特征，章中段尾偶尔出现可容忍）。
// 阈值：任一模板 ≥2 处，或 3 类合计 ≥2 处 → 触发（章尾是下章的门面，直接重生成级别）。
export function scanEndingHookCliche(text) {
  const s = String(text || '').slice(-300);
  if (s.length < 120) return [];
  const issues = [];
  const detail = [];
  const scene = s.match(/(?:^|[。！？\n"])\s*([^。！？\n"]{0,6}[，,]\s*)?(风|雨|雪|夜|雾|尘|火光|暮色|晨光|月光|阳光|寒意|凉意|寂静|沉默)[^。！？\n"]{0,14}[。！][""]?\s*(?:$|[\n])/g) || [];
  if (scene.length >= 1 && /(?:风|雨|雪|夜|雾|寒意|凉意|寂静|沉默)[^。！？\n]{0,10}(更|愈|越|渐渐|愈发)/.test(s)) detail.push(`伪景语收尾"${(scene[0] || '').trim().slice(0, 18)}"`);
  const fakeSuspense = s.match(/(?:知道|明白|清楚)[^。！？\n]{0,10}(才)?(真正|真正)的?[^。！？\n]{0,8}(才)?刚刚开始|这不是[^。！？\n]{0,10}(结束|终点|结局)[^。！？\n]{0,6}(而是|而是)|真正的?(挑战|考验|较量|战争|游戏|好戏)[^。！？\n]{0,12}(开始|登场|拉开帷幕)/g) || [];
  if (fakeSuspense.length) detail.push(`伪悬念收尾×${fakeSuspense.length}（如"${fakeSuspense[0].slice(0, 20)}"）`);
  const silhouette = s.match(/(背影|身影|轮廓)([^。！？\n]{0,10})(消失|拉长|远去|融进|隐没|没入|模糊)|夜色[^。！？\n]{0,10}(吞没|笼罩|掩去)/g) || [];
  if (silhouette.length >= 1) detail.push(`伪剪影收尾×${silhouette.length}（如"${silhouette[0].slice(0, 20)}"）`);
  if (detail.length) {
    issues.push(`章尾钩子模板（${detail.join('、')}）——章尾用"风更冷了/夜色中背影/真正的考验才刚刚开始"这类模板句假造余韵，是 AI 收尾指纹。真人收尾让剧情本身悬着：一句话没说完的对话、一个刚拿到的反常物件、一个突然响起的声响。请重写章尾最后 2-3 句，用具体的未完成动作或新信息收束，删除全部模板景语`);
  }
  return issues;
}

// 生理反应套话检测（Body Reaction Cliche）：AI 把情绪转译成标准生理件——
// "喉头一紧/心脏漏跳一拍/太阳穴突突直跳/血液仿佛凝固/指尖发凉/后背发凉/头皮发麻"。
// 同一套话全章 ≥3 处说明情绪表达已模板化（单处可容忍，真人也有惯用语）。
export function scanBodyReactionCliche(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const patterns = [
    { re: /喉头一?(紧|哽|热)|喉咙一?(紧|哽)/g, label: '喉头一紧' },
    { re: /心脏(仿佛|好像)?(漏跳|骤停|停了半?拍)|心口(像被[^。]{0,8})?(攥|揪|堵)/g, label: '心脏漏跳/攥紧' },
    { re: /太阳穴[^。！？\n]{0,6}(突突|怦怦|狂跳)|血管[^。！？\n]{0,4}(突突|暴起)/g, label: '太阳穴突跳' },
    { re: /(血液|浑身的血|全身的血)[^。！？\n]{0,8}(凝固|冻住|变冷|涌上|冲上|上涌|倒流)/g, label: '血液凝固/上涌' },
    { re: /指尖?发(凉|冷|麻)|后背发(凉|麻|紧)|后颈发(凉|紧|麻)|脊背发(凉|寒)|脊背窜过(一股|一阵)凉意/g, label: '指尖/后背发凉' },
    { re: /头皮发麻|汗毛(倒竖|直立|炸起)|寒毛(倒竖|直竖|乍起)/g, label: '头皮发麻/汗毛倒竖' },
    { re: /胃里[^。！？\n]{0,6}(翻江倒海|一阵?(翻腾|抽搐|绞痛)|像被[^。]{0,6}拧)/g, label: '胃部翻腾' },
    { re: /四肢(发软|无力)|双腿一软|膝盖一软|腿肚子转筋/g, label: '腿软' }
  ];
  const detail = [];
  for (const p of patterns) {
    const m = s.match(p.re) || [];
    if (m.length >= 3) detail.push(`${p.label}×${m.length}`);
  }
  if (detail.length) {
    issues.push(`生理反应套话（${detail.join('、')}）——"喉头一紧/心脏漏跳一拍/指尖发凉"是 AI 的情绪生理标准件，全章反复出现就是模板指纹。请把套话替换为与当前场景绑定的具体反应：他正在做什么、手上拿着什么、话说到一半发生了什么——让生理反应长在动作里，而非插入式贴标签`);
  }
  return issues;
}

// 双重比喻检测（Double Simile）：AI 修辞通胀的标志性形态——
// "像刀，又像冰""既像…又像…""像X般…又像Y一样"。单明喻是修辞，双重明喻是堆砌。
// ≥2 处即报（真人极少在一段里叠两个喻体）。
export function scanDoubleSimile(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const hits = s.match(/(?:像|如同|仿佛|宛如|好似)[^。！？\n，,]{1,10}[，,]?\s*(?:又|也|更)?(?:像|如|似)[^。！？\n]{1,16}|既(?:像|如|似)[^。！？\n，,]{1,12}又(?:像|如|似)[^。！？\n]{1,16}/g) || [];
  if (hits.length >= 2) {
    issues.push(`双重比喻×${hits.length}（如"${hits.slice(0, 2).join('"、"').slice(0, 40)}"）——一句里叠两个喻体是 AI 修辞通胀：单明喻已经是完整修辞，双重明喻说明在凑文采。请每个双重比喻只保留更贴场景的那一个喻体，或干脆改成直白的具体描写`);
  }
  return issues;
}

// 伪精确强调检测（Fake Precision）：AI 用数字+时间词制造郑重感——
// "整整三天三夜""长达十年之久""足足有五分钟""整整一周""足足等了三个小时"。
// 数字本身没错，"整整/长达/足足/将近"+数字的强调组合高频出现就是 AI 腔。
// ≥3 处报（真人在关键处会用一两次）。
export function scanFakePrecision(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const issues = [];
  const hits = s.match(/(整整|足足|长达|将近|不下于|足足有)[^。！？\n，,]{0,2}(一|两|三|四|五|六|七|八|九|十|百|千|万|\d)+(多)?(个|天|夜|年|月|小时|分钟|秒|里|米|公里|公斤|斤)/g) || [];
  if (hits.length >= 3) {
    issues.push(`伪精确强调×${hits.length}（如"${hits.slice(0, 3).join('"、"')}"）——"整整三天三夜""长达十年之久"是 AI 制造郑重感的数字模板，用多了像在念报告。请保留最关键的一处，其余改写成具体感受或事件（"等了三天"→"等到窗台上的水仙都谢了"）`);
  }
  return issues;
}

// 主角名保护（Name Guard）：用户给角色起的名是硬约束，生成器无权改动。
// 两层检测——
// ① 硬伤：主角（role_type 含"主角"）的名字在正文中零出现 → 触发重生成。
//    中文小说第一章必然点名主角，全文只出现"他/少年"而设定名一次都没有，
//    大概率是模型擅自换了名字（陈若辰 → 陈辰安正是此类事故）。
// ② 变体：正文中出现与某角色名"同姓且共享 ≥2 字"的相似名字（陈辰安 vs 陈若辰
//    共享"陈""辰"）→ 疑似改名，进定向润色。配角也算——配角改名同样是事故。
// characters 为 DB 角色行数组（至少含 name/role_type 字段）。
export function scanNameGuard(characters, text) {
  const s = String(text || '');
  const hard = [];
  const soft = [];
  const list = Array.isArray(characters) ? characters.filter((c) => c && c.name) : [];
  if (!s || s.length < 300 || !list.length) return { hard, soft };

  const protags = list.filter((c) => String(c.role_type || '').includes('主角'));
  const targets = protags.length ? protags : list.slice(0, 1);

  // ① 主角名零出现
  for (const p of targets) {
    const name = String(p.name).trim();
    if (name.length >= 2 && !s.includes(name)) {
      hard.push(`主角名"${name}"在正文中零出现——角色名是用户设定的硬约束，必须逐字使用（姓+名完整出现），严禁改名、换字、缩写、谐音（如把"陈若辰"写成"陈辰安"）或用"少年/男人"全程替代。全章至少让主角名以完整姓名形式出现 2 次（对话称呼或旁白点名均可）`);
    }
  }

  // ② 共字变体：姓开头 + 与原名共享 ≥2 字
  const seen = new Set();
  for (const c of list) {
    const name = String(c.name).trim();
    if (name.length < 2 || s.includes(name)) continue;
    const surname = name[0];
    const chars = new Set(name);
    const re = new RegExp(`${surname}[\\u4e00-\\u9fff]{1,3}`, 'g');
    for (const m of s.match(re) || []) {
      if (m === name) continue;
      let shared = 0;
      for (const ch of new Set(m)) if (chars.has(ch)) shared++;
      if (shared >= 2 && !seen.has(m)) {
        // 候选裁剪：贪婪匹配可能吞掉人名后的汉字（"陈辰安是"），优先取与原名等长的前缀
        let cand = m;
        if (m.length > name.length) {
          const sameLen = m.slice(0, name.length);
          let sh2 = 0;
          for (const ch of new Set(sameLen)) if (chars.has(ch)) sh2++;
          if (sh2 >= 2 && sameLen !== name) cand = sameLen;
        }
        if (seen.has(cand)) continue;
        seen.add(cand);
        const who = protags.some((p) => p.name === name) ? '主角' : '角色';
        soft.push(`正文中出现的"${cand}"与${who}设定名"${name}"高度相似（同姓共字），疑似生成时擅自改名——全章统一为设定名"${name}"，逐处核对替换`);
      }
    }
  }
  return { hard, soft };
}

// 跨章人格漂移检测（Persona Drift）：超长连载最致命的一致性事故——主角性格大变。
// 以角色档案/初始设定中确立的性格特质为锚，检测正文中把"相反特质"定性给该角色的断言
// （档案写"内向"，正文却写"陈默天生外向"）。带转折/扮演/成长缓冲词的放过（角色弧线合法）。
// characters 为 DB 角色行（name/role_type/personality），profiles 为角色档案行（char_name/profile）。
// 返回 { hard, soft }：hard（定性表述或 ≥3 处相反）触发重生成，single clean hit 进定向润色。
const TRAIT_OPPOSITES = [
  { trait: '内向', re: /(外向|自来熟|见谁都熟|八面玲珑)/ },
  { trait: '胆小', re: /(胆大包天|天不怕地不怕|无所畏惧|浑身是胆)/ },
  { trait: '谨慎', re: /(鲁莽|莽撞|冲动行事|不计后果)/ },
  { trait: '冲动', re: /(三思而后行|滴水不漏|沉稳老练)/ },
  { trait: '沉默寡言', re: /(话痨|滔滔不绝|喋喋不休)/ },
  { trait: '健谈', re: /(惜字如金|金口难开|一言不发)/ },
  { trait: '冷漠', re: /(古道热肠|热心肠|待人热络)/ },
  { trait: '热情', re: /(冷若冰霜|拒人千里|不近人情)/ },
  { trait: '温柔', re: /(暴躁易怒|一点就着|动辄发怒)/ },
  { trait: '暴躁', re: /(好脾气|从不发火|和颜悦色|温声细语)/ },
  { trait: '自卑', re: /(自负|目中无人|自视甚高)/ },
  { trait: '自负', re: /(自惭形秽|抬不起头)/ },
  { trait: '善良', re: /(心狠手辣|狠辣无情|草菅人命)/ },
  { trait: '心狠手辣', re: /(菩萨心肠|心慈手软)/ },
  { trait: '节俭', re: /(一掷千金|挥金如土|大手大脚)/ },
  { trait: '木讷', re: /(油嘴滑舌|巧舌如簧|能说会道)/ },
  { trait: '花言巧语', re: /(笨嘴拙舌|讷于言|嘴笨)/ }
];
// 转变/扮演/成长缓冲：出现即视为合法的角色弧线或伪装，放过
const TRAIT_GUARD_RE = /(装作|假装|佯装|伪装|扮演|演戏|故意|强迫自己|努力|学着|试图|开始变得|变得|渐渐|越来越|不再|一改|褪去|收敛|性格大变|像换了个人|从前|曾经|以前|当年|原本|过去(的|他|她)|如今|现在(的|他|她)|跟(以前|过去|从前)|和(以前|过去|从前)|与(以前|过去|从前)|不同)/;

export function scanPersonaDrift(characters, profiles, text) {
  const s = String(text || '');
  const hard = [];
  const soft = [];
  if (s.length < 800) return { hard, soft };
  const list = (Array.isArray(characters) ? characters : []).filter((c) => c && c.name);
  if (!list.length) return { hard, soft };
  const profileMap = new Map((Array.isArray(profiles) ? profiles : []).map((p) => [String(p.char_name), String(p.profile || '')]));
  // 只查主角与建档角色（最多 6 人），避免长尾配角误伤
  const targets = list.filter((c) => String(c.role_type || '').includes('主角'));
  for (const name of profileMap.keys()) {
    if (targets.length >= 6) break;
    if (!targets.some((t) => t.name === name)) {
      const row = list.find((c) => c.name === name);
      if (row) targets.push(row);
    }
  }
  for (const c of targets.slice(0, 6)) {
    const name = String(c.name).trim();
    if (name.length < 2 || !s.includes(name)) continue;
    const anchor = `${profileMap.get(name) || ''} ${c.personality || ''}`;
    // 相反特质断言计数：正文把相反特质"定性"给该角色的次数
    let clean = 0, emph = 0;
    for (const { trait, re } of TRAIT_OPPOSITES) {
      // 档案/设定未确立该特质 → 不构成漂移
      if (!anchor.includes(trait)) continue;
      for (const m of s.matchAll(new RegExp(re.source, 'g'))) {
        const ctx = s.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40);
        if (!ctx.includes(name)) continue;
        if (TRAIT_GUARD_RE.test(ctx)) continue;
        clean++;
        if (/(天生|生性|向来|一贯|一向|从来|素来|性格|本性)/.test(ctx)) emph++;
        if (clean + emph >= 4) break;
      }
      if (clean + emph >= 4) break;
    }
    const who = String(c.role_type || '').includes('主角') ? '主角' : '角色';
    if (emph >= 1 || clean >= 3) {
      hard.push(`${who}"${name}"疑似性格突变：档案确立的核心特质与正文断言直接相反（命中 ${clean + emph} 处相反描写${emph ? '，含"天生/向来/性格"式定性表述' : ''}）——核心性格是全书铁律，不得无故反转。若剧情确需性格转变，必须有明确事件推动并写出过程；否则按档案性格改写相关段落`);
    } else if (clean >= 1) {
      soft.push(`正文中"${name}"出现了 ${clean} 处与其档案性格相反的言行倾向——请核对是否人设漂移：非剧情安排的请按档案性格改写；确属成长弧线的请补转变契机`);
    }
  }
  return { hard, soft };
}

// 开局模板检测（Opening Cliche）：LLM 生成第一章的默认开局模板——
// "X是被一股焦味熏醒的。他趴在硬邦邦的桌面上，脸贴着一堆泛黄的纸页，左胳膊麻得
// 没了知觉。屋里黑沉沉的，只有窗纸透着点青白的光，案头一盏烛台早烧尽了……那股子
// 焦味就是从那儿来的。"
// 六类特征：感官唤醒 / 姿态特写 / 身体麻木 / 暗屋单光源 / 光源特写 / 回环解释。
// 判定：唤醒句式 + 任意 1 类，或模板特征 ≥3 类（无需唤醒）→ 触发重生成。
// 只扫开头 450 字——模板开局是全书第一印象，润色修补不如整章重写。
export function scanOpeningCliche(text) {
  const s = String(text || '').slice(0, 450);
  if (s.length < 150) return [];
  const issues = [];
  const feats = [];
  if (/是被[^。！？\n]{1,14}(醒|熏醒|惊醒|吵醒)的?|(熏醒|呛醒|冻醒|吵醒|惊醒|震醒|晃醒|硌醒|凉醒|疼醒|叫醒|吓醒|激醒|闹醒|热醒|憋醒|砸醒|摇醒|拍醒)/.test(s)) feats.push('感官唤醒');
  if (/(趴|伏|蜷|瘫)在[^。！？\n]{0,10}(硬邦邦|冰凉|发硬|硌)|脸贴着|(摸到|碰到|枕着|硌着?)[^。！？\n]{0,6}(硬邦邦|冰凉|发硬)/.test(s)) feats.push('姿态特写');
  if (/(胳膊|手臂|腿|脚|半边脸|手指)(麻|僵)(得|的)(没了|失去|没有)知觉|麻得没了知觉/.test(s)) feats.push('身体麻木');
  if (/(屋里|房间|屋内|室内)(黑沉沉|昏暗|漆黑|黑黢黢)|只有[^。！？\n]{0,12}(透着|漏进|映着|照进)/.test(s)) feats.push('暗屋单光源');
  if (/烛(台|芯|火|光)(早|已|都)?(烧尽|燃尽|蜷成|将尽|结了灯花)|油灯(熬干|烧尽|结了灯花)|(快|已|早|将)(燃尽|烧尽|熬干)的(油灯|蜡烛|烛台|灯)/.test(s)) feats.push('光源特写');
  if (/那股(子)?[^。！？\n]{0,6}(味|臭|香|声)[^。！？\n]{0,4}就是从(那儿|那里|这里|那头)来/.test(s)) feats.push('回环解释');

  const nonAwaken = feats.filter((f) => f !== '感官唤醒');

  // 开头句独立判定：模型会换唤醒源规避组合检测（焦味→公鸡打鸣/鸟叫/锣声），
  // 但"是被…醒的"句式和唤醒动词出现在章节开头本身就是模板，单此一条即触发。
  // v1.4.118：head 窗口 90→150（首句带场景铺垫时会被截掉）；"是被…醒"不再要求句尾"的"
  // （"他是被焦味熏醒"漏网）；动词表补吓醒/激醒/摇醒/拍醒等变体（换唤醒动词规避）。
  const head = s.slice(0, 150);
  const openAwaken = /是被[^。！？\n]{1,14}醒/.test(head) || /(吵醒|熏醒|惊醒|冻醒|呛醒|凉醒|硌醒|震醒|晃醒|疼醒|叫醒|吓醒|激醒|闹醒|热醒|憋醒|砸醒|摇醒|拍醒)/.test(head);
  if (openAwaken) {
    issues.push('开局即唤醒模板：章节第一句就是"X是被…吵醒/熏醒/冻醒的"或"被X吵醒了"——把唤醒源换成公鸡打鸣、鸟叫、锣声、雷声都一样是模板，AI 味极重。删除唤醒句，直接从醒后的第一个动作写起（人已经在做具体的事：系鞋带/擦刀/掀笼屉），或改用事件中途/对话/反常瞬间切入。若概要指定了"醒来"场景，从睁眼后的第一个行动写起，严禁出现任何"被…唤醒"句式');
  } else if ((feats.includes('感官唤醒') && nonAwaken.length >= 1) || nonAwaken.length >= 3) {
    issues.push(`开局撞上 AI 默认模板（${feats.join('、')}）——"被X熏醒/惊醒+趴在硬物上+胳膊麻+黑屋单光源+烛芯特写+那股味就是从那儿来的"是模型生成第一章的高频模板，几乎每本书都这么开。必须换开局：从主角正在做的具体事件中途切入（正在还价/正在翻墙/正在改卷子），或从一句有火药味的对话切入，或从一个反常瞬间切入（全考场只剩他的笔在响）。若概要指定了"醒来"场景，跳过醒来瞬间，直接写醒之后的第一个行动`);
  }
  return issues;
}

// 概要设定缺失检测（Premise Drift）：本章概要是合同——概要点名的关键设定元素
// 必须在正文实际出现并生效。最高频事故：概要写"绑定系统"，正文却全程无系统、
// 无面板、无提示音，主角口袋里凭空多了张纸条，模型把系统偷换成了一件普通物件。
// 只查"概要要求了但正文没有"，反向（正文多写）归 AI 套路豁免逻辑管。
// planText 为本章概要；返回 problems 级消息数组。
export function scanPremiseDrift(planText, text) {
  const plan = String(planText || '');
  const s = String(text || '');
  const issues = [];
  if (plan.length < 8 || s.length < 500) return issues;

  // 系统出现的判定放宽到载体形态：【叮！】面板、提示音、任务发布都算系统在场
  const elements = [
    { label: '系统', kw: /系统/, present: /系统|金手指|面板|【[^】]{1,14}】|提示音|机械音|脑内响起/ },
    { label: '签到', kw: /签到/, present: /签到/ },
    { label: '重生', kw: /重生/, present: /重生|上辈子|前世|上一世|重来一次|带着记忆|两世/ },
    // 穿越要素从属于系统要素：概要同时要求系统且系统已兑现（面板/绑定）时，
    // 金手指落地即证明穿越前提成立，不再单独要求正文复述穿越（正文无需每章点题）
    { label: '穿越', kw: /穿越|穿书|魂穿/, present: /穿越|穿书|魂穿|身穿|借尸还魂|夺舍|前世|上辈子|原主|现代|二十一世纪|另一个世界|两世/, subordinateTo: '系统' }
  ];
  const labelPassed = new Map();
  for (const el of elements) {
    const planHit = el.kw.test(plan);
    const present = el.present.test(s);
    labelPassed.set(el.label, present);
    if (!planHit || present) continue;
    if (el.subordinateTo && labelPassed.get(el.subordinateTo)) continue;
    let hint = '';
    if (el.label === '系统') {
      if (/纸条|字条|纸片|纸卷/.test(s)) {
        hint = '正文中出现了纸条类物件——若它是系统的载体，必须让主角明确认出这是系统（看到绑定提示/听到机械音/面板展开）并完成绑定，严禁只写捡到一张来路不明的纸条而不点明系统；若概要未规划纸条，直接删除该物件，按概要写出系统绑定';
      } else {
        hint = '概要要求本章出现系统，正文的系统必须实际出现并生效（绑定/发布任务/面板展开任一即可）';
      }
    }
    issues.push(`本章概要明确写了"${el.label}"相关情节，正文却从头到尾没有出现${el.label}——${hint || '概要点名的关键设定不能缺席，必须在正文实际写出'}`);
  }
  return issues;
}

// 生硬过渡检测（Stiff Transition）：AI 常用"标签式过渡"搬运剧情——段落开头
// 直接贴时间/转折标签（"第二天一早""与此同时""然而""与此同时，另一边""不知过了多久"），
// 场景与情绪靠标签切换而非靠动作与因果自然流动。真人写作的过渡藏在人物的行动里。
// 只扫段首位置（\n 后的前 12 字），正文中间出现"然而"属正常行文不误报。
export function scanStiffTransition(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const fixes = [];
  const counts = new Map();
  // 段首标签模式：时间跳跃标签 / 视角切换标签 / 万能转折标签
  const LABELS = [
    { re: /^(第[二三四五六七八九十几][天日个月]+[一早,，]?|翌日|次日|转眼[间之]?|不知过了多久|几个小时?后|半[晌天]后)/, label: '时间标签' },
    { re: /^(与此同时|与此同时，|另一边[，,]?|与此同时的|镜头切换到)/, label: '视角切换标签' },
    { re: /^(然而[，,]|然而就在这时|可就在这时|就在这时[，,]|谁知[道]?[，,]|不想[，,])/, label: '万能转折标签' }
  ];
  const paras = s.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  for (const p of paras) {
    const head = p.slice(0, 14);
    for (const L of LABELS) {
      const m = head.match(L.re);
      if (m) {
        counts.set(L.label, (counts.get(L.label) || 0) + 1);
        break;
      }
    }
  }
  let total = 0;
  for (const [label, n] of counts) {
    if (n >= 2) {
      fixes.push(`过渡生硬：「${label}」开头段落出现 ${n} 次（${label}开头如"与此同时""第二天一早""然而，"）——过渡靠贴标签切换，剧情像幻灯片逐格跳跃。把过渡藏进人物动作里：用人物正在做的事带出时间流逝（"他数到第三遍更声，天还没亮"），用视线/脚步带出场景切换，用上一段的悬念自然引出转折`);
    }
    total += n;
  }
  if (total >= 4 && !fixes.length) {
    fixes.push(`过渡生硬：全章有 ${total} 个段落以时间/视角/转折标签开头——过渡全部依赖标签搬运，缺乏动作与因果的自然衔接。减少标签式开头，让人物行动与场景细节承担过渡`);
  }
  return fixes;
}

// 定语堆叠检测（Adjective Pileup）：AI 爱给名词串三层"的"字定语——
// "陈旧的、泛黄的、写满批注的纸张""冰冷的、坚硬的、带着铁锈味的地面"。
// 真人写作一次最多堆两层，三层以上是模型在凑描写密度。
export function scanAdjectivePileup(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const fixes = [];
  const hits = s.match(/[^，。！？、\n]{1,8}的、[^，。！？、\n]{1,8}的、[^，。！？、\n]{1,8}的[^，。！？\n]{0,6}/g) || [];
  if (hits.length >= 2) {
    fixes.push(`定语堆叠×${hits.length}（如"${hits[0]}"）——连排三个"X的"定语是 AI 凑描写密度的典型手法，真人极少这样写。每个名词最多保留一层最有信息量的定语，其余靠动作与环境带出（"地面泛着铁锈味"而不是"冰冷的、坚硬的、带着铁锈味的地面"）`);
  }
  // v1.4.108 增强："X而Y而Z"以外的双形容连环（"冰冷而坚硬，锋利而阴冷"）——
  // 同段内两处以上成对形容也是修饰脸面
  const pairHits = s.match(/[\u4e00-\u9fff]{2}而[\u4e00-\u9fff]{2}的?[\u4e00-\u9fff]{0,4}[，。][^。]{0,12}[\u4e00-\u9fff]{2}而[\u4e00-\u9fff]{2}/g) || [];
  if (pairHits.length >= 2) {
    fixes.push(`成对形容连环×${pairHits.length}（如"${pairHits[0].slice(0, 20)}"）——"冰冷而坚硬"式对偶形容连用是修饰脸面，拆成单一形容或直接写事实`);
  }
  return fixes;
}

// 句长节奏单一检测（Rhythm Monotony）：AI 生成的句子长度高度均匀（全在 10-30 字），
// 通篇没有短句 punch，读起来像念稿——这是"文笔生硬"的深层原因之一。
// 真人写作长短交错：长句铺陈后跟一个三五字的短句收力（"他没接话。""雨停了。"）。
export function scanRhythmMonotony(text) {
  const s = String(text || '');
  if (s.length < 1500) return [];
  const sentences = s.split(/[。！？…]/).map((x) => x.trim()).filter((x) => x.length >= 2);
  if (sentences.length < 30) return [];
  // 中长句窗口 8-45 字：AI 的均匀句普遍落在此区间（实测多为 30-40 字）
  const mid = sentences.filter((x) => x.length >= 8 && x.length <= 45).length;
  const short = sentences.filter((x) => x.length <= 7).length;
  const midRatio = mid / sentences.length;
  const shortRatio = short / sentences.length;
  if (midRatio >= 0.8 && shortRatio < 0.05) {
    return [`句长节奏单一：${Math.round(midRatio * 100)}% 的句子都在 10-30 字区间，全章短句（≤7 字）不足 ${Math.round(shortRatio * 100)}%——句子长度均匀是 AI 念稿感的主因，真人写作长短交错、该收力时用短句。请在情绪转折/动作收束/段落收尾处加入短句（"他没接话。""刀落了。""雨，停了。"），让节奏有呼吸`];
  }
  return [];
}

// 空泛抽象描写检测（Vague Abstraction）：单看每处都轻度可容忍、堆起来就是 AI 味
// 主源的句式家族——"某种说不清的情绪""一股难以言喻的感觉""空气里有种X的味道"
// "仿佛在诉说着什么"。真人的描写落在具体物上，AI 的描写飘在概念里。
export function scanVagueAbstraction(text) {
  const s = String(text || '');
  if (s.length < 600) return [];
  const count = (re) => (s.match(re) || []).length;
  const detail = [];
  const vagueFeel = count(/(某种|一种)(说不清|说不清道不明|难以言喻|难以形容|无法言说|莫可名状|奇怪|莫名|复杂)的(感觉|情绪|滋味|味道|气息|意味|东西|东西在|情绪在)/g);
  if (vagueFeel >= 2) detail.push(`空泛感受×${vagueFeel}`);
  const unspeakable = count(/(无法|难以|不能)(用)?(语言|言语|文字|话语)?(形容|描述|表达|言说)/g);
  if (unspeakable >= 2) detail.push(`难以言喻×${unspeakable}`);
  const whisper = count(/(仿佛|像是在)?(诉说|讲述|倾诉|宣告)着(什么|以往|过去|曾经的?[^。！？\n]{0,8})/g);
  if (whisper >= 2) detail.push(`物在诉说×${whisper}`);
  const mixture = count(/(混合|交织|夹杂|搅在一起?)(着)?(的)?(味道|气息|声音|气味)/g);
  if (mixture >= 3) detail.push(`气息交织×${mixture}`);
  if (!detail.length) return [];
  return [`空泛抽象描写（${detail.join('、')}）——描写飘在概念里没有落在具体物上（"某种说不清的情绪""仿佛诉说着什么"是 AI 高频空转句）。改法：把感受换算成身体反应和具体物件（不说"一股说不清的情绪"，写"他喉结动了一下，把到嘴边的话咽了回去"），每个"某种/难以言喻"最多留一处，其余删掉直接写动作`];
}

// 影视分镜腔：AI 用镜头语言写小说（"这一幕""目光落在""声音响起""画面定格"）
export function scanCinematicNarration(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const shot = count(/这一幕|这一画面|这个画面|镜头(拉近|推进|切到|摇过)|特写|慢镜头|画面定格|定格在/g);
  const gazeLand = count(/(目光|视线|眼神)(缓缓)?(落在|停在|扫过|掠过)/g);
  const soundCue = count(/(一个|一阵)?(陌生的)?声音(忽然|突然)?响起|(忽然|突然)(传来|响起).{0,8}声音/g);
  const total = shot + gazeLand + soundCue;
  if (total >= 3) {
    hits.push({
      word: `影视分镜腔(${shot}处镜头词/${gazeLand}处"目光落在"/${soundCue}处"声音响起"。小说用角色动作带画面，删镜头术语，改"他看见/他听见")`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 解释旁白：AI 写完画面立刻替读者下结论（"这意味着""这代表着""不难看出"）
export function scanExplainAside(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const m = s.match(/这(意味着|代表着|预示着|说明(了|他|她)|表明|标志着)|不难看出|由此可见|换句话说|也就是说[^。]{0,12}(他|她|他们)/g) || [];
  if (m.length >= 2) {
    hits.push({
      word: `解释旁白×${m.length}（如"${m.slice(0, 2).join('"、"')}"。画面写完立刻下结论是说明书腔，删掉解释句，让读者自己品）`,
      count: m.length,
      template: true
    });
  }
  return hits;
}

// 简历式介绍：出场即报年龄职业外貌清单（"他是一个约莫二十五岁的青年，身材修长，五官立体"）
export function scanResumeIntro(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const resume = s.match(/(他|她|那人|来人)是一个?(约莫|大约|年约)?[一二三四五六七八九十\d]{1,3}岁的[\u4e00-\u9fff]{1,8}，[\u4e00-\u9fff]{2,20}，[\u4e00-\u9fff]{2,16}/g) || [];
  const lookStack = s.match(/(身材|五官|面容|长相)(修长|匀称|立体|精致|清秀|冷峻)[，,][\u4e00-\u9fff]{0,8}(身材|五官|面容|长相|眉眼)/g) || [];
  const total = resume.length + lookStack.length;
  if (total >= 2) {
    hits.push({
      word: `简历式介绍×${total}（出场即报年龄职业外貌清单。改成别人看见他时的一个反应，或他自己正在做的一件事）`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 论文腔连接词：正文是小说，出现"首先/其次/值得一提/综上所述"式论文骨架即机器手笔。
// 对话里角色演讲偶尔自然，阈值放 2 处；"与此同时"已由 AI_BLACKLIST 单独计，此处不重复
export function scanEssayConnectives(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const list = count(/首先[^。！？\n]{0,2}[，,]/g) + count(/其次[^。！？\n]{0,2}[，,]/g)
    + count(/再者[^。！？\n]{0,2}[，,]/g) + count(/值得一提的是/g) + count(/值得注意的是/g)
    + count(/综上所述/g) + count(/总而言之/g) + count(/由此可见/g) + count(/不得不说/g)
    + count(/众所周知/g) + count(/换句话说/g) + count(/总得来说|总的来说/g);
  if (list >= 2) {
    hits.push({ word: `论文腔连接词×${list}（"首先/其次/值得一提的是/综上所述"——正文是小说不是报告，罗列骨架是机器手笔，删掉连接词直接写事）`, count: list, template: true });
  }
  return hits;
}

// 虚假范围：AI 爱用"从X到Y"硬凑宏大叙事，但 X 与 Y 之间常无实质关联（"从街头到庙堂的浮世绘"）。
// 只抓两种高危形态：①收束到抽象名词（故事/史诗/群像/浮世绘）②两端是抽象域词的排比罗列。
// "从三点到五点""从北京到上海"这类真实时间/位移不算；同一处出现不重复计数（按跨度去重）
export function scanFalseRange(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const hits = [];
  const abstractClose = /从[^。！？\n，,]{1,10}到[^。！？\n，,]{1,12}的?(?:故事|人生|旅程|史诗|群像|浮世绘|叙事|变迁|图景|长卷)/g;
  const domainPair = /从[^。！？\n，,]{0,6}(?:街头|市井|草莽|乡野|边陲|灶台|账本|生存)[^。！？\n，,]{0,4}到[^。！？\n，,]{0,8}(?:庙堂|朝堂|宫廷|巅峰|权力|天下|命运|时代)/g;
  // 收集两种形态的匹配跨度，合并重叠后再计数
  const spans = [];
  for (const re of [abstractClose, domainPair]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s)) !== null) spans.push([m.index, m.index + m[0].length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const sp of spans) {
    if (merged.length && sp[0] < merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], sp[1]);
    } else {
      merged.push(sp);
    }
  }
  const total = merged.length;
  if (total >= 2) {
    hits.push({ word: `虚假范围×${total}（"从X到Y"硬凑宏大叙事——两端常无实质关联，只是吊诡的跨度感。写具体的一处、一个人、一件事）`, count: total, template: true });
  }
  return hits;
}

// 否定式煽情：把具体物件包装成价值宣言（"这不仅仅是一双跑鞋，而是对自律生活的承诺"）。
// 小说正文里出现即错——物件就是物件，意义靠故事挣出来，不靠句式盖章
export function scanNegationElevation(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const neg = count(/这?不仅仅?是[^。！？\n]{1,16}[，,][^。！？\n]{0,4}(而是|更是|而是对|更是对)/g)
    + count(/这?不止是[^。！？\n]{1,16}[，,][^。！？\n]{0,4}(而是|更是)/g)
    + count(/这不再是[^。！？\n]{1,14}[，,][^。！？\n]{0,4}(而是|更是)/g);
  const inflate = count(/前所未有|意义深远|注定被铭记|载入史册|划时代|里程碑式的/g);
  if (neg >= 1) {
    hits.push({ word: `否定式煽情×${neg}（"这不仅是X，更是Y"——把物件包装成价值宣言是 AI 标志句式。X 就是 X，分量靠情节挣，不靠句式拔高）`, count: neg, template: true });
  }
  if (inflate >= 2) {
    hits.push({ word: `意义膨胀×${inflate}（"前所未有/意义深远/载入史册"——普通事件贴宏大标签，AI 的意义膨胀。删掉标签写事件本身）`, count: inflate, template: true });
  }
  return hits;
}

// 嗅觉意象过载：研究显示 AI 文本嗅觉意象占比 82% 远超人类 57%，AI 试图"加感官"时最先堆的就是气味。
// 气味应藏进动作带出（"灶上煳味混着油烟"），单独成句的嗅觉特写一章最多两处
export function scanOlfactoryOverload(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const smellRe = /气味|味道|腥味|血腥|焦糊|霉味|土腥|酸腐|冲鼻|呛人|恶臭|异香|香气|臭味/g;
  const total = (s.match(smellRe) || []).length;
  const perKilo = total / (s.length / 1000);
  if (total >= 8 || perKilo >= 2.5) {
    hits.push({ word: `嗅觉意象过载(${total} 处，约 ${perKilo.toFixed(1)} 处/千字——AI 想加感官时最先堆气味。气味藏进动作带出，单独特写一章最多两处，多写的换成声音/触感/温度)`, count: total, template: true });
  }
  return hits;
}

// 递进/并列句式：AI 用"不仅…而且""既…又""一方面…一方面""越是…越是"叠修辞层次
export function scanProgressiveCouple(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const budan = count(/不仅[^。！？\n]{1,24}(而且|并且|更是|更加)/g);
  const jiyou = count(/既[^。！？\n]{1,12}[，,]?\s*又[^。！？\n]{1,12}/g);
  const yifang = count(/一方面[^。！？\n]{1,16}[，,]?\s*(另)?一方面/g);
  const yueyue = count(/越是[^。！？\n]{1,10}越是/g);
  const total = budan + jiyou + yifang + yueyue;
  if (total >= 3) {
    const detail = [
      budan ? `不仅而且×${budan}` : '',
      jiyou ? `既又×${jiyou}` : '',
      yifang ? `一方面×${yifang}` : '',
      yueyue ? `越是越是×${yueyue}` : ''
    ].filter(Boolean).join('/');
    hits.push({
      word: `递进并列句式×${total}（${detail}。直接陈述事实，不要叠修辞层次）`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 刻意对仗：AI 凑工整——"左手…右手""前脚…后脚""上有…下有"
export function scanForcedAntithesis(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const lr = count(/左(手|边|侧|脚|眼|脸|肩|臂|一个)[^。！？\n]{0,12}右(手|边|侧|脚|眼|脸|肩|臂|一个)/g);
  const fb = count(/前(脚|一步|一刻|一秒|半晌|头)[^。！？\n]{0,12}后(脚|一步|一刻|一秒|半晌|头)/g);
  const ud = count(/上(有|是|面|头|方)[^。！？\n]{0,8}下(有|是|面|头|方)/g);
  const total = lr + fb + ud;
  if (total >= 2) {
    hits.push({
      word: `刻意对仗×${total}（左手右手×${lr}/前脚后脚×${fb}/上下×${ud}。拆开写成自然语序，不要凑对仗）`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 伪深度感悟 + 心理旁白 + 话音刚落转场：叙述者跳出来解释或敲鼓点
export function scanInsightAside(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const insight = count(/(这一刻|那一刻|此刻)[^。！？\n]{0,8}(他|她)?(终于|忽然|突然)?(明白|意识|懂了)|他(忽然|突然|这才|终于)(明白了?|意识到|懂了|醒悟)/g);
  const mouthHeart = count(/(嘴上|口上)[^。！？\n]{2,18}心里却|(表面上|表面)[^。！？\n]{2,16}(实际上|实则|其实)/g);
  const voiceCut = count(/话音(刚落|未落)/g);
  const detail = [];
  if (insight >= 2) detail.push(`顿悟×${insight}`);
  if (mouthHeart >= 2) detail.push(`心理旁白×${mouthHeart}`);
  if (voiceCut >= 2) detail.push(`话音刚落×${voiceCut}`);
  if (detail.length) {
    hits.push({
      word: `顿悟旁白腔（${detail.join('/')}。"这一刻他明白了""嘴上…心里却""话音刚落"删掉，换成动作或直接写下一段）`,
      count: insight + mouthHeart + voiceCut,
      template: true
    });
  }
  return hits;
}

// 应付式套话：动作前垫"没多想/犹豫了一下/试探性地/下意识地/本能地"，AI 用它假装有内心戏
export function scanHedgeFiller(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const items = [
    { n: count(/没多想|没想太多|也没细想/g), label: '没多想' },
    { n: count(/犹豫了一下|犹豫片刻/g), label: '犹豫了一下' },
    { n: count(/试探性地/g), label: '试探性地' },
    { n: count(/下意识地/g), label: '下意识地' },
    { n: count(/本能地/g), label: '本能地' }
  ];
  const total = items.reduce((a, x) => a + x.n, 0);
  const repeat = items.filter((x) => x.n >= 3);
  if (total >= 5 || repeat.length) {
    const detail = items.filter((x) => x.n).map((x) => `${x.label}×${x.n}`).join('/');
    hits.push({
      word: `应付套话过密×${total}（${detail}。偶用正常，同一章密集复用才是机械感，删掉重复处直接写动作）`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 精确数字癖：时钟写到分钟、电量报百分比、尺寸用仪器口径
export function scanClockPrecision(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const clock = s.match(/[零〇一二三四五六七八九十两\d]{1,3}点[零〇一二三四五六七八九十\d]{1,3}分/g) || [];
  const battery = s.match(/(电量|电池)[^。！？\n]{0,8}(\d+\s*%|百分之[零〇一二三四五六七八九十百\d]+)/g) || [];
  const measure = s.match(/(肩高|身高|离[^。]{0,6}只剩|距离)[^。！？\n]{0,8}(一米|两米|三寸|五寸|\d+\s*(厘米|米))/g) || [];
  const total = clock.length + battery.length + measure.length;
  if (total >= 2) {
    const sample = [...clock, ...battery, ...measure].slice(0, 3).join('、');
    hits.push({
      word: `精确数字癖×${total}（如"${sample}"。时间写到整点，尺寸用齐腰/一拳，不要报分钟和百分比）`,
      count: total,
      template: true
    });
  }
  return hits;
}

// 预判确认 + 模糊时间："果然/不出所料"敲鼓点，"不知过了多久"偷懒跳时
export function scanPredictConfirm(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const hits = [];
  const count = (re) => (s.match(re) || []).length;
  const predict = count(/果不其然|不出所料|果然如此|果然/g);
  const fuzzy = count(/不知过了多久|不知过了多长时间|也不知过了多久/g);
  const detail = [];
  if (predict >= 3) detail.push(`果然腔×${predict}`);
  if (fuzzy >= 3) detail.push(`不知过了多久×${fuzzy}`);
  if (detail.length) {
    hits.push({
      word: `预判确认过密（${detail.join('/')}。偶用正常，同章反复敲"果然/不知过了多久"才是鼓点腔，留一处其余改成具体动作）`,
      count: predict + fuzzy,
      template: true
    });
  }
  return hits;
}

// 段内反复用词：同一段反复甩同一个实词。偶用正常，一段里同一词 ≥3 次且多段如此才是机械感。
export function scanParagraphWordRepeat(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const paras = s.split(/\n+/).map((p) => p.trim()).filter((p) => p.length >= 40);
  const samples = [];
  for (const p of paras) {
    const local = new Map();
    const compact = p.replace(/\s+/g, '');
    for (let i = 0; i + 2 <= compact.length; i++) {
      const g = compact.slice(i, i + 2);
      if (NEARBY_STOPWORDS.has(g)) continue;
      if (!/^[\u4e00-\u9fff]{2}$/.test(g)) continue;
      local.set(g, (local.get(g) || 0) + 1);
    }
    let best = '';
    let bestN = 0;
    for (const [g, c] of local) {
      if (c > bestN) { bestN = c; best = g; }
    }
    if (bestN >= 3) samples.push(`「${best}」×${bestN}`);
  }
  const heavy = samples.filter((x) => /×([4-9]|\d{2,})$/.test(x));
  if (samples.length < 2 && !heavy.length) return [];
  return [{
    word: `段内反复用词（${samples.slice(0, 3).join('、')}。同一段反复甩同一个词是机械感，换成动作或近义，或删掉重复处）`,
    count: samples.length,
    template: true
  }];
}

// 成语连用堆砌：四字块用顿号/而且串成垛。单用一个成语正常，连排才是词藻堆砌。
export function scanIdiomStack(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const chain = s.match(/[\u4e00-\u9fff]{4}、[\u4e00-\u9fff]{4}(?:、[\u4e00-\u9fff]{4})+/g) || [];
  const pair = s.match(/[\u4e00-\u9fff]{4}、[\u4e00-\u9fff]{4}/g) || [];
  const conj = s.match(/[\u4e00-\u9fff]{4}(而又|并且)[\u4e00-\u9fff]{4}/g) || [];
  if (!chain.length && pair.length < 3 && conj.length < 2) return [];
  const sample = (chain[0] || pair[0] || conj[0] || '').slice(0, 24);
  return [{
    word: `成语连用堆砌×${chain.length + pair.length + conj.length}（如"${sample}"。四字成语单用正常，顿号连排是词藻垛，拆开留一个最贴场景的，其余改白描）`,
    count: chain.length + pair.length + conj.length,
    template: true
  }];
}

// 幼稚叙述：贴好人坏人标签、童话收束、说教、因为所以密度过高。逻辑简单到像作文。
export function scanNaiveNarration(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const count = (re) => (s.match(re) || []).length;
  const label = count(/(他|她|这人|那人)是一个?(好人|坏人|善良的人|正直的人|温柔的人|冷酷的人)/g);
  const fairy = count(/从此(过上了|过着)(幸福|快乐)|幸福(地|的)生活在一起/g);
  const moral = count(/做人(要|应该|必须)|我们(要|应该)记住|这个故事告诉/g);
  const cause = count(/因为[^。！？\n]{2,18}所以[^。！？\n]{2,18}/g);
  const everyone = count(/(大家|人们)都(说|觉得|认为|知道)/g);
  const detail = [];
  if (label >= 2) detail.push(`贴标签×${label}`);
  if (fairy >= 1) detail.push(`童话收束×${fairy}`);
  if (moral >= 1) detail.push(`说教×${moral}`);
  if (cause >= 3) detail.push(`因为所以×${cause}`);
  if (everyone >= 2) detail.push(`大家都说×${everyone}`);
  if (!detail.length) return [];
  return [{
    word: `幼稚叙述（${detail.join('/')}。人物用行为说话，不要贴好人坏人标签，不要童话收束和说教，因果用场面带出来）`,
    count: label + fairy + moral + cause + everyone,
    template: true
  }];
}

// 章级通用动作复读：AI 无意识把同一批"填空式微动作"撒满全章——
// "笑了笑/点了点头/叹了口气/皱了皱眉/抿了抿嘴/挑了挑眉/耸了耸肩/摊了摊手/摇了摇头/抱臂"。
// 单看每次都是正常写法，但同一个动作全章反复出现、或多个动作成批扎堆，就是机械填空（真人给角色绑场景动作，不会反复摆同一套）。
// 按密度扫：单组全章 ≥6 次，或 ≥4 组各 ≥3 次 → 报。偶用不拦。
export function scanMicroActionRepeat(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const count = (re) => (s.match(re) || []).length;
  const groups = [
    { name: '笑了笑', n: count(/笑了笑|笑了|微微一笑|露出[^。！？\n]{0,4}笑容|咧[^。！？\n]{0,3}笑/g) },
    { name: '点了点头', n: count(/点了点头|点点头|点头|颔首/g) },
    { name: '叹了口气', n: count(/叹了口气|叹口气|轻叹一声|长叹一声/g) },
    { name: '皱了皱眉', n: count(/皱了皱眉|皱眉|蹙了?蹙?眉|拧起眉/g) },
    { name: '抿了抿嘴', n: count(/抿了?抿?嘴|抿了?抿?唇|咬了?咬?唇|咬住嘴唇/g) },
    { name: '挑了挑眉', n: count(/挑了挑?眉|挑眉|扬了?扬?眉|眉梢微挑/g) },
    { name: '耸了耸肩', n: count(/耸了?耸?肩/g) },
    { name: '摊了摊手', n: count(/摊了?摊?手|摊开双手/g) },
    { name: '摇了摇头', n: count(/摇了?摇?头/g) },
    { name: '抱臂', n: count(/抱臂|环抱双臂|双臂抱胸/g) }
  ].filter((g) => g.n > 0).sort((a, b) => b.n - a.n);
  const heavy = groups.filter((g) => g.n >= 6);
  const mid = groups.filter((g) => g.n >= 3);
  if (!heavy.length && mid.length < 4) return [];
  const detail = mid.map((g) => `${g.name}×${g.n}`).join('、');
  const total = groups.reduce((a, g) => a + g.n, 0);
  return [{
    word: `章级动作复读（${detail}。全章反复摆同一套填空式微动作是机械感，真人给角色绑具体场景动作——他正在做什么、手边有什么，让情绪从动作里出来，而不是每次都用"笑了笑/点了点头"打点。删掉重复处，或换成与当下场景有关的动作）`,
    count: total,
    template: true
  }];
}

// 喻体复读：AI 想出一个好喻体后会在一章内反复用同一个载体——
// "像砂纸刮锅底"后面又"干得像砂纸"。真人的喻体是新鲜的，很少复用同一载体。
// 抽明喻标记后紧跟内容的 2 字核心（排除功能字），同一核心出现在 ≥2 处明喻即报。
export function scanSimileEcho(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const FUNC = new Set('的了着过是在有和与把被给对从向于之其也都没不就还又才只很更最太挺真像似般样们个条根块片团张座座头双只呀吧呢啊吗哦嗯拿将'.split(''));
  const re = /(?:好像|如同|好似|宛如|犹如|恰似|恍如|仿佛|像)([\u4e00-\u9fff]{2,10})/g;
  const vehicles = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    const before = s.slice(Math.max(0, m.index - 1), m.index);
    if (/[不非没别未]/.test(before)) continue;
    vehicles.push({ tail: m[1], at: m.index });
  }
  if (vehicles.length < 2) return [];
  const gramCount = new Map();
  const gramWhere = new Map();
  for (const v of vehicles) {
    const compact = v.tail.replace(/[^\u4e00-\u9fff]/g, '');
    const seen = new Set();
    for (let i = 0; i + 2 <= compact.length; i++) {
      const g = compact.slice(i, i + 2);
      if (FUNC.has(g[0]) || FUNC.has(g[1])) continue;
      if (seen.has(g)) continue;
      seen.add(g);
      gramCount.set(g, (gramCount.get(g) || 0) + 1);
      if (!gramWhere.has(g)) gramWhere.set(g, []);
      gramWhere.get(g).push(v);
    }
  }
  const echoes = [...gramCount.entries()].filter(([, c]) => c >= 2).map(([g]) => g);
  if (!echoes.length) return [];
  const sample = echoes.slice(0, 3).map((g) => {
    const v = gramWhere.get(g)[0];
    return `"${s.slice(v.at, v.at + 14).replace(/\n/g, '').trim()}"`;
  }).join('、');
  return [{
    word: `喻体复读（同一比喻载体全章反复出现：${echoes.map((g) => `「${g}」`).join('、')}，如 ${sample}）——真人用一个喻体是新鲜的，AI 想到一个好比喻后会在一章里反复用同一个载体。每个载体只保留最贴切的一处，其余换成白描或另一个真正不同的喻体`,
    count: echoes.length,
    template: true
  }];
}

// 否定式短句排比复读：AI 爱把同一个否定谓语拆成连排短句反复敲鼓点——
// "陈若辰没动。狼也没动。谁也没先动。" 特征是【短句 + 句末否定谓语 + 空间聚集】。
// 只取短句（≤12 字）且以否定谓语收尾的句子，且 3 句需落在 180 字窗口内（同末字或同谓语）才报；
// 全章分散出现的正常否定（"头也没抬"散在各段）不误伤。
export function scanNegationParallel(text) {
  const s = stripDialogue(String(text || ''));
  if (s.length < 200) return [];
  const NEG_STOP = new Set(['是', '能', '会', '知', '少', '同', '到', '过', '仅', '但', '再', '行', '够', '得', '管', '如', '只', '存', '应', '该', '要', '用', '愿', '错', '好', '差', '高', '低', '大', '小', '长', '短', '多', '远', '近', '冷', '热', '快', '慢', '早', '晚', '累', '饿', '渴', '忙', '闲', '难', '易', '真', '假', '对', '懂', '怕']);
  // 按逗号/句读切成小分句，取"短分句 + 以否定谓语收尾"的分句
  const segRe = /[^，,。！？；\n]+/g;
  const found = [];
  let sm;
  while ((sm = segRe.exec(s)) !== null) {
    const seg = sm[0].trim();
    if (!seg || seg.length > 12) continue;
    const mm = seg.match(/(?:也|都|谁|全|则|本人?)?(?:没|不|别|未)([\u4e00-\u9fff]{1,3})$/);
    if (!mm) continue;
    const pred = mm[1];
    if (!pred || NEG_STOP.has(pred)) continue;
    found.push({ pred, last: pred.slice(-1), at: sm.index, text: seg });
  }
  if (found.length < 3) return [];
  const WINDOW = 180;
  let hit = null;
  for (let i = 0; i < found.length && !hit; i++) {
    const cluster = found.filter((f) => f.at >= found[i].at && f.at - found[i].at <= WINDOW);
    const byLast = new Map();
    const byPred = new Map();
    for (const f of cluster) {
      byLast.set(f.last, (byLast.get(f.last) || 0) + 1);
      byPred.set(f.pred, (byPred.get(f.pred) || 0) + 1);
    }
    for (const [k, n] of byLast) if (n >= 3) { hit = { label: `同以"${k}"收尾`, n, sample: cluster.map((f) => f.text) }; break; }
    if (!hit) for (const [k, n] of byPred) if (n >= 3) { hit = { label: `"${k}"`, n, sample: cluster.map((f) => f.text) }; break; }
  }
  if (!hit) return [];
  return [{
    word: `否定式短句排比（${hit.n} 句连排短句${hit.label}，如"${hit.sample.slice(0, 3).join('""')}"）——把同一否定谓语拆成多个短句反复敲（"没动。也没动。谁也没先动"）是 AI 排比腔。真人只在关键处用一次否定收力，其余并成一句或换成具体动作`,
    count: hit.n,
    template: true
  }];
}

// 造作喻体（工具/阻隔式明喻）：AI 偏爱把比喻建成"隔一层介质"的机械场景——
// "像有人拿铁锤隔着棉被敲了一下""像隔着水听人说话""像用砂纸刮锅底"。
// 真人偶尔会写，但"像+施事/工具+隔着/透过+介质+动作"这种复合构造密集出现就是 AI 凑比喻。
// 高置信检索：① 像…隔着/透过…动作 ② 像…拿/用/抡…工具…动作。≥2 处才报。
export function scanLaboredSimile(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const barrier = s.match(/(?:像|仿佛|如同|好似|宛如|犹如)[^。！？\n]{0,14}隔着[^。！？\n]{1,8}(?:敲|砸|打|闷|压|刮|磨|拉|割|戳|响|传|喊|叫)/g) || [];
  const tool = s.match(/(?:像|仿佛|如同|好似|宛如|犹如)[^。！？\n]{0,6}(?:拿|用|抡|举|抄)[^。！？\n]{1,8}(?:敲|砸|打|刮|磨|拉|割|戳|扎|碾|锯)/g) || [];
  const hits = [...new Set([...barrier, ...tool])];
  if (hits.length < 2) return [];
  return [{
    word: `造作喻体×${hits.length}（如"${hits[0].slice(0, 18)}"）——"像有人拿X隔着Y敲/刮"这种隔介质+工具的复合明喻是 AI 凑比喻的模板。真人比喻短而准，不会每次都给喻体搭一套机械场景。保留最贴切的一处，其余改成直白的感官白描`,
    count: hits.length,
    template: true
  }];
}

// 老套比喻库：AI 的喻体总落在"公共高频款"上——眼神像寒潭、时间如流水、命运像大网、
// 心如刀割、如坠冰窟、笑容像春风、声音如天籁、泪如断线珍珠。私人化、古怪但贴切的独创比喻
// 才是真人手笔；撞上这个公共库 ≥2 处即报（单处可能真是恰当地用了老比喻）。
export const CLICHE_SIMILES = [
  { re: /(?:眼神|目光|眸(?:子|光|色)|眼底)[^。！？\n]{0,6}(?:像|如|似|仿佛|宛如|如同)[^。！？\n]{0,4}(?:寒潭|深潭|潭水|一潭|刀子|利刃|利剑|鹰隼?|寒星)/g, label: '眼神像寒潭/刀子' },
  { re: /(?:时间|光阴|岁月|时光)[^。！？\n]{0,4}(?:如同|犹如|好像|像|如|似)[^。！？\n]{0,6}(?:流水|白驹过隙|沙漏|手中沙|指间沙|指尖沙|一江春水)/g, label: '时间如流水' },
  { re: /(?:命运|宿命)[^。！？\n]{0,4}(?:如同|犹如|好像|像|如|似)[^。！？\n]{0,6}(?:大网|巨网|一张网|网一样|齿轮|丝线|棋局|漩涡|巨手)/g, label: '命运像大网/齿轮' },
  { re: /(?:心|内心|心房)[^。！？\n]{0,3}(?:如同|犹如|好像|像|如|似)[^。！？\n]{0,4}(?:刀割|刀绞|针扎|针刺|刀剜|冰窖|冰窟)/g, label: '心如刀割' },
  { re: /如(?:坠|坐|芒刺)[^。！？\n]{0,6}(?:冰窟|冰窖|针毡|在背)/g, label: '如坠冰窟/如芒在背' },
  { re: /(?:笑容|微笑|笑脸|嘴角)[^。！？\n]{0,3}(?:如同|犹如|好像|像|如|似)[^。！？\n]{0,6}(?:春风|暖阳|阳光|春日|花朵|花朵般)/g, label: '笑容像春风/暖阳' },
  { re: /(?:声音|嗓音|语气)[^。！？\n]{0,3}(?:如同|犹如|好像|像|如|似)[^。！？\n]{0,6}(?:天籁|黄莺|清泉|泉水|山泉|春风|银铃)/g, label: '声音如天籁/清泉' },
  { re: /(?:泪水|眼泪|泪珠)[^。！？\n]{0,3}(?:如同|犹如|好像|像|如|似)[^。！？\n]{0,8}(?:断线|珍珠|决堤|断了线的珠子|断了线的珍珠)/g, label: '泪如断线珍珠' },
  { re: /(?:眼睛|眼前|眸子|双眸)[^。！？\n]{0,3}(?:像|如|似|仿佛)[^。！？\n]{0,6}(?:星星|星辰|星子|繁星|夜空)/g, label: '眼睛像星星' },
  // v1.4.107 扩充：身体反应公共款比喻
  { re: /脑袋(?:里)?(?:嗡的一声|嗡地一声|炸开|一片浆糊)/g, label: '脑袋嗡响' },
  { re: /像(?:被)?(?:人)?(?:抽走|抽空)了(?:全身)?(?:的)?力气/g, label: '像被抽走力气' },
  { re: /像(?:过电|触电)(?:一般|一样|似的)/g, label: '像过电一样' },
  { re: /心(?:脏|口)?像被(?:一只|无形(?:的)?)?(?:手|钳|铁钳)(?:攥|捏|拽|抓)住/g, label: '心像被手攥住' },
  { re: /(?:像|如同)一(?:块|颗|枚)石头(?:一样|般)?(?:砸|落|沉|坠)/g, label: '像石头砸落' },
  { re: /(?:血|血液)(?:好像|仿佛)?(?:都)?(?:凝固|冻住|停止(?:了)?流淌)(?:了)?/g, label: '血液凝固' }
];

export function scanClicheSimile(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const found = [];
  for (const p of CLICHE_SIMILES) {
    const m = s.match(p.re) || [];
    if (m.length) found.push({ label: p.label, sample: m[0].slice(0, 16), n: m.length });
  }
  const total = found.reduce((a, f) => a + f.n, 0);
  if (total < 2) return [];
  return [{
    word: `老套比喻×${total}（${found.map((f) => `${f.label}"${f.sample}"`).join('、')}）——"眼神像寒潭""时间如流水""心如刀割"是全网高频通用款，AI 的喻体总落在公共库里。真人的比喻是私人化、古怪但贴切的独创款。把这些换个只属于这个人物/场景的比喻，或直接删掉改白描`,
    count: total,
    template: true
  }];
}

// 情绪台词模板库：AI 生气/冷淡/震惊时的固定反应句——"你可知你在说什么""与我无关""怎么会这样"
// "这不科学""你疯了吗""别怪我没提醒你"。真人台词有潜台词、有回避，不会撞这些现成句。
// 只扫引号内对白，≥2 句才报。
export const STOCK_LINES = [
  /你可知(?:道)?你在(?:说)?什么/, /与我无关|与你无关|跟你(有|没)关(系|系吗)/, /怎么会(?:这样|变成这样)/,
  /这不(?:可能|科学|是真的)/, /你是不是?疯(?:了|了吧)|你疯了/, /住口|放肆|大胆/, /别怪我没(?:提醒|说过)|那就别怪我了/,
  /你以为你是谁|你以为你算(?:什么|老几)/, /你不要?逼我|别逼我/, /我(?:发誓|保证|对天发誓)|我向你保证/,
  /你想多了|你想多了吧/, /这就是?命|命该如此|认命吧/, /你别无选择|你没得选/,
  // v1.4.107 扩充：对峙/告别/和解套路台词
  /就凭(?:你也?配|你\？)/, /我们走着瞧|咱们走着瞧/, /你到底(?:想|要)(?:干|做)什么/,
  /我(?:才不|根本不)(?:在|稀)乎/, /一切(?:都)?会好起来(?:的)?/, /对不起，?我来晚了/,
  /你最好(?:给我)?说到做到/, /这是你(?:自己)?(?:找|逼|选)的/
];

export function scanStockDialogueLine(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const dialogues = s.match(/[""''「『][^""''」』]{1,60}[""''」』]/g) || [];
  if (!dialogues.length) return [];
  const hits = [];
  for (const d of dialogues) {
    const inner = d.slice(1, -1);
    for (const re of STOCK_LINES) {
      const m = inner.match(re);
      if (m) { hits.push(m[0]); break; }
    }
  }
  const uniq = [...new Set(hits)];
  if (uniq.length < 2) return [];
  return [{
    word: `情绪台词模板×${uniq.length}（如"${uniq.slice(0, 3).join('""')}"）——"你可知你在说什么""与我无关""怎么会这样"是现成句，换个角色也照样能用，说明人设没落地。真人台词有潜台词、有回避、有嘴硬，把这些翻译成这个角色此刻真正会说的话`,
    count: uniq.length,
    template: true
  }];
}

// 高频网文套词检测：AI 训练库里高频复用的"氛围词"（冷浸浸/惨白/黑黢黢/死寂/水银似的月光等）。
// 单个出现一次正常（真人也偶尔用），但同一章复用 3 处以上或同一意象反复垫场即 AI 味。
// 只对这些"固定氛围搭配"计数，避免误伤普通词。
export const CLICHE_MOOD_WORDS = [
  '冷浸浸', '惨白', '黑黢黢', '白森森', '阴恻恻', '死寂', '死气沉沉',
  '水银', '泼了一地', '泼洒', '倾泻而下', '如银', '银辉', '惨白的光',
  '兽吼', '狼嚎', '荒林', '密林深处', '林间沙沙', '风声鹤唳',
  // v1.4.107 扩充：环境拟声/氛围垫词——AI 高频复用的"声音垫场"固定款
  '窸窸窣窣', '簌簌', '猎猎作响', '呼啸而过', '嗡鸣', '淅淅沥沥', '沙沙作响', '低沉地响起'
];
// 氛围词组合场景：穿越/异界/荒野开局打包出现（紫月+荒林+水银月光+兽吼 一次凑齐 3 种即素材包）
const WILD_OPENING_PACK = ['紫月', '荒林', '水银', '兽吼', '狼嚎', '瘴气', '枯枝'];

export function scanClicheMoodWords(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const hits = [];
  const count = (w) => (s.match(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  const found = CLICHE_MOOD_WORDS
    .map((w) => ({ w, n: count(w) }))
    .filter((x) => x.n > 0);
  const total = found.reduce((a, x) => a + x.n, 0);
  // 同一氛围词复用 3 处以上（"冷浸浸"反复出现）或氛围词总量 5 处以上
  const heavy = found.filter((x) => x.n >= 3);
  if (heavy.length || total >= 5) {
    const sample = found.sort((a, b) => b.n - a.n).slice(0, 4).map((x) => `${x.w}×${x.n}`).join('、');
    hits.push({
      word: `氛围套词复用(${sample}${total >= 5 ? `，共 ${total} 处` : ''})——"冷浸浸/惨白/黑黢黢/水银似的月光"是 AI 训练库里高频复用的固定意象，缺少独特质感。真人用一两次营造氛围，反复垫场就是素材包`,
      count: total,
      template: true
    });
  }
  // 穿越/荒野开局素材包：一次凑齐 3 种以上荒野意象
  const packed = WILD_OPENING_PACK.filter((w) => count(w) > 0);
  if (packed.length >= 3 && s.length < 2500) {
    hits.push({
      word: `荒野开局素材包(${packed.join('、')})——紫月/荒林/水银月光/兽吼是穿越开篇固定素材包，意象打包直接套用，没有和主角当下的恐惧、疼痛绑定`,
      count: packed.length,
      template: true
    });
  }
  return hits;
}

// 感官清单平铺检测：AI 一次性并列抛出多种感官（"后脑勺胀痛、碎石硌着后背、腐叶的气味、后背湿冷"）。
// 真人刚苏醒/惊变时只会先抓住 1-2 种最强烈的感受，其余慢慢浮现，不会填表式罗列全部感知。
// 检测：同一句/相邻 40 字内挤入 ≥3 种不同感官通道（触觉/痛觉/嗅觉/听觉/视觉）。
export function scanSensoryList(text) {
  const s = String(text || '');
  if (s.length < 300) return [];
  const channels = [
    { name: '痛觉/触觉', re: /(?:胀痛|钝痛|刺痛|酸痛|发麻|发凉|发冷|发烫|发热|硌|湿|冷|凉|灼|麻|痒|痛|僵硬|酸软|沉重|晕眩)/ },
    { name: '嗅觉', re: /(?:气味|味|腥|臭|香|腐|霉|土腥|血腥|焦糊|甜腻|酸腐|冲鼻|呛)/ },
    { name: '听觉', re: /(?:声音|声响|吼|嚎|叫|鸣|响|嗡|沙沙|簌簌|呼啸|咕噜|扑通|心跳)/ },
    { name: '视觉', re: /(?:看见|看到|入眼|映入|月光|火光|黑|白|亮|暗|模糊|清晰|苍|惨)/ }
  ];
  const hits = [];
  // 按分句处理（。！？换行切分），检查每句内挤入的感官通道数
  const sentences = s.split(/[。！？\n！]/).filter((x) => x.trim().length >= 6);
  for (const sent of sentences) {
    const present = channels.filter((c) => c.re.test(sent));
    if (present.length >= 3) {
      hits.push({ sent, channels: present.map((c) => c.name) });
    }
  }
  // 再检查"相邻 40 字窗口"内挤入 ≥3 通道（跨句并列：顿号/逗号连着并列）
  for (let i = 0; i + 40 <= s.length; i++) {
    const win = s.slice(i, i + 40);
    const present = channels.filter((c) => c.re.test(win));
    if (present.length >= 3) {
      const sentStart = win.lastIndexOf('。', 40) < 0 ? 0 : win.lastIndexOf('。', 40);
      const sentEnd = win.indexOf('。', 0);
      if (sentEnd > 0 && sentEnd - sentStart < 35 && sentEnd - sentStart > 5) {
        const sent = win.slice(0, sentEnd + 1);
        if (!hits.some((h) => h.sent === sent)) hits.push({ sent, channels: present.map((c) => c.name) });
      }
    }
  }
  if (hits.length >= 2) {
    const sample = hits.slice(0, 3).map((h) => `「${h.sent.slice(0, 30)}」(${h.channels.join('/')})`).join('；');
    return [{
      word: `感官清单平铺×${hits.length}处（${sample}）——多种感官一次性并列抛出、权重均等，像填表不像人。真人刚苏醒/惊变时只先抓住 1-2 种最强感受，其余慢慢浮现，要有先后主次`,
      count: hits.length,
      template: true
    }];
  }
  return [];
}

// 观察流水线检测：AI 逐项输出设定信息（醒来→感受→看环境→摸伤→回忆→看衣服），
// 每个环节都"完成一件事"再进下一件，没有停顿、迟疑、情绪打断。
// 检测：连续 3 个以上"他(她/我) + 观察/感受动词"开头的短句流水账。
export function scanObservationPipeline(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const re = /(?:他|她|我)(?:低头|抬头|四下|环顾|伸手|抬手|摸了摸|看了看|看了一眼|愣愣|怔怔)(?:看到|看见|瞧见|发现|摸到|碰到|意识到|想起|感觉|觉得|感到|看了看|看了一眼|摸|摸了摸|碰到|碰到什么)/g;
  const ms = s.match(re) || [];
  if (ms.length < 3) return [];
  // 这些观察动作必须相对密集（350 字内出现 3 次），稀疏的零散观察不算
  const positions = [...s.matchAll(re)].map((m) => m.index);
  let dense = false;
  for (let i = 0; i + 2 < positions.length; i++) {
    if (positions[i + 2] - positions[i] < 350) { dense = true; break; }
  }
  if (!dense) return [];
  return [{
    word: `观察流水线×${ms.length}处（${ms.slice(0, 3).map((m) => `"${m}"`).join('、')}等）——"醒来→感受→看环境→摸伤口→回忆→看衣服"逐项交代设定，像完成任务没有停顿。真人的观察是乱的、被情绪打断的，只会抓住最不对劲的那个点`,
    count: ms.length,
    template: true
  }];
}

// 身体感官模板：AI 把情绪/状态写成"部位 + 一阵/一股 + 体感名词"——"后脑勺一阵钝痛""胸口一阵发闷"
// "太阳穴一阵刺痛""后背一阵发凉"。单处正常，全章 ≥3 处（或 ≥2 个不同部位各出现）就是模板化。
const BODY_PARTS = '后脑勺|脑门|额头|太阳穴|眉心|鼻尖|喉咙|喉头|嗓子|心口|胸口|后背|后颈|脊背|脊梁|胃里|胃部|指尖|手心|手掌|四肢|膝盖|小腿|肩膀|头皮|耳根|脸颊|眼皮|眼睑';
const SENSE_NOUNS = '钝痛|刺痛|绞痛|胀痛|酸痛|隐痛|抽痛|发闷|发紧|发沉|发凉|发冷|发麻|发烫|发热|发胀|抽搐|痉挛|酸胀|酥麻|钝响|嗡鸣|眩晕|一沉|一紧';

export function scanBodySensoryTemplate(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const re = new RegExp(`(?:${BODY_PARTS})[^。！？\\n]{0,4}?(?:${SENSE_NOUNS})`, 'g');
  const ms = s.match(re) || [];
  if (ms.length < 3) return [];
  const parts = [...new Set(ms.map((m) => (m.match(new RegExp(`^(${BODY_PARTS})`)) || [])[1]).filter(Boolean))];
  return [{
    word: `身体感官模板×${ms.length}（如"${ms.slice(0, 3).join('"、"')}"，涉及 ${parts.slice(0, 4).join('/')} 等部位）——"部位+一阵+体感"是 AI 的生理反应标准件，全章反复出现就是模板。真人把反应长在动作里（他正在做什么、手边有什么），而不是插入式报部位`,
    count: ms.length,
    template: true
  }];
}

// 突发副词过载：AI 给每个转折动作都垫"猛地/陡然/骤然/蓦地"制造冲击，真人更克制。
// 只统计强冲击型（不含常见的"忽然/突然"，那两个已由转折连词扫描覆盖），密度超限即报。
export function scanSuddenAdverb(text) {
  const s = String(text || '');
  if (s.length < 400) return [];
  const n = (s.match(/猛地|陡地|陡然|骤然|蓦地|忽地|倏地|冷不丁|冷不防/g) || []).length;
  const perK = n / Math.max(1, s.length / 1000);
  if (n >= 3 && perK > 3) {
    return [{
      word: `突发副词过载×${n}（${perK.toFixed(1)}/千字，"猛地/陡然/骤然/蓦地"给每个动作都垫冲击力）。真人只在真正需要时用一两次，其余靠动作本身的速度与力度带出，删掉这些副词`,
      count: n,
      template: true
    }];
  }
  return [];
}

// 的地得误用（高置信形态）："X的像"几乎必然是"X得像"的错写（"干的像砂纸"应为"干得像砂纸"）。
// 排除"他的像/她的像"（画像义）等代词情形，只抓其余 X的像。
export function scanDeParticleMisuse(text) {
  const s = String(text || '');
  if (s.length < 200) return [];
  const hits = (s.match(/[\u4e00-\u9fff]的像/g) || []).filter((h) => !/^[他她它你我的]的像$/.test(h));
  if (!hits.length) return [];
  return [{
    word: `的地得误用×${hits.length}（如"${hits.slice(0, 3).join('、')}"——作补语该用"得"："干得像砂纸"，不是"干的像砂纸"）`,
    count: hits.length,
    template: true
  }];
}

// AI 特征标点硬扫描：省略号堆叠、叹号连用、波浪号、半角句号混入全角
export function scanAiPunctuation(text) {
  const s = String(text || '');
  const hits = [];
  // 连续省略号堆叠：同一处出现 ≥2 个 …… 或 4 个以上连续点
  const ellipsis = s.match(/(?:……){2,}/g) || s.match(/(?:\.\.\.){2,}/g) || [];
  if (ellipsis.length) hits.push({ word: '省略号堆叠(……) ', count: ellipsis.length });
  // 感叹号连用（含半角）
  const exclaim = s.match(/[!！]{2,}/g) || [];
  if (exclaim.length) hits.push({ word: '感叹号连用(!!)', count: exclaim.length });
  // 波浪号冒充标点
  const wave = s.match(/[~～]{1,}/g) || [];
  if (wave.length) hits.push({ word: '波浪号(～)', count: wave.length });
  // v1.4.107 B4：问号句号连用（"？。"）/ 顿号堆叠（、、）/ 空引号
  const qMark = s.match(/[？?][。]/g) || [];
  if (qMark.length) hits.push({ word: '问号句号连用(？。)', count: qMark.length });
  const dunStack = s.match(/、、+/g) || [];
  if (dunStack.length) hits.push({ word: '顿号堆叠(、、)', count: dunStack.length });
  const emptyQuote = s.match(/[""][""]|「」|『』/g) || [];
  if (emptyQuote.length) hits.push({ word: '空引号("")', count: emptyQuote.length });
  // 全角文本中夹杂半角句末标点（如句号用. 逗号用, 未被 .net 误判）
  const half = s.match(/[\u4e00-\u9fff][,.!?][\u4e00-\u9fff]/g) || [];
  if (half.length) hits.push({ word: '半角标点混入', count: half.length });
  // 句号过度切割短句（网文标点规范硬检测）：连续 ≥3 句超短句（<8字）都落在<10字的片段内
  // 先剥离引号对话，对话短句（"好。""嗯。""走吧。"）是正常写法，不算碎片
  const sentLike = stripDialogue(s).split(/[。！？!?\n]+/).map((x) => x.trim()).filter((x) => x.length > 2);
  let shortRun = 0;
  let startIdx = -1;
  let bestStart = -1;
  let bestRun = 0;
  for (let i = 0; i < sentLike.length; i++) {
    const short = sentLike[i].length <= 8;
    if (short) {
      if (shortRun === 0) startIdx = i;
      shortRun++;
      if (shortRun > bestRun) { bestRun = shortRun; bestStart = startIdx; }
    } else {
      shortRun = 0;
    }
  }
  if (bestRun >= 3) {
    const sample = sentLike.slice(bestStart, bestStart + Math.min(bestRun, 5)).join('。');
    hits.push({ word: `句号过度切割短句(连续${bestRun}个超短句"${sample}…"，应改用逗号衔接)`, count: bestRun });
  }
  // 分号滥用：中文小说中分号密度过高（AI 爱用分号强行排列表象）
  const sc = s.match(/；/g) || [];
  if (sc.length >= 6) hits.push({ word: `分号滥用(全文${sc.length}处分号，应优先改用逗号)`, count: sc.length });
  // 破折号过密：AI 爱用"——"作吊味/连接手段，真人只在解释或强调处偶尔用。
  // 按密度判定：约每 400 字超 2 处即偏多；2000 字超过 6 处、或任何长度下破折号 ≥8 处即判滥用。
  const dash = s.match(/——/g) || [];
  if (dash.length >= 8 || (dash.length >= 6 && s.length > 0 && dash.length / (s.length / 400) > 1.5)) {
    hits.push({ word: `破折号过密(全文${dash.length}处"——"，应改为逗号/句号或直接删除，只在对话停顿或解释处偶尔使用)`, count: dash.length });
  }
  // 省略号总密度过高：AI 爱用"……"吊味/故作停顿，真人只在欲言又止、沉默、思绪中断时偶尔用。
  // 省略号密度超 10 处/千字（约每 100 字一个省略号）即明显过量。
  const ellipsisAll = s.match(/…/g) || [];
  if (ellipsisAll.length >= 8 && s.length > 0 && ellipsisAll.length / (s.length / 1000) > 10) {
    hits.push({ word: `省略号过密(全文${ellipsisAll.length}个"…"(${Math.round((ellipsisAll.length / (s.length / 1000)))}/千字)，AI 用省略号吊味/故作停顿，真人在欲言又止、沉默时偶尔用。删去大部分，让停顿由对话内容和场景自然带出)`, count: ellipsisAll.length });
  }
  return hits;
}

// 生成后代码级去 AI 味：只做"绝对安全的规则化修正"，不改写语义。
// 供章节生成/润色/改编在落库前调用，作为 prompt 质量门之外的第三层防线。
export function cleanAiText(text) {
  let s = String(text || '');
  if (!s) return s;
  // 0) 剥离 markdown 代码围栏：模型可能把正文包在 ```...``` 或 ```json...``` 里
  s = s.replace(/^```[a-zA-Z]*\s*\n?/g, '').replace(/\n?```\s*$/g, '').replace(/^\s*```\s*$/gm, '');
  // 0a) v1.4.107 B1：剥章尾残留套话（"本章完/未完待续/求收藏"类）与作者插入语
  s = s.replace(/\n\s*[（(【\[]?\s*(?:本章完|本章结束|未完待续|欲知后事(?:如何)?且听下回分解|求(?:收藏|推荐|月票|追读|订阅|鲜花|评价)[^）】\]]*|先更到这|今天先到这里|作者的话[:：][^）】\]]*)\s*[）)】\]]?\s*$/g, '\n');
  s = s.replace(/\n[-—─=＝*_]{2,}\s*(?:完|END|End|本章完)\s*[-—─=＝*_]{2,}\s*$/gi, '\n');
  s = s.replace(/\n\s*[（(【\[]?\s*(?:注|PS|ps|备注|作者按)[:：][^\n]{0,80}[）)】\]]?\s*$/g, '\n');
  // 0b) v1.4.107 B2：剥章内 markdown 残留（加粗/标题/列表符），正文不应出现任何 markdown 标记
  s = s.replace(/\*\*([^*\n]{1,60})\*\*/g, '$1').replace(/\*([^*\n]{1,40})\*/g, '$1');
  s = s.replace(/^#{1,6}\s+/gm, '');
  s = s.replace(/^[ \t]*[-*+][ \t]+(?=[\u4e00-\u9fff])/gm, '');
  // 0c) v1.4.145 剥思考泄漏：思考模型把 <think>/<thinking>/<reasoning> 思考过程混进正文时，
  //     表现正是"多语言混杂的碎片内容"。成对标签整段删除；只有开头未闭合的标签视为
  //     整段都是思考，替换为空由上层空内容兜底逻辑重试。
  s = s.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/^[\s\S]*?<think>[\s\S]*$/i, (m) => (/<\/think>/i.test(m) ? m : ''));
  s = s.replace(/^[ \t]*<\/?(think|thinking|reasoning)>[ \t]*$/gim, '');
  // 1) 英文标点一律转全角（仅处理中文相邻的半角标点，保留句子中真正的英文内容）
  s = s
    .replace(/([\u4e00-\u9fff\u3000-\u303f])[ \t]*,[ \t]*(?=[\u4e00-\u9fff\u201c\u2018])/g, '$1，')
    .replace(/([\u4e00-\u9fff\u3000-\u303f])[ \t]*;[ \t]*(?=[\u4e00-\u9fff])/g, '$1；')
    .replace(/([\u4e00-\u9fff\u3000-\u303f])[ \t]*:[ \t]*(?=[\u4e00-\u9fff\u201c\u2018])/g, '$1：')
    .replace(/([\u4e00-\u9fff\u3000-\u303f])[ \t]*![ \t]*/g, '$1！')
    .replace(/([\u4e00-\u9fff\u3000-\u303f])[ \t]*\?[ \t]*/g, '$1？')
    .replace(/([\u4e00-\u9fff\u3000-\u303f])[ \t]*\.[ \t]*(?=[\u4e00-\u9fff\u201c\u2018])/g, '$1。')
    .replace(/([\u4e00-\u9fff\u3000-\u303f])\.(?![.\w])/g, '$1。');
  // 2) 省略号归一：连续点号 → "……"，连续双省略号合并
  s = s.replace(/[.．.]{6,}/g, '……').replace(/……{2,}/g, '……').replace(/…{2}/g, '……');
  // 3) 感叹号连用压缩为单个
  s = s.replace(/[!！]{2,}/g, '！');
  // 4) 折叠连续空行（>=2 个换行 → 单个），删除行尾空白
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  // 5) 相邻重复字清理（AI 偶发的"他他""了了""的的"类误输入，只在紧跟中文后续或标点时收拢，避免误伤拟声字如"嘿嘿""哈哈"）
  s = s.replace(/(他|她|它|你|我|这|那|了|的|在|是|与|和|个)(\1)(?=[\u4e00-\u9fff，。！？；：""''、])/g, '$1');
  // 5b) 相邻重复短语清理（AI 偶发"画面上他自己画面上他自己"类整段重复）：
  //    相邻两段 ≥3 字完全相同的内容合并为一段。只做字符串重复折叠，避免误伤故意重复（口头禅）。
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s.replace(/([\u4e00-\u9fff]{3,12})(\1)/g, '$1');
    if (s === before) break;
  }
  // 6) 中文与中文之间多余空格（全角文本中夹杂半角空格）
  s = s.replace(/([\u4e00-\u9fff])[ ]+([\u4e00-\u9fff])/g, '$1$2');
  // 7) 网文标点强制规范（保守规则化）：把"动作短句。"后紧跟的"身体部位/状态动词碎片"断开处改为逗号衔接
  //    高置信模式：句号前是 ≤7 字的动作分句，句号后紧跟"目光/眼神/嘴角/语气/声音/心里/脑中/脚步/手上/眼里/头顶/肩头/指节"等身体部位短语
  //    或"他/她+叹/笑/咳/笑了一声"等状态补充。只处理这种明确属于同一连续叙事的，避免误伤真正的句号收束。
  s = s.replace(/([\u4e00-\u9fff]{2,7})。((?:目光|眼神|嘴角|语气|声音|心里|脑中|脑子|脚步|手上|眼里|头顶|肩头|指节|心头|胸中|脸上|眉间|喉咙|指尖|后背|腰上|脚下|身侧|心口|眼前|脑海)[\u4e00-\u9fff]{0,4})/g, '$1，$2');
  // 8) 破折号过度清洗：AI 爱用"——"连接不相关分句。保留对话内说明性破折号，
  //    但正文中连续多处"X——Y"且 Y 是独立成句的，改回逗号/句号。保守处理：把"——"后紧跟陈述句的改为"，"
  s = s
    .replace(/——\s*(?=(?:这|那|他|她|它|我|你|只|就|便|却|而|但|可|因|所以|于是|不过|然后|接着|突然|忽然|终于|毕竟|其实|当然|这时|此刻|当下|原来|原来如此|整间|整个|铺里|屋里|房里|店里|门外|窗外|身后|身前|脚下|头顶|眼前|屋里|店里|街|巷|房间|屋子)[\u4e00-\u9fff]{2,})/g, '，')
    .replace(/——{2,}/g, '——');
  // 9) 段落碎片合并：连续 2 段以上每段 ≤ 50 字且无对话的短描写段，合并为一段
  const paras = s.split('\n').map((p) => p.trim()).filter((p) => p.length > 0);
  if (paras.length >= 4) {
    const merged = [];
    let buf = [];
    const flushBuf = () => { if (buf.length >= 2) merged.push(buf.join('')); else merged.push(...buf); buf = []; };
    for (const p of paras) {
      const isShort = p.length <= 40 && !p.includes('"') && !p.includes('"') && !p.match(/^[「『【（]/);
      const isDialogue = p.match(/^[""「『""].*[""」』""]$/);
      if (isShort && !isDialogue) { buf.push(p); }
      else { flushBuf(); merged.push(p); }
    }
    flushBuf();
    s = merged.join('\n');
  }
  // 10) 同一主语的连续动作句句号改逗号：如"他揉了下眼角。左手按住耳机。"→"他揉了下眼角，左手按住耳机。"
  s = s.replace(/(他|她|我|它|你)([\u4e00-\u9fff]{1,6}[了着])。(\1(?:[\u4e00-\u9fff]{1,4}[了着])?[\u4e00-\u9fff]{0,6})/g, '$1$2，$3');
  // 11) AI 排比句式清理："光秃秃的墙，光秃秃的地砖"→"墙和地砖都光秃秃的"
  s = s.replace(/([\u4e00-\u9fff]{1,4})的([\u4e00-\u9fff]{1,4})，\1的([\u4e00-\u9fff]{1,4})/g, '$2和$3都$1的');
  // 12) "嘴角勾起一抹X"式脸谱化表情精简：AI 高频"嘴角勾起一抹(冷笑/弧度/笑意/浅笑)"，
  //     真人几乎不用。去掉冗余的"勾起一抹"→"嘴角（有）一丝X"。保守：仅当"勾起一抹X"后紧跟"说/道/笑/看"等动作或句尾时。
  s = s.replace(/(嘴角|唇边|嘴边)(?:微微)?(?:勾起|扬起)(?:了)?(?:一抹|一丝)(冷笑|浅笑|笑意|弧度|冷笑|嘲讽|讥诮|玩味|自嘲)/g, '$1带着一丝$2');
  // 13) "缓缓/微微/轻轻"三连叠（同一句内堆叠两个软副词，如"缓缓地微微点了点头"），去重为一个
  s = s.replace(/(缓缓|微微|轻轻|悄悄|淡淡)(?:地|的)?(?:，|,)?(?:\s*)(?:缓缓|微微|轻轻|悄悄|淡淡)(?:地|的)?/g, '$1地');
  // 14) 冗余"时间仿佛静止/空气仿佛凝固"整句式：中文叙事里这种"定格感"描写过度，真人只在关键处。
  //     保守处理：仅压缩连续两处同类定格（"……。空气仿佛凝固了。……空气仿佛凝固了。"→保留一处），不做删改。
  s = s.replace(/((?:空气|时间|气氛|场面)[^。！？]{0,8}?(?:仿佛|似乎|好像)?(?:凝固|静止|定格|停滞)(?:了|下来)?[。！？])([\s\S]{0,120}?\1)/g, '$1');
  // 15) 连续"深吸一口气"/"呼出一口气"（一页内多次深呼吸是 AI 紧张戏模板），把重复的第二处及以后改为轻量动作提示不删语义
  //     保守：仅当同一句内连续出现两次（"深吸一口气，又深吸一口气"）时合并。
  s = s.replace(/(深吸一口气|呼出一口气|轻叹一声|长叹一口气)[，,]?(?:又|再次)?(?:\s*)(\1)/g, '$1');
  // 16) v1.4.108 形容词专项：相邻重复形容（"冰冷的冰冷的手"/"苍白的苍白脸色"）→ 保留一个
  s = s.replace(/([\u4e00-\u9fff]{2})(?:地|的)(\1)(?:地|的)/g, '$1的');
  // 17) v1.4.108 套版修饰具体化：高置信替换表——"X的Y"模板搭配换成更具体的动作/物件描述
  //     只处理高置信组合（保留语感，避免误伤）
  s = s.replace(/深邃的(目光|眼神|眼眸)/g, '沉静的$1')
    .replace(/修长的手指/g, '指节分明的手')
    .replace(/修长的双腿/g, '长腿')
    .replace(/清冷的嗓音/g, '淡声')
    .replace(/凌厉的(目光|眼神)/g, '逼人的$1')
    .replace(/难以言喻的/g, '一种说不上来的')
    .replace(/死一般的寂静/g, '没人出声')
    .replace(/落针可闻/g, '静得能听见钟走')
    .replace(/如释重负地?(松了?口?气|叹了?口?气)/g, '呼了口气')
    .replace(/无与伦比的/g, '少见的');
  // 18) v1.4.108 定语链压缩："冰冷的锋利的刀"→"冰冷的刀"（保留第一层最有信息量的修饰）
  //     只压缩 ≥3 连"的"字链，双"的"留给真人语感
  for (let i = 0; i < 2; i++) {
    const before = s;
    s = s.replace(/([\u4e00-\u9fff]{1,4})的[\u4e00-\u9fff]{1,4}的([\u4e00-\u9fff]{1,4}的[\u4e00-\u9fff]{1,4}(?:的[\u4e00-\u9fff]{1,4})?)/g, '$1的$2');
    if (s === before) break;
  }
  return s;
}

// v1.4.145 输出健全性检测：识别模型抽风产生的乱码与多语言混杂输出（用户实报：
// 整本改编的输出全是乱码和多种语言文字混合）。返回问题描述数组，空数组 = 输出正常。
// 只做确定性判定，供改编/正文落库前把守最后一道关。
export function detectGarbledText(text) {
  const raw = String(text || '');
  if (!raw.trim()) return ['输出为空'];
  // 先剥成对思考标签再判定（思考泄漏单独按未闭合判定）
  const s = raw.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1\s*>/gi, '').trim();
  const issues = [];
  if (!s) return ['输出只有思考过程没有正文'];
  if (/<(think|thinking|reasoning)>/i.test(s) && !/<\/(think|thinking|reasoning)>/i.test(s)) {
    issues.push('输出是思考过程而非正文');
  }
  // 多文字系统混杂：中文小说正文不应整段出现西里尔/韩文/假名/阿拉伯/泰/天城/希腊/希伯来文
  const scripts = [
    ['西里尔文', /[\u0400-\u04FF]/g],
    ['韩文谚文', /[\uAC00-\uD7AF\u1100-\u11FF]/g],
    ['日文假名', /[\u3040-\u30FF]/g],
    ['阿拉伯文', /[\u0600-\u06FF]/g],
    ['泰文', /[\u0E00-\u0E7F]/g],
    ['天城文', /[\u0900-\u097F]/g],
    ['希腊文', /[\u0370-\u03FF]/g],
    ['希伯来文', /[\u0590-\u05FF]/g]
  ];
  const present = scripts
    .map(([name, re]) => [name, (s.match(re) || []).length])
    .filter(([, n]) => n >= 3);
  if (present.length >= 2) {
    issues.push(`多种语言文字混杂（${present.map(([n, c]) => `${n}×${c}`).join('、')}）`);
  } else if (present.length === 1 && present[0][1] > Math.max(20, s.length * 0.02)) {
    issues.push(`混入大量${present[0][0]}字符（${present[0][1]}处）`);
  }
  // 乱码特征：替换符（解码失败产物）与控制字符
  const replacement = (s.match(/\uFFFD/g) || []).length;
  if (replacement > Math.max(3, Math.floor(s.length * 0.005))) {
    issues.push(`存在 ${replacement} 处乱码替换符`);
  }
  const ctrl = (s.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
  if (ctrl > 5) issues.push(`存在 ${ctrl} 个控制字符`);
  // 中英文占比：简体中文正文里西文字符远多于汉字 = 中英混杂废稿
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  if (s.length >= 200 && cjk < s.length * 0.25) {
    issues.push('中文占比过低，输出疑似不是简体中文正文');
  } else if (latin > cjk && cjk > 0) {
    issues.push(`英文字符数（${latin}）多于中文（${cjk}），输出疑似中英混杂`);
  }
  // 模型输出异常的典型形态：连续 10 个以上相同汉字（如"啊啊啊啊啊…"成片）
  if (/([\u4e00-\u9fff])\1{9,}/.test(s)) issues.push('存在连续重复单字的异常片段');
  return issues;
}

// 质量门判定：黑名单"高频复用"才判 AI 味、需要再润色；偶尔用一次属于正常写作。
// 规则（配合章节字数做密度归一，避免长章节误伤短章节）：
//  - 2 字短词（如"仿佛""眸子"）：出现 ≥2 次且密度 ≥2 次/千字 才判高频
//  - 3 字及以上短语（如"深吸一口气""嘴角勾起"）：复用感极强，出现 ≥2 次即判高频
export function blacklistFlagWords(hits, textLen = 0) {
  return (hits || []).filter((h) => {
    if (h.count < 2) return false;
    if (String(h.word).length <= 2) {
      const density = textLen > 0 ? (h.count * 1000) / textLen : h.count;
      return density >= 2;
    }
    return true;
  }).map((h) => {
    // 检测器 word 可能是长说明句（如"定语链×3（如…）——单句堆三层…"），
    // 黑名单展示区只留短标签：取"（"或"×N（"前的词头
    const w = String(h.word);
    if (w.length > 24) {
      const cut = w.split(/[（(]/)[0].replace(/×\d+$/, '');
      return cut.length >= 2 && cut.length <= 24 ? cut : w.slice(0, 24);
    }
    return w;
  });
}

// 惩罚分只对"高频复用"的词计分；偶尔出现的修饰词不加罚
export function blacklistPenalty(hits, textLen = 0) {
  if (!hits || !hits.length) return 0;
  return hits
    .filter((h) => blacklistFlagWords([h], textLen).length > 0)
    .reduce((sum, h) => sum + Math.min(h.count, 5), 0);
}

// 粗略估算文本 token 数（中文按约 0.7 token/字，其他按 4 字符/token）
export function estimateTokens(text) {
  if (!text) return 0;
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  const other = text.length - cjk;
  return Math.round(cjk * 0.7 + other / 4);
}

// ===== TXT 导入解析 =====
const CHAPTER_HEAD_RE = /^\s*(第\s*[0-9零一二三四五六七八九十百千万两〇壹贰叁肆伍陆柒捌玖拾佰仟]+\s*[章回节卷部篇]|【?\s*[0-9零一二三四五六七八九十百千万两〇壹贰叁肆伍陆柒捌玖拾佰仟]+\s*[章回节卷部篇]|前言|序言|序章|楔子|引子|终章|尾声|后记|番外(?:\s*[0-9零一二三四五六七八九十百千万两〇壹贰叁肆伍陆柒捌玖拾佰仟]*)?)\s*[：:、\-—\s—]*/;

// 清洗常见爬虫下载 TXT 的噪音行：页眉页脚、广告、纯数字页码、URL、站点标记
const NOISE_LINE_RES = [
  /^[\s]*(第?\d+页|page\s*\d+)[\s]*[页\s]*$/i,
  /^[\s]*[\d－-]{2,}[\s]*$/,
  /^(www\.|https?:\/\/)/i,
  /^[【\[（(]?最新章节[】\])]?/,
  /^(阅读|载)?全文(免费|无弹窗)?阅读/,
  /^正文(开始)?/,
  /^手机端阅读/,
  /^(本章完|全书完|本章完结)$/,
  /^记住?(本书|本站|首发)?(站点|网址|地址|书库)/,
  /^天才一秒记住本站地址/,
  /^最新章节请记住本站/,
  /^(如果您觉得|如遇|若觉得).*(请收藏|收藏本站|投推荐票)/,
  /^(请大家记住|求收藏|求推荐|求订阅|求月票)/,
  /^作者[:：]/,
  /^笔名[:：]/,
  /^\s*$/
];

function cleanTxtLine(line) {
  const s = String(line || '').trim();
  if (!s) return '';
  for (const re of NOISE_LINE_RES) {
    if (re.test(s)) return '';
  }
  // 行首/行尾的广告符号簇（如 ★★★ 分隔、→→→、※※※）
  let stripped = s
    .replace(/^[★☆※＊≈＊†×=·.~～_\-]+/, '')
    .replace(/[★☆※＊≈＊†×~～=_\-]{2,}$/, '')
    .trim();
  // 行内含"网址:xx"“www.xx.com"等下载站点痕迹，整行删除
  if (/:\s*(www\.|https?:\/\/)/i.test(stripped) || /^\s*(www\.|https?:\/\/)/i.test(stripped)) return '';
  return stripped;
}

// 解析 TXT 小说为章节数组。返回 { chapters: [{title, content}], splitted: boolean }
// 优先按「第X章」行首标题切分；无标题识别时按每 DEFAULT_CHUNK 字切分。
export function parseTxtChapters(text) {
  const raw = String(text || '');
  const DEFAULT_CHUNK = 2000;
  const lines = raw.split(/\r?\n/);
  const chapters = [];
  let cur = null;
  let splitted = false;
  let headCount = 0;
  let leadLines = [];

  const flush = () => {
    if (!cur) return;
    const content = cur.lines.join('\n').replace(/^\s+|\s+$/g, '');
    if (content) chapters.push({ title: cur.title, content });
    cur = null;
  };

  for (const line of lines) {
    const cleaned = cleanTxtLine(line);
    if (!cleaned && !line.trim()) continue;
    const trimmed = cleaned || line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(CHAPTER_HEAD_RE);
    if (m && trimmed.length <= 60) {
      flush();
      // 首个标题前若只有极短的行（书名/作者/简介），视为前言噪音丢弃
      if (!cur && leadLines.length && leadLines.join('').length <= 40 && headCount === 0) {
        leadLines = [];
      }
      const head = m[0].replace(/[：:、\-—\s]+$/g, '');
      cur = { title: head, lines: [] };
      headCount++;
    } else if (cur) {
      if (cleaned) cur.lines.push(cleaned);
    } else {
      // 标题识别之前出现的行，先缓冲；若全文书都没标题则用作正文
      leadLines.push(cleaned || trimmed);
    }
  }
  flush();

  // 全程没有识别到任何标题：按字数切分（leadLines 缓冲的前言行即全部正文）
  if (!headCount && leadLines.length) {
    const big = leadLines.join('\n');
    splitted = true;
    const total = big.length;
    for (let start = 0; start < total; start += DEFAULT_CHUNK) {
      const slice = big.slice(start, start + DEFAULT_CHUNK).replace(/^\s+|\s+$/g, '');
      if (slice) chapters.push({ title: `第${Math.floor(start / DEFAULT_CHUNK) + 1}章`, content: slice });
    }
  }

  // 只有零散几个标题且正文占比异常大（如只有"第一章"不到），仍视为有标题结构
  const hasHeads = headCount >= 1;

  if (!chapters.length) {
    // 完全没有标题：按字数切分
    splitted = true;
    const total = raw.length;
    for (let start = 0; start < total; start += DEFAULT_CHUNK) {
      const slice = raw.slice(start, start + DEFAULT_CHUNK).replace(/^\s+|\s+$/g, '');
      if (slice) chapters.push({ title: `第${Math.floor(start / DEFAULT_CHUNK) + 1}章`, content: slice });
    }
  }

  // 识别出的章节极少且单章超大（无换行大文本或标题几乎不出现）：按字数重新切分
  if (!splitted && hasHeads && chapters.length === 1 && chapters[0].content.length > DEFAULT_CHUNK * 3) {
    splitted = true;
    const big = chapters[0].content;
    const re = [];
    for (let start = 0; start < big.length; start += DEFAULT_CHUNK) {
      const slice = big.slice(start, start + DEFAULT_CHUNK).replace(/^\s+|\s+$/g, '');
      if (slice) re.push({ title: `第${Math.floor(start / DEFAULT_CHUNK) + 1}章`, content: slice });
    }
    return { chapters: re, splitted };
  }

  // 标题数量异常少（比如 100 章的大书只识别出 2-3 个标题但每章都很大）：
  // 若平均章节长度远超 DEFAULT_CHUNK 的 4 倍，判定标题覆盖不足，按字数重切
  if (!splitted && chapters.length >= 2 && chapters.length <= 5 && chapters.some((c) => c.content.length > DEFAULT_CHUNK * 5)) {
    let totalLen = chapters.reduce((s, c) => s + c.content.length, 0);
    const avg = totalLen / chapters.length;
    if (avg > DEFAULT_CHUNK * 4) {
      splitted = true;
      const big = chapters.map((c) => c.content).join('\n');
      const re = [];
      for (let start = 0; start < big.length; start += DEFAULT_CHUNK) {
        const slice = big.slice(start, start + DEFAULT_CHUNK).replace(/^\s+|\s+$/g, '');
        if (slice) re.push({ title: `第${Math.floor(start / DEFAULT_CHUNK) + 1}章`, content: slice });
      }
      return { chapters: re, splitted };
    }
  }

  return { chapters, splitted };
}
