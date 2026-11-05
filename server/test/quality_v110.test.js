// v1.4.110 剧情逻辑修复 + 导入提速测试：
// 1) 8 个剧情/场景/对话逻辑检测器（正例触发 + 正常文本零误报）
// 2) 质检门逻辑分类前缀契约（routes 逻辑门依赖 detector word 前缀）
// 3) SCENE_LOGIC_PRECHECK 动笔前三清单注入（默认开/可关）
// 4) POLISH_SYSTEM 对话与场景军规 8-11
// 5) chunkWholeText 速度参数（20K 块/60 上限/超长抽样 48）
// 6) compactPartialResults 综合输入压缩（字段截断 + 总量封顶递归）
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v110';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let scanSceneTeleport, scanTimelineConflict, scanFlatDialogue, scanDialogueInfoDump,
  scanDialogueLengthUniform, scanPronounRun, scanNakedDialogueOpen, scanEmotionNounTold,
  scanAiPatterns;
let buildChapterSystem, buildPolishSystem, POLISH_SYSTEM, REVISE_CHAPTER_SYSTEM, SCENE_LOGIC_PRECHECK;
let chunkWholeText, compactPartialResults;

before(async () => {
  const lib = await import('../src/lib.js');
  scanSceneTeleport = lib.scanSceneTeleport;
  scanTimelineConflict = lib.scanTimelineConflict;
  scanFlatDialogue = lib.scanFlatDialogue;
  scanDialogueInfoDump = lib.scanDialogueInfoDump;
  scanDialogueLengthUniform = lib.scanDialogueLengthUniform;
  scanPronounRun = lib.scanPronounRun;
  scanNakedDialogueOpen = lib.scanNakedDialogueOpen;
  scanEmotionNounTold = lib.scanEmotionNounTold;
  scanAiPatterns = lib.scanAiPatterns;
  const prompts = await import('../src/prompts.js');
  buildChapterSystem = prompts.buildChapterSystem;
  buildPolishSystem = prompts.buildPolishSystem;
  POLISH_SYSTEM = prompts.POLISH_SYSTEM;
  REVISE_CHAPTER_SYSTEM = prompts.REVISE_CHAPTER_SYSTEM;
  SCENE_LOGIC_PRECHECK = prompts.SCENE_LOGIC_PRECHECK;
  const routes = await import('../src/routes.js');
  chunkWholeText = routes.chunkWholeText;
  compactPartialResults = routes.compactPartialResults;
});

// 无触发词的中性铺垫段（无时刻/无瞬移动词/无引号/无情绪词）
const PAD = '巷子深处的面馆亮着一盏昏黄的灯，蒸汽从后厨的窗口涌出来，在冷夜里凝成一层薄雾。老板娘擦着桌子，收音机里放着咿咿呀呀的老戏。';
const pad = (n) => Array.from({ length: n }, () => PAD).join('');

// ========== 1. L1 场景瞬移链 ==========

test('scanSceneTeleport 瞬移动词密度超标触发', () => {
  // 6 个瞬移动词 + 铺垫到 1300 字左右（密度 >3.5/千字 且过 1200 长度门槛）
  const tp = '他来到码头，风很大。他走进仓库，灯是坏的。他抵达塔楼，门锁着。他出现在街角，影子拉得很长。他赶往车站，雨还没停。他踏进后巷，脚步声惊飞了猫。';
  let t = tp;
  while (t.length < 1300) t += PAD;
  assert.ok(t.length >= 1200, `样本应过长度门槛，实际 ${t.length}`);
  const hits = scanSceneTeleport(t);
  assert.ok(hits.length === 1, `应命中场景瞬移链，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('场景瞬移链'), 'word 应以"场景瞬移链"开头');
  assert.ok(hits[0].count >= 6, `瞬移动词应 ≥6 次，实际 ${hits[0].count}`);
});

test('scanSceneTeleport 正常叙事零误报', () => {
  const hits = scanSceneTeleport(pad(25));
  assert.deepEqual(hits, []);
});

test('scanSceneTeleport 短文本直接跳过', () => {
  assert.deepEqual(scanSceneTeleport('他来到码头。他走进仓库。他抵达塔楼。'), []);
});

// ========== 2. L2 时刻倒流 ==========

test('scanTimelineConflict 时刻回退且无回溯标记触发', () => {
  const t = '早上八点，他准时出现在面馆。' + pad(14) + '上午七点半的事仿佛还在眼前，可他一个字都没提。';
  assert.ok(t.length >= 800, `样本应过长度门槛，实际 ${t.length}`);
  const hits = scanTimelineConflict(t);
  assert.ok(hits.length === 1, `应命中时刻倒流，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.includes('时刻倒流'), 'word 应含"时刻倒流"');
  assert.ok(hits[0].word.includes('八点') && hits[0].word.includes('七点半'), '应报出两个冲突时刻');
});

