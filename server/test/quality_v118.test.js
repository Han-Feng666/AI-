// v1.4.118 回归测试
// 覆盖：①唤醒模板检测扩网（head 窗口 90→150、"是被…醒"去"的"依赖、动词表补吓醒/激醒/摇醒等）
// ②SCENE_LOGIC_PRECHECK 新增清单四【因果链表】（动笔前因果三问，预防正文缺逻辑）
// ③纯逻辑问题提前转定向修复（LOGIC_PROBLEM_RE 公共常量 + attempt>=1 跳过盲重生成）
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v118';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc, libSrc;
let libMod;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  libSrc = fs.readFileSync(path.join(__dirname, '../src/lib.js'), 'utf8');
  libMod = await import('../src/lib.js');
});

// 构造≥150字开头（scanOpeningCliche 最短生效长度）
const mkOpen = (head) => {
  let s = head;
  while (s.length < 160) s += '檐水砸在石阶上，碎成一片白。';
  return s;
};

// ===== 1. 唤醒模板检测扩网 =====

test('v118: head 窗口扩到 150 字（长首句带铺垫不漏检）', () => {
  const m = libSrc.match(/const head = s\.slice\(0, (\d+)\);/);
  assert.ok(m, 'scanOpeningCliche 应定义 head 截取窗口');
  assert.ok(Number(m[1]) >= 150, `head 窗口应 ≥150（当前 ${m[1]}）`);
  const longHead = '这是城南最偏僻的一条老巷子，巷口那盏路灯坏了很多年一直没人修，青石板缝里长满了半人高的苔藓，墙根下堆着谁家淘汰的旧藤椅和瘪了气的搪瓷盆，角落里还立着半截锈成褐色的铁皮烟囱，林川就是在这条巷子最深处的杂物间里被冻醒的';
  assert.ok(longHead.length > 90 && longHead.length <= 150, `用例首句应在 90-150 字之间（当前 ${longHead.length}）`);
  assert.ok(libMod.scanOpeningCliche(mkOpen(longHead)).length > 0, '长首句唤醒开局应命中');
});

test('v118: "是被…醒"不再依赖句尾"的"', () => {
  const m = libSrc.match(/const openAwaken = (.*?);/);
  assert.ok(m, '应保留 openAwaken 独立判定');
  assert.ok(!/醒的\/\.test\(head\)/.test(m[1]) && !/醒的\)\.test/.test(m[1]), 'openAwaken 不应再要求句尾"的"');
  assert.ok(libMod.scanOpeningCliche(mkOpen('深夜里他被一股焦味呛醒，喉咙火辣辣的')).length > 0, '无"的"字的唤醒句应命中');
});

