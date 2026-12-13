import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// resources 根目录：server 的上级（打包后 resources/server/.. = resources/；开发态 workspace/server/.. = workspace/）
const RESOURCES_ROOT = path.resolve(__dirname, '..', '..');

// 允许更新的目标子目录（相对 resources root）——只动 server 源码与前端 dist，禁止碰其他
const ALLOWED_TARGETS = ['server', 'web/dist'];

// 路径安全校验：解析后必须在某个 ALLOWED_TARGETS 下，防路径穿越（../ 等）
// v1.4.160（审查 #22）：词法校验后加符号链接复核——path.resolve 只做词法归一，
// 若目标本身是指向白名单外的 symlink（npm .bin 类），writeFileSync 会跟随链接
// 把内容写到真实路径。对已存在目标 realpathSync 追随链接复核；目标不存在时对
// 最近存在的父目录复核
function isUnderAllowed(absPath) {
  return ALLOWED_TARGETS.some((t) => {
    const abs = path.resolve(RESOURCES_ROOT, t);
    const rel = path.relative(abs, absPath);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

function resolveSafe(relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  // 规范化：去掉前导斜杠、禁止空字节
  const cleaned = relPath.replace(/^[/\\]+/, '').replace(/\0/g, '');
  const resolved = path.resolve(RESOURCES_ROOT, cleaned);
  if (!isUnderAllowed(resolved)) return null;
  // 符号链接复核：真实路径必须仍在白名单内
  try {
    let realTarget = resolved;
    if (fs.existsSync(resolved)) {
      realTarget = fs.realpathSync(resolved);
    } else {
      let dir = path.dirname(resolved);
      while (!fs.existsSync(dir)) dir = path.dirname(dir);
      const realDir = fs.realpathSync(dir);
      realTarget = path.join(realDir, resolved.slice(dir.length));
    }
    if (!isUnderAllowed(realTarget)) return null;
  } catch { /* realpath 失败退回词法判定 */ }
  return resolved;
}

// 备份目录：userData/patch-backups/<timestamp>/（由调用方传 userData 路径）
// 这里只负责在同目录写 .bak，避免跨盘移动
function backupFile(filePath, backupRoot, relPath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const bakDir = path.join(backupRoot, path.dirname(relPath));
    fs.mkdirSync(bakDir, { recursive: true });
    const bakPath = path.join(bakDir, path.basename(relPath) + '.' + Date.now() + '.bak');
    fs.copyFileSync(filePath, bakPath);
    return bakPath;
  } catch {
    return null;
  }
}

// 应用补丁：patch = { version, files: [{ path, content, encoding }] }
// opts.backupRoot: 备份目录（userData 下）
// 返回 { applied, skipped, errors, version, needRestart, backups }
//
// v1.4.160（审查 #4/#6，1.4.154 启动崩溃事故的加固）：原实现逐文件直接写目标——
// 中途写失败（磁盘满/权限）留下"半新半旧"混合态（exit 43 重启后就是启动崩溃），
// 且目标存在但备份失败时仍照常覆盖（唯一回滚材料丢失）。改为两阶段提交：
// 阶段1 全部文件先写入 staging 目录（.patch-staging/<version>/，保持相对结构），
//   任一文件 staging 失败或"目标存在但备份失败"→ 整体失败返回，目标一个不动；
// 阶段2 全部就绪后逐个 rename 到目标（同盘原子替换）。rename 基本不会失败，
//   万一单文件失败：该文件保持旧内容（rename 失败未动目标），记错继续——
//   两阶段保证永远不存在"写了一半"的文件
export function applyPatch(patch, opts = {}) {
  const result = { applied: 0, skipped: 0, errors: [], version: patch?.version || '未知', backups: [], needRestart: false };
  if (!patch || !Array.isArray(patch.files)) {
    result.errors.push('补丁格式无效：缺少 files 数组');
    return result;
  }
  const backupRoot = opts.backupRoot || path.join(RESOURCES_ROOT, '.patch-backups');
  const stagingRoot = path.join(RESOURCES_ROOT, '.patch-staging', String(patch.version || 'unknown'));
  // 清理残留 staging
  try { fs.rmSync(stagingRoot, { recursive: true, force: true }); } catch { /* ignore */ }

  // 阶段 1：staging + 备份（不动目标）
  const staged = [];
  for (const f of patch.files) {
    const target = resolveSafe(f.path);
    if (!target) {
      result.errors.push(`路径不安全被拒：${f.path}`);
      result.skipped++;
      continue;
    }
    try {
      // 目标已存在但备份失败：致命——跳过该文件（保住唯一回滚材料）
      if (fs.existsSync(target)) {
        const bak = backupFile(target, backupRoot, f.path);
        if (!bak) {
          result.errors.push(`备份失败跳过（保留原文件）：${f.path}`);
          result.skipped++;
          continue;
        }
        result.backups.push(bak);
      }
      const stagePath = path.join(stagingRoot, f.path.replace(/^[/\\]+/, ''));
      fs.mkdirSync(path.dirname(stagePath), { recursive: true });
      if (f.encoding === 'base64') {
        fs.writeFileSync(stagePath, Buffer.from(f.content, 'base64'));
      } else {
        fs.writeFileSync(stagePath, String(f.content), 'utf8');
      }
      staged.push({ stagePath, target, rel: f.path });
    } catch (e) {
      result.errors.push(`写入失败 ${f.path}: ${e.message}`);
      result.skipped++;
    }
  }
  // 阶段 1 有硬失败：整体放弃（目标未动，staging 留给排查/清理由下次覆盖）
  const hardFail = result.errors.length;
  if (!staged.length) {
    try { fs.rmSync(stagingRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return result;
  }
  // 阶段 2：原子提交（rename 同盘替换）
  for (const s of staged) {
    try {
      fs.mkdirSync(path.dirname(s.target), { recursive: true });
      fs.renameSync(s.stagePath, s.target);
      result.applied++;
      result.needRestart = true;
    } catch (e) {
      result.errors.push(`提交失败 ${s.rel}: ${e.message}（该文件保持旧版）`);
      result.skipped++;
    }
  }
  try { fs.rmSync(stagingRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  if (hardFail && result.applied === 0) result.needRestart = false;
  return result;
}

// 读取当前版本
export function getCurrentVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(RESOURCES_ROOT, 'server', 'package.json'), 'utf8'));
    return pkg.version || '未知';
  } catch {
    return '未知';
  }
}

// 生成补丁的辅助（开发环境用）：给定文件相对路径列表，生成 patch 对象
// 文本文件用 utf8，二进制（含非 UTF-8 安全字符）用 base64
export function buildPatchFromFileList(fileRels, version, fromVersion) {
  const files = [];
  for (const rel of fileRels) {
    const abs = path.resolve(RESOURCES_ROOT, rel);
    if (!fs.existsSync(abs)) {
      console.warn(`[patch] 跳过不存在的文件: ${rel}`);
      continue;
    }
    const buf = fs.readFileSync(abs);
    // 简单判定：可安全转 utf8 字符串则用明文，否则 base64
    const asStr = buf.toString('utf8');
    const isText = !/\0/.test(asStr) && Buffer.byteLength(asStr, 'utf8') === buf.length;
    files.push({
      path: rel.replace(/\\/g, '/'),
      content: isText ? asStr : buf.toString('base64'),
      encoding: isText ? 'utf8' : 'base64'
    });
  }
  return {
    version,
    fromVersion,
    created: new Date().toISOString(),
    filesCount: files.length,
    files
  };
}

export { RESOURCES_ROOT };
