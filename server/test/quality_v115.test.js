// v1.4.115 回归测试
// 覆盖：灵感硬性约束抽取（bug1/bug2 想法约束被无视/双女主丢失）、
// 方案 deadline 按章节数扩容 + 停滞检测（bug3 1500章只规划200多章）、
// 知识库勾选落库（bug4 勾选被自动取消）、buildChapterSystem 风格库注入（AI 味治理）
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v115';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, setupPanelSrc, inspirationSrc, promptsSrc;
let promptFns;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  setupPanelSrc = fs.readFileSync(path.join(__dirname, '../../web/src/components/SetupPanel.vue'), 'utf8');
  inspirationSrc = fs.readFileSync(path.join(__dirname, '../../web/src/views/InspirationGenerator.vue'), 'utf8');

  // 提取 prompts.js 的约束分析函数组（analyzeConceptConstraints / extractHardConstraints /
  // buildConceptFidelityRule），桩掉 escapePromptInput / CONCEPT_FIDELITY_CORE / 正则常量依赖：
  // analyzeConceptConstraints 用到的 BODY_TRANS_RE 等正则在模块内定义，一并提取
  const fns = [];
  for (const name of ['analyzeConceptConstraints', 'extractHardConstraints', 'buildConceptFidelityRule']) {
    const m = promptsSrc.match(new RegExp(`export function ${name}[\\s\\S]*?\\n\\}`));
    assert.ok(m, `prompts.js 应包含 ${name}`);
    fns.push(m[0].replace(/^export /, ''));
  }
  const consts = [
    promptsSrc.match(/const BODY_TRANS_RE = [^\n]+/),
    promptsSrc.match(/const SOUL_TRANS_RE = [^\n]+/),
    promptsSrc.match(/const NO_FAMILY_RE = [^\n]+/),
    promptsSrc.match(/const HARD_CONSTRAINT_MARK_RE = [^\n]+/),
    promptsSrc.match(/const HARD_CONSTRAINT_SPLIT_RE = [^\n]+/),
    // v1.5.0：analyzeConceptConstraints 新增毒点 flags 依赖的正则常量（沙箱注入）
    promptsSrc.match(/const NEG_PREFIX = [^\n]+/),
    promptsSrc.match(/const NEG_SUFFIX = [^\n]+/),
    promptsSrc.match(/const NO_REBIRTH_RE = [^\n]+/),
    promptsSrc.match(/const NO_CUCKOLD_RE = [^\n]+/)
  ];
  const core = promptsSrc.match(/export const CONCEPT_FIDELITY_CORE = `[\s\S]*?`;/);
  assert.ok(core, 'prompts.js 应包含 CONCEPT_FIDELITY_CORE');
  // v1.5.0：buildConceptFidelityRule 调用 buildPoisonBanBlock（毒点禁令块）。
  // 本测试只验证双女主锁定/硬约束块，毒点块无关——桩成空串即可（真实逻辑由
  // quality_v161_poison.test.js 覆盖）
  const poisonStub = 'const buildPoisonBanBlock = () => "";const buildEmotionPoisonBlock = () => "";';
  promptFns = new Function(
    `${consts.filter(Boolean).map((c) => c[0].replace(/^const/, 'const')).join('\n')}\n${core[0].replace(/^export /, '')}\nconst escapePromptInput = (s) => String(s || '');\n${poisonStub}\n${fns.join('\n')}\nreturn { analyzeConceptConstraints, extractHardConstraints, buildConceptFidelityRule };`
  )();
});

// ===== 1. 硬性约束抽取（bug1：不要家族叛徒被无视）=====

test('v115: extractHardConstraints 抽出禁止型约束', () => {
  const rules = promptFns.extractHardConstraints('主角白手起家。不要出现家族内部的叛徒和竞争者等角色。商业斗争要写实。');
  assert.ok(rules.length >= 1, '应至少抽出一条约束');
  assert.ok(rules.some((r) => r.includes('叛徒')), '应包含叛徒约束原文');
});

test('v115: extractHardConstraints 抽出必须型约束且去重', () => {
  const rules = promptFns.extractHardConstraints('必须写实经商。必须写实经商。节奏要快。');
  const hits = rules.filter((r) => r.includes('必须写实经商'));
  assert.equal(hits.length, 1, '重复约束只保留一条');
});

test('v115: extractHardConstraints 无约束文本返回空', () => {
  assert.deepEqual(promptFns.extractHardConstraints('轻松愉快的种田日常故事'), []);
  assert.deepEqual(promptFns.extractHardConstraints(''), []);
});

test('v115: extractHardConstraints 条数封顶12', () => {
  const many = Array.from({ length: 20 }, (_, i) => `第${i}条不要出现反派。`).join('');
  assert.ok(promptFns.extractHardConstraints(many).length <= 12);
});

// ===== 2. 双女主识别（bug2：双女主丢失）=====

test('v115: analyzeConceptConstraints 识别双女主', () => {
  assert.equal(promptFns.analyzeConceptConstraints('这是一个双女主的故事').dualHeroine, true);
  assert.equal(promptFns.analyzeConceptConstraints('两个女主携手闯荡').dualHeroine, true);
  assert.equal(promptFns.analyzeConceptConstraints('普通男主爽文').dualHeroine, false);
});

test('v115: buildConceptFidelityRule 输出双女主锁定块', () => {
  const out = promptFns.buildConceptFidelityRule('双女主设定，江湖恩怨');
  assert.ok(out.includes('双女主'), '应含双女主锁定块');
  assert.ok(out.includes('严禁合并成一人'), '应含合并禁令');
});

