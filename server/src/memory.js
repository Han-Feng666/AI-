import { db } from './db.js';
import { chat } from './llm.js';
import { estimateTokens } from './lib.js';
import { readStoryLogFile, writeStoryLogFile } from './storage.js';
import { NOVEL_CONSTITUTION_BUILD_SYSTEM, PLOT_CONSISTENCY_CHECK_SYSTEM, MEMORY_CONSISTENCY_CHECK_SYSTEM, extractJson } from './prompts.js';

// ====================================================================
// P0-P3 长篇记忆基础设施
// ====================================================================

// ---------- P0-1: 分层摘要树 ----------

export function saveChapterSummary(novelId, chapterIdx, summary) {
  if (!summary) return;
  db.prepare(`INSERT INTO chapter_summaries (novel_id, chapter_index, level, start_chapter, end_chapter, summary)
              VALUES (?, ?, 0, ?, ?, ?)
              ON CONFLICT(novel_id, level, start_chapter) DO UPDATE SET summary = excluded.summary`)
    .run(novelId, chapterIdx, chapterIdx, chapterIdx, String(summary).trim());
}

export function getLevelSummaries(novelId, level, fromCh, toCh) {
  return db.prepare(`SELECT * FROM chapter_summaries WHERE novel_id = ? AND level = ? AND start_chapter >= ? AND start_chapter <= ? ORDER BY start_chapter`)
    .all(novelId, level, fromCh || 0, toCh || 999999);
}

// 分层组装 context：最近 N 章用 level-0 单章摘要，更远用 level-1/2/3/4/5。
// 自适应窗口：超长连载（几百章）时每一层只取「最近的若干块」，更早的内容交给更高层摘要，
// 避免提示词无限膨胀，同时保证最近的情节颗粒度最细。
// v1.4.112 千章扩容：MAX_L2 6→8 / MAX_L3 3→5 / MAX_L4 2→4，新增 L5（2000 章块）注入；
// 总预算 maxChars 超限时从最老层裁剪，尾部注明实际覆盖范围。
export function buildHierarchicalContext(novelId, currentIdx, maxChars = 12000) {
  const RECENT_L0 = 5;   // 最近 5 章用单章摘要
  const L1_SIZE = 5;     // level-1 覆盖 5 章
  const L2_SIZE = 25;    // level-2 覆盖 25 章
  const L3_SIZE = 100;   // level-3 覆盖 100 章
  const L4_SIZE = 400;   // level-4 覆盖 400 章（仅超长连载生成）
  const L5_SIZE = 2000;  // level-5 覆盖 2000 章（千万字级连载生成）
  // 每层最多保留的块数（更早的由更高层覆盖）
  const MAX_L1 = 8;
  const MAX_L2 = 8;
  const MAX_L3 = 5;
  const MAX_L4 = 4;
  const MAX_L5 = 2;

  const l0Start = Math.max(1, currentIdx - RECENT_L0);
  const l0Rows = getLevelSummaries(novelId, 0, l0Start, currentIdx - 1);
  let parts = [];

  // 最近 5 章单章摘要
  if (l0Rows.length) {
    parts.push('【最近章节摘要】');
    l0Rows.forEach((r) => parts.push(`第${r.start_chapter}章：${r.summary}`));
  }

  // level-1 节摘要：覆盖 l0Start 之前的章节，只取最近 MAX_L1 块
  const l1End = l0Start - 1;
  if (l1End >= 1) {
    const l1Rows = getLevelSummaries(novelId, 1, 1, l1End);
    if (l1Rows.length) {
      const recent = l1Rows.slice(-MAX_L1);
      if (recent.length < l1Rows.length) parts.push(`\n【更早章节节摘要（共 ${l1Rows.length} 段，此处为最近 ${recent.length} 段，更早见下方卷摘要）】`);
      else parts.push('\n【更早章节节摘要】');
      recent.forEach((r) => parts.push(`第${r.start_chapter}-${r.end_chapter}章：${r.summary}`));
    }
  }

  // level-2 卷摘要：取最近 MAX_L2 块
  const l2End = l0Start - L1_SIZE - 1;
  if (l2End >= 1) {
    const l2Rows = getLevelSummaries(novelId, 2, 1, l2End);
    if (l2Rows.length) {
      const recent = l2Rows.slice(-MAX_L2);
      if (recent.length < l2Rows.length) parts.push(`\n【早期卷摘要（共 ${l2Rows.length} 段，此处为最近 ${recent.length} 段）】`);
      else parts.push('\n【早期卷摘要】');
      recent.forEach((r) => parts.push(`第${r.start_chapter}-${r.end_chapter}章：${r.summary}`));
    }
  }

  // level-3 部摘要：取最近 MAX_L3 块
  const l3End = l0Start - L2_SIZE - 1;
  if (l3End >= 1) {
    const l3Rows = getLevelSummaries(novelId, 3, 1, l3End);
    if (l3Rows.length) {
      const recent = l3Rows.slice(-MAX_L3);
      if (recent.length < l3Rows.length) parts.push(`\n【全书早期摘要（共 ${l3Rows.length} 段，此处为最近 ${recent.length} 段）】`);
      else parts.push('\n【全书早期摘要】');
      recent.forEach((r) => parts.push(`第${r.start_chapter}-${r.end_chapter}章：${r.summary}`));
    }
  }

  // level-4 全书总览（仅超长连载，概括最久远的历史走向）
  const l4End = l0Start - L3_SIZE - 1;
  if (l4End >= 1) {
    const l4Rows = getLevelSummaries(novelId, 4, 1, l4End);
    if (l4Rows.length) {
      const recent = l4Rows.slice(-MAX_L4);
      parts.push(`\n【全书历史总览（极早期剧情的浓缩记忆，把握长线走向）】`);
      recent.forEach((r) => parts.push(`第${r.start_chapter}-${r.end_chapter}章：${r.summary}`));
    }
  }

  // level-5 千万字级总览（v1.4.112：2000 章块，覆盖 L4 之后的极早历史）
  const l5End = l0Start - L4_SIZE - 1;
  if (l5End >= 1) {
    const l5Rows = getLevelSummaries(novelId, 5, 1, l5End);
    if (l5Rows.length) {
      const recent = l5Rows.slice(-MAX_L5);
      parts.push(`\n【史诗级历史总览（千万字长篇的极早期记忆，仅存长线因果）】`);
      recent.forEach((r) => parts.push(`第${r.start_chapter}-${r.end_chapter}章：${r.summary}`));
    }
  }

  let out = parts.length ? parts.join('\n') : '';
  // 总预算裁剪：超限时按"块"从最老层（数组尾部）丢弃，直到不超预算
  if (maxChars && out.length > maxChars) {
    while (out.length > maxChars && parts.length > 2) parts.pop();
    out = parts.join('\n');
    if (out.length > maxChars) out = out.slice(0, maxChars);
    out += '\n（注：记忆树已按上下文预算裁剪，更早剧情以硬事实库、阶段摘要与故事状态简报为准）';
  }
  return out;
}

