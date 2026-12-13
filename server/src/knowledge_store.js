import { db } from './db.js';
import { scrubNames } from './lib.js';
import { toSimplified } from './t2s.js';

/**
 * 知识学习库管理 — 导入小说 txt，LLM 学习文笔/剧情/逻辑/世界观/人物塑造
 */

export function createCorpus({ title, genre, author, sourceFilename }) {
  const ins = db.prepare(
    'INSERT INTO knowledge_corpora (title, genre, author, source_filename, status) VALUES (?,?,?,?,?)'
  ).run(
    String(title || sourceFilename || '未命名').trim(),
    String(genre || '').trim(),
    String(author || '').trim(),
    String(sourceFilename || '').trim(),
    'pending'
  );
  return ins.lastInsertRowid;
}

export function getCorpus(id) {
  return db.prepare('SELECT * FROM knowledge_corpora WHERE id = ?').get(id);
}

export function listCorpora(genre) {
  if (genre) {
    return db.prepare(
      "SELECT id, title, genre, author, total_words, status, learned_at, created_at FROM knowledge_corpora WHERE genre LIKE ? ORDER BY created_at DESC"
    ).all(`%${genre}%`);
  }
  return db.prepare(
    'SELECT id, title, genre, author, total_words, status, learned_at, created_at FROM knowledge_corpora ORDER BY created_at DESC'
  ).all();
}

export function deleteCorpus(id) {
  // 级联清理样本切片：只删 corpora 行会留下孤儿 samples，
  // 之后 getCorpusTagStats/retrieveFromSlices 按 corpus_id 检索会扫到死数据
  db.prepare('DELETE FROM knowledge_samples WHERE corpus_id = ?').run(id);
  db.prepare('DELETE FROM knowledge_chunk_craft WHERE corpus_id = ?').run(id);
  db.prepare('DELETE FROM knowledge_corpora WHERE id = ?').run(id);
}

