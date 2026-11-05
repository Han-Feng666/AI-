import { db } from './db.js';
import { scrubNames } from './lib.js';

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
        stmt.run(corpusId, i, c, '', '');
      } else {
        stmt.run(corpusId, c.slice_index ?? i, c.text, JSON.stringify(c.scene_tags || []), c.keywords || '');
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
  return names.filter((n) => String(n || '').trim().length >= 2);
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
    return result.trim();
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
  return result.trim();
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