// 压缩 level N：取 level N-1 的摘要合并成 level N
export async function compressSummaryLevel(novelId, level, config) {
  // level-5（2000 章级）覆盖 1000 章，与 level-4（400 章）区分开——原实现 SIZE 恒为 400，
  // level-5 与 level-4 同粒度，2000 章档位实际不压缩（探索确认的无效设计）
  const SIZE = level === 1 ? 5 : level === 2 ? 25 : level === 3 ? 100 : level === 4 ? 400 : 1000;
  const prevLevel = level - 1;
  const maxCh = db.prepare('SELECT MAX(end_chapter) m FROM chapter_summaries WHERE novel_id = ? AND level = ?').get(novelId, prevLevel)?.m || 0;
  if (!maxCh) return;

  // 找到尚未压缩成 level 的 prev-level 区间
  const existingL = db.prepare('SELECT start_chapter FROM chapter_summaries WHERE novel_id = ? AND level = ? ORDER BY start_chapter').all(novelId, level);
  const existingSet = new Set(existingL.map((r) => r.start_chapter));

  for (let start = 1; start <= maxCh; start += SIZE) {
    if (existingSet.has(start)) continue;
    const end = Math.min(start + SIZE - 1, maxCh);
    const rows = getLevelSummaries(novelId, prevLevel, start, end);
    if (rows.length < Math.min(SIZE, 3)) continue; // 太少不压缩

    const combined = rows.map((r) => `第${r.start_chapter}章：${r.summary}`).join('\n');
    const r = await chat({
      config,
      task: 'summary',
      messages: [
        { role: 'system', content: '你是小说压缩器。把多章摘要合并为一段 200-400 字的节摘要，保留：关键剧情转折、角色成长、伏笔状态。直接输出摘要，不解释。' },
        { role: 'user', content: `合并以下 ${rows.length} 章的摘要为一段：\n\n${combined}` }
      ],
      maxTokens: 600
    }).catch(() => null);

    const summary = String(r?.content || '').trim();
    if (!summary) continue;

    db.prepare(`INSERT INTO chapter_summaries (novel_id, chapter_index, level, start_chapter, end_chapter, summary)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(novel_id, level, start_chapter) DO UPDATE SET summary = excluded.summary`)
      .run(novelId, start, level, start, end, summary);
  }
}

export async function compressSummariesIfNeeded(novelId, currentIdx, config) {
  // 每 5 章触发 level-1 压缩
  if (currentIdx % 5 === 0) await compressSummaryLevel(novelId, 1, config);
  // 每 25 章触发 level-2
  if (currentIdx % 25 === 0) await compressSummaryLevel(novelId, 2, config);
  // 每 100 章触发 level-3
  if (currentIdx % 100 === 0) await compressSummaryLevel(novelId, 3, config);
  // 每 400 章触发 level-4（超长连载）
  if (currentIdx % 400 === 0) await compressSummaryLevel(novelId, 4, config);
  // 每 2000 章触发 level-5（千万字级连载）
  if (currentIdx % 2000 === 0) await compressSummaryLevel(novelId, 5, config);
}

// ---------- P1-1: 结构化事实库 ----------

export function getActiveFacts(novelId, currentIdx = null, limit = null) {
  const where = currentIdx !== null
    ? 'WHERE novel_id = ? AND superseded_by IS NULL AND chapter_index < ?'
    : 'WHERE novel_id = ? AND superseded_by IS NULL';
  const args = currentIdx !== null ? [novelId, currentIdx] : [novelId];
  // 千章级连载防御：数千条事实全量加载会挤爆内存与输入。limit 存在时按最近优先取，
  // 保证"最新确立的事实"最可能被保留（越新越相关）；无 limit 保持原按章升序（老调用不破坏）。
  const order = limit ? ' ORDER BY chapter_index DESC LIMIT ?' : ' ORDER BY chapter_index';
  if (limit) args.push(limit);
  return db.prepare(`SELECT * FROM novel_facts ${where} ${order}`).all(...args);
}

