// v1.5.0 毒点规则数据化：读取 DB 中插件来源且启用的规则（内置规则仍在 prompts.js 常量，
// 管理页展示用 poison_rules 表 source='builtin' 种子行——检测行为与 v1.4.162 零差分）
import { db } from './db.js';

export function getEnabledPluginPoisonRules() {
  try {
    return db.prepare("SELECT name, pattern, guidance FROM poison_rules WHERE enabled = 1 AND source = 'plugin'").all();
  } catch {
    return [];
  }
}

export function listPoisonRules() {
  return db.prepare('SELECT * FROM poison_rules ORDER BY source, updated_at DESC').all();
}

// 新增/编辑时校验正则可编译；返回 { error } 或 { ok, rule }
export function validatePoisonRule({ name, pattern, guidance }) {
  if (!name || !String(name).trim()) return { error: '请填写规则名称' };
  if (!pattern || !String(pattern).trim()) return { error: '请填写正则表达式' };
  try { new RegExp(String(pattern)); } catch (e) { return { error: `正则无法编译：${e.message}` }; }
  return { ok: true, rule: { name: String(name).trim(), pattern: String(pattern).trim(), guidance: String(guidance || '').trim() } };
}
