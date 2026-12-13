// v1.5.0 插件市场：多市场源管理 / 索引拉取校验 / 镜像下载 / 四类插件校验落库 / 安装登记 / 更新卸载
// 设计要点：
// - prompts.js 保持纯函数：本模块不 import prompts，毒点规则落 poison_rules 表，
//   检测端由 routes.js 经 poison_store.getEnabledPluginPoisonRules() 以 extraRules 传入
// - 内置毒点检测行为与 v1.4.162 完全一致（extraRules 缺省时零差分）
// - 出站请求强制 http/https + 拒内网环回（SSRF），单文件 20s 超时 / 20MB 上限
import { db } from './db.js';
import { parseSkillFile } from './skill_parser.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;
const PLUGIN_TYPES = ['technique', 'style', 'poison', 'knowledge'];

// v1.5.1 内置离线市场：随软件分发的官方插件仓库（server/market/），
// 不联网开箱即用；GitHub 官方源仍保留（发布后自动可用）
export const LOCAL_MARKET_URL = 'local://builtin';
const __pluginDir = path.dirname(fileURLToPath(import.meta.url));
const localMarketDir = path.join(__pluginDir, '..', 'market');

function isLocalSource(source) {
  return source && source.url === LOCAL_MARKET_URL;
}

function readLocalIndex() {
  try {
    return { text: fs.readFileSync(path.join(localMarketDir, 'market.json'), 'utf8') };
  } catch {
    return { error: '内置市场文件缺失（安装包损坏）' };
  }
}

// ---------- 出站 URL 安全校验（SSRF 防护） ----------
export function isSafeRemoteUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = u.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h === '[::1]') return false;
  if (/^10\.\d+\.\d+\.\d+$/.test(h)) return false;
  if (/^192\.168\.\d+\.\d+$/.test(h)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)) return false;
  if (/^169\.254\.\d+\.\d+$/.test(h)) return false;
  return true;
}

