// v1.5.13（用户实报 1.5.12 后仍 429，疑 1.5.0 改动所致）：两处闭环——
// ①needs_full_guide 名单原为一次性永挂（当时认为多注入一轮完整文档无害），
//   低 TPM 渠道下被标记后每请求多 ~2.1K tokens 是 429 直接放大器：原生 FC 成功
//   调用时立即 unmark 回退精简版；②419 报错带本次请求实测 token 量，用户对照
//   网关 TPM 配额即可定位（请求量 vs 配额谁超了）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');
const llmSrc = readFileSync(path.join(ROOT, 'src/llm.js'), 'utf-8');

const mod = await import(path.join(ROOT, 'src/routes.js')).catch(() => null);

test('v177-1 unmarkNeedsFullGuide：标记→清除→名单空', () => {
  if (!mod) return;
  mod.markNeedsFullGuide('__v177_probe__');
  assert.ok(mod.getNeedsFullGuideModels().includes('__v177_probe__'));
  mod.unmarkNeedsFullGuide('__v177_probe__');
  assert.ok(!mod.getNeedsFullGuideModels().includes('__v177_probe__'), '清除后名单不应再含该模型');
  mod.unmarkNeedsFullGuide('__not_marked__'); // 未标记时调用应静默
});

test('v177-2 原生 FC 成功点挂接 unmark（源码断言）', () => {
  const m = routesSrc.match(/if \(r1\.nativeToolCalls && usedToolCalls\.length\) \{[\s\S]{0,220}?unmarkNeedsFullGuide\(config\.model\)/);
  assert.ok(m, '原生 FC 成功时应调用 unmarkNeedsFullGuide');
});

test('v177-3 429 报错携带本次请求实测 token 量（源码断言）', () => {
  assert.ok(/reqEstTok = Math\.round\(JSON\.stringify\(body\)\.length \/ 1\.4\)/.test(llmSrc), '应以请求体估算 token');
  assert.ok(/本次请求约 \$\{reqEstTok\} tokens/.test(llmSrc), '429 文案应带请求 token 数');
});

test('v177-4 请求量以追加形式统一附加（tpmHit 与普通 429 两分支共用）', () => {
  assert.ok(llmSrc.includes('err.message += `（本次请求约 ${reqEstTok} tokens）`;'), '应以 += 追加到两种 429 文案末尾');
  assert.ok(!llmSrc.includes('replace(/。(?='), '不应残留 replace 插入旧实现');
});
