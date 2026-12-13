import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v1.5.11（用户实报"调用大模型一直 429，1.4 版本都可以"）：v1.5.7 正向 FC 探测
// 死锁——精简需要一次成功调用探测 tool_calls，但渠道对首发全量请求（25K+
// tokens，1.5 系比 1.4 系请求体大数倍）直接 429，永远探测不成功 → 永远全量
// → 永远 429。改为反向探测：默认精简指南，模型实际用 <invoke> XML 文本调用
// 时才回退完整 XML 文档。

const routesSrc = readFileSync(new URL('../src/routes.js', import.meta.url), 'utf8');

test('v175: needs_full_guide 反向探测持久化与幂等', async () => {
  const { getNeedsFullGuideModels, markNeedsFullGuide } = await import('../src/routes.js');
  const { db } = await import('../src/db.js');
  const KEY = 'manager_needs_full_guide';
  const orig = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY)?.value || null;
  try {
    db.prepare('DELETE FROM settings WHERE key = ?').run(KEY);
    assert.deepEqual(getNeedsFullGuideModels(), [], '初始为空');
    markNeedsFullGuide('test-xml-model-a');
    assert.deepEqual(getNeedsFullGuideModels(), ['test-xml-model-a'], 'XML 调用一次即回退');
    markNeedsFullGuide('test-xml-model-a');
    assert.equal(getNeedsFullGuideModels().length, 1, '重复标记幂等');
    markNeedsFullGuide('');
    markNeedsFullGuide(null);
    assert.equal(getNeedsFullGuideModels().length, 1, '空模型名不记');
  } finally {
    if (orig === null) db.prepare('DELETE FROM settings WHERE key = ?').run(KEY);
    else db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY, orig);
  }
});

test('v175: 默认精简破死锁——429 循环下也能发出瘦身请求', () => {
  // 首发请求无条件精简（不依赖任何成功的正向探测），死锁成立条件消失
  assert.ok(/const compactTools = !getNeedsFullGuideModels\(\)\.includes/.test(routesSrc), '默认精简判定');
});

test('v175: XML 文本调用触发回退的两条路径', () => {
  // 主路径：r1 响应 toolCalls 非空但非原生（XML 解析所得）
  assert.ok(/usedToolCalls\.length && !r1\.nativeToolCalls\) markNeedsFullGuide\(config\.model\)/.test(routesSrc), 'r1 XML 调用回退');
  // 兜底重试路径：写意图强制重试里模型用 XML 调用同样回退
  const idx = routesSrc.indexOf('function retryToolCallForWriteIntent');
  const seg = routesSrc.slice(idx, idx + 1600);
  assert.ok(/if \(!r\.nativeToolCalls\) markNeedsFullGuide\(config\.model\)/.test(seg), '兜底重试 XML 调用回退');
  // 回退是一次性的：原生 FC 恢复后不自动清名单（保持简单，多打一轮完整文档无害）
});