export function saveFact(novelId, fact, chapterIdx) {
  // 检查同 subject + key 是否已有值
  const existing = db.prepare(`SELECT id, fact_value FROM novel_facts WHERE novel_id = ? AND subject_type = ? AND subject_name = ? AND fact_key = ? AND superseded_by IS NULL`)
    .get(novelId, fact.subject_type, fact.subject_name, fact.fact_key);
  if (existing) {
    if (String(existing.fact_value).trim() === String(fact.fact_value).trim()) return null; // 无变化
    // 标记旧值为已废弃
    db.prepare('UPDATE novel_facts SET superseded_by = ? WHERE id = ?').run(-1, existing.id);
  }
  const info = db.prepare('INSERT INTO novel_facts (novel_id, subject_type, subject_name, fact_key, fact_value, chapter_index) VALUES (?,?,?,?,?,?)')
    .run(novelId, fact.subject_type, fact.subject_name, fact.fact_key, String(fact.fact_value), chapterIdx);
  return info.lastInsertRowid;
}

export function checkFactConflicts(novelId, newFacts, chapterIdx) {
  const conflicts = [];
  for (const f of newFacts) {
    const existing = db.prepare(`SELECT fact_value, chapter_index FROM novel_facts WHERE novel_id = ? AND subject_type = ? AND subject_name = ? AND fact_key = ? AND superseded_by IS NULL`)
      .get(novelId, f.subject_type, f.subject_name, f.fact_key);
    if (existing && String(existing.fact_value).trim() !== String(f.fact_value).trim()) {
      conflicts.push({
        subject: f.subject_name,
        key: f.fact_key,
        old: existing.fact_value,
        oldChapter: existing.chapter_index,
        new: f.fact_value,
        newChapter: chapterIdx
      });
    }
  }
  return conflicts;
}

// 事实库块预算截断：超长连载（数百章）事实持续累积，无上限会挤占生成上下文。
// 截断策略：角色事实（character）优先 → 其余按组内最新章号降序（越近确立越可能与当章相关）
// → 超预算省略并注明规模，防模型误以为"没有更多设定"；首组无条件保留，保证事实块永不为空。
// v1.4.112 千章自适应：预算随总章数放大（4200 基线 + 每章 4，封顶 10000），
// 单组条目上限 12（防单角色刷屏，超出保留最新 12 条并注明）。
export function formatFactsBlock(novelId, currentIdx = null, budget = null) {
  const totalCh = db.prepare('SELECT MAX(chapter_index) m FROM chapters WHERE novel_id = ?').get(novelId)?.m || 0;
  if (budget === null || !Number.isFinite(budget)) budget = Math.min(10000, 4200 + totalCh * 4);
  const facts = getActiveFacts(novelId, currentIdx, 3000);
  if (!facts.length) return '';
  const grouped = new Map();
  for (const f of facts) {
    const k = `${f.subject_type}:${f.subject_name}`;
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(f);
  }
  const MAX_PER_GROUP = 12;
  const groups = [...grouped.entries()].map(([k, items]) => {
    const sorted = items.slice().sort((a, b) => a.chapter_index - b.chapter_index);
    const trimmed = sorted.length > MAX_PER_GROUP ? sorted.slice(-MAX_PER_GROUP) : sorted;
    return {
      key: k,
      items: trimmed,
      dropped: sorted.length - trimmed.length,
      lastChapter: Math.max(...items.map((f) => f.chapter_index))
    };
  });
  groups.sort((a, b) => {
    const pa = a.key.startsWith('character:') ? 0 : 1;
    const pb = b.key.startsWith('character:') ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return b.lastChapter - a.lastChapter;
  });
  const lines = [];
  let used = 0, omitted = 0;
  for (const [i, g] of groups.entries()) {
    const items = g.items.map((f) => `${f.fact_key}=${f.fact_value}（第${f.chapter_index}章确立）`);
    if (g.dropped > 0) items.unshift(`（另有 ${g.dropped} 条更早记录已省略，以最新为准）`);
    const line = `- ${g.key}：${items.join('；')}`;
    if (i === 0 && line.length > budget) {
      lines.push(line.slice(0, budget));
      used = budget;
      omitted++;
      continue;
    }
    if (used + line.length > budget) { omitted++; continue; }
    lines.push(line);
    used += line.length + 1;
  }
  if (!lines.length) return '';
  const capNote = omitted > 0
    ? `\n（另有 ${omitted} 组较早设定未逐条列出，引用更早设定时以剧情日志与阶段摘要为准，保持一致）`
    : '';
  return lines.join('\n') + capNote;
}

// ---------- P1-2: 角色时间线 ----------

export function saveCharacterChange(novelId, characterId, chapterIdx, field, oldVal, newVal, reason) {
  db.prepare('INSERT INTO character_timeline (novel_id, character_id, chapter_index, field, old_value, new_value, reason) VALUES (?,?,?,?,?,?,?)')
    .run(novelId, characterId, chapterIdx, field, oldVal || '', newVal, reason || '');
}

export function getCharacterTimeline(novelId, characterId, limit = 20) {
  return db.prepare(`SELECT * FROM character_timeline WHERE novel_id = ? AND character_id = ? ORDER BY id DESC LIMIT ?`)
    .all(novelId, characterId, limit);
}

