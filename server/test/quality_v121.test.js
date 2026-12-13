// v1.4.121 回归测试
// 覆盖：灵感生成器反模板二轮——①提示词去负面词汇枚举（防大象效应）②玄幻专用冲突池
// ③评审管线确定性预扫（牺牲型代价 + 惨案查案骨架，正则零成本必跑）④评审 payload 补 golden_finger
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v121';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc;
let promptMod;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  promptMod = await import('../src/prompts.js');
});

// ===== 1. 提示词去负面词汇枚举（大象效应） =====

test('v121: IDEAS_SYSTEM 不再枚举牺牲型代价词汇', () => {
  const body = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(!body.includes('燃烧寿命'), '不应再枚举"燃烧寿命"类负面词汇（会反向教模型用）');
  assert.ok(!body.includes('失去记忆'), '不应再枚举"失去记忆"');
  assert.ok(!body.includes('献祭情感'), '不应再枚举"献祭情感"');
  assert.ok(!body.includes('以命换力'), '不应再枚举"以命换力"');
  assert.ok(body.includes('每一次使用都让主角保持完整'), '⑧条应有正向表述');
  assert.ok(body.includes('严禁"每次使用都要付出某种牺牲"的设计'), '风向段应有禁令但不含词汇枚举');
});

test('v121: 开局钩子禁灭门懒人开局 + 超凡题材主线指引', () => {
  const body = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('开局严禁用灭门/灭族/满门被杀惨案作驱动'), '②条应禁灭门开局');
  assert.ok(body.includes('玄幻/修仙等超凡题材的主线从资源争夺/大比争锋/宗门博弈/势力攻防/外患压境里选'), '④条应给超凡题材主线指引');
});

// ===== 2. 玄幻专用冲突池 =====

test('v121: CONFLICT_FANTASY 专用冲突池且按题材分轨', () => {
  const m = routesSrc.match(/const CONFLICT_FANTASY = \[([^\]]+)\]/);
  assert.ok(m, '应定义 CONFLICT_FANTASY 冲突池');
  for (const kw of ['宗门资源争夺', '大比与排位之争', '势力扩张与卫戍', '规则漏洞']) {
    assert.ok(m[1].includes(kw), `玄幻冲突池应含 ${kw}`);
  }
  // v1.4.143/144 路由重构：字面三目改为 pickSpinePool 内的优先级分支（行为等价）
  assert.ok(routesSrc.includes('if (hasTrueFantasyTag(joined) || /剑与魔法|矮人|哥布林|漫威|DC|哈利波特/.test(joined)) return CONFLICT_FANTASY;'), '冲突池应按玄幻优先分轨');
});

// ===== 3. 评审管线确定性预扫 =====

test('v121: 确定性预扫正则定义且行为正确', () => {
  const costM = routesSrc.match(/const COST_ABUSE_RE = new RegExp\(\[([\s\S]*?)\]\.join\('\|'\)/);
  assert.ok(costM, '应定义 COST_ABUSE_RE');
  const re = new RegExp(costM[1].split(',').map((s) => s.trim().replace(/^'/, '').replace(/'$/, '')).join('|'));
  assert.ok(re.test('金手指每次使用都会燃烧生命'), '应命中燃烧生命');
  assert.ok(re.test('代价是失去记忆'), '应命中失去记忆');
  assert.ok(re.test('每施展一次就会折寿三年'), '应命中折寿');
  assert.ok(!re.test('每日签到领灵石'), '签到类不应误伤');
  assert.ok(!re.test('冷却时间一个时辰'), '冷却限制不应误伤');
  const caseM = routesSrc.match(/const CASE_MAIN_RE = (\/[^/]+\/)/);
  assert.ok(caseM, '应定义 CASE_MAIN_RE');
  const caseRe = eval(caseM[1]);
  assert.ok(caseRe.test('全家被灭门后他踏上查案之路'), '应命中灭门+查案');
  assert.ok(caseRe.test('寻找真凶'), '应命中追凶');
  assert.ok(!caseRe.test('宗门大比夺魁'), '大比冲突不应误伤');
});

test('v121: 预扫在 LLM 评审之前且不受 0.6 预算跳过限制', () => {
  // v1.4.145：确定性预扫抽成 deterministicWeakScan（供重写产物复核复用），
  // reviewAndRewrite 先跑确定性扫描再进 LLM 评审，重写产物必须复核一轮
  const m = routesSrc.match(/const deterministicWeakScan = \(list\) => \{[\s\S]*?预扫一：牺牲型代价金手指/);
  assert.ok(m, '确定性预扫应在独立函数中、先于 LLM 评审执行');
  const r = routesSrc.match(/const reviewAndRewrite = async \(list, depth = 0\) => \{[\s\S]*?deterministicWeakScan\(list\)[\s\S]*?预扫二：LLM 评审兜底/);
  assert.ok(r, '评审函数应先跑确定性预扫再做 LLM 评审');
  assert.ok(routesSrc.includes('seedAllowsCost'), '用户灵感要求代价时应放行');
  assert.ok(routesSrc.includes('if (elapsedMs() <= IDEAS_TIME_BUDGET_MS * 0.6) {'), 'LLM 评审应受 0.6 预算闸（预扫不受）');
  assert.ok(routesSrc.includes('预扫二：LLM 评审兜底'), '评审降级为兜底');
  assert.ok(routesSrc.includes('return reviewAndRewrite(merged, depth + 1)'), '重写产物须复核（确定性扫描再跑一轮）');
});

test('v121: 评审 payload 包含 golden_finger 字段', () => {
  // v1.4.125 起 payload 升级为 protagonist 对象（identity + golden_finger），
  // 服务于评审 logic 维的越权光环判定——字段仍在即通过
  const m = routesSrc.match(/protagonist: it\.protagonist \? \{ identity: it\.protagonist\.identity, golden_finger: it\.protagonist\.golden_finger \}/)
    || routesSrc.match(/golden_finger: it\.protagonist\?\.golden_finger/);
  assert.ok(m, '评审输入应含 golden_finger（否则评审看不到金手指代价问题）');
});

test('v121: 定向重写提示词含成长线与查案禁令', () => {
  const m = routesSrc.match(/const rewritePrompt = `[\s\S]*?`;/);
  assert.ok(m, '重写提示词应存在');
  assert.ok(m[0].includes('金手指限制用成长线表达'), '重写要求应含成长线');
  // v1.4.125 措辞演进：严禁查案/追凶/追查旧事/遗愿执行骨架
  assert.ok(m[0].includes('严禁查案/追凶'), '重写要求应含查案禁令');
  assert.ok(m[0].includes('严禁灭门/灭族/满门被杀惨案开局'), '重写要求应含灭门开局禁令');
});

// ===== 4. 非相关能力不回退 =====

test('v121: v120 成果保留（成长线导向 + 玄幻正统约束不强制代价）', () => {
  const ideasBody = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(ideasBody.includes('金手指设计风向'), 'v120 风向段保留');
  assert.ok(ideasBody.includes('限制走成长线'), 'v120 ①条成长线导向保留');
  const canon = promptMod.buildXuanhuanCanonBlock(['玄幻']);
  assert.ok(canon.includes('限制走修炼成长线'), 'v120 玄幻约束保留');
  assert.ok(!canon.includes('金手指代价必须是修炼资源代价'), 'v120 去代价令保留');
});