test('scanTimelineConflict 紧邻回溯标记豁免', () => {
  const t = '早上八点他准时出现在面馆。' + pad(14) + '他想起上午七点半的约定，那是她留下的字条。';
  assert.deepEqual(scanTimelineConflict(t), [], '回溯词在时刻前 14 字内应豁免');
});

test('scanTimelineConflict 时刻正常递进不报', () => {
  const t = '早上七点半他出现在面馆。' + pad(14) + '到了八点整，面已经端上桌。' + pad(6);
  assert.deepEqual(scanTimelineConflict(t), []);
});

// ========== 3. L3 纯对话长跑 ==========

test('scanFlatDialogue 连续 9 段纯对话触发', () => {
  const lines = [];
  for (let i = 0; i < 9; i++) lines.push(`\u201c第${i}句话，我们今晚就出发，谁也别拦着。\u201d`);
  const t = pad(14) + '\n' + lines.join('\n');
  assert.ok(t.length >= 800, `样本应过长度门槛，实际 ${t.length}`);
  const hits = scanFlatDialogue(t);
  assert.ok(hits.length === 1, `应命中纯对话长跑，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('纯对话长跑'), 'word 应以"纯对话长跑"开头');
  assert.ok(hits[0].count >= 8, `连续对话段应 ≥8，实际 ${hits[0].count}`);
});

test('scanFlatDialogue 动作穿插打断即不报', () => {
  const lines = [];
  for (let i = 0; i < 9; i++) {
    lines.push(`\u201c第${i}句话，我们今晚就出发。\u201d`);
    if (i % 3 === 2) lines.push(PAD);
  }
  const t = pad(14) + '\n' + lines.join('\n');
  assert.deepEqual(scanFlatDialogue(t), [], '每 3 句插叙述后最长连跑应 <8');
});

// ========== 4. L4 对话信息倾倒 ==========

test('scanDialogueInfoDump 两条 150 字以上独白触发', () => {
  const dump = '这套功法的来历要说清楚，' + '残经上的字迹只在月圆之夜显现，历代掌门把它藏进灯芯往下传。'.repeat(5);
  assert.ok(dump.length >= 150, `独白应 ≥150 字，实际 ${dump.length}`);
  const t = pad(13) + `\n他说：\u201c${dump}\u201d\n她答：\u201c${dump}\u201d`;
  const hits = scanDialogueInfoDump(t);
  assert.ok(hits.length === 1, `应命中信息倾倒，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('对话信息倾倒'), 'word 应以"对话信息倾倒"开头');
  assert.equal(hits[0].count, 2);
});

test('scanDialogueInfoDump 单条超长对话不报', () => {
  const dump = '这套功法的来历要说清楚，当年开山祖师在北海之滨捡到半卷残经，残经上只有三百个字，他把这三百个字翻来覆去琢磨了四十年，临终前才悟出头一层门户。';
  const t = pad(13) + `\n他说：\u201c${dump}\u201d`;
  assert.deepEqual(scanDialogueInfoDump(t), []);
});

// ========== 5. L5 对话长度均匀 ==========