test('v115: buildConceptFidelityRule 含硬性约束编号块', () => {
  const out = promptFns.buildConceptFidelityRule('都市商战。不要出现家族内部的叛徒。女主必须是双女主。');
  assert.ok(out.includes('【作者硬性约束'), '应含硬性约束块');
  assert.ok(out.includes('1.'), '约束应编号');
  assert.ok(out.includes('叛徒'), '约束原文应保留');
  assert.ok(out.includes('废稿红线'), '应声明红线优先级');
});

test('v115: 无约束文本时不含硬性约束块', () => {
  const out = promptFns.buildConceptFidelityRule('轻松种田文');
  assert.ok(!out.includes('【作者硬性约束'), '无约束不应输出空块');
});

// ===== 3. 方案 deadline 扩容与停滞检测（bug3：1500章只生成200多章）=====

test('v115: PLAN_DEADLINE_MS 按 target 扩容且封顶10小时', () => {
  // 提取 try 块内的 deadline 计算表达式并求值验证
  const m = routesSrc.match(/const PLAN_DEADLINE_MS = ([^\n]+);/);
  assert.ok(m, 'routes.js 应包含扩容公式');
  const calc = new Function('target', `return ${m[1]};`);
  assert.equal(calc(20), 120 * 60 * 1000, '短篇保持 120 分钟');
  assert.equal(calc(200), 120 * 60 * 1000, '200 章保持基线');
  assert.ok(calc(1500) > 300 * 60 * 1000, '1500 章应超过 5 小时');
  assert.equal(calc(20000), 600 * 60 * 1000, '超极端封顶 10 小时');
});

test('v115: while 循环含停滞检测分支', () => {
  assert.ok(routesSrc.includes('isPlanStalled()'), '批循环应检查停滞');
  // v1.4.152 起停滞阈值改为分档（超长篇 60 分钟、其余 30 分钟），包含式断言
  assert.ok(routesSrc.includes('PLAN_STALL_MS = target >= 500 ? 60 * 60 * 1000 : 30 * 60 * 1000'), '停滞阈值应分档（超长篇 60 分钟）');
  assert.ok(routesSrc.includes('planLastProgressAt = Date.now(); // 批次成功'), '批次成功应重置停滞锚点');
  assert.ok(routesSrc.includes('if (planLastProgressAt) planLastProgressAt = Date.now();'), '流式取回应刷新停滞锚点');
});

// ===== 4. 知识库勾选落库（bug4：勾选被自动取消）=====

test('v115: SetupPanel 自动保存 watch 覆盖 knowledgeIds 与 lengthClass', () => {
  const m = setupPanelSrc.match(/watch\(\s*\[planForm[^\]]*\]/);
  assert.ok(m, 'SetupPanel 应存在草稿自动保存 watcher');
  assert.ok(m[0].includes('knowledgeIds'), 'watch 数组应包含 knowledgeIds');
  assert.ok(m[0].includes('lengthClass'), 'watch 数组应包含 lengthClass');
});

test('v115: startPlan 生成前强制落库知识库勾选', () => {
  const m = setupPanelSrc.match(/async function startPlan[\s\S]*?store\.generatePlan/);
  assert.ok(m, 'startPlan 应存在');
  // v1.4.152 起强制落库参数扩展了 target_chapters，断言改为包含式（v115 语义不变）
  assert.ok(m[0].includes('saveNovelSettings({ knowledge_corpus_ids: knowledgeIds.value, length_class: lengthClass.value'), '生成前应显式保存知识库勾选与篇幅档');
});

// ===== 5. 首稿风格库注入（AI 味治理）=====

test('v115: buildChapterSystem 处理 styleDNA 与 styleSnippets', () => {
  const m = promptsSrc.match(/export function buildChapterSystem[\s\S]*?\n\}/);
  assert.ok(m, 'prompts.js 应包含 buildChapterSystem');
  const body = m[0];
  assert.ok(body.includes('opts.styleDNA'), '首稿 system 应注入 styleDNA');
  assert.ok(body.includes('opts.styleSnippets'), '首稿 system 应注入 styleSnippets');
  assert.ok(body.includes('真人文风参照'), '应有真人文风参照块');
  assert.ok(body.includes('styles.map'), '应注入风格库 analysis');
});

test('v115: buildChapterSystem 与 buildPolishSystem 风格注入对齐', () => {
  const ch = promptsSrc.match(/export function buildChapterSystem[\s\S]*?\n\}/)[0];
  const po = promptsSrc.match(/export function buildPolishSystem[\s\S]*?\n\}/)[0];
  for (const key of ['styleDNA', 'styleSnippets', '真人文风参照', '本作采用的写作风格参考']) {
    assert.ok(ch.includes(key), `buildChapterSystem 应含 ${key}`);
    assert.ok(po.includes(key), `buildPolishSystem 应含 ${key}`);
  }
});

// ===== 6. 灵感种子原文并入 concept（bug1 前端侧）=====

test('v115: InspirationGenerator 建书时并入种子原文', () => {
  assert.ok(inspirationSrc.includes('【用户原始灵感全文'), 'buildNovelFromIdea 应注入种子原文块');
  assert.ok(/const seed = String\(seedIdea\.value/.test(inspirationSrc), '种子后缀应取 seedIdea 原文');
  assert.ok(/const seedSuffix = seed \? /.test(inspirationSrc), '种子存在时应拼接后缀');
});

// ===== 7. 版本号 =====

test('v115: 版本号已升至 1.4.115 或更高', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const [a, b, c] = String(pkg.version || '').split('.').map(Number);
  assert.ok(a > 1 || b > 4 || c >= 115, `版本 ${pkg.version} 应不低于 1.4.115`);
});