// v1.4.112 千章自适应：limit 随总章数放大（30 基线 + 每章/10，封顶 80），
// 早期重要变化（境界突破等）靠角色时间线归档保留，此处只展示近期。
export function formatTimelineBlock(novelId, currentIdx = null) {
  const totalCh = db.prepare('SELECT MAX(chapter_index) m FROM chapters WHERE novel_id = ?').get(novelId)?.m || 0;
  const limit = Math.min(80, 30 + Math.floor(totalCh / 10));
  const rows = currentIdx !== null
    ? db.prepare(`SELECT ct.character_id, ct.chapter_index, ct.field, ct.old_value, ct.new_value, ct.reason, c.name
                           FROM character_timeline ct LEFT JOIN characters c ON ct.character_id = c.id
                           WHERE ct.novel_id = ? AND ct.chapter_index < ? ORDER BY ct.id DESC LIMIT ?`).all(novelId, currentIdx, limit)
    : db.prepare(`SELECT ct.character_id, ct.chapter_index, ct.field, ct.old_value, ct.new_value, ct.reason, c.name
                           FROM character_timeline ct LEFT JOIN characters c ON ct.character_id = c.id
                           WHERE ct.novel_id = ? ORDER BY ct.id DESC LIMIT ?`).all(novelId, limit);
  if (!rows.length) return '';
  const lines = rows.map((r) => {
    const name = r.name || `角色#${r.character_id}`;
    return `- 第${r.chapter_index}章 ${name} ${r.field}：${r.old_value || '—'} → ${r.new_value}${r.reason ? `（${r.reason}）` : ''}`;
  });
  return lines.join('\n');
}

// ---------- P2-1: 伏笔自动追踪增强 ----------

export function getOverdueForeshadowings(novelId, currentIdx) {
  return db.prepare(`SELECT * FROM foreshadowings WHERE novel_id = ? AND status = 'open' AND chapter_index < ? AND expected_recall_chapter IS NOT NULL AND expected_recall_chapter <= ?`)
    .all(novelId, currentIdx, currentIdx);
}

// 伏笔逾期统计（v1.4.106 D2）：expected_recall_chapter 缺失时按"埋设章 + 20"兜底，
// 与 LLM 预测回收章并用——规则兜底保证未预测过的伏笔也会被巡检捕获
export function getOverdueForeshadowStats(novelId, currentIdx) {
  const maxIdx = Number(currentIdx) || 0;
  const rows = db.prepare("SELECT id, content, chapter_index, expected_recall_chapter, note FROM foreshadowings WHERE novel_id = ? AND status = 'open' ORDER BY chapter_index").all(novelId);
  const overdue = [];
  for (const f of rows) {
    const plantedAt = Number(f.chapter_index) || 0;
    if (plantedAt <= 0) continue;
    const expected = Number(f.expected_recall_chapter) || plantedAt + 20;
    if (expected <= maxIdx) {
      overdue.push({ ...f, expected_recall_chapter: expected, overdue_by: maxIdx - expected });
    }
  }
  overdue.sort((a, b) => b.overdue_by - a.overdue_by);
  return { total: rows.length, overdueCount: overdue.length, overdue: overdue.slice(0, 50) };
}

export function setExpectedRecall(novelId, foreshadowId, chapter) {
  db.prepare('UPDATE foreshadowings SET expected_recall_chapter = ? WHERE id = ?').run(chapter, foreshadowId);
}

// ---------- P2-2: 文笔漂移检测 ----------

export function saveDriftScore(novelId, chapterIdx, score, notes) {
  db.prepare('INSERT INTO style_drift_log (novel_id, chapter_index, drift_score, notes) VALUES (?,?,?,?)')
    .run(novelId, chapterIdx, score, notes || '');
}

export function getLatestDriftScore(novelId) {
  return db.prepare('SELECT * FROM style_drift_log WHERE novel_id = ? ORDER BY id DESC LIMIT 1').get(novelId);
}

export async function detectStyleDrift(novelId, currentIdx, config) {
  const chapters = db.prepare("SELECT chapter_index, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novelId);
  if (chapters.length < 10) return null;

  const early = chapters[0];
  const recent = chapters[chapters.length - 1];
  const earlySample = String(early.content).slice(0, 800);
  const recentSample = String(recent.content).slice(0, 800);

  const r = await chat({
    config,
    task: 'analysis',
    messages: [
      { role: 'system', content: '你是文风分析器。对比两段文字的文风差异，输出一个 0-1 的分数（0=完全一致，1=完全不同），并用一句话说明差异。格式：{"score": 0.xx, "notes": "..."}' },
      { role: 'user', content: `早期章节（第${early.chapter_index}章）：\n${earlySample}\n\n最近章节（第${recent.chapter_index}章）：\n${recentSample}` }
    ],
    maxTokens: 200
  }).catch(() => null);

  const text = String(r?.content || '').trim();
  let score = 0;
  let notes = '';
  try {
    const m = text.match(/\{[^}]+\}/);
    if (m) {
      const obj = JSON.parse(m[0]);
      score = Number(obj.score) || 0;
      notes = String(obj.notes || '');
    }
  } catch { /* ignore */ }

  saveDriftScore(novelId, currentIdx, score, notes);
  return { score, notes, earlyChapter: early.chapter_index, recentChapter: recent.chapter_index };
}

// ---------- P3: 时间线管理 ----------

export function saveTimelineEvent(novelId, chapterIdx, storyTime, event) {
  if (!event) return;
  db.prepare('INSERT INTO novel_timeline (novel_id, chapter_index, story_time, event_description) VALUES (?,?,?,?)')
    .run(novelId, chapterIdx, storyTime || '', event);
}