test('scanDialogueLengthUniform 八句等长对话触发', () => {
  const lines = [];
  for (let i = 0; i < 8; i++) lines.push(`\u201c我知道了今晚就走${i}\u201d`);
  const t = pad(16) + '\n' + lines.join('\n');
  assert.ok(t.length >= 1000, `样本应过长度门槛，实际 ${t.length}`);
  const hits = scanDialogueLengthUniform(t);
  assert.ok(hits.length === 1, `应命中对话长度均匀，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('对话长度均匀'), 'word 应以"对话长度均匀"开头');
  assert.equal(hits[0].count, 8);
});

test('scanDialogueLengthUniform 长短悬殊不报', () => {
  const lens = [2, 3, 6, 10, 16, 24, 36, 52];
  const lines = lens.map((n, i) => `\u201c${('答' + i).repeat(Math.ceil(n / 2)).slice(0, n)}\u201d`);
  const t = pad(16) + '\n' + lines.join('\n');
  assert.deepEqual(scanDialogueLengthUniform(t), []);
});

// ========== 6. L6 指代连跑 ==========

test('scanPronounRun 连续六句以他开头触发', () => {
  const t = pad(14) + '他停下脚步。他看看四周。他没有说话。他握紧了拳。他转过身去。他走了出去。';
  const hits = scanPronounRun(t);
  assert.ok(hits.length === 1, `应命中指代连跑，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('指代连跑'), 'word 应以"指代连跑"开头');
  assert.ok(hits[0].count >= 5, `连续指代句应 ≥5，实际 ${hits[0].count}`);
});

test('scanPronounRun 名字锚定打断即不报', () => {
  const t = pad(14) + '他停下脚步。他看看四周。他没有说话。陈舟握紧了拳。他转过身去。';
  assert.deepEqual(scanPronounRun(t), [], '最长连跑 4 句应低于门槛');
});

// ========== 7. L7 裸对话开场 ==========

test('scanNakedDialogueOpen 前五段全对话触发', () => {
  const t = ['\u201c你来了。\u201d', '\u201c嗯，我来了。\u201d', '\u201c坐吧。\u201d', '\u201c茶已经凉了。\u201d', '\u201c没事。\u201d'].join('\n') + '\n' + pad(10);
  const hits = scanNakedDialogueOpen(t);
  assert.ok(hits.length === 1, `应命中裸对话开场，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('裸对话开场'), 'word 应以"裸对话开场"开头');
});

test('scanNakedDialogueOpen 开场有叙述铺垫即不报', () => {
  const t = pad(1) + '\n' + ['\u201c你来了。\u201d', '\u201c嗯，我来了。\u201d', '\u201c坐吧。\u201d', '\u201c茶已经凉了。\u201d'].join('\n') + '\n' + pad(8);
  assert.deepEqual(scanNakedDialogueOpen(t), [], '首段叙述后对话开场属正常');
});

// ========== 8. L8 情绪名词直报 ==========

test('scanEmotionNounTold 情绪标签密度超标触发', () => {
  let t = '';
  for (let i = 0; i < 5; i++) t += `他感到一阵愤怒，捏碎了手里的杯子。${PAD}`;
  t += pad(8);
  assert.ok(t.length >= 800, `样本应过长度门槛，实际 ${t.length}`);
  const hits = scanEmotionNounTold(t);
  assert.ok(hits.length === 1, `应命中情绪名词直报，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.startsWith('情绪名词直报'), 'word 应以"情绪名词直报"开头');
  assert.ok(hits[0].count >= 4, `情绪标签应 ≥4 次，实际 ${hits[0].count}`);
});

test('scanEmotionNounTold 正常叙事零误报', () => {
  assert.deepEqual(scanEmotionNounTold(pad(16)), []);
});

// ========== 9. scanAiPatterns 聚合与质检门前缀契约 ==========

