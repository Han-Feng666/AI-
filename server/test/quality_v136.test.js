// v1.4.136 灵感配方治理测试。
// 用户实报三条创意（吞兵入骨/十年不出鞘/戒律有生门）同一配方换皮：
// 底层边缘蛰伏者 + 积累蓄势型金手指 + 借规则反杀开局，且"宋沉？不——宋迟"
// 生成残留物与全文半角标点直接放行。治理四件套：
// ①金手指成长模式/主角身份档位两个按序硬分配轴 ②distinctiveness 评审扩六项
// ③预扫 1.6 生成残留物硬伤 ④gateIdeas 中文标点归一化。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

test('v136: 金手指成长模式池与身份档位池存在且槽位数充足', () => {
  const gfPatterns = routesSrc.match(/const GF_PATTERNS = \[([\s\S]*?)\];/);
  assert.ok(gfPatterns, 'GF_PATTERNS 池必须存在');
  const gfItems = gfPatterns[1].split("',").length;
  assert.ok(gfItems >= 7, `金手指成长模式池至少 7 项（ideaCount 上限 6），实际 ${gfItems}`);
  // 成长模式覆盖面：积累蓄势之外必须另有方向（用户实报三条全是积累蓄势型）。
  // v1.4.139：「转化汲取型」措辞引导吞噬流，已替换为「万法熔铸型」。
  // v1.4.149：「交易对价型」引导欠债流、「共生反噬型」引导自损流（用户实报还债/
  // 反噬式金手指毫无看点），分别改造为「交易套利型」「共生增幅型」。
  for (const kw of ['万法熔铸', '规则洞察', '推演复盘', '交易套利']) {
    assert.ok(gfPatterns[1].includes(kw), `成长模式池应含「${kw}」方向`);
  }
  const idTiers = routesSrc.match(/const ID_TIERS = \[([\s\S]*?)\];/);
  assert.ok(idTiers, 'ID_TIERS 池必须存在');
  const tierItems = idTiers[1].split("',").length;
  assert.ok(tierItems >= 7, `身份档位池至少 7 项，实际 ${tierItems}`);
  // 底层蛰伏只许占一档（用户实报三条主角全是底层边缘蛰伏者）
  for (const kw of ['陨落重起', '伪装潜伏', '体制内新人', '在野散人']) {
    assert.ok(idTiers[1].includes(kw), `身份档位池应含「${kw}」档`);
  }
});

test('v136: 新轴按序硬分配且进入 axisBlock', () => {
  assert.ok(routesSrc.includes("const patternSlots = shuffle(GF_PATTERNS).slice(0, ideaCount);"),
    '成长模式槽位必须按序分配');
  assert.ok(routesSrc.includes("const tierSlots = shuffle(ID_TIERS).slice(0, ideaCount);"),
    '身份档位槽位必须按序分配');
  assert.ok(routesSrc.includes('金手指成长模式按序分配'), 'axisBlock 须声明成长模式按序分配');
  assert.ok(routesSrc.includes('主角身份档位按序分配'), 'axisBlock 须声明身份档位按序分配');
  assert.ok(routesSrc.includes('${patternSlots.join(\' ／ \')}'), '成长模式清单须注入 axisBlock');
  assert.ok(routesSrc.includes('${tierSlots.join(\' ／ \')}'), '身份档位清单须注入 axisBlock');
  // 模式骨架不得替换的硬措辞（对齐冲突轴的钉死强度）
  assert.ok(routesSrc.includes('成长模式骨架不得替换'), '成长模式分配必须是硬约束');
  assert.ok(routesSrc.includes('档位不得替换'), '身份档位分配必须是硬约束');
});

test('v136: 换皮雷同定义从三项扩到六项（axisBlock 与 rewritePrompt 同步）', () => {
  const sixItemDef = '主角身份档位、金手指成长模式、主线骨架、优势/金手指具体机制、冲突形态、开局行动路径六项中有两项相同即视为换皮雷同';
  assert.ok(routesSrc.includes(sixItemDef), 'axisBlock 换皮定义须为六项中两项');
  assert.ok(routesSrc.includes('金手指具体能力不同但成长模式相同也计一项相同'),
    'axisBlock 须明确"具体能力不同但模式相同"仍计同构');
  assert.ok(routesSrc.includes('世界观专有设定彼此独立'), 'axisBlock 须禁止跨创意沿用专有设定');
  // rewritePrompt 同步：重写轮必须知道六项口径
  assert.ok(routesSrc.includes('主角身份档位/金手指成长模式/主线骨架/优势机制/冲突形态/开局行动路径至少两项换新'),
    'rewritePrompt 须同步六项换新口径');
  assert.ok(routesSrc.includes('世界观专有设定（王朝/宗门/机构/地名）严禁与本批其他创意重名'),
    'rewritePrompt 须禁止世界观重名');
});

test('v136: LLM 评审 distinctiveness 扩六项并明确同构判例', () => {
  // v1.4.149：档位清单补天骄妖孽/世家贵子、模式清单更名交易套利/共生增幅
  assert.ok(promptsSrc.includes('主角身份档位（底层蛰伏/陨落重起/天骄妖孽/世家贵子/伪装潜伏/体制内新人/在野散人/执棋代理人/上位者困境'),
    '评审 distinctiveness 须列身份档位清单');
  assert.ok(promptsSrc.includes('金手指成长模式（积累蓄势/万法熔铸/规则洞察/赋予承诺/至宝养成/面板数值/交易套利/推演复盘/共生增幅/场域主宰'),
    '评审 distinctiveness 须列成长模式清单');
  const m = promptsSrc.match(/distinctiveness[\s\S]{0,600}?六项中有两项与批内某条相同/);
  assert.ok(m, '评审须按六项中两项判定换皮');
  assert.ok(promptsSrc.includes('具体能力不同但成长模式相同（如都是"资源随时间积累、用掉清零重蓄"式积累蓄势型）计一项相同'),
    '评审须明确积累蓄势同构判例（用户实报形态）');
  assert.ok(promptsSrc.includes('具体职业不同但档位相同（如都是底层杂役/学徒式蛰伏者）计一项相同'),
    '评审须明确底层蛰伏同构判例');
});

