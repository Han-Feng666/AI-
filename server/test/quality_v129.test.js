import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(here, '../src/routes.js'), 'utf8');

// ===== 1. 生成全程进度可见（体感修复核心） =====

test('v129: runIdeaGen 支持进度标签与字数节流 status', () => {
  assert.ok(routesSrc.includes("progressLabel = '正在构思创意'"), 'runIdeaGen 应有默认进度标签');
  assert.ok(routesSrc.includes('out.length - lastMark >= 600'), '应按 +600 字节流推进度（前端 onDelta 未注册，status 是唯一可见通道）');
  assert.ok(routesSrc.includes('`${progressLabel}（已输出 ${out.length} 字）…`'), '进度 status 应带已输出字数');
});

test('v129: 生成开始即发 status，不留静默起点', () => {
  assert.ok(routesSrc.includes('`正在构思 ${ideaCount} 个创意，模型输出较长请稍候…`'), '生成循环前应告知用户开始了（此前从点击到解析完成前 statusText 全程为空）');
});

test('v129: 评审静默窗口（30-90 秒非流式调用）显式告知用户', () => {
  assert.ok(routesSrc.includes("'创意已生成，正在质量评审…'"), 'LLM 评审前应有 status（评审是唯一的静默调用段）');
});

test('v129: 重写与补救轮带区分语境的进度标签', () => {
  assert.ok(routesSrc.includes("runIdeaGen(rewritePrompt, '正在定向重写不达标创意')"), '定向重写应有独立标签');
  assert.ok(routesSrc.includes("runIdeaGen(roundPrompt, '补救轮进行中')"), '违规补救轮应有独立标签');
});

// ===== 2. 进度推送不破坏既有链路 =====

test('v129: 生成/重试/解析链路原有 status 保持', () => {
  for (const kw of ['创意构思完成，正在解析…', '输出内容解析失败，正在自动重试一次…', '质量评审发现', '剔除', '正在按违规反馈自动重试一轮']) {
    assert.ok(routesSrc.includes(kw), `既有 status 链路 ${kw} 不应丢失`);
  }
});

// ===== 3. 节流逻辑行为（onDelta 累积模拟） =====

test('v129: 600 字节流语义——首条进度在 600 字处触发', () => {
  // 与实现同构的语义验证：累积输出每跨 600 字推一条，短输出（<600 字）不推
  const events = [];
  let out = '';
  let lastMark = 0;
  const onDelta = (d) => {
    out += d;
    if (out.length - lastMark >= 600) {
      lastMark = out.length;
      events.push(out.length);
    }
  };
  for (let i = 0; i < 40; i++) onDelta('字'.repeat(30)); // 1200 字
  assert.deepEqual(events, [600, 1200], '应在 600 与 1200 字处各推一条');
  events.length = 0;
  out = ''; lastMark = 0;
  for (let i = 0; i < 10; i++) onDelta('字'.repeat(30)); // 300 字
  assert.deepEqual(events, [], '短输出不应频繁推送');
});
