import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');

// v1.4.152 用户实报三连：①总管授权建书后"点了确认没生成"（autoPlanPending 竞态 +
// SetupPanel 已挂载不重新 mount）；②聊一两千章超长篇、建书固定 20 章（targetChapters
// 硬编码+工具无章数参数）；③改章数重新生成只出一小截像样的（连续降级占位无提示）
test('v152: request_generate_plan 支持目标章数（不再压缩作者定的篇幅）', () => {
  const tools = serverSrc('tools.js');
  assert.ok(/target_chapters: \{ type: 'number'/.test(tools), '工具须有 target_chapters 参数');
  assert.ok(/严禁擅自压缩作者定的篇幅/.test(tools), '参数描述须禁止压缩篇幅');
  // v1.4.152 空 seed 校验后 executor 为块函数，透传断言用包含式
  assert.ok(/target_chapters \}\) => \{/.test(tools), 'executor 须接收 target_chapters');
  assert.ok(/\{ ok: true, hint: '须由前端建书并触发方案生成', seed, title, genres, target_chapters \}/.test(tools),
    'executor 须透传 target_chapters');
  const routes = serverSrc('routes.js');
  assert.ok(/target_chapters \(number, 可选——作者聊定的目标章节数/.test(routes),
    '提示词工具清单须说明章数参数');
});

test('v152: 建书章数传递与自动开跑竞态修复', () => {
  const panel = webSrc('components/ChatPanel.vue');
  // 章数从事件参数来，不再硬编码 20（事件值缺省时从种子原文提取兜底）
  assert.ok(/targetChapters: Math\.max\(1, Math\.min\(2000, Number\(targetChapters\) \|\| extractChapterTarget\(seed\) \|\| 20\)\)/.test(panel),
    'createNovel 须用事件 targetChapters（缺省时种子提取兜底，clamp 1-2000）');
  assert.ok(!/targetChapters: 20\n/.test(panel), '不得再硬编码 20');
  // 竞态修复：先置标记再 switchTo（旧顺序 onMounted 已跑完，标记永远没人消费）
  assert.ok(/editor\.autoPlanPending = true;\s*\n\s*await editor\.switchTo/.test(panel),
    '须先置 autoPlanPending 再 switchTo');
  assert.ok(/await router\.push\(`\/novel\/\$\{novel\.id\}`\)/.test(panel),
    '全局抽屉场景须显式跳转编辑路由（否则 SetupPanel 不挂载、标记无人消费）');
  assert.ok(/editor\.setWorkspace\('setup'\)/.test(panel), '切书后须强制落 setup 工作区');
  assert.ok(/editor\.autoPlanPending = false;/.test(panel), '创建失败须清标记');
  // manager store 事件带章数
  const store = webSrc('stores/manager.js');
  assert.ok(/targetChapters: Number\(args\.target_chapters\) \|\| 0/.test(store),
    'planRequested 事件须带 targetChapters');
  // SetupPanel watch 兜底：已挂载时标记置位同样触发（onMounted 不会重跑）
  const setup = webSrc('components/SetupPanel.vue');
  assert.ok(/watch\(\s*\[\s*\(\) => store\.autoPlanPending, \(\) => store\.workspace/.test(setup),
    '兜底 watch 须同时监听 pending 与 workspace（先置位后切工作区的时机单监听会错过）');
  // v1.5.0（审查 #11）扩展：busy/planGenerating 须入监听（busy 时保持挂起，解除后触发）
  assert.ok(/\(\) => store\.busy, planGenerating\]/.test(setup), 'v160 扩展监听须含 busy 与 planGenerating');
});

test('v152: 生成前强制保存目标章数 + 章数变化不走 resume', () => {
  const setup = webSrc('components/SetupPanel.vue');
  // target_chapters 进强制落库（防表单值与库值分裂：断点续跑/进度记录读库值）
  assert.ok(/saveNovelSettings\(\{ knowledge_corpus_ids[\s\S]{0,80}target_chapters: Number\(planForm\.value\.targetChapters\)/.test(setup),
    'startPlan 强制保存须含 target_chapters');
  // 章数已改时告知按新章数从头生成（旧 resume 弹窗会误导用户选"继续"）
  assert.ok(/目标章数已从.*改为.*将按新章数从头生成/.test(setup), '章数变化须提示从头生成');
});

test('v152: 占位章统计与完成强提示', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/const placeholderCount = allChapters\.filter/.test(routes), '后端须统计占位章数');
  // v1.4.152 段化并发后 done 章数按实际（plannedCount）
  assert.ok(/totalChapters: plannedCount\(\), placeholderCount \}/.test(routes), 'done 事件须带 placeholderCount');
  const setup = webSrc('components/SetupPanel.vue');
  assert.ok(/含占位章/.test(setup), '前端须有占位章强提示');
  assert.ok(/data\.placeholderCount/.test(setup), '前端须读占位章数');
});

test('v152: 版本号 1.5.0 保持', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.23', `${p} 版本须为 1.5.0`);
  }
});
