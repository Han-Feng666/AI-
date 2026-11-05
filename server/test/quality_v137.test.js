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

// ===== 参考库合并（风格库/知识库单页双 tab，用户反馈没必要分两个窗口）=====

const routerSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'router', 'index.js'), 'utf8');
const appSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'App.vue'), 'utf8');
const refSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'ReferenceLibrary.vue'), 'utf8');

test('v137: 参考库单页双 tab 合并，旧地址自动跳转', () => {
  assert.ok(refSrc.includes("import KnowledgeBase from './KnowledgeBase.vue'"), '参考库页须嵌入知识库组件');
  assert.ok(refSrc.includes("import StyleLibrary from './StyleLibrary.vue'"), '参考库页须嵌入风格库组件');
  assert.ok(refSrc.includes('<KnowledgeBase embedded />'), '知识库须以 embedded 模式嵌入');
  assert.ok(refSrc.includes('<StyleLibrary embedded />'), '风格库须以 embedded 模式嵌入');
  // tab 状态与 URL query 同步（外部直达 /library?tab=style 可落到文风 tab；v1.4.138 增 store 白名单）
  assert.ok(refSrc.includes('route.query.tab'), 'tab 须响应 URL query');
  assert.ok(refSrc.includes("'store'"), 'tab 白名单须含书城（v1.4.138）');
  // 路由：/library 新入口 + 旧地址 redirect（书签/旧链接不 404）
  assert.ok(routerSrc.includes("path: '/library'"), '须注册 /library 路由');
  assert.ok(routerSrc.includes("path: '/styles', redirect:"), '/styles 须重定向');
  assert.ok(routerSrc.includes("path: '/knowledge', redirect:"), '/knowledge 须重定向');
  assert.ok(routerSrc.includes("query: { tab: 'style'"), '/styles 须落到文风 tab');
  assert.ok(routerSrc.includes("query: { tab: 'knowledge'"), '/knowledge 须落到知识 tab');
});

test('v137: 侧边菜单单入口，站内跳转全部指向 /library', () => {
  assert.ok(appSrc.includes('index="/library"'), '菜单须有参考库入口');
  assert.ok(!appSrc.includes('index="/styles"'), '旧风格库菜单项须移除');
  assert.ok(!appSrc.includes('index="/knowledge"'), '旧知识库菜单项须移除');
  // 站内不允许再有直达旧地址的跳转（redirect 只是兜底，入口统一走新地址）
  assert.ok(!vueSrc.includes("router.push('/knowledge')"), '知识库页面不得再跳旧地址');
  const homeSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'Home.vue'), 'utf8');
  assert.ok(!homeSrc.includes("router.push('/styles')") && !homeSrc.includes("router.push('/knowledge')"),
    '首页不得再跳旧地址');
});

test('v137: 两页面 embedded prop 隐藏页头（tab 内不重复大标题）', () => {
  assert.ok(vueSrc.includes('defineProps({ embedded:'), '知识库组件须支持 embedded');
  assert.ok(readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'StyleLibrary.vue'), 'utf8').includes('defineProps({ embedded:'),
    '风格库组件须支持 embedded');
  assert.ok(vueSrc.includes('v-if="!embedded"'), '知识库页头标题须随 embedded 隐藏');
  assert.ok(readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'StyleLibrary.vue'), 'utf8').includes('v-if="!embedded"'),
    '风格库页头标题须随 embedded 隐藏');
});