export function updateCorpusStatus(id, status, extra = {}) {
  const sets = ['status = ?'];
  const vals = [status];
  if (extra.analysis !== undefined) { sets.push('analysis = ?'); vals.push(extra.analysis); }
  if (extra.totalWords !== undefined) { sets.push('total_words = ?'); vals.push(extra.totalWords); }
  if (extra.learnedAt !== undefined) { sets.push('learned_at = ?'); vals.push(extra.learnedAt); }
  if (extra.title !== undefined) { sets.push('title = ?'); vals.push(extra.title); }
  vals.push(id);
  db.prepare(`UPDATE knowledge_corpora SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...vals);
}

export function saveSamples(corpusId, chunks) {
  const stmt = db.prepare('INSERT INTO knowledge_samples (corpus_id, chunk_index, text, scene_tags, keywords) VALUES (?,?,?,?,?)');
  // 使用 exec 包裹事务，确保数据完整性
  db.exec('BEGIN');
  try {
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (typeof c === 'string') {
        stmt.run(corpusId, i, toSimplified(c), '', '');
      } else {
        stmt.run(corpusId, c.slice_index ?? i, toSimplified(c.text), JSON.stringify(c.scene_tags || []), c.keywords || '');
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function clearSamples(corpusId) {
  db.prepare('DELETE FROM knowledge_samples WHERE corpus_id = ?').run(corpusId);
}

export function updateSampleTags(corpusId, sliceIndex, sceneTags) {
  db.prepare('UPDATE knowledge_samples SET scene_tags = ? WHERE corpus_id = ? AND chunk_index = ?')
    .run(JSON.stringify(sceneTags || []), corpusId, sliceIndex);
}

export function setCorpusTagStatus(corpusId, status) {
  db.prepare("UPDATE knowledge_corpora SET tag_status = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(status, corpusId);
}

export function getSamples(corpusId, limit = 0) {
  const sql = limit > 0
    ? 'SELECT chunk_index, text FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index LIMIT ?'
    : 'SELECT chunk_index, text FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index';
  return limit > 0
    ? db.prepare(sql).all(corpusId, limit)
    : db.prepare(sql).all(corpusId);
}

// v1.4.153（用户实报"导入了小说进知识库但 AI 不知道剧情"）：剧情脉络采样——
// 开头/中段/近结尾各取一片段（默认 3 点×500 字），让方案阶段对整本书的剧情走向
// 有可感知的骨架（文风/结构参考走 getSampleSnippets 均匀 12 点，剧情脉络走这里）
export function getPlotArcSamples(corpusId, { points = 3, perPoint = 500 } = {}) {
  const rows = db.prepare('SELECT chunk_index, text FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index').all(corpusId);
  if (!rows.length) return '';
  const out = [];
  for (let i = 0; i < points; i++) {
    let idx;
    if (i === 0) idx = 0;
    else if (i === points - 1) idx = rows.length - 1;
    else idx = Math.min(rows.length - 1, Math.round((i / (points - 1)) * (rows.length - 1)));
    const seg = String(rows[idx]?.text || '').replace(/\s+/g, ' ').trim().slice(0, perPoint);
    if (!seg) continue;
    const label = i === 0 ? '开头' : (i === points - 1 ? '近结尾' : '中段');
    out.push(`【${label}片段】${seg}`);
  }
  return toSimplified(out.join('\n'));
}

export function getCorpusAnalysis(id) {
  const row = db.prepare('SELECT analysis FROM knowledge_corpora WHERE id = ?').get(id);
  return row?.analysis || '';
}

/**
 * 按题材获取已学习知识库的分析摘要（注入 prompt 用）
 */
export function getKnowledgeByGenres(genres, limit = 3) {
  if (!genres || !genres.length) return [];
  const conditions = genres.map(() => 'genre LIKE ? ESCAPE \'\\\'').join(' OR ');
  // 转义 LIKE 通配符，防止用户输入 % 或 _ 触发非预期匹配
  const params = genres.map((g) => `%${String(g).replace(/[\\%_]/g, (c) => '\\' + c)}%`);
  const rows = db.prepare(
    `SELECT id, title, genre, analysis, total_words FROM knowledge_corpora WHERE status = 'learned' AND (${conditions}) ORDER BY total_words DESC LIMIT ?`
  ).all(...params, limit);
  return rows;
}

/**
 * v1.4.150 灵感生成直通注入：用户在灵感页勾选的知识库按 id 精确取回
 * （点名优先于题材自动匹配——仿写对象必须进来，匹配不上不能静默丢弃）。
 */
export function getKnowledgeByIds(ids) {
  if (!ids || !ids.length) return [];
  const placeholders = ids.map(() => '?').join(',');
  return db.prepare(
    `SELECT id, title, genre, analysis, total_words FROM knowledge_corpora WHERE id IN (${placeholders}) AND status = 'learned'`
  ).all(...ids);
}

/**
 * v1.4.111 从知识库学习结果提取原作人物名/称谓黑名单（analysis JSON 的 characters 字段）。
 * 用于生成阶段的人物隔离铁律：情节/世界观/地名/势力可参考，人物名严禁使用
 */
export function getCorpusBorrowedNames(corporaIds) {
  if (!corporaIds || !corporaIds.length) return [];
  const ids = Array.isArray(corporaIds) ? corporaIds : String(corporaIds).split(',').filter(Boolean);
  if (!ids.length) return [];
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(
    `SELECT analysis FROM knowledge_corpora WHERE id IN (${placeholders}) AND status = 'learned'`
  ).all(...ids);
  const names = [];
  for (const r of rows) {
    try {
      let parsed = JSON.parse(r.analysis || '');
      if (parsed && typeof parsed === 'object' && parsed.object && typeof parsed.object === 'object') parsed = parsed.object;
      if (parsed && Array.isArray(parsed.characters)) names.push(...parsed.characters);
    } catch { /* analysis 纯文本或为空 */ }
  }
  // v1.4.154 繁体源书隔离名单简体化：繁体人名扫不中简体生成文本（蕭炎≠萧炎），
  // 名单出口统一转简体，隔离铁律对繁体源书同样生效
  return names.map((n) => toSimplified(String(n || '').trim())).filter((n) => n.length >= 2);
}

/**
 * 组装知识注入块（供方案生成/章节生成 prompt 使用）
 * 输出具体可操作的写作规则，而非抽象分析
 * v1.4.109：加 maxChars 上限——多库同时注入时全量 analysis 会撑爆上下文
 */
export function formatKnowledgeBlock(corporaIds, maxChars = 4000) {
  if (!corporaIds || !corporaIds.length) return '';
  const ids = Array.isArray(corporaIds) ? corporaIds : String(corporaIds).split(',').filter(Boolean);
  if (!ids.length) return '';
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(
    `SELECT id, title, genre, analysis, total_words FROM knowledge_corpora WHERE id IN (${placeholders}) AND status = 'learned'`
  ).all(...ids);
  if (!rows.length) return '';
  const blocks = rows.map((r, i) => {
    let analysis = r.analysis || '';
    let examples = '';
    try {
      let parsed = JSON.parse(analysis);
      // 兼容 {"object": {...}} 包装结构；注意 typeof null === 'object'，
      // 必须显式排除 null，否则 parsed 被置 null 后所有字段读取失败
      if (parsed && typeof parsed === 'object' && parsed.object && typeof parsed.object === 'object') {
        parsed = parsed.object;
      }
      if (parsed && typeof parsed === 'object') {
        // v1.4.111 人名清洗：分析字段与范文片段里的原作人名/称谓替换为"原作角色N"，
        // 输入侧断掉人名泄漏（characters 字段本身不渲染，仅供黑名单）
        const borrowed = Array.isArray(parsed.characters) ? parsed.characters : [];
        const scrub = (s) => (borrowed.length ? scrubNames(s, borrowed) : s);
        const parts = [];
        if (parsed.writing_style) parts.push(`文笔：${scrub(parsed.writing_style)}`);
        if (parsed.plot_patterns) parts.push(`剧情：${scrub(parsed.plot_patterns)}`);
        if (parsed.logic_rules) parts.push(`逻辑：${scrub(parsed.logic_rules)}`);
        if (parsed.worldview) parts.push(`世界观：${scrub(parsed.worldview)}`);
        if (parsed.character_craft) parts.push(`人物：${scrub(parsed.character_craft)}`);
        if (parsed.scene_patterns) parts.push(`场景：${scrub(parsed.scene_patterns)}`);
        // v1.4.131 新增 3 个结构技法维度——学习库"吃透"参考书的核心：
        // 过渡怎么接、伏笔怎么埋怎么收、节奏怎么张弛，方案/正文生成时直接可操作
        if (parsed.transition_craft) parts.push(`过渡：${scrub(parsed.transition_craft)}`);
        if (parsed.foreshadowing) parts.push(`伏笔：${scrub(parsed.foreshadowing)}`);
        if (parsed.pacing_rhythm) parts.push(`节奏：${scrub(parsed.pacing_rhythm)}`);
        if (parsed.replicable_techniques) parts.push(`技法：${scrub(parsed.replicable_techniques)}`);
        if (parsed.concrete_examples) parts.push(`范文：${scrub(parsed.concrete_examples)}`);
        analysis = parts.join('\n');
        if (parsed.concrete_examples) examples = scrub(parsed.concrete_examples);
      }
    } catch { /* analysis 本身就是纯文本 */ }
    return `【参考作品 ${i+1}】《${r.title}》（${r.genre}）\n${analysis}${examples ? '\n' + examples : ''}`;
  });
  // v1.4.109：总长上限控制——按库顺序逐个装入，超出 maxChars 的库截断尾块
  const out = [];
  let total = 0;
  for (const block of blocks) {
    const room = maxChars - total;
    if (room <= 0) break;
    out.push(block.length > room ? block.slice(0, room) + '…' : block);
    total += Math.min(block.length, room);
  }
  return `\n\n【学习库：参考作品写作经验（模仿其写法，禁止照搬人物/情节）】\n${out.join('\n\n')}`;
}

/**
 * 获取知识库样本片段（供文风样本注入的回退路径）：按顺序填充至 maxChars
 * v1.4.109：支持 query 关键词加权——按样本 keywords 字段命中数降序取样，
 * 让回退注入也带上场景相关性（原来是纯顺序取样，命中场景与本章无关）
 */
export function getSampleSnippets(corpusId, maxChars = 6000, query = '') {
  const rows = getSamples(corpusId);
  if (!rows.length) return '';
  const kw = String(query || '').replace(/\s+/g, ' ').split(' ').filter((w) => w.length >= 2);
  if (kw.length) {
    const scored = rows.map((r) => {
      const blob = r.text + ' ' + (r.keywords || '');
      let hits = 0;
      for (const w of kw) { let from = 0; while ((from = blob.indexOf(w, from)) !== -1) { hits++; from += w.length; } }
      return { r, hits };
    });
    scored.sort((a, b) => b.hits - a.hits);
    let result = '';
    for (const { r } of scored) {
      if (result.length >= maxChars) break;
      const t = String(r.text || '');
      result += t.slice(0, maxChars - result.length) + '\n\n';
    }
    return toSimplified(result.trim());
  }
  // v1.4.130 无 query 时均匀散布采样：原实现按 chunk_index 顺序装满即停，
  // 正文/方案生成的知识样本永远只取书的开头（一本 200 章的书只"参考"了第 1 章）——
  // "导入学习了但生成毫无体现"的静默失败源。改为全书均匀取 12 个采样点，
  // 每点装等分预算（文风/结构参考 150 字级片段足够，剧情参考另有 plotRefs 通道）
  const take = Math.min(rows.length, 12);
  const spread = Array.from({ length: take }, (_, i) => rows[Math.floor((i * (rows.length - 1)) / Math.max(1, take - 1))]);
  const per = Math.max(120, Math.floor(maxChars / take));
  let result = '';
  for (const r of spread) {
    result += String(r.text || '').slice(0, per) + '\n\n';
    if (result.length >= maxChars) break;
  }
  return toSimplified(result.trim());
}

/**
 * 用户手动勾选但尚未学习完成的语料标题（使用端可见性，v1.4.130）：
 * formatKnowledgeBlock 按 status='learned' 过滤是静默的——用户勾了一个
 * 学习失败/仍在学习中的库，生成时什么都没注入且没有任何提示，
 * 体感"学习库没用"。此助手供生成路由显式提示哪些库被跳过了。
 */
export function getUnlearnedCorporaTitles(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger);
  if (!list.length) return [];
  const placeholders = list.map(() => '?').join(',');
  return db.prepare(`SELECT title FROM knowledge_corpora WHERE id IN (${placeholders}) AND status != 'learned'`)
    .all(...list)
    .map((r) => String(r.title || ''))
    .filter(Boolean);
}

// ===== v1.4.132 逐块章法入库（一手章法示范通道） =====
// v1.4.131 块分析的 11 维结构数据（过渡/伏笔/节奏，含原句引用）此前用完即弃——
// 综合报告是全书的"平均概括"，生成端拿不到"参考书在同类场景实际怎么写"的一手
// 示范。此组函数把每块的结构维度落库，生成时按场景检索注入一手章法。
const CRAFT_FIELDS = ['scene_patterns', 'transition_craft', 'foreshadowing', 'pacing_rhythm', 'replicable_techniques'];

export function saveChunkCraftRows(corpusId, rows) {
  db.prepare('DELETE FROM knowledge_chunk_craft WHERE corpus_id = ?').run(corpusId);
  // v1.4.135：存全 11 维（+characters）——章法检索只用结构 5 维，
  // 风格库衍生需要全维度做 15 维综合的原料
  const ins = db.prepare(
    'INSERT INTO knowledge_chunk_craft (corpus_id, chunk_index, writing_style, plot_patterns, logic_rules, worldview, character_craft, scene_patterns, transition_craft, foreshadowing, pacing_rhythm, replicable_techniques, concrete_examples, characters) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  for (const r of (rows || [])) {
    if (!r || typeof r !== 'object') continue;
    // 空壳行不入库：6 个结构字段全无实质内容（"本段无"式回答也算无）
    const hasAny = CRAFT_FIELDS.some((k) => {
      const s = String(r[k] || '').trim();
      return s.length >= 10 && !/^(本段无|无|暂无|没有)/.test(s);
    });
    if (!hasAny) continue;
    try {
      ins.run(corpusId,
        Number.isFinite(Number(r.chunk_index)) ? Number(r.chunk_index) : 0,
        String(r.writing_style || ''), String(r.plot_patterns || ''), String(r.logic_rules || ''),
        String(r.worldview || ''), String(r.character_craft || ''),
        String(r.scene_patterns || ''), String(r.transition_craft || ''), String(r.foreshadowing || ''),
        String(r.pacing_rhythm || ''), String(r.replicable_techniques || ''), String(r.concrete_examples || ''),
        JSON.stringify(Array.isArray(r.characters) ? r.characters : []));
    } catch { /* 单行失败不阻塞整库 */ }
  }
}

export function getChunkCraftBlock(corporaIds, opts = {}) {
  const maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : 2400;
  const ids = (Array.isArray(corporaIds) ? corporaIds : String(corporaIds).split(',').filter(Boolean))
    .map(Number).filter(Number.isInteger);
  if (!ids.length) return '';
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.prepare(
    `SELECT c.*, k.title FROM knowledge_chunk_craft c JOIN knowledge_corpora k ON k.id = c.corpus_id WHERE c.corpus_id IN (${placeholders})`
  ).all(...ids);
  if (!rows.length) return '';
  const kw = String(opts.query || '').replace(/\s+/g, ' ').split(' ').filter((w) => w.length >= 2);
  let picked;
  if (kw.length) {
    // 场景感知检索：按关键词命中计数排序，取前 6 块（正文生成时带章节标题/概要）
    const scored = rows.map((r) => {
      const blob = `${r.scene_patterns} ${r.transition_craft} ${r.foreshadowing} ${r.pacing_rhythm} ${r.replicable_techniques}`;
      let hits = 0;
      for (const w of kw) { let from = 0; while ((from = blob.indexOf(w, from)) !== -1) { hits++; from += w.length; } }
      return { r, hits };
    }).sort((a, b) => b.hits - a.hits);
    picked = scored.slice(0, 6).map((x) => x.r);
  } else {
    // 无 query（方案阶段）：每库均匀取 3 块，呈现全书章法分布
    const byCorpus = new Map();
    for (const r of rows) {
      if (!byCorpus.has(r.corpus_id)) byCorpus.set(r.corpus_id, []);
      byCorpus.get(r.corpus_id).push(r);
    }
    picked = [];
    for (const list of byCorpus.values()) {
      const take = Math.min(3, list.length);
      for (let i = 0; i < take; i++) picked.push(list[Math.floor((i * (list.length - 1)) / Math.max(1, take - 1))]);
    }
  }
  const lines = [];
  let total = 0;
  for (const r of picked) {
    let borrowed = [];
    try { borrowed = JSON.parse(r.characters || '[]'); } catch { /* 解析失败不清洗 */ }
    const scrub = (s) => (borrowed.length ? scrubNames(s, borrowed) : s);
    const fields = [];
    const pushField = (label, v) => {
      const s = String(v || '').trim();
      if (!s || s.length < 10 || /^(本段无|无|暂无|没有)/.test(s)) return;
      fields.push(`${label}：${scrub(s).slice(0, 90)}`);
    };
    pushField('场景', r.scene_patterns);
    pushField('过渡', r.transition_craft);
    pushField('伏笔', r.foreshadowing);
    pushField('节奏', r.pacing_rhythm);
    pushField('技法', r.replicable_techniques);
    if (!fields.length) continue;
    const line = `◆ 《${r.title || '参考作品'}》第${Number(r.chunk_index) + 1}段：${fields.join('｜')}`;
    if (total + line.length > maxChars) break;
    lines.push(line);
    total += line.length;
  }
  if (!lines.length) return '';
  return `【参考作品章法示范（一手拆解：该书在同类场景的实际写法，含手法引用。仅学习其手法；人物名/称谓严禁使用，地名可复用，情节可借鉴其冲突与节奏骨架但须改编场景与因果，不得原样照搬事件组合）】\n${lines.join('\n')}`;
}

/**
 * 知识库场景标签分布统计（详情页展示用）
 * v1.4.109：返回降序数组 [{tag, count}]，前端直接按序渲染；
 * （此前曾误改为对象形态导致前端 tagStats.length 判断失效、分布块永不显示）
 */
export function getCorpusTagStats(corpusId) {
  const rows = db.prepare('SELECT scene_tags FROM knowledge_samples WHERE corpus_id = ?').all(corpusId);
  const stats = {};
  let tagged = 0;
  for (const r of rows) {
    try {
      const tags = JSON.parse(r.scene_tags || '[]');
      if (tags.length) tagged++;
      for (const t of tags) stats[t] = (stats[t] || 0) + 1;
    } catch { /* 忽略损坏数据 */ }
  }
  const distribution = Object.entries(stats)
    .sort((a, b) => b[1] - a[1])
    .map(([tag, count]) => ({ tag, count }));
  return { total: rows.length, tagged, distribution };
}

/**
 * 从小说获取关联的知识库 IDs
 */
export function getNovelKnowledgeIds(novel) {
  const raw = novel?.knowledge_corpus_ids || '';
  if (!raw) return [];
  return String(raw).split(',').filter(Boolean).map(Number);
}