// ---------- 源地址归一 ----------
// GitHub 仓库 URL -> raw market.json；已指向 json 直链则原样
export function normalizeSourceUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return { error: '请填写源地址' };
  if (/^local:/i.test(s)) return { error: '内置市场源不可手动添加（已默认存在）' };
  // https://github.com/{owner}/{repo}（可带 /tree/{branch}）-> raw market.json
  let m = s.match(/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([\w.-]+))?(?:\/)?$/i);
  if (m) {
    const branch = m[3] || 'main';
    return { url: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${branch}/market.json` };
  }
  // gitee 仓库同款
  m = s.match(/^https?:\/\/gitee\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/)?$/i);
  if (m) return { url: `https://gitee.com/${m[1]}/${m[2]}/raw/main/market.json` };
  if (!isSafeRemoteUrl(s)) return { error: '源地址不合法：仅支持 http/https 且禁止内网地址' };
  if (!/\.json(\?|$)/i.test(s)) return { error: '静态源地址须指向 market.json（以 .json 结尾）' };
  return { url: s };
}

// ---------- 索引校验 ----------
export function validateMarketIndex(json) {
  if (!json || typeof json !== 'object') return '索引必须是 JSON 对象';
  if (!json.name || typeof json.name !== 'string') return '索引缺少 name 字段';
  if (!Array.isArray(json.plugins)) return '索引缺少 plugins 数组';
  for (let i = 0; i < json.plugins.length; i++) {
    const p = json.plugins[i];
    if (!p || typeof p !== 'object') return `plugins[${i}] 必须是对象`;
    for (const f of ['id', 'type', 'version', 'name']) {
      if (!p[f] || typeof p[f] !== 'string') return `plugins[${i}] 缺少 ${f} 字段`;
    }
    if (!PLUGIN_TYPES.includes(p.type)) return `plugins[${i}].type 须为 ${PLUGIN_TYPES.join('/')}`;
    if (!Array.isArray(p.files) || !p.files.length || p.files.some((x) => typeof x !== 'string')) {
      return `plugins[${i}] files 须为非空字符串数组`;
    }
  }
  return null;
}

// ---------- 四类插件内容校验 ----------
// 返回 null（通过）或错误文案
export function validatePluginContent(type, text, fileName) {
  if (!text || typeof text !== 'string') return `${fileName || '插件文件'} 内容为空`;
  if (type === 'technique') {
    const parsed = parseSkillFile({ name: fileName || '', content: text });
    return parsed.error || null;
  }
  let obj;
  try { obj = JSON.parse(text); } catch { return `${fileName || '插件文件'} 须为合法 JSON`; }
  if (!obj || typeof obj !== 'object') return `${fileName || '插件文件'} 须为 JSON 对象`;
  if (type === 'style') {
    if (!obj.name || typeof obj.name !== 'string') return 'style 包缺少 name 字段';
    if (!obj.analysis || typeof obj.analysis !== 'string') return 'style 包缺少 analysis 字段';
    return null;
  }
  if (type === 'poison') {
    if (!obj.name || typeof obj.name !== 'string') return 'poison 包缺少 name 字段';
    if (!Array.isArray(obj.rules) || !obj.rules.length) return 'poison 包缺少 rules 数组';
    for (let i = 0; i < obj.rules.length; i++) {
      const r = obj.rules[i];
      if (!r || !r.pattern || typeof r.pattern !== 'string') return `rules[${i}] 缺少 pattern`;
      if (!r.guidance || typeof r.guidance !== 'string') return `rules[${i}] 缺少 guidance`;
      try { new RegExp(r.pattern); } catch (e) { return `rules[${i}] 正则无法编译：${e.message}`; }
    }
    return null;
  }
  if (type === 'knowledge') {
    if (!obj.title || typeof obj.title !== 'string') return 'knowledge 包缺少 title 字段';
    if (!Array.isArray(obj.samples) || !obj.samples.length) return 'knowledge 包缺少 samples 数组';
    for (let i = 0; i < obj.samples.length; i++) {
      const smp = obj.samples[i];
      if (!smp || !smp.content || typeof smp.content !== 'string') return `samples[${i}] 缺少 content`;
    }
    return null;
  }
  return `未知插件类型：${type}`;
}

// ---------- 网络拉取 ----------
async function fetchText(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'ai-novel-studio/1.5.0', Accept: 'application/json,text/plain,*/*' },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (!resp.ok) return { error: `HTTP ${resp.status}` };
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > MAX_FILE_BYTES) return { error: `文件超过 20MB 上限` };
    return { text: new TextDecoder('utf-8').decode(buf) };
  } catch (e) {
    return { error: e.name === 'AbortError' ? '请求超时（20s）' : `网络错误：${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}

// 插件文件下载器（默认走网络；测试经 __setPluginFileFetcher 注入本地读取，零网络）
let pluginFileFetcher = fetchText;
export function __setPluginFileFetcher(fn) {
  pluginFileFetcher = typeof fn === 'function' ? fn : fetchText;
}

// ---------- 源管理 ----------
export function listSources() {
  const rows = db.prepare('SELECT * FROM plugin_sources ORDER BY id ASC').all();
  return rows.map((r) => {
    const at = db.prepare('SELECT value FROM settings WHERE key = ?').get(`plugin_market_index_at_${r.id}`);
    return { ...r, index_at: at ? at.value : '' };
  });
}

export async function addSource(url, name) {
  const norm = normalizeSourceUrl(url);
  if (norm.error) return norm;
  const existing = db.prepare('SELECT id FROM plugin_sources WHERE url = ?').get(norm.url);
  if (existing) return { error: '该源已添加过' };
  const fetched = await pluginFileFetcher(norm.url);
  if (fetched.error) return { error: `索引拉取失败：${fetched.error}` };
  let idx;
  try { idx = JSON.parse(fetched.text); } catch { return { error: '索引拉取失败：非合法 JSON' }; }
  const verr = validateMarketIndex(idx);
  if (verr) return { error: `索引格式校验失败：${verr}` };
  const info = db.prepare('INSERT INTO plugin_sources (name, url) VALUES (?,?)')
    .run(String(name || idx.name || '未命名源').trim(), norm.url);
  const id = info.lastInsertRowid;
  db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(`plugin_market_index_${id}`, fetched.text);
  db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(`plugin_market_index_at_${id}`, new Date().toISOString());
  return { id, name: String(name || idx.name).trim(), pluginCount: idx.plugins.length };
}

export function updateSource(id, patch) {
  const s = db.prepare('SELECT * FROM plugin_sources WHERE id = ?').get(id);
  if (!s) return { error: '源不存在' };
  if (patch && patch.enabled !== undefined) {
    db.prepare('UPDATE plugin_sources SET enabled = ? WHERE id = ?').run(patch.enabled ? 1 : 0, id);
  }
  if (patch && patch.name !== undefined && String(patch.name).trim()) {
    db.prepare("UPDATE plugin_sources SET name = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(String(patch.name).trim(), id);
  }
  return { ok: true };
}

export function removeSource(id) {
  const s = db.prepare('SELECT * FROM plugin_sources WHERE id = ?').get(id);
  if (!s) return { error: '源不存在' };
  db.prepare('DELETE FROM plugin_sources WHERE id = ?').run(id);
  for (const key of [`plugin_market_index_${id}`, `plugin_market_index_at_${id}`]) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  }
  return { ok: true };
}

export async function refreshIndex(id) {
  const s = db.prepare('SELECT * FROM plugin_sources WHERE id = ?').get(id);
  if (!s) return { error: '源不存在' };
  // v1.5.1 内置源：本地文件实时读，刷新只做校验+时间戳
  if (isLocalSource(s)) {
    const r = readLocalIndex();
    if (r.error) return { error: r.error };
    let idxL;
    try { idxL = JSON.parse(r.text); } catch { return { error: '内置市场索引非合法 JSON' }; }
    const vL = validateMarketIndex(idxL);
    if (vL) return { error: `内置市场索引校验失败：${vL}` };
    db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(`plugin_market_index_at_${id}`, new Date().toISOString());
    return { ok: true, pluginCount: idxL.plugins.length };
  }
  const fetched = await pluginFileFetcher(s.url);
  if (fetched.error) return { error: `索引拉取失败：${fetched.error}` };
  let idx;
  try { idx = JSON.parse(fetched.text); } catch { return { error: '索引拉取失败：非合法 JSON' }; }
  const verr = validateMarketIndex(idx);
  if (verr) return { error: `索引格式校验失败：${verr}` };
  db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(`plugin_market_index_${id}`, fetched.text);
  db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(`plugin_market_index_at_${id}`, new Date().toISOString());
  return { ok: true, pluginCount: idx.plugins.length };
}

// ---------- 聚合浏览 ----------
function cachedIndex(sourceId) {
  const src = db.prepare('SELECT * FROM plugin_sources WHERE id = ?').get(sourceId);
  if (!src) return null;
  // v1.5.1 内置源：实时读本地市场文件（随安装包分发，无需联网无需缓存）
  if (isLocalSource(src)) {
    const r = readLocalIndex();
    if (r.error) return null;
    try {
      const parsed = JSON.parse(r.text);
      if (parsed && typeof parsed === 'object') parsed.__source_url = LOCAL_MARKET_URL;
      return parsed;
    } catch { return null; }
  }
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`plugin_market_index_${sourceId}`);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
}

export function aggregatePlugins(kw, type) {
  const out = [];
  const installed = new Map(db.prepare('SELECT * FROM plugins').all().map((p) => [p.plugin_id, p]));
  for (const src of db.prepare('SELECT * FROM plugin_sources WHERE enabled = 1').all()) {
    const idx = cachedIndex(src.id);
    if (!idx || !Array.isArray(idx.plugins)) continue;
    for (const p of idx.plugins) {
      if (type && p.type !== type) continue;
      if (kw) {
        const blob = `${p.name || ''}${p.description || ''}${(p.tags || []).join ? p.tags.join(' ') : p.tags || ''}`;
        if (!blob.toLowerCase().includes(String(kw).toLowerCase())) continue;
      }
      const inst = installed.get(p.id);
      out.push({
        plugin_id: p.id, type: p.type, name: p.name, version: p.version,
        description: p.description || '', tags: p.tags || [],
        source_id: src.id, source_name: src.name,
        installed: !!inst, installed_version: inst ? inst.version : '',
        updatable: !!(inst && inst.version !== p.version),
      });
    }
  }
  return out;
}

// ---------- 详情（含内容预览） ----------
export async function pluginDetail(sourceId, pluginId) {
  const idx = cachedIndex(sourceId);
  if (!idx) return { error: '源索引未缓存，请先刷新' };
  const p = (idx.plugins || []).find((x) => x.id === pluginId);
  if (!p) return { error: '插件不存在于该源' };
  let preview = '';
  if (p.files && p.files.length) {
    const first = await downloadPluginFile(idx, p, 0);
    preview = first.error ? `（预览下载失败：${first.error}）` : first.text.slice(0, 2000);
  }
  return { plugin: p, mirrors: idx.mirrors || [], preview, index_updated: idx.updated || '' };
}

// ---------- 下载（镜像序列回退） ----------
async function downloadPluginFile(idx, plugin, fileIndex) {
  const filePath = plugin.files[fileIndex];
  // v1.5.1 内置源：本地读（downloadPluginFile 的调用方 pluginDetail/installPlugin
  // 只有 idx 来源可信——isLocalSource 由 cachedIndex 产出的 idx 判定：查库确认）
  const srcRow = idx?.__source_url === LOCAL_MARKET_URL ? { local: true } : null;
  if (srcRow) {
    try {
      return { text: fs.readFileSync(path.join(localMarketDir, filePath), 'utf8') };
    } catch (e) {
      return { error: `内置市场文件读取失败：${e.message}` };
    }
  }
  const mirrors = [...(idx.mirrors || []), baseUrlOf(idx)];
  const mirrorErrors = [];
  for (const base of mirrors) {
    const url = joinUrl(base, filePath);
    if (!isSafeRemoteUrl(url)) { mirrorErrors.push({ mirror: base, reason: '地址不合法' }); continue; }
    const r = await pluginFileFetcher(url);
    if (r.error) { mirrorErrors.push({ mirror: base, reason: r.error }); continue; }
    return { text: r.text, url };
  }
  return { error: '全部下载镜像失败', mirrorErrors };
}

// 索引自身来源（官方 GitHub raw 仓库根）作为兜底镜像
function baseUrlOf(idx) {
  return idx.base_url || '';
}

function joinUrl(base, path) {
  if (!base) return path;
  if (/^https?:\/\//i.test(path)) return path;
  return `${String(base).replace(/\/+$/, '')}/${String(path).replace(/^\/+/, '')}`;
}

// ---------- 落库 ----------
function installTechnique(text, fileName, plugin) {
  const parsed = parseSkillFile({ name: fileName, content: text });
  if (parsed.error) return { error: parsed.error };
  const existing = db.prepare('SELECT id FROM skills WHERE name = ?').get(parsed.name);
  let targetId;
  if (existing) {
    db.prepare("UPDATE skills SET description = ?, content = ?, tags = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(parsed.description, parsed.content, parsed.tags || '', existing.id);
    targetId = existing.id;
  } else {
    const info = db.prepare('INSERT INTO skills (name, type, description, content, tags) VALUES (?,?,?,?,?)')
      .run(parsed.name, 'technique', parsed.description, parsed.content, parsed.tags || '');
    targetId = info.lastInsertRowid;
  }
  return { targetId, meta: { skill_name: parsed.name } };
}

function installStyle(obj, plugin) {
  const existing = db.prepare('SELECT id FROM styles WHERE name = ?').get(obj.name);
  let targetId;
  if (existing) {
    db.prepare("UPDATE styles SET notes = ?, analysis = ?, source_text = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(obj.notes || '', obj.analysis, obj.source_text || '', existing.id);
    targetId = existing.id;
  } else {
    const info = db.prepare('INSERT INTO styles (name, notes, analysis, source_text) VALUES (?,?,?,?)')
      .run(obj.name, obj.notes || '', obj.analysis, obj.source_text || '');
    targetId = info.lastInsertRowid;
  }
  return { targetId, meta: { style_name: obj.name } };
}

function installPoison(obj, plugin) {
  db.exec('BEGIN');
  try {
    // 幂等：先清同 plugin_id 旧规则再插入
    db.prepare("DELETE FROM poison_rules WHERE source = 'plugin' AND plugin_id = ?").run(plugin.id);
    const ins = db.prepare("INSERT INTO poison_rules (name, pattern, guidance, source, plugin_id) VALUES (?,?,?,'plugin',?)");
    for (const r of obj.rules) ins.run(r.name || `${obj.name} 规则`, r.pattern, r.guidance, plugin.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { targetId: null, meta: { rule_count: obj.rules.length } };
}

function installKnowledge(obj, plugin) {
  let corpusId;
  const existing = db.prepare('SELECT id FROM knowledge_corpora WHERE title = ? AND genre = ?').get(obj.title, obj.genre || '');
  if (existing) {
    corpusId = existing.id;
    db.prepare('DELETE FROM knowledge_samples WHERE corpus_id = ?').run(corpusId);
  } else {
    const info = db.prepare('INSERT INTO knowledge_corpora (title, genre, author, source_filename, status) VALUES (?,?,?,?,?)')
      .run(obj.title, obj.genre || '', obj.author || '', `plugin:${plugin.id}`, 'ready');
    corpusId = info.lastInsertRowid;
  }
  const ins = db.prepare('INSERT INTO knowledge_samples (corpus_id, chunk_index, text) VALUES (?,?,?)');
  obj.samples.forEach((s, i) => ins.run(corpusId, i, s.content));
  return { targetId: corpusId, meta: { sample_count: obj.samples.length } };
}

// ---------- 安装 / 更新 ----------
export async function installPlugin(sourceId, pluginId, { force = false } = {}) {
  const src = db.prepare('SELECT * FROM plugin_sources WHERE id = ?').get(sourceId);
  if (!src) return { error: '源不存在' };
  const idx = cachedIndex(sourceId);
  if (!idx) return { error: '源索引未缓存，请先刷新' };
  const plugin = (idx.plugins || []).find((x) => x.id === pluginId);
  if (!plugin) return { error: '插件不存在于该源' };

  const installed = db.prepare('SELECT * FROM plugins WHERE plugin_id = ?').get(pluginId);
  if (installed && !force) {
    return installed.version === plugin.version
      ? { error: `已安装 v${installed.version}，无需重复安装` }
      : { error: `已安装 v${installed.version}，请使用更新（市场版本 v${plugin.version}）` };
  }

  const dl = await downloadPluginFile(idx, plugin, 0);
  if (dl.error) return { error: dl.error, mirrorErrors: dl.mirrorErrors };
  const verr = validatePluginContent(plugin.type, dl.text, plugin.files[0]);
  if (verr) return { error: `插件内容校验失败：${verr}` };

  let obj = null;
  if (plugin.type !== 'technique') {
    try { obj = JSON.parse(dl.text); } catch { return { error: '插件文件不是合法 JSON' }; }
  }

  let result;
  if (plugin.type === 'technique') result = installTechnique(dl.text, plugin.files[0], plugin);
  else if (plugin.type === 'style') result = installStyle(obj, plugin);
  else if (plugin.type === 'poison') result = installPoison(obj, plugin);
  else if (plugin.type === 'knowledge') result = installKnowledge(obj, plugin);
  else return { error: `未知插件类型：${plugin.type}` };
  if (result.error) return result;

  db.prepare(`
    INSERT INTO plugins (plugin_id, type, name, version, source_id, source_name, target_id, meta)
    VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(plugin_id) DO UPDATE SET
      type = excluded.type, name = excluded.name, version = excluded.version,
      source_id = excluded.source_id, source_name = excluded.source_name,
      target_id = excluded.target_id, meta = excluded.meta,
      updated_at = datetime('now','localtime')
  `).run(pluginId, plugin.type, plugin.name, plugin.version, sourceId, src.name, result.targetId, JSON.stringify(result.meta));
  return {
    ok: true, plugin_id: pluginId, version: plugin.version, type: plugin.type,
    target_id: result.targetId, updated: !!installed, ...(result.meta || {}),
  };
}

export async function updatePlugin(sourceId, pluginId) {
  return installPlugin(sourceId, pluginId, { force: true });
}

// ---------- 卸载 ----------
export function uninstallPlugin(pluginId) {
  const inst = db.prepare('SELECT * FROM plugins WHERE plugin_id = ?').get(pluginId);
  if (!inst) return { error: '插件未安装' };
  let affectedNovels = 0;
  const doUninstall = () => {
    if (inst.type === 'technique' && inst.target_id) {
      const rows = db.prepare('SELECT id, skill_ids FROM novels WHERE skill_ids LIKE ?').all(`%${inst.target_id}%`);
      for (const n of rows) {
        try {
          const ids = JSON.parse(n.skill_ids || '[]').map(Number).filter((x) => x !== inst.target_id);
          db.prepare('UPDATE novels SET skill_ids = ? WHERE id = ?').run(JSON.stringify(ids), n.id);
          affectedNovels++;
        } catch { /* 非法 JSON 跳过 */ }
      }
      db.prepare('DELETE FROM skills WHERE id = ?').run(inst.target_id);
    } else if (inst.type === 'style' && inst.target_id) {
      db.prepare('DELETE FROM styles WHERE id = ?').run(inst.target_id);
    } else if (inst.type === 'poison') {
      db.prepare("DELETE FROM poison_rules WHERE source = 'plugin' AND plugin_id = ?").run(pluginId);
    } else if (inst.type === 'knowledge' && inst.target_id) {
      db.prepare('DELETE FROM knowledge_samples WHERE corpus_id = ?').run(inst.target_id);
      db.prepare('DELETE FROM knowledge_corpora WHERE id = ?').run(inst.target_id);
    }
    db.prepare('DELETE FROM plugins WHERE plugin_id = ?').run(pluginId);
  };
  db.exec('BEGIN');
  try {
    doUninstall();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true, affected_novels: affectedNovels };
}

export function listInstalled() {
  return db.prepare('SELECT * FROM plugins ORDER BY updated_at DESC').all();
}

// ---------- v1.5.1 总管直装 Git 项目 ----------
// 两种仓库形态：
// 1) 根目录有 market.json → 完整市场仓库：加源 + 装全部插件
// 2) 无 market.json → 技能仓库（SKILL.md 集合，如 Claude Code skills 仓库）：
//    递归列 .md 文件逐个导入技能库（排除 README/CHANGELOG 等）
export function parseGitUrl(raw) {
  const s = String(raw || '').trim().replace(/\.git$/, '');
  let m = s.match(/^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\/tree\/([\w.\-/]+))?\/?$/i);
  if (m) {
    return {
      host: 'github', owner: m[1], repo: m[2],
      branch: m[3] || 'main',
      rawBase: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3] || 'main'}/`,
      treeUrl: `https://api.github.com/repos/${m[1]}/${m[2]}/git/trees/${m[3] || 'main'}?recursive=1`,
    };
  }
  m = s.match(/^https?:\/\/gitee\.com\/([\w.-]+)\/([\w.-]+?)(?:\/tree\/([\w.\-/]+))?\/?$/i);
  if (m) {
    const br = m[3] || 'master';
    return {
      host: 'gitee', owner: m[1], repo: m[2], branch: br,
      rawBase: `https://gitee.com/${m[1]}/${m[2]}/raw/${br}/`,
      treeUrl: `https://gitee.com/api/v5/repos/${m[1]}/${m[2]}/git/trees/${br}?recursive=1`,
    };
  }
  return null;
}