// v1.4.112 千章自适应：20 基线 + 每章/20，封顶 60
export function formatTimelineSummary(novelId, currentIdx) {
  const totalCh = db.prepare('SELECT MAX(chapter_index) m FROM chapters WHERE novel_id = ?').get(novelId)?.m || 0;
  const limit = Math.min(60, 20 + Math.floor(totalCh / 20));
  const rows = db.prepare(`SELECT * FROM novel_timeline WHERE novel_id = ? AND chapter_index < ? ORDER BY chapter_index DESC LIMIT ?`).all(novelId, currentIdx, limit);
  if (!rows.length) return '';
  const lines = rows.reverse().map((r) => {
    const t = r.story_time ? `[${r.story_time}] ` : '';
    return `- 第${r.chapter_index}章 ${t}${r.event_description}`;
  });
  return lines.join('\n');
}

// ---------- 组合：生成前注入 context 的增强记忆块 ----------

export function buildEnhancedMemoryBlock(novelId, currentIdx, opts = {}) {
  const parts = [];

  // P0-1: 分层摘要树。压缩模式（skipHier）下跳过——简报已覆盖全书叙事，
  // 重复注入浪费上下文；结构化的 facts/timeline 块仍然保留。
  if (!opts.skipHier) {
    const hierCtx = buildHierarchicalContext(novelId, currentIdx);
    if (hierCtx) parts.push(`【分层摘要树（按距离自动选取摘要层级）】\n${hierCtx}`);
  }

  // P1-1: 结构化事实
  const factsBlock = formatFactsBlock(novelId, currentIdx);
  if (factsBlock) parts.push(`【硬事实库（角色属性/能力/世界状态，创作时必须遵循，发现矛盾须以最新事实为准）】\n${factsBlock}`);

  // P1-2: 角色时间线（最近 30 条变化）
  const tlBlock = formatTimelineBlock(novelId, currentIdx);
  if (tlBlock) parts.push(`【角色成长轨迹（按时间排列的变化记录）】\n${tlBlock}`);

  // P3: 时间线
  const timeBlock = formatTimelineSummary(novelId, currentIdx);
  if (timeBlock) parts.push(`【故事时间线（故事内时间流逝与关键事件）】\n${timeBlock}`);

  // P2-1: 过期待回收伏笔
  const overdue = getOverdueForeshadowings(novelId, currentIdx);
  if (overdue.length) {
    const lines = overdue.map((f) => `- 第${f.chapter_index}章埋下：${f.content}（预期第${f.expected_recall_chapter}章回收，已逾期！）`);
    parts.push(`【逾期伏笔警告（这些伏笔已超过预期回收章节，本章应优先回收！）】\n${lines.join('\n')}`);
  }

  // P2-2: 文笔漂移
  const drift = getLatestDriftScore(novelId);
  if (drift && drift.drift_score > 0.5) {
    parts.push(`【文风漂移警告（当前漂移分 ${drift.drift_score.toFixed(2)}，请回看早期章节文风，保持一致性）${drift.notes ? '：' + drift.notes : ''}】`);
  }

  return parts.length ? parts.join('\n\n') : '';
}

// ====================================================================
// 质量增强：角色语音 / 小说宪法 / 剧情一致性校验
// ====================================================================

// ---------- 角色语音档案 ----------

export function saveCharacterVoice(novelId, name, voice, chapterIdx) {
  if (!name || !voice) return;
  db.prepare(`INSERT INTO character_voices (novel_id, character_id, character_name, speech_pattern, vocabulary, catchphrases, tone, updated_chapter)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(novel_id, character_name) DO UPDATE SET
                speech_pattern = excluded.speech_pattern,
                vocabulary = excluded.vocabulary,
                catchphrases = excluded.catchphrases,
                tone = excluded.tone,
                updated_chapter = excluded.updated_chapter`)
    .run(novelId, voice.character_id || null, name,
      voice.speech_pattern || '', voice.vocabulary || '',
      voice.catchphrases || '', voice.tone || '', chapterIdx);
}

export function getCharacterVoices(novelId) {
  return db.prepare('SELECT * FROM character_voices WHERE novel_id = ? ORDER BY id').all(novelId);
}

export function formatCharacterVoices(novelId) {
  const rows = getCharacterVoices(novelId);
  if (!rows.length) return '';
  const lines = rows.map((r) => {
    const parts = [r.character_name];
    if (r.speech_pattern) parts.push(`说话方式：${r.speech_pattern}`);
    if (r.vocabulary) parts.push(`惯用词：${r.vocabulary}`);
    if (r.catchphrases) parts.push(`口头禅：${r.catchphrases}`);
    if (r.tone) parts.push(`基调：${r.tone}`);
    return `- ${parts.join('；')}`;
  });
  // 口癖使用纪律（v1.4.106 B7）：口头禅是人物标识不是每章必播——
  // 密集复读口头禅与没有口癖一样出戏，且会触发跨章口癖固化检测
  lines.push('（使用纪律：口头禅/惯用词是人物标识，单个角色每章最多出现 1-2 次，严禁为"强化人设"而让口头禅密集复读；本章未出场或只出场一次的角色，其口头禅禁止出现）');
  return lines.join('\n');
}

// ---------- 小说宪法 ----------

export function getConstitution(novelId) {
  return db.prepare('SELECT constitution FROM novels WHERE id = ?').get(novelId)?.constitution || '';
}

