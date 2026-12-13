import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.5（用户实报"每次都需要重新填入 API 密钥才能选择大模型，不然就报 401"）：
// /settings/models 是唯一没接脱敏还原的端点——设置页回显脱敏 Key（sk-********尾号），
// 点"获取模型"把脱敏值原样发回，网关收到假 Key 报 401；手填明文能用、下次打开
// 设置又拿脱敏值，循环复现。修复：脱敏值反查全局配置/多模型路由/预设还原真实 Key

test('v168: models 端点脱敏 Key 还原——不再拿假 Key 请求网关', () => {
  const routes = serverSrc('routes.js');
  // 多来源还原函数：全局 config + 多模型路由 models + presets
  assert.ok(/function resolveMaskedApiKeyAny\(incoming\) \{/.test(routes), '须有多来源脱敏还原函数');
  assert.ok(/for \(const m of getModels\(\)\) \{[\s\S]{0,200}maskApiKey\(k\) === inc\) return k;/.test(routes), '须反查多模型路由的 Key');
  assert.ok(/for \(const p of getLLMPresets\(\)\) \{[\s\S]{0,200}maskApiKey\(k\) === inc\) return k;/.test(routes), '须反查预设的 Key');
  // models 端点使用还原后的 Key 构造 Authorization
  assert.ok(/const apiKey = resolveMaskedApiKeyAny\(String\(llm_config\?\.apiKey \|\| ''\)\.trim\(\)\);/.test(routes), 'models 端点须用还原后的 Key');
  // 不允许再出现直接用请求体 apiKey 构造 Authorization 的路径
  const m = routes.match(/const apiKey = String\(llm_config\?\.apiKey[^;]+;/g) || [];
  assert.equal(m.length, 0, `不允许直接使用请求体 apiKey（发现 ${m.length} 处）`);
});

test('v168: resolveMaskedApiKeyAny 行为——明文直通、脱敏反查、未匹配为空', async () => {
  const { resolveMaskedApiKeyAny } = await import('../src/routes.js');
  const { db } = await import('../src/db.js');
  const prev = db.prepare("SELECT value FROM settings WHERE key='llm_config'").get()?.value;
  const realKey = 'sk-V168TESTKEY9999xy88';
  try {
    db.prepare("INSERT INTO settings (key, value) VALUES ('llm_config', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify({ provider: 'custom', baseUrl: 'http://localhost:9/v1', apiKey: realKey, model: 'm' }));
    const masked = 'sk-' + '*'.repeat(8) + realKey.slice(-4);
    assert.equal(resolveMaskedApiKeyAny('sk-PLAINKEY123'), 'sk-PLAINKEY123', '明文直通不动');
    assert.equal(resolveMaskedApiKeyAny(masked), realKey, '脱敏值须反查还原出真实 Key');
    assert.equal(resolveMaskedApiKeyAny('sk-********0000'), '', '未匹配的脱敏值返回空（不猜 Key）');
    assert.equal(resolveMaskedApiKeyAny(''), '', '空值返回空');
  } finally {
    if (prev != null) db.prepare("INSERT INTO settings (key, value) VALUES ('llm_config', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(prev);
    else db.prepare("DELETE FROM settings WHERE key='llm_config'").run();
  }
});