const GIT_MD_SKIP = /^(readme|changelog|license|contributing|notice|install)/i;

async function listRepoMarkdownFiles(git) {
  const r = await pluginFileFetcher(git.treeUrl);
  if (r.error) return { error: `读取仓库文件树失败：${r.error}` };
  let tree;
  try { tree = JSON.parse(r.text); } catch { return { error: '仓库文件树响应非 JSON' }; }
  const list = Array.isArray(tree?.tree) ? tree.tree : [];
  const mds = list
    .filter((x) => x.type === 'blob' && /\.md$/i.test(x.path) && !GIT_MD_SKIP.test(x.path.split('/').pop()))
    .map((x) => x.path)
    .slice(0, 100);
  return { files: mds };
}

function upsertGitSkillRecord(pluginId, git, targetId, skillName) {
  db.prepare(`
    INSERT INTO plugins (plugin_id, type, name, version, source_id, source_name, target_id, meta)
    VALUES (?,?,?,?,NULL,?,?,?)
    ON CONFLICT(plugin_id) DO UPDATE SET
      name = excluded.name, target_id = excluded.target_id, meta = excluded.meta,
      updated_at = datetime('now','localtime')
  `).run(pluginId, 'technique', skillName, `git:${git.branch}`, `${git.owner}/${git.repo}`, targetId, JSON.stringify({ git: `${git.owner}/${git.repo}`, path: pluginId.split(':').slice(2).join(':') }));
}

