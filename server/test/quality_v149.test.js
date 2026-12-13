// v1.4.149 灵感低爽点治理测试。
// 用户实报（只勾玄幻生成的三条创意）：
// ①金手指全是负债型/自损型——"赊账还债逐期涨价"（负债型）、"反噬本命元力/
//   噬灵/耗灵力极巨/读不了活人看不见未来"（自损残废型）；
// ②hook 全是被动挨打零爽点——被反咬坐实罪名/被催债/被烧棚子，主角无一个占上风时刻；
// ③主线撞"翻案"——"把当年那桩被反咬的叛宗旧案整本掀翻"拆字躲过旧正则；
// ④主角全是底层打工身份（铁匠/摆摊傀儡匠/守药弟子）——玄幻大盘一半是高位开局。
// 治理：GF_PATTERNS 去压抑化+补高爽点模式、ID_TIERS 补高位档、CONFLICT_FANTASY
// 补爽文主轴三轴、OPENING 第一条钉死"开局第一胜属于主角"、IDEAS_SYSTEM/评审
// 提示词加爽点硬底线、deterministicWeakScan 加负债/自损两道机械门（用户明确
// 要的题材放行）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GF_DEBT_RE, scanGfSelfMaim } from '../src/prompts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

// 用户实报三条创意的金手指原文片段（万骨回响/先赊后偿/一畹成疆）
const IDEA1_GF = '金手指：地脉回望——以掌触地，回放大地记忆里留下的痕迹。限制：读不了活人体内，更看不见未来，灵力耗损随深度陡增，且耗灵力极巨。';
const IDEA2_GF = '从此被分期催债的傀灵逼着一路爬升。看见最后一页写着一行小字——每一期，涨价。过期不还会被锁一门技艺，代价由傀灵分期上门催收。';
const IDEA3_GF = '限制：窃灵花噬灵，几天不种药不吸草木灵气就反噬他本命元力；且古训见则焚之。';

test('v149: 负债型金手指门命中实报文本、不误伤市场主流金手指', () => {
  for (const t of [IDEA2_GF, '欠下分期灵债', '每一期都要涨价', '赊来的古傀', '结清旧债并继承底蕴']) {
    assert.ok(GF_DEBT_RE.test(t), `负债型应命中：${t.slice(0, 24)}`);
  }
  // 市场主流（白得+滚雪球）零命中
  for (const t of [
    '签到获得至尊骨，每十日可签到一次',
    '每日结算面板，行为可结算为熟练度直接加点无视瓶颈',
    '随身空间种植灵药，药龄百倍加速',
    '用人情换来阵法长老的指点，人情越积越多'
  ]) {
    assert.ok(!GF_DEBT_RE.test(t), `不应误伤主流金手指：${t.slice(0, 20)}`);
  }
});

test('v149: 自损残废型扫描命中实报文本（>=2 词）、不误伤共生/成长线措辞', () => {
  assert.ok(scanGfSelfMaim(IDEA1_GF).length >= 2, '万骨回响（耗灵极巨+读不了+看不见未来）应判自损残废');
  assert.ok(scanGfSelfMaim(IDEA3_GF).length >= 2, '一畹成疆（噬灵+反噬）应判自损残废');
  assert.ok(scanGfSelfMaim('三天不动用就反噬').length >= 2, '闲置反噬句式应命中（不X就反噬+反噬）');
  // 单词命中（共生伙伴有脾气类合法措辞）不得误判
  assert.ok(scanGfSelfMaim('剑灵共生，剑灵替他挡下致命一击，偶尔闹脾气').length < 2, '共生增幅型合法措辞不应误判');
  assert.ok(scanGfSelfMaim('修为随境界稳固增长，冷却一炷香').length === 0, '成长线限制零命中');
});

