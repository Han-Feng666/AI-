// v1.4.137 导入即双学测试。
// 用户反馈："导入一次就风格库和知识库一起学不就好了吗？这样就不用转来转去的"
// ——知识学习管线 learned 后自动衍生风格库（复用全部块分析，仅 1 次综合调用），
// 失败不回滚 learned，手动"转为文风库"按钮保留作补齐通道。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const apiSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'api', 'index.js'), 'utf8');
const vueSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'KnowledgeBase.vue'), 'utf8');

test('v137: 衍生核心抽为公共函数，学习管线与手动路由共用', () => {
  assert.ok(routesSrc.includes('async function deriveStyleFromCorpus(corpusId, config, onStatus)'),
    '公共函数签名应为 (corpusId, config, onStatus)');
  // 调用方：主管线自动同步 + relearn 自动同步 + 手动路由
  const callCount = (routesSrc.match(/await deriveStyleFromCorpus\(/g) || []).length;
  assert.ok(callCount >= 3, `应有 3 处调用（管线/relearn/手动路由），实际 ${callCount}`);
});

test('v137: 知识学习管线 learned 后自动同步文风库，失败不回滚', () => {
  // 挂点必须在 learned 状态落库之后、函数 return 之前
  const m = routesSrc.match(/updateCorpusStatus\(corpusId, 'learned', \{ analysis: JSON\.stringify\(parsed[\s\S]{0,1600}?return \{ corpusId, analysis: parsed \}/);
  assert.ok(m, '自动衍生必须挂在主管线 learned 之后 return 之前');
  const seg = m[0];
  assert.ok(seg.includes('await deriveStyleFromCorpus(corpusId, config'), '主管线必须自动调用衍生');
  assert.ok(seg.includes('if (!ctrl.signal.aborted)'), '用户中止学习后不得继续衍生');
  assert.ok(seg.includes("文风库自动生成失败（知识库学习成果不受影响"), '失败只警告不回滚 learned');
  assert.ok(seg.includes('转为文风库'), '失败提示须给出手动补齐通道');
});

test('v137: 重新深入学习完成后同样自动刷新文风库', () => {
  const m = routesSrc.match(/updateCorpusStatus\(corpus\.id, 'learned', \{ analysis: JSON\.stringify\(parsed[\s\S]{0,1400}?end\(\{ type: 'done', data: \{ corpus: getCorpus\(corpus\.id\)/);
  assert.ok(m, 'relearn 路由须在 learned 后自动同步');
  const seg = m[0];
  assert.ok(seg.includes('await deriveStyleFromCorpus(corpus.id, config'), 'relearn 必须自动调用衍生');
  assert.ok(seg.includes('if (!ctrl.signal.aborted)'), '中止后不得继续衍生');
  assert.ok(seg.includes('文风库自动刷新失败'), '失败只警告');
});

test('v137: 自动衍生复用昂贵产物（不重跑块分析/打标），幂等覆盖', () => {
  const fn = routesSrc.match(/async function deriveStyleFromCorpus\([\s\S]{0,5000}?\n\}/);
  assert.ok(fn, '公共衍生函数必须存在');
  const s = fn[0];
  assert.ok(!s.includes('analyzeChunksRateLimited') && !s.includes('tagSlicesRateLimited'),
    '自动衍生绝不能重跑块分析与打标（否则学习耗时翻倍）');
  assert.ok(s.includes("SELECT id FROM styles WHERE name = ?"), '幂等：同名衍生风格覆盖重建');
  assert.ok(s.includes('（文风）'.slice(0, 2)) || s.includes('（文风）'), '风格命名沿用《书名》（文风）约定');
});

test('v137: 手动"转为文风库"按钮保留（自动链路的补齐通道）', () => {
  assert.ok(vueSrc.includes('转为文风库'), '前端按钮必须保留');
  assert.ok(apiSrc.includes('deriveStyleFromKnowledge'), 'api 层方法必须保留');
});