export async function installFromGit(rawUrl) {
  const git = parseGitUrl(rawUrl);
  if (!git) return { error: '地址须是 GitHub/gitee 仓库 URL（如 https://github.com/xxx/yyy）' };

  // 形态一：市场仓库（根有 market.json）→ 加源 + 装全部
  const mkt = await pluginFileFetcher(git.rawBase + 'market.json');
  if (!mkt.error) {
    let idx = null;
    try { idx = JSON.parse(mkt.text); } catch { /* 非 JSON 当普通仓库 */ }
    if (idx && !validateMarketIndex(idx)) {
      // 复用 addSource 全链路（归一地址拉取校验入库缓存）
      const add = await addSource(rawUrl, `${git.owner}/${git.repo}`);
      if (add.error) return add;
      const results = [];
      for (const p of idx.plugins.slice(0, 50)) {
        const r = await installPlugin(add.id, p.id, { force: true });
        results.push({ plugin_id: p.id, ok: !!r.ok, error: r.error || '', version: r.version || '' });
      }
      return {
        kind: 'market', source_id: add.id, plugin_count: idx.plugins.length, results,
        summary: `市场仓库「${git.owner}/${git.repo}」已添加为源并安装 ${results.filter((x) => x.ok).length}/${idx.plugins.length} 个插件`,
      };
    }
  }

  // 形态二：技能仓库（无 market.json）→ 找 .md 逐个导入
  const tree = await listRepoMarkdownFiles(git);
  if (tree.error) return tree;
  if (!tree.files.length) {
    return { error: `仓库「${git.owner}/${git.repo}」里既没有 market.json（市场仓库），也没有可导入的 .md 技能文件` };
  }
  const results = [];
  let okCount = 0;
  for (const path of tree.files) {
    const f = await pluginFileFetcher(git.rawBase + path);
    if (f.error) { results.push({ file: path, ok: false, error: f.error }); continue; }
    const parsed = parseSkillFile({ name: path.split('/').pop(), content: f.text });
    if (parsed.error) { results.push({ file: path, ok: false, error: parsed.error }); continue; }
    const existing = db.prepare('SELECT id FROM skills WHERE name = ?').get(parsed.name);
    let targetId;
    if (existing) {
      db.prepare("UPDATE skills SET description = ?, content = ?, tags = ?, updated_at = datetime('now','localtime') WHERE id = ?")
        .run(parsed.description, parsed.content, parsed.tags || '', existing.id);
      targetId = existing.id;
    } else {
      const info = db.prepare('INSERT INTO skills (name, type, description, content, tags) VALUES (?,?,?,?,?)')
        .run(parsed.name, 'technique', parsed.description, parsed.content, parsed.tags || '');
      targetId = info.lastInsertRowid;
    }
    upsertGitSkillRecord(`git:${git.owner}/${git.repo}:${path}`, git, targetId, parsed.name);
    okCount++;
    results.push({ file: path, ok: true, name: parsed.name });
  }
  return {
    kind: 'skills', file_count: tree.files.length, ok_count: okCount, results,
    summary: `技能仓库「${git.owner}/${git.repo}」导入完成：${okCount}/${tree.files.length} 个技能已进技能库`,
  };
}