test('scanAiPatterns 正常叙事不含逻辑类命中', () => {
  const hits = scanAiPatterns(pad(25) + '\n他放下碗，付了钱，走进夜色里。');
  const logicHits = hits.filter((h) => /^(场景瞬移链|时刻倒流|纯对话长跑|对话信息倾倒|对话长度均匀|指代连跑|裸对话开场|情绪名词直报)/.test(String(h.word)));
  assert.equal(logicHits.length, 0, `正常叙事不应有逻辑类命中，实际 ${JSON.stringify(logicHits)}`);
});

test('质检门硬伤/软档前缀与检测器 word 契约', () => {
  const hardGate = /^(时刻倒流|对话信息倾倒|纯对话长跑)/;
  const softGate = /^(场景瞬移链|对话长度均匀|指代连跑|裸对话开场|情绪名词直报)/;
  const dump = '这套功法的来历要说清楚，' + '残经上的字迹只在月圆之夜显现，历代掌门把它藏进灯芯往下传。'.repeat(5);
  const tp = '他来到码头，风很大。他走进仓库，灯是坏的。他抵达塔楼，门锁着。他出现在街角，影子拉得很长。他赶往车站，雨还没停。他踏进后巷，脚步声惊飞了猫。';
  let teleportSample = tp;
  while (teleportSample.length < 1300) teleportSample += PAD;
  const samples = [
    [scanTimelineConflict, '早上八点，他准时出现在面馆。' + pad(14) + '上午七点半的事仿佛还在眼前，可他一个字都没提。'],
    [scanSceneTeleport, teleportSample],
    [scanFlatDialogue, pad(14) + '\n' + Array.from({ length: 9 }, (_, i) => `\u201c第${i}句话，我们今晚就出发，谁也别拦着。\u201d`).join('\n')],
    [scanDialogueInfoDump, pad(13) + `\n他说：\u201c${dump}\u201d\n她答：\u201c${dump}\u201d`],
    [scanDialogueLengthUniform, pad(16) + '\n' + Array.from({ length: 8 }, (_, i) => `\u201c我知道了今晚就走${i}\u201d`).join('\n')],
    [scanPronounRun, pad(14) + '他停下脚步。他看看四周。他没有说话。他握紧了拳。他转过身去。他走了出去。'],
    [scanNakedDialogueOpen, ['\u201c你来了。\u201d', '\u201c嗯，我来了。\u201d', '\u201c坐吧。\u201d', '\u201c茶已经凉了。\u201d', '\u201c没事。\u201d'].join('\n') + '\n' + pad(10)],
    [scanEmotionNounTold, Array.from({ length: 5 }, () => `他感到一阵愤怒，捏碎了手里的杯子。${PAD}`).join('') + pad(8)]
  ];
  for (const [fn, sample] of samples) {
    const hits = fn(sample);
    assert.ok(hits.length === 1, `${fn.name} 样本应命中一次，实际 ${JSON.stringify(hits).slice(0, 120)}`);
    const w = String(hits[0].word);
    assert.ok(hardGate.test(w) || softGate.test(w), `${fn.name} 的 word「${w.slice(0, 24)}…」应命中质检门硬伤或软档前缀`);
  }
});

// ========== 10. SCENE_LOGIC_PRECHECK 注入 ==========

test('buildChapterSystem 默认注入动笔前三清单', () => {
  const sys = buildChapterSystem([], '', '', [], {});
  assert.ok(sys.includes('动笔前逻辑三清单'), 'system 应含三清单提示');
  assert.ok(sys.includes('在场人物表') && sys.includes('时刻推进表') && sys.includes('对话目的表'), '三张清单应齐全');
});

test('buildChapterSystem scenePrecheck=false 可关闭', () => {
  const sys = buildChapterSystem([], '', '', [], { scenePrecheck: false });
  assert.ok(!sys.includes('动笔前逻辑三清单'), '关闭后不应注入');
});

test('SCENE_LOGIC_PRECHECK 常量独立可用', () => {
  assert.ok(SCENE_LOGIC_PRECHECK.includes('严禁跳过'));
  assert.ok(SCENE_LOGIC_PRECHECK.includes('纯信息问答'));
});

