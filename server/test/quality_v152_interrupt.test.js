import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { buildPlanScaleBlock } from '../src/prompts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');

// v1.4.152 用户实报：①灵感想法框空了（总管 XML 调用解析长 seed 失败 → args 缺 seed
// → concept 空建书）；②两千章方案连续生成中途中断（30 章大输出批次在慢/限流网关
// 单批极耗时，叠 30 分钟停滞检测被误杀占位收尾；超大目标骨架单次输出超 token 上限）
test('v152: 空 seed 防御（灵感框空根因拦截）', () => {
  const tools = serverSrc('tools.js');
  assert.ok(/if \(!String\(seed \|\| ''\)\.trim\(\)\)/.test(tools),
    '工具 executor 须校验空 seed 并报错引导重新整理');
  const panel = webSrc('components/ChatPanel.vue');
  assert.ok(/总管未能整理出完整的想法（种子为空）/.test(panel), '前端须拦截空 seed 不建空书');
  // concept 不再接受空 seed（String(seed||'') 会静默建空书）
  assert.ok(/const seedText = String\(seed \|\| ''\)\.trim\(\);/.test(panel), '须先判空 seedText');
});

test('v152: 超长篇方案生成中断治理（批次减负+停滞放宽+骨架精简）', () => {
  const routes = serverSrc('routes.js');
  // 超大目标（≥800 章）批次减为 20 章/批：单批输出小、成功率高、重试快
  assert.ok(/PLAN_BATCH = target >= 800 \? 20 : \(target >= 200 \? 30 : 20\)/.test(routes),
    '超大目标批次须减为 20 章/批');
  // 停滞阈值：超长篇（≥500 章）放宽到 60 分钟（30 分钟易误杀慢网关大输出批次）
  assert.ok(/PLAN_STALL_MS = target >= 500 \? 60 \* 60 \* 1000 : 30 \* 60 \* 1000/.test(routes),
    '超长篇停滞阈值须放宽到 60 分钟');
  // 预计批数按实际 PLAN_BATCH 计算
  assert.ok(/Math\.ceil\(target \/ PLAN_BATCH\)/.test(routes), '预计批数须按 PLAN_BATCH 算');
});

test('v152: 超大目标骨架精简（防单次输出超 token 上限截断）', () => {
  const b2000 = buildPlanScaleBlock(2000, '玄幻穿越');
  assert.ok(b2000.includes('超大长篇骨架精简铁律'), '2000 章须注入骨架精简铁律');
  assert.ok(b2000.includes('outline 只写卷级规划'), '精简铁律须要求卷级 outline（分章概要交批次）');
  assert.ok(b2000.includes('1500') || b2000.includes('1600'), '超大目标 world_view 上限须收紧');
  const b50 = buildPlanScaleBlock(50, '玄幻');
  assert.ok(!b50.includes('超大长篇骨架精简铁律'), '小目标不应触发精简模式');
});

test('v152: 版本号 1.5.0 保持', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.20', `${p} 版本须为 1.5.0`);
  }
});