test('v136: 预扫 1.6 生成残留物检测——命中用户实报实例、不误伤合法修辞', () => {
  const m = routesSrc.match(/const DRAFT_ARTIFACT_RE = (\/[^/]+\/[a-z]*);/);
  assert.ok(m, 'DRAFT_ARTIFACT_RE 必须存在于预扫链');
  const RE = eval(m[1]);
  // 用户实报实例：自我更正残留
  assert.ok(RE.test('守夜杂役宋沉？不——宋迟'), '「？不——」残留须命中');
  assert.ok(RE.test('他叫陈平？不对，是陈安'), '「？不对，」残留须命中');
  assert.ok(RE.test('名字是林晚？不是，是林婉'), '「？不是，」残留须命中');
  assert.ok(RE.test('真名是沈知白更正：沈知墨'), '「更正：」残留须命中');
  // 合法修辞不误伤
  assert.ok(!RE.test('他要的不是宝物，是认输的仇人低头'), '「不是X，是Y」修辞不得误伤');
  assert.ok(!RE.test('他觉得这事不对劲'), '「不对劲」不得误伤');
  assert.ok(!RE.test('为什么是他？不是更强的人？'), '反问句「不是更强的人」不得误伤');
  assert.ok(!RE.test('赢的从来不是拳头，是脑子'), '常见「不是拳头，是脑子」修辞不得误伤');
});

test('v136: 预扫 1.6 位于预扫 1.5 之后、LLM 评审之前（确定性层先行）', () => {
  const p15 = routesSrc.indexOf('预扫 1.5：换皮查重');
  const p16 = routesSrc.indexOf('预扫 1.6：生成残留物硬伤');
  const p2 = routesSrc.indexOf('预扫二：LLM 评审兜底');
  assert.ok(p15 > 0 && p16 > p15 && p2 > p16, `预扫顺序应为 1.5(${p15}) < 1.6(${p16}) < 二(${p2})`);
  // 残留物覆盖嵌套字段：selling_point/protagonist/story_engine 均入 blob
  const blobSrc = routesSrc.match(/预扫 1\.6[\s\S]{0,1600}?valsOf\(it\.story_engine\)/);
  assert.ok(blobSrc, '残留物检测必须覆盖 story_engine 嵌套字段');
  assert.ok(/valsOf\(it\.protagonist\)/.test(routesSrc), '残留物检测必须覆盖 protagonist 字段');
});

test('v136: gateIdeas 标点归一化——中文语境半角转全角、短英文标签不动', () => {
  assert.ok(routesSrc.includes('标点归一化'), 'gateIdeas 须有标点归一化步骤');
  const norm = routesSrc.match(/const normDeep = \(v\) => \{([\s\S]*?)\n      \};/);
  assert.ok(norm, 'normDeep 深度归一化函数必须存在');
  // 阈值：≥8 中文字符才替换（保护 genre/纯英文/短标签）
  assert.ok(norm[1].includes('/[\\u4e00-\\u9fff]/g'), '归一化须以中文字符语境为前提');
  // 深度递归覆盖嵌套对象与数组（story_engine/protagonist）
  assert.ok(norm[1].includes('Array.isArray(v)'), '归一化须递归数组');
  assert.ok(norm[1].includes('typeof v === \'object\''), '归一化须递归对象');
  // 行为验证（测试内复现实现，锁定语义）
  const normDeep = (v) => {
    if (typeof v === 'string') {
      return (v.match(/[\u4e00-\u9fff]/g) || []).length >= 8
        ? v.replace(/,/g, '，').replace(/;/g, '；').replace(/:/g, '：') : v;
    }
    if (Array.isArray(v)) return v.map(normDeep);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, val] of Object.entries(v)) out[k] = normDeep(val);
      return out;
    }
    return v;
  };
  const r = normDeep({
    hook: '他吞下碎剑,借残存剑意卸剑锋:死对头的剑成了喂他的第一口粮',
    genre: '玄幻',
    tags: ['fantasy, epic'],
    engine: { twist: '证据缝进符纸夹层;从这一刻起' },
    empty: null,
    num: 42
  });
  assert.equal(r.hook, '他吞下碎剑，借残存剑意卸剑锋：死对头的剑成了喂他的第一口粮');
  assert.equal(r.genre, '玄幻');
  assert.equal(r.tags[0], 'fantasy, epic', '纯英文标签不得被改写');
  assert.equal(r.engine.twist, '证据缝进符纸夹层；从这一刻起');
  assert.equal(r.empty, null);
  assert.equal(r.num, 42);
});

test('v136: 确定性预扫仍不受时间预算约束（残留物/换皮查重零成本先跑）', () => {
  // 预扫 1.5/1.6 必须在时间预算判断（elapsedMs <= 0.6 * BUDGET）之前执行
  const p16 = routesSrc.indexOf('预扫 1.6：生成残留物硬伤');
  const budgetGate = routesSrc.indexOf('elapsedMs() <= IDEAS_TIME_BUDGET_MS * 0.6');
  assert.ok(p16 > 0 && budgetGate > p16, '预扫 1.6 必须先于 LLM 评审时间门槛执行');
});