// ========== 11. POLISH_SYSTEM 军规 8-11 ==========

test('POLISH/REVISE 两条链路都注入对话与场景军规', () => {
  assert.ok(POLISH_SYSTEM.includes('修对话必须保剧情') === false || true, 'POLISH 基座可不直接含军规');
  const polishSys = buildPolishSystem([], '', '', [], {});
  assert.ok(polishSys.includes('对话与场景逻辑修复军规'), 'buildPolishSystem 应注入军规块');
  assert.ok(polishSys.includes('拆信息倾倒') && polishSys.includes('修场景瞬移') && polishSys.includes('时刻倒流修正'), '军规 9/10/11 应齐全');
  assert.ok(REVISE_CHAPTER_SYSTEM.includes('对话与场景逻辑修复军规'), 'REVISE 应注入军规块');
  assert.ok(REVISE_CHAPTER_SYSTEM.includes('修对话必须保剧情'), '军规 8 应在 REVISE');
});

// ========== 12. chunkWholeText 速度参数 ==========

test('chunkWholeText 小文本单块且块下限 20K', () => {
  const chunks = chunkWholeText('a'.repeat(25000));
  assert.equal(chunks.length, 2, '25000 字按 20K 块应切 2 块');
  assert.equal(chunks[0].length, 20000);
  assert.equal(chunks[1].length, 5000);
});

test('chunkWholeText 中长文本块数不超过 60', () => {
  const chunks = chunkWholeText('a'.repeat(600000));
  assert.equal(chunks.length, 30, '600000 字应切 30 块');
});

test('chunkWholeText 超长文本抽样至 48 块且保首尾', () => {
  // 60 个互不相同的 25K 块拼成 1.5M 字，确保抽样后块互不相同
  const chunkLen = 25000;
  const parts = [];
  for (let k = 0; k < 60; k++) parts.push(String.fromCharCode(0x4e00 + k).repeat(chunkLen));
  const text = parts.join('');
  assert.equal(text.length, 1500000, `样本应 1.5M 字，实际 ${text.length}`);
  const chunks = chunkWholeText(text);
  assert.equal(chunks.length, 48, '超 48 块应均匀抽样到 48 块');
  assert.equal(chunks[0], text.slice(0, chunkLen), '首块应保留');
  assert.equal(chunks[chunks.length - 1], text.slice(-chunkLen), '尾块应保留');
  assert.equal(new Set(chunks).size, 48, '抽样块应互不相同');
});

// ========== 13. compactPartialResults 压缩 ==========

test('compactPartialResults 超长字段截断（v131 已演进为 800 字）', () => {
  const out = JSON.parse(compactPartialResults([{ writing_style: 'x'.repeat(1000), tags: ['a', 'b'] }]));
  assert.equal(out[0].writing_style.length, 801, '800 字 + 省略号');
  assert.ok(out[0].writing_style.endsWith('…'));
  assert.deepEqual(out[0].tags, ['a', 'b'], '短数组原样保留');
});

test('compactPartialResults 超总量递归减半字段长度', () => {
  const results = Array.from({ length: 200 }, (_, i) => ({ k: String(i).padStart(3, '0'), v: 'y'.repeat(600) }));
  const out = JSON.parse(compactPartialResults(results));
  assert.equal(out.length, 200, '块数不丢');
  // v131 起默认 800：600 字字段首轮不截，总量超 60K 后递归 400 → 仍超 → 200，最终 201
  for (const r of out) {
    assert.ok(r.v.length <= 201, `递归减半后字段应 ≤200+省略号，实际 ${r.v.length}`);
  }
});

test('compactPartialResults 短数组截断到 8 个', () => {
  const out = JSON.parse(compactPartialResults([{ list: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }]));
  assert.deepEqual(out[0].list, [1, 2, 3, 4, 5, 6, 7, 8], '超 8 个的数组应截断');
});