test('v118: 唤醒动词表补全（吓醒/激醒/摇醒/拍醒/闹醒/热醒/憋醒/砸醒）', () => {
  const openAwakenLine = libSrc.match(/const openAwaken = (.*?);/)?.[1] || '';
  const featsAwakenLine = libSrc.match(/if \(\/是被\[\^。！？\\n]\{1,14\}\(醒[\s\S]*?feats\.push\('感官唤醒'\)/)?.[0] || '';
  for (const v of ['吓醒', '激醒', '摇醒', '拍醒', '闹醒', '热醒', '憋醒', '砸醒']) {
    assert.ok(openAwakenLine.includes(v), `openAwaken 动词表应含 ${v}`);
    assert.ok(featsAwakenLine.includes(v), `feats 感官唤醒动词表应含 ${v}`);
  }
  assert.ok(libMod.scanOpeningCliche(mkOpen('林川是被噩梦吓醒的，后背全是冷汗')).length > 0, '吓醒应命中');
  assert.ok(libMod.scanOpeningCliche(mkOpen('陈若辰是被同桌一把摇醒的，监考老师已经朝这边走过来了')).length > 0, '摇醒应命中');
});

test('v118: 正常开局不误报', () => {
  const good = mkOpen('秋雨砸在青石板上，水花溅到脚面。林川踩着水花往巷口跑，怀里揣着还温热的药包');
  assert.strictEqual(libMod.scanOpeningCliche(good).length, 0, '动作中切入的健康开局不应命中唤醒模板');
});

// ===== 2. SCENE_LOGIC_PRECHECK 清单四【因果链表】 =====

test('v118: 动笔前清单新增因果链表（三问：前因/动机/后果）', () => {
  const m = promptsSrc.match(/export const SCENE_LOGIC_PRECHECK = `([\s\S]*?)`;/);
  assert.ok(m, 'SCENE_LOGIC_PRECHECK 应存在');
  const body = m[1];
  assert.ok(body.includes('清单四【因果链表】'), '应含清单四因果链表');
  assert.ok(body.includes('前因') && body.includes('动机') && body.includes('后果'), '因果三格应覆盖前因/动机/后果');
  assert.ok(body.includes('严禁行动之后世界毫无变化') || body.includes('严禁无过渡突变'), '应有后果可见性/转折铺垫硬性要求');
  assert.ok(body.includes('清单三【对话目的表】'), '原有三清单不回退');
});

// ===== 3. 纯逻辑问题提前转定向修复 =====

test('v118: LOGIC_PROBLEM_RE 公共常量且覆盖行为逻辑', () => {
  const m = routesSrc.match(/const LOGIC_PROBLEM_RE = (.*?);/);
  assert.ok(m, '应定义 LOGIC_PROBLEM_RE 常量');
  for (const kw of ['剧情逻辑', '记忆库', '行为逻辑', '因果', '时间线', '动机']) {
    assert.ok(m[1].includes(kw), `LOGIC_PROBLEM_RE 应含 ${kw}`);
  }
  // 两处分流共用同一常量
  const uses = routesSrc.match(/LOGIC_PROBLEM_RE\.test/g) || [];
  assert.ok(uses.length >= 2, `LOGIC_PROBLEM_RE 应被至少两处分流使用（当前 ${uses.length} 处）`);
  assert.ok(!routesSrc.includes('/剧情逻辑|记忆库|因果|时间线|空间|动机|称呼与身份|设定漂移/'), '旧的内联正则应移除');
});

test('v118: 纯逻辑问题 attempt>=1 跳过盲重生成，提前转 iteratePlotFix', () => {
  const m = routesSrc.match(/const logicOnlyProblems = problems\.every\(\(p\) => LOGIC_PROBLEM_RE\.test\(String\(p\.desc\)\)\);[\s\S]{0,200}?if \(attempt < MAX_AUTO_REGENERATE && !\(logicOnlyProblems && attempt >= 1\)\) continue;/);
  assert.ok(m, '应存在纯逻辑问题提前转定向修复的分流（every 判定 + attempt>=1 条件）');
  assert.ok(routesSrc.includes('await iteratePlotFix('), '定向修复路径 iteratePlotFix 应保留');
  // 兜底：逻辑修复仍受预算约束
  assert.ok(routesSrc.match(/logicProblems\.length && llmRewriteBudget > 0/), '定向逻辑修复应受 llmRewriteBudget 约束');
});

// ===== 4. 既有能力不回退 =====

test('v118: 唤醒检测既有动词与组合检测保留', () => {
  for (const v of ['吵醒', '熏醒', '惊醒', '冻醒', '呛醒', '震醒', '晃醒', '硌醒', '凉醒', '疼醒', '叫醒']) {
    assert.ok(libSrc.includes(v), `既有动词 ${v} 不应丢失`);
  }
  assert.ok(libSrc.includes("feats.push('感官唤醒')") && libSrc.includes("feats.push('姿态特写')"), '组合特征检测保留');
});

test('v118: prompt 侧全章禁唤醒令保留（ANTI_AI_STYLE 22m）', () => {
  assert.ok(promptsSrc.includes('章节第一句严禁是') && promptsSrc.includes('被…唤醒'), 'ANTI_AI_STYLE 应保留全章禁唤醒令');
  assert.ok(routesSrc.includes('OPENING_ROUTES'), '开局路线轮换保留（routes.js）');
});
