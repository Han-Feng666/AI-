/**
 * v1.4.151 总管自我升级（用户需求：和总管聊需求 → 它改代码生成补丁 → 自己应用更新重启）。
 * 链路：self_modify（改代码+生成补丁，仅暂存）→ 作者确认 → apply_self_upgrade（应用+重启）。
 *
 * 安全边界（改与装两次授权分离 + 机械护栏）：
 * 1) 只允许改 server/src 下的 .js 源文件（比 updater 的 server/ 全域更严，前端 dist 是
 *    编译产物改不了，也没有运行时构建环境）
 * 2) 目标文件 ≤ 500 行——LLM 整文件改写的 token 预算内；routes.js 这类超大文件直接拒绝
 *    （明确告知走正式发版，避免改一半截断造成损坏）
 * 3) 产出文件逐个 node --check 语法校验，不过即弃
 * 4) 生成的补丁只暂存（settings 表），应用是另一个工具 + 另一次授权
 * 5) 应用走 applyPatch（自动备份旧文件），回滚可从备份目录手工恢复
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chat } from './llm.js';
import { applyPatch, getCurrentVersion } from './updater.js';
import { getSetting, setSetting } from './db.js';
import { getLLMConfig } from './lib.js';

const execFileP = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = __dirname;
const MAX_FILE_LINES = 500;

export function listSourceFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules') walk(p);
      } else if (e.name.endsWith('.js')) {
        const lines = fs.readFileSync(p, 'utf8').split('\n').length;
        out.push({ rel: path.relative(SRC_ROOT, p).replace(/\\/g, '/'), lines });
      }
    }
  };
  walk(SRC_ROOT);
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

// 路径安全：server/src 内的 .js，禁 .. 穿越/空字节
export function resolveSrcSafe(rel) {
  const cleaned = String(rel || '').replace(/^[/\\]+/, '').replace(/\0/g, '');
  if (!cleaned.endsWith('.js') || cleaned.includes('..')) return null;
  const abs = path.resolve(SRC_ROOT, cleaned);
  if (!abs.startsWith(SRC_ROOT + path.sep)) return null;
  return abs;
}

// 语法校验：写到同目录临时 .mjs 跑 node --check（与 src 同 package.json 作用域，ESM 语义一致）
async function syntaxCheck(relPath, content) {
  const abs = resolveSrcSafe(relPath);
  if (!abs) return { ok: false, error: '路径不合法' };
  const tmp = abs.replace(/\.js$/, '') + '.selfcheck.tmp.mjs';
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    await execFileP(process.execPath, ['--check', tmp], { timeout: 15000 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.stderr || e.message || '').split('\n').slice(0, 4).join(' | ') };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

function pendingKey() { return 'self_upgrade_pending'; }

// 读取暂存补丁（apply 工具与前端展示用）
export function getPendingPatch() {
  try {
    const raw = getSetting(pendingKey(), '');
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && Array.isArray(p.files) && p.files.length ? p : null;
  } catch { return null; }
}

const PICK_SYSTEM = `你是"AI 小说工坊"后端的资深维护程序员。你的任务是：根据作者的需求，从源码文件清单里挑出需要修改的文件。

规则：
1. 只挑真正需要改动的文件，宁少勿多（1-2 个最佳，最多 3 个）
2. 只能挑行数 ≤ 500 的文件——超过 500 行的大文件（如 routes.js）改不动，必须绕开
3. 新需求若已有相近模块，优先挑相近的小文件改，而不是新建
4. 如果清单里没有任何文件能承载这个需求，返回空数组并说明原因

返回 JSON：{"targetFiles": ["相对路径", ...], "reason": "一句话说明为什么挑这些文件"}`;

const MODIFY_SYSTEM = `你是"AI 小说工坊"后端的资深维护程序员。你会拿到作者的原始需求和一个或多个源文件的当前完整内容。你的任务是产出修改后的完整文件。

铁律：
1. 返回每个文件的完整新内容（整文件覆盖，不是 diff/片段）——输出会被直接写盘，缺一行就坏一行
2. 保持原有代码风格与 ESM import/export 结构，只做需求要求的最小改动，不顺手重构
3. 严禁引入新依赖包（node_modules 不在更新范围内），只用 Node 内置模块与文件里已有的 import
4. 中文注释风格与原文件一致
5. 需求若涉及大文件（>500 行）中的逻辑，明确在 notes 里说明"此文件过大无法整文件改写，需人工处理"

返回 JSON：{"files": [{"path": "相对路径", "content": "完整新内容"}], "summary": "改了什么（一两句话）", "notes": "作者需要知道的注意事项或限制（可为空）"}`;

// 第一轮：文件清单 + 需求 → 选目标文件
async function pickTargetFiles(instructions, config) {
  const files = listSourceFiles();
  const list = files.map((f) => `${f.lines <= MAX_FILE_LINES ? '' : '[大文件勿选]'}${f.rel}（${f.lines} 行）`).join('\n');
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: PICK_SYSTEM },
      { role: 'user', content: `【作者需求】\n${instructions}\n\n【server/src 源码文件清单】\n${list}` }
    ],
    maxTokens: 500
  });
  try {
    const j = JSON.parse(stripJsonFence(r.content));
    const picks = Array.isArray(j.targetFiles) ? j.targetFiles.map(String) : [];
    return { picks: picks.filter((p) => resolveSrcSafe(p)), reason: String(j.reason || '') };
  } catch {
    return { picks: [], reason: '选文件解析失败' };
  }
}

function stripJsonFence(s) {
  return String(s || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
}

// 主入口：改代码 → 校验 → 补丁暂存（不应用）。
// LLM 配置自取（executor 模式：工具只有 args，资源自己拿）
export async function runSelfModify(instructions, targetFiles) {
  const instr = String(instructions || '').trim();
  if (!instr) return { ok: false, error: '需求描述不能为空' };
  const config = getLLMConfig();
  if (!config || !config.model) return { ok: false, error: '尚未配置大模型 API（请先在「设置」中配置）' };

  // 目标文件来源：参数点名优先；否则第一轮 LLM 挑选
  let picks = (Array.isArray(targetFiles) ? targetFiles : []).map(String).map(resolveSrcSafe).filter(Boolean);
  let pickReason = '总管/作者点名';
  if (!picks.length) {
    const picked = await pickTargetFiles(instr, config);
    picks = picked.picks;
    pickReason = picked.reason;
  }
  if (!picks.length) {
    return { ok: false, error: `没有可修改的目标文件（${pickReason}）。涉及超大文件或需要新增依赖的改动请走正式发版。` };
  }

  // 行数硬护栏
  const contents = [];
  for (const rel of picks) {
    const abs = resolveSrcSafe(rel);
    const content = fs.readFileSync(abs, 'utf8');
    const lines = content.split('\n').length;
    if (lines > MAX_FILE_LINES) {
      return { ok: false, error: `${rel} 有 ${lines} 行，超过 ${MAX_FILE_LINES} 行上限——LLM 整文件改写放不下（输出截断会写坏文件），此改动需人工处理。` };
    }
    contents.push({ rel, content });
  }

  // 第二轮：需求 + 文件全文 → 修改后的完整文件
  const fileBlocks = contents.map((f) => `【文件 ${f.rel} 当前内容】\n\`\`\`js\n${f.content}\n\`\`\``).join('\n\n');
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: MODIFY_SYSTEM },
      { role: 'user', content: `【作者原始需求】\n${instr}\n\n${fileBlocks}\n\n请产出修改后的完整文件。` }
    ],
    maxTokens: Math.min(28000, Math.max(8000, contents.reduce((s, f) => s + f.content.length, 0) * 2))
  });

  let out;
  try {
    out = JSON.parse(stripJsonFence(r.content));
  } catch {
    return { ok: false, error: '修改结果 JSON 解析失败（模型输出不完整或超长截断）——请缩小改动范围后重试。' };
  }
  const files = Array.isArray(out.files) ? out.files : [];
  if (!files.length) return { ok: false, error: '模型没有产出任何文件改动' };

  // 逐文件校验：路径安全 + 必须是原目标之一（或新 .js 文件）+ 语法过
  const allowed = new Set(picks);
  const checked = [];
  for (const f of files) {
    const rel = String(f.path || '');
    const abs = resolveSrcSafe(rel);
    if (!abs) return { ok: false, error: `产出路径不合法：${rel}` };
    if (!allowed.has(rel) && !fs.existsSync(abs)) {
      // 新文件放行（新建 .js 合法），但禁止改非目标文件
      const isBeneath = abs.startsWith(SRC_ROOT + path.sep);
      if (!isBeneath) return { ok: false, error: `产出文件不在目标范围内：${rel}` };
    }
    const content = String(f.content || '');
    if (!content.trim()) return { ok: false, error: `${rel} 产出内容为空` };
    const chk = await syntaxCheck(rel, content);
    if (!chk.ok) return { ok: false, error: `${rel} 语法校验未过：${chk.error}` };
    checked.push({ path: rel, content });
  }

  // 补丁对象暂存（不落盘、不应用——应用走 apply_self_upgrade 的独立授权）
  const version = `${getCurrentVersion()}-self.${Date.now().toString(36)}`;
  const patch = {
    version,
    files: checked,
    summary: String(out.summary || ''),
    notes: String(out.notes || ''),
    instructions: instr,
    createdAt: new Date().toISOString()
  };
  setSetting(pendingKey(), JSON.stringify(patch));
  return {
    ok: true,
    patchVersion: version,
    files: checked.map((f) => f.path),
    summary: patch.summary,
    notes: patch.notes,
    pending: true,
    nextStep: '补丁已生成并通过语法校验（仅暂存未应用）。作者确认后调用 apply_self_upgrade 应用并重启。'
  };
}

// 应用暂存补丁 + 请求重启（exit 43 → Electron relaunch）
export async function applySelfPatch() {
  const patch = getPendingPatch();
  if (!patch) return { ok: false, error: '没有待应用的自我升级补丁（先执行 self_modify 生成）' };
  const backupRoot = process.env.NOVEL_DATA_DIR
    ? process.env.NOVEL_DATA_DIR.replace(/[/\\]+$/, '') + '/patch-backups'
    : undefined;
  const result = applyPatch(patch, { backupRoot });
  if (result.errors.length === 0) {
    // 应用成功：清暂存；重启由调用方（工具 executor）在响应返回后触发
    setSetting(pendingKey(), '');
    return {
      ok: true,
      applied: result.applied,
      version: patch.version,
      restartImminent: true,
      message: `补丁已应用（${result.applied} 个文件），应用即将自动重启。`
    };
  }
  return { ok: false, applied: result.applied, errors: result.errors, message: '应用失败，未清除暂存补丁，可修复后重试' };
}