export async function buildConstitution(novelId, config) {
  const novel = db.prepare('SELECT * FROM novels WHERE id = ?').get(novelId);
  if (!novel) return '';
  const characters = db.prepare('SELECT name, role_type, personality, background, description FROM characters WHERE novel_id = ?').all(novelId);
  const facts = getActiveFacts(novelId, null, 1500);
  const keyMoments = db.prepare('SELECT content FROM novel_key_moments WHERE novel_id = ? ORDER BY id DESC LIMIT 30').all(novelId);
  const foreshadowings = db.prepare("SELECT content, chapter_index, status FROM foreshadowings WHERE novel_id = ? AND status = 'open'").all(novelId);
  const voices = getCharacterVoices(novelId);
  const maxCh = db.prepare("SELECT MAX(chapter_index) m FROM chapters WHERE novel_id = ? AND content != ''").get(novelId)?.m || 0;

  const charBlock = characters.map((c) => {
    const v = voices.find((v) => v.character_name === c.name);
    return `${c.name}（${c.role_type}）：${c.personality || ''}${v ? `；说话方式：${v.speech_pattern || ''}${v.catchphrases ? '，口头禅：' + v.catchphrases : ''}` : ''}`;
  }).join('\n');

  const factBlock = facts.map((f) => `${f.subject_name}.${f.fact_key} = ${f.fact_value}（第${f.chapter_index}章）`).join('；');

  const kmBlock = keyMoments.map((m) => m.content).join('；');

  const foresBlock = foreshadowings.map((f) => `${f.content}（第${f.chapter_index}章埋）`).join('；');

  const r = await chat({
    config,
    task: 'analysis',
    messages: [
      { role: 'system', content: NOVEL_CONSTITUTION_BUILD_SYSTEM },
      { role: 'user', content: `请根据以下信息为《${novel.title}》编写宪法。\n\n【类型】${novel.genre}\n【世界观】${novel.world_view || ''}\n【大纲】${novel.outline || ''}\n【已写章节数】${maxCh}\n【文风基准】${novel.style_baseline || ''}\n\n【角色信息】\n${charBlock || '（暂无）'}\n\n【硬事实库】\n${factBlock || '（暂无）'}\n\n【关键剧情事实】\n${kmBlock || '（暂无）'}\n\n【未回收伏笔】\n${foresBlock || '（暂无）'}` }
    ],
    maxTokens: 2000
  }).catch(() => null);

  const text = String(r?.content || '').trim();
  if (text) {
    db.prepare("UPDATE novels SET constitution = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(text, novelId);
  }
  return text;
}

// ---------- 剧情一致性校验 ----------

export async function checkPlotConsistency(novelId, chapterIdx, chapterText, config) {
  const novel = db.prepare('SELECT title, genre, world_view, outline, concept FROM novels WHERE id = ?').get(novelId);
  if (!novel) return { issues: [], overall_consistency: 'consistent' };
  const facts = getActiveFacts(novelId, null, 1500);
  const keyMoments = db.prepare('SELECT content FROM novel_key_moments WHERE novel_id = ? ORDER BY id DESC LIMIT 20').all(novelId);
  const voices = getCharacterVoices(novelId);
  const characters = db.prepare('SELECT name, personality, role_type FROM characters WHERE novel_id = ?').all(novelId);

  const factBlock = facts.map((f) => `${f.subject_name}.${f.fact_key} = ${f.fact_value}（第${f.chapter_index}章）`).join('；');
  const kmBlock = keyMoments.map((m) => m.content).join('；');
  const voiceBlock = voices.map((v) => `${v.character_name}：${v.speech_pattern || ''}${v.catchphrases ? '（口头禅：' + v.catchphrases + '）' : ''}`).join('；');
  const charBlock = characters.map((c) => `${c.name}（${c.role_type}）：${c.personality || ''}`).join('\n');

  const r = await chat({
    config,
    task: 'analysis',
    messages: [
      { role: 'system', content: PLOT_CONSISTENCY_CHECK_SYSTEM },
      { role: 'user', content: `【作品】《${novel.title}》${novel.genre}\n【世界观】${novel.world_view || ''}\n\n【灵感设定（穿越/重生/金手指判定依据）】\n${String(novel.concept || '').slice(0, 400) || '（暂无）'}\n\n【角色设定】\n${charBlock || '（暂无）'}\n\n【角色语音档案】\n${voiceBlock || '（暂无）'}\n\n【硬事实库】\n${factBlock || '（暂无）'}\n\n【关键剧情事实】\n${kmBlock || '（暂无）'}\n\n【本章正文（第${chapterIdx}章）】\n${sampleChapterForCheck(String(chapterText))}` }
    ],
    maxTokens: 1500
  }).catch(() => null);

  const result = extractJsonSafe(r?.content);
  return result || { issues: [], overall_consistency: 'consistent' };
}

function extractJsonSafe(text) {
  // 委托 prompts.extractJson：其已覆盖 think 标签剥离/围栏/截断自愈/引号修复等全部健壮性逻辑
  return extractJson(text);
}

// ---------- 记忆一致性校验（正文 vs 记忆库） ----------
// checkPlotConsistency 是"章内逻辑"审查（因果/时空/常理），本函数是"跨章记忆"审查：
// 把硬事实库/角色档案/角色状态快照/剧情日志/时间线五路记忆与本章正文对照，
// 拦截超长连载的记忆错乱（设定参数被改、断腿健步如飞、关系阶段跳变）。
export async function checkMemoryConsistency(novelId, chapterIdx, chapterText, config) {
  const novel = db.prepare('SELECT title, genre FROM novels WHERE id = ?').get(novelId);
  if (!novel) return { conflicts: [], overall: 'consistent' };
  const s = String(chapterText || '');
  if (s.length < 500) return { conflicts: [], overall: 'consistent' };

  const facts = getActiveFacts(novelId, chapterIdx).slice(-40);
  const profiles = db.prepare('SELECT char_name, profile FROM novel_character_profiles WHERE novel_id = ?').all(novelId).slice(0, 12);
  const states = db.prepare('SELECT chapter_index, states FROM character_states WHERE novel_id = ? AND chapter_index < ? ORDER BY chapter_index DESC LIMIT 1').get(novelId, chapterIdx);
  const storyLog = buildStoryLogBlock(novel, chapterIdx, 2500);
  const timeline = formatTimelineSummary(novelId, chapterIdx);

  const factBlock = facts.length
    ? facts.map((f) => `- ${f.subject_name}.${f.fact_key} = ${f.fact_value}（第${f.chapter_index}章确立）`).join('\n')
    : '';
  const profileBlock = profiles.length ? profiles.map((p) => `- ${p.char_name}：${p.profile}`).join('\n') : '';
  let stateBlock = '';
  if (states) {
    try {
      const list = JSON.parse(states.states);
      if (Array.isArray(list) && list.length) {
        stateBlock = list.map((x) => `- ${x.name}：${x.changes || ''}`).join('\n') + `\n（截至第${states.chapter_index}章末）`;
      }
    } catch { /* 忽略解析失败 */ }
  }
  if (!factBlock && !profileBlock && !stateBlock && !storyLog && !timeline) {
    // 记忆库全空（前 1-2 章）无可对照，直接放行
    return { conflicts: [], overall: 'consistent' };
  }

  const r = await chat({
    config,
    task: 'analysis',
    messages: [
      { role: 'system', content: MEMORY_CONSISTENCY_CHECK_SYSTEM },
      { role: 'user', content: `【作品】《${novel.title}》${novel.genre || ''}\n【本章】第${chapterIdx}章\n\n【硬事实库（前文已确立的设定参数）】\n${factBlock || '（暂无）'}\n\n【角色档案（性格核心）】\n${profileBlock || '（暂无）'}\n\n【角色当前状态快照】\n${stateBlock || '（暂无）'}\n\n【剧情日志（已发生剧情）】\n${storyLog || '（暂无）'}\n\n【故事时间线】\n${timeline || '（暂无）'}\n\n【本章正文（第${chapterIdx}章）】\n${sampleChapterForCheck(s)}` }
    ],
    maxTokens: 1500
  }).catch(() => null);

  const result = extractJsonSafe(r?.content) || {};
  return {
    conflicts: Array.isArray(result.conflicts) ? result.conflicts.filter((c) => c && c.description) : [],
    overall: result.overall || 'consistent'
  };
}

// 记忆校验正文抽样：开头 2000 + 中段抽样 + 结尾 800，控制 token 同时覆盖全章
function sampleChapterForCheck(text) {
  const total = text.length;
  if (total <= 3500) return text;
  const midCount = 2;
  const midLen = 900;
  const pieces = [text.slice(0, 2000)];
  for (let i = 0; i < midCount; i++) {
    const start = Math.floor(((i + 0.5) / midCount) * (total - 2800)) + 1400;
    pieces.push(text.slice(start, start + midLen));
  }
  pieces.push(text.slice(-800));
  return pieces.join('\n\n……（中略）……\n\n');
}

// ---------- 全书剧情日志：每章一行确定性剧情档案（防失忆/防剧情漂移） ----------
// 文件「剧情日志.txt」位于小说文件夹下，与大纲、细纲、世界观并列作为生成时的注入源。
// 规则：生成第 N 章时只注入第 1..N-1 章的剧情行；保存/重新生成第 N 章后覆盖第 N 章那一行，
// 后续生成始终以最新正典剧情为准，避免重新生成后新旧剧情混杂。

const STORY_LOG_HEADER = '【全书剧情日志（每章一行；重新生成某章后该行会自动覆盖）】';

function isPlaceholderSummary(s) {
  const t = String(s || '');
  return !t.trim() || t.includes('自动生成占位') || t.includes('根据大纲推进剧情');
}

function storyLogLine(idx, title, summary) {
  const oneLine = String(summary || '').replace(/\s+/g, ' ').trim();
  const cleanTitle = String(title || '').trim().replace(/^第\s*[0-9零一二三四五六七八九十百千万两〇]+\s*章\s*/, '');
  return `第${idx}章 ${cleanTitle || '未命名'}：${oneLine}`;
}

// 首次访问时从数据库初始化日志文件（已有正文的章节全部补录）
export function initStoryLogIfNeeded(novel) {
  const existing = readStoryLogFile(novel);
  if (existing && existing.trim()) return existing;
  const rows = db.prepare(
    "SELECT chapter_index, title, summary, content FROM chapters WHERE novel_id = ? AND content IS NOT NULL AND content != '' ORDER BY chapter_index"
  ).all(novel.id);
  const lines = [STORY_LOG_HEADER];
  for (const r of rows) {
    let sum = r.summary;
    if (isPlaceholderSummary(sum)) {
      // 摘要缺失或为占位文案时用正文开头兜底，保证日志行有实际剧情信息
      sum = String(r.content || '').replace(/\s+/g, '').slice(0, 120);
    }
    if (!sum) continue;
    lines.push(storyLogLine(r.chapter_index, r.title, sum));
  }
  const text = lines.join('\n') + '\n';
  writeStoryLogFile(novel, text);
  return text;
}

// 章节保存/重新生成后覆盖该章日志行（保持章节顺序插入）
export function upsertStoryLogEntry(novel, idx, title, summary) {
  if (!novel || !idx || idx < 1) return false;
  if (!summary || isPlaceholderSummary(summary)) return false;
  const text = initStoryLogIfNeeded(novel);
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  const line = storyLogLine(idx, title, summary);
  const kept = lines.filter((l) => !new RegExp(`^第${idx}章\\s`).test(l));
  // 按章节序号插入到正确位置（顺序生成时等价于追加末尾）
  let insertAt = kept.length;
  for (let i = 1; i < kept.length; i++) {
    const m = kept[i].match(/^第(\d+)章/);
    if (m && Number(m[1]) > idx) { insertAt = i; break; }
  }
  kept.splice(insertAt, 0, line);
  writeStoryLogFile(novel, kept.join('\n') + '\n');
  return true;
}

// 删除章节时同步移除该章日志行
export function removeStoryLogEntry(novel, idx) {
  if (!novel || !idx || idx < 1) return false;
  const text = readStoryLogFile(novel);
  if (!text) return false;
  const kept = text.split('\n').filter((l) => l.trim() !== '' && !new RegExp(`^第${idx}章\\s`).test(l));
  writeStoryLogFile(novel, kept.join('\n') + '\n');
  return true;
}

// 组装注入块：仅保留第 beforeIdx 章之前的剧情行；超出预算时从最早章节开始丢（最近剧情对衔接最关键）
export function buildStoryLogBlock(novel, beforeIdx, budgetTokens) {
  if (!novel) return '';
  const text = initStoryLogIfNeeded(novel);
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  if (lines.length <= 1) return '';
  const body = lines.slice(1).filter((l) => {
    const m = l.match(/^第(\d+)章/);
    return m && Number(m[1]) < (beforeIdx || 1);
  });
  if (!body.length) return '';
  let kept = body;
  if (budgetTokens && budgetTokens > 0) {
    let total = 0;
    kept = [];
    for (let i = body.length - 1; i >= 0; i--) {
      const t = estimateTokens(body[i]) + 1;
      if (total + t > budgetTokens && kept.length) break;
      total += t;
      kept.unshift(body[i]);
    }
  }
  return `【全书剧情日志（第1章至第${(beforeIdx || 1) - 1}章已发生剧情，每章一条。创作本章必须严格承接其走向，不得与已发生剧情矛盾或重复叙述）】\n${kept.join('\n')}`;
}

// ---------- v1.4.112: 千章记忆归档（防表膨胀拖慢查询，删除前先归档可恢复） ----------

function archiveRows(table, novelId, rows) {
  if (!rows.length) return 0;
  const ins = db.prepare('INSERT INTO memory_archive (novel_id, source_table, source_id, payload, archived_at) VALUES (?,?,?,?,?)');
  db.exec('BEGIN');
  try {
    for (const r of rows) ins.run(novelId, table, r.id, JSON.stringify(r), new Date().toISOString());
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return rows.length;
}

function deleteRows(table, rows) {
  if (!rows.length) return;
  const del = db.prepare(`DELETE FROM ${table} WHERE id = ?`);
  db.exec('BEGIN');
  try {
    for (const r of rows) del.run(r.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// 废弃事实归档：superseded_by=-1 的旧行 > 5000 时，把最老的 2000 条移入 memory_archive
export function pruneSupersededFacts(novelId) {
  const cnt = db.prepare("SELECT COUNT(*) c FROM novel_facts WHERE novel_id = ? AND superseded_by IS NOT NULL").get(novelId)?.c || 0;
  if (cnt <= 5000) return 0;
  const rows = db.prepare("SELECT * FROM novel_facts WHERE novel_id = ? AND superseded_by IS NOT NULL ORDER BY id LIMIT 2000").all(novelId);
  const n = archiveRows('novel_facts', novelId, rows);
  deleteRows('novel_facts', rows);
  return n;
}

// 角色时间线归档：每个角色保留最新 KEEP 条，更早的移入归档表
export function pruneCharacterTimeline(novelId, keep = 40) {
  const chars = db.prepare('SELECT DISTINCT character_id FROM character_timeline WHERE novel_id = ? AND character_id IS NOT NULL').all(novelId);
  let total = 0;
  for (const { character_id } of chars) {
    const cnt = db.prepare('SELECT COUNT(*) c FROM character_timeline WHERE novel_id = ? AND character_id = ?').get(novelId, character_id)?.c || 0;
    if (cnt <= keep) continue;
    const rows = db.prepare('SELECT * FROM character_timeline WHERE novel_id = ? AND character_id = ? ORDER BY id DESC LIMIT -1 OFFSET ?')
      .all(novelId, character_id, keep);
    total += archiveRows('character_timeline', novelId, rows);
    deleteRows('character_timeline', rows);
  }
  return total;
}

// 故事时间线归档：> 3000 条时把最老 1000 条移入归档表
export function pruneNovelTimeline(novelId) {
  const cnt = db.prepare('SELECT COUNT(*) c FROM novel_timeline WHERE novel_id = ?').get(novelId)?.c || 0;
  if (cnt <= 3000) return 0;
  const rows = db.prepare('SELECT * FROM novel_timeline WHERE novel_id = ? ORDER BY id LIMIT 1000').all(novelId);
  const n = archiveRows('novel_timeline', novelId, rows);
  deleteRows('novel_timeline', rows);
  return n;
}

// 归档维护总入口：每 50 章触发一次（调用方控制频率）
export function pruneMemoryTables(novelId) {
  return {
    facts: pruneSupersededFacts(novelId),
    characterTimeline: pruneCharacterTimeline(novelId),
    timeline: pruneNovelTimeline(novelId)
  };
}
