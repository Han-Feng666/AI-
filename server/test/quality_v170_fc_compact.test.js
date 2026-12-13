import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v1.5.7：总管 429 根因是请求体过大——XML 工具文档（~4.7K 字）与 tools schema
// （~10K 字）内容重复，低 TPM 渠道下测试连接（~50 token）正常而总管 429。
// 修复：原生 tool_calls 探测成功的模型记入 settings，后续请求用精简指南。

const routesSrc = readFileSync(new URL('../src/routes.js', import.meta.url), 'utf8');
const llmSrc = readFileSync(new URL('../src/llm.js', import.meta.url), 'utf8');

test('v170: managerSystemContext compactTools 精简指南替换完整 XML 文档', async () => {
  const { managerSystemContext } = await import('../src/routes.js');
  const full = managerSystemContext(null, { compactTools: false });
  const compact = managerSystemContext(null, { compactTools: true });
  // 完整版：27 个工具逐个编号说明
  assert.ok(/1\. get_novel_progress（读类·免授权）/.test(full), '完整版应含编号工具文档');
  assert.ok(full.length - compact.length > 2500, `精简版应省去工具文档主体（full=${full.length} compact=${compact.length} 省去=${full.length - compact.length}）`);
  // 精简版：格式模板+工具清单保留，参数文档去除
  assert.ok(/工具清单：get_novel_progress（/.test(compact), '精简版应含工具清单');
  assert.ok(/<invoke name="工具名">/.test(compact), '精简版应保留 XML 格式模板（防 FC 模型偶尔文本回退）');
  assert.ok(!/1\. get_novel_progress（读类·免授权）/.test(compact), '精简版不应含完整编号文档');
  // 毒点铁律与行为准则两个场景共用，不得因精简丢失
  assert.ok(compact.includes('情感毒点全局立场'), '精简版保留毒点铁律');
  assert.ok(compact.includes('行为准则'), '精简版保留行为准则');
  assert.ok(compact.includes('remove_keywords'), '精简版保留 remove_keywords 删除提示');
});

test('v170: markFCModel/getFCKnownModels 探测持久化与幂等', async () => {
  const { getFCKnownModels, markFCModel } = await import('../src/routes.js');
  const { db } = await import('../src/db.js');
  const KEY = 'manager_fc_models';
  const orig = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY)?.value || null;
  try {
    db.prepare('DELETE FROM settings WHERE key = ?').run(KEY);
    assert.deepEqual(getFCKnownModels(), [], '初始为空');
    markFCModel('test-fc-model-a');
    assert.deepEqual(getFCKnownModels(), ['test-fc-model-a'], '探测一次即入库');
    markFCModel('test-fc-model-a');
    assert.equal(getFCKnownModels().length, 1, '重复探测幂等不重复记');
    markFCModel('test-fc-model-b');
    assert.deepEqual(getFCKnownModels(), ['test-fc-model-a', 'test-fc-model-b'], '多模型累积');
    markFCModel('');
    markFCModel(null);
    assert.equal(getFCKnownModels().length, 2, '空模型名不记');
  } finally {
    if (orig === null) db.prepare('DELETE FROM settings WHERE key = ?').run(KEY);
    else db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY, orig);
  }
});

test('v170: llm 返回 nativeToolCalls 区分原生 FC 与 XML 文本解析', () => {
  assert.ok(/nativeToolCalls = Array\.isArray\(choice\.message\?\.tool_calls\) && choice\.message\.tool_calls\.length > 0/.test(llmSrc), '原生分支设置标志');
  assert.ok(/nativeToolCalls = Array\.isArray\(retryChoice\.message\?\.tool_calls\) && retryChoice\.message\.tool_calls\.length > 0/.test(llmSrc), '思考模型重试分支同样设置');
  assert.ok(/return \{ content: unescapeUnicode\(content\), finishReason, toolCalls, nativeToolCalls \}/.test(llmSrc), '返回对象携带标志');
});

test('v170: r1 链路精简判定与探测回写（v1.5.11 起默认精简+XML 反向回退）', () => {
  assert.ok(/const compactTools = !getNeedsFullGuideModels\(\)\.includes\(String\(config\.model \|\| ''\)\)/.test(routesSrc), 'r1 默认精简，只有 needs_full_guide 名单内的模型回退完整文档');
  assert.ok(/managerSystemContext\(novelId, \{ compactTools \}\)/.test(routesSrc), 'r1 system 构建传入 compactTools');
  assert.ok(/managerSystemContext\(novelId, \{ compactTools \}\)/.test(routesSrc) && /msgs2/.test(routesSrc.slice(routesSrc.indexOf('msgs2'), routesSrc.indexOf('msgs2') + 800)), 'r2 复用同一判定');
  // v1.5.13：原生 FC 成功点改为块形态（markFCModel + unmarkNeedsFullGuide 同挂）
  assert.ok(/if \(r1\.nativeToolCalls && usedToolCalls\.length\) \{/.test(routesSrc) && /markFCModel\(config\.model\);/.test(routesSrc), '原生 tool_calls 探测回写（正向记录）');
  assert.ok(/unmarkNeedsFullGuide\(config\.model\);/.test(routesSrc), 'v1.5.13 原生 FC 成功即清除 needs_full_guide（名单不再永挂）');
  assert.ok(/usedToolCalls\.length && !r1\.nativeToolCalls\) markNeedsFullGuide\(config\.model\)/.test(routesSrc), 'XML 文本调用反向回退完整文档');
});
