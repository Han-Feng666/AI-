import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getSetting, setSetting, db } from './db.js';
import { countWords } from './lib.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.join(__dirname, 'data', 'novels');

export function getNovelsRoot() {
  return getSetting('novels_root') || process.env.NOVELS_ROOT_DEFAULT || DEFAULT_ROOT;
}

export async function ensureRoot() {
  await fsp.mkdir(getNovelsRoot(), { recursive: true });
}

export async function setNovelsRoot(root, { migrate = false } = {}) {
  const target = String(root || '').trim();
  if (!target) throw new Error('存储目录不能为空');
  const prev = getNovelsRoot();
  const abs = path.resolve(target);
  await fsp.mkdir(abs, { recursive: true });
  if (migrate && path.resolve(prev) !== abs) {
    await migrateRoot(prev, abs);
  }
  setSetting('novels_root', abs);
  return abs;
}

async function migrateRoot(from, to) {
  const folders = await fsp.readdir(from).catch(() => []);
  for (const f of folders) {
    const src = path.join(from, f);
    if (!fs.statSync(src).isDirectory()) continue;
    const dst = path.join(to, f);
    if (fs.existsSync(dst)) {
      await fsp.cp(src, dst, { recursive: true });
      await fsp.rm(src, { recursive: true, force: true });
    } else {
      await fsp.rename(src, dst);
    }
  }
}

// 过滤文件夹/文件名的非法字符（兼容 Windows：\/:*?"<>| 等）
export function sanitizeName(name) {
  return String(name || '').replace(/[\\/:*?"<>|\r\n\t]/g, '').trim().slice(0, 80) || '未命名';
}

export function novelFolderPath(novel) {
  return path.join(getNovelsRoot(), sanitizeName(novel?.title || '未命名'));
}

export async function ensureNovelFolder(novel) {
  await ensureRoot();
  const folder = novelFolderPath(novel);
  await fsp.mkdir(folder, { recursive: true });
  return folder;
}

function chapterFileName(idx, title) {
  const t = sanitizeName(title);
  return `第${idx}章-${t || `第${idx}章`}.txt`;
}

function chapterText(title, content) {
  return `${title || ''}\n\n${content || ''}`.trimEnd() + '\n';
}

// 把一章写入「小说名/第N章-标题.txt」（同步副本，数据库仍为主存储）
export async function writeChapterTxt(novel, chapter) {
  if (!chapter || !chapter.content) return null;
  const folder = await ensureNovelFolder(novel);
  // 先清理同章节的旧文件（章节标题变化后文件名也会变化，避免残留）
  const prefix = `第${chapter.chapter_index}章-`;
  const files = await fsp.readdir(folder).catch(() => []);
  for (const f of files) {
    if (f.startsWith(prefix)) {
      await fsp.rm(path.join(folder, f), { force: true });
    }
  }
  const file = path.join(folder, chapterFileName(chapter.chapter_index, chapter.title));
  await fsp.writeFile(file, chapterText(chapter.title, chapter.content), 'utf8');
  return file;
}

export async function deleteChapterTxt(novel, idx) {
  const folder = novelFolderPath(novel);
  const prefix = `第${idx}章-`;
  const files = await fsp.readdir(folder).catch(() => []);
  for (const f of files) {
    if (f.startsWith(prefix)) {
      await fsp.rm(path.join(folder, f), { force: true });
    }
  }
}

// v1.4.126：从作品文件夹的 txt 副本回填空章节正文。每章正文落库时都会同步写
// 「小说名/第N章-标题.txt」，而 applyPlan 重建章节表只动 DB、不动 txt 文件——
// 快照恢复万一漏网（DB 章节正文为空），txt 是最后一道找回网。
// 只回填 content 为空的章节；DB 已有内容以 DB 为准。返回回填章数。
export async function recoverChaptersFromFiles(novel) {
  if (!novel || !novel.id) return 0;
  const folder = novelFolderPath(novel);
  let files;
  try { files = await fsp.readdir(folder); } catch { return 0; }
  let recovered = 0;
  for (const f of files) {
    const m = String(f).match(/^第(\d+)章-(.+)\.txt$/);
    if (!m) continue;
    const idx = Number(m[1]);
    if (!Number.isInteger(idx) || idx < 1) continue;
    const ch = db.prepare('SELECT id, title, content FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novel.id, idx);
    if (!ch || ch.content) continue;
    let text;
    try { text = await fsp.readFile(path.join(folder, f), 'utf8'); } catch { continue; }
    const norm = String(text).replace(/\r\n/g, '\n');
    const sep = norm.indexOf('\n');
    if (sep < 0) continue;
    const fileTitle = norm.slice(0, sep).trim();
    const content = norm.slice(sep + 1).trim();
    if (!content) continue;
    db.prepare("UPDATE chapters SET title = ?, content = ?, word_count = ?, status = 'done', updated_at = datetime('now','localtime') WHERE id = ?")
      .run(fileTitle || ch.title || `第${idx}章`, content, countWords(content), ch.id);
    recovered++;
  }
  return recovered;
}

export async function renameNovelFolder(novel, newTitle) {
  const old = novelFolderPath(novel);
  const folder = path.dirname(old);
  const fresh = path.join(folder, sanitizeName(newTitle || '未命名'));
  if (path.resolve(old) === path.resolve(fresh)) return;
  if (fs.existsSync(fresh)) return;
  await fsp.rename(old, fresh).catch(() => {});
}

export async function deleteNovelFolder(novel) {
  const folder = novelFolderPath(novel);
  await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
}

// ---------- 长效记忆文件：小说文件夹下的「记忆.txt」 ----------
export function memoryFilePath(novel) {
  return path.join(novelFolderPath(novel), '记忆.txt');
}

export function readMemoryFile(novel) {
  const p = memoryFilePath(novel);
  if (!fs.existsSync(p)) return '';
  return fs.readFileSync(p, 'utf8');
}

export function writeMemoryFile(novel, text) {
  const folder = novelFolderPath(novel);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '记忆.txt'), String(text || ''), 'utf8');
  return true;
}

// ---------- 全书剧情日志文件：小说文件夹下的「剧情日志.txt」，每章一行 ----------
export function storyLogFilePath(novel) {
  return path.join(novelFolderPath(novel), '剧情日志.txt');
}

export function readStoryLogFile(novel) {
  const p = storyLogFilePath(novel);
  if (!fs.existsSync(p)) return '';
  return fs.readFileSync(p, 'utf8');
}

export function writeStoryLogFile(novel, text) {
  const folder = novelFolderPath(novel);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '剧情日志.txt'), String(text || ''), 'utf8');
  return true;
}