test('v149: deterministicWeakScan 链挂负债/自损两道机械门且带用户放行开关', () => {
  const chain = routesSrc.match(/const deterministicWeakScan = \(list\) => \{[\s\S]*?return \{ weakIdx, reasons \};/);
  assert.ok(chain, 'deterministicWeakScan 必须存在');
  assert.ok(chain[0].includes('GF_DEBT_RE.test(gfFullBlobOf(it))'), '预扫一必须含负债型判定');
  assert.ok(chain[0].includes('scanGfSelfMaim(gfFullBlobOf(it)).length >= 2'), '预扫一必须含自损型判定（双词阈值防误伤）');
  assert.ok(routesSrc.includes('const seedAllowsDebt = seedAllowsByMention'), '负债门须有用户想法放行开关');
  assert.ok(routesSrc.includes('const seedAllowsBacklash = seedAllowsByMention'), '自损门须有用户想法放行开关');
  // 重写轮必须知道新禁令
  assert.ok(routesSrc.includes('严禁负债型金手指'), 'rewritePrompt 须含负债型禁令');
  assert.ok(routesSrc.includes('严禁自损残废型金手指'), 'rewritePrompt 须含自损型禁令');
});

test('v149: CASE_MAIN_RE 补"翻案/旧案拆字/昭雪"变体、不误伤爽文冲突', () => {
  const m = routesSrc.match(/const CASE_MAIN_RE = (\/[^/]+\/)/);
  assert.ok(m, 'CASE_MAIN_RE 必须存在');
  const re = eval(m[1]);
  for (const t of ['将当年那桩被反咬的叛宗旧案整本掀翻', '为蒙冤的师父翻案', '沉冤昭雪之路']) {
    assert.ok(re.test(t), `应命中翻案骨架：${t}`);
  }
  for (const t of ['除名翻盘当众撕碎旧判词', '大比之上以低阶碾压高阶', '夺宝机缘截胡神物']) {
    assert.ok(!re.test(t), `不应误伤爽文主轴：${t}`);
  }
});

test('v149: GF_PATTERNS 去压抑化并补高爽点模式', () => {
  const gf = routesSrc.match(/const GF_PATTERNS = \[([\s\S]*?)\];/);
  assert.ok(gf, 'GF_PATTERNS 池必须存在');
  for (const kw of ['交易套利型', '共生增幅型', '至宝养成型', '面板数值型']) {
    assert.ok(gf[1].includes(kw), `模式池应含高爽点模式「${kw}」`);
  }
  assert.ok(!gf[1].includes('交易对价型'), '交易对价型措辞已证实引导欠债流，必须更名');
  assert.ok(!gf[1].includes('共生反噬型'), '共生反噬型措辞已证实引导自损流，必须更名');
  assert.ok(gf[1].includes('严禁写成欠债/分期/被催收/逐期涨价'), '交易套利型须封死欠债方向');
  assert.ok(gf[1].includes('严禁写成反噬本命/闲置噬灵'), '共生增幅型须封死自损方向');
  assert.ok(gf[1].includes('严禁写成"耗灵极巨/读不了这看不见那"的残废自限版'), '推演复盘型须封死残废版');
});

test('v149: ID_TIERS 补高位档、CONFLICT_FANTASY 补爽文主轴三轴', () => {
  const tiers = routesSrc.match(/const ID_TIERS = \[([\s\S]*?)\];/);
  assert.ok(tiers[1].includes('天骄妖孽'), '身份档位池须含天骄高位档（用户实报：主角不一定是废柴）');
  assert.ok(tiers[1].includes('世家贵子'), '身份档位池须含世家高位档');
  const conflict = routesSrc.match(/const CONFLICT_FANTASY = \[([\s\S]*?)\];/);
  assert.ok(conflict[1].includes('除名翻盘'), '冲突池须含除名翻盘轴');
  assert.ok(conflict[1].includes('天骄对决'), '冲突池须含天骄对决轴');
  assert.ok(conflict[1].includes('夺宝机缘'), '冲突池须含夺宝机缘轴');
  // axisBlock 与开场驱动同步
  assert.ok(routesSrc.includes('严禁整批全挤在社会最底层给人打工'), 'axisBlock 须禁止整批底层打工');
  assert.ok(routesSrc.includes('开局第一胜必须属于主角'), '开场驱动须钉死开局第一胜');
  assert.ok(routesSrc.includes('【负债型/自损型金手指禁令】'), 'axisBlock 须有负债/自损禁令条');
});

test('v149: IDEAS_SYSTEM 爽点硬底线 + 身份市场基线 + 评审两维同步', () => {
  const sys = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(sys.includes('⑪ 爽点兑现硬底线'), '自检须含爽点硬底线');
  assert.ok(sys.includes('主角是主动出手方与获胜方'), '爽点兑现须主角获胜');
  assert.ok(sys.includes('一是负债型') && sys.includes('二是自损残废型'), '金手指风向须禁负债/自损');
  assert.ok(sys.includes('主角身份市场基线'), '须有主角身份市场基线段');
  assert.ok(sys.includes('世家神子/宗门真传/天骄妖孽'), '身份基线须列高位开局');
  assert.ok(sys.includes('占上风'), '⑤ 优势兑现须要求主角占上风');
  const review = promptsSrc.match(/export const IDEAS_QUALITY_REVIEW_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(review.includes('负债型'), '评审 hook_power 须能判负债型');
  assert.ok(review.includes('自损残废型'), '评审须能判自损残废型');
  assert.ok(review.includes('全程被动挨打'), '评审须能判被动挨打零爽点钩子');
});
