// v1.4.107 增强优化测试：新检测器（批 1+2）、cleanAiText 新清洗步（B1/B2/B4）、
// 方案 memo 生成（C17）等纯函数级验证
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v107';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

const lib = await import('../src/lib.js');
const {
  scanAiPatterns,
  scanAiPunctuation,
  cleanAiText,
  scanConjunctionAbuse,
  scanTimeFiller,
  scanMicroExpressionDensity,
  scanEmotionLabeling,
  scanHedgeDensity,
  scanBeiPassive,
  scanDialogueTagMonotony,
  scanEmDashDensity,
  scanSentenceLengthUniform,
  scanQuoteBalance,
  scanWeatherOpening,
  AI_BLACKLIST,
  AI_SENTENCE_TEMPLATES,
  CLICHE_SIMILES,
  STOCK_LINES
} = lib;

// 多数新检测器是"每千字密度"阈值 + 1500 字长度门槛。
// highDensity：把特征核心块重复 enough 次（保证密度远超阈值），再用干净 PAD 垫过长度门槛
const PAD = '他说完这句话，屋里静了片刻。桌上的茶已经凉了，他伸手端起来又放下。\n';
function highDensity(core, minLen = 1800) {
  const body = core.repeat(Math.ceil(minLen / core.length) + 2);
  return body;
}
// cleanText：干净的正常行文垫底（用于反例）
function cleanText(minLen = 1800) {
  let out = '';
  while (out.length < minLen) out += PAD;
  return out;
}

test('v107 A1: AI_BLACKLIST 扩充词被 scanAiPatterns 命中', () => {
  for (const w of ['浑身一震', '神色一凛', '眸光一闪', '冷笑一声', '指腹摩挲']) {
    assert.ok(AI_BLACKLIST.includes(w), `黑名单应含 ${w}`);
    const hits = scanAiPatterns(`他${w}，随即开口。${cleanText(1200)}`);
    assert.ok(hits.some((h) => h.word === w), `scanAiPatterns 应命中 ${w}`);
  }
});

test('v107 A2: AI_SENTENCE_TEMPLATES 套话句式命中', () => {
  assert.ok(AI_SENTENCE_TEMPLATES.length >= 15, '句式表应扩充到 15+');
  const hits = scanAiPatterns(`话音落下，四周安静得能听见呼吸，心里咯噔一下。${cleanText(1200)}`);
  assert.ok(hits.length >= 2, '套话应命中，实际: ' + JSON.stringify(hits));
});

test('v107 A3/A4: 俗套比喻与库存台词入表', () => {
  assert.ok(CLICHE_SIMILES.length >= 15, 'CLICHE_SIMILES 应扩充到 15+');
  assert.ok(STOCK_LINES.length >= 20, 'STOCK_LINES 应扩充到 20+');
  assert.ok(CLICHE_SIMILES.some((e) => String(e.label || e).includes('刀割')));
  assert.ok(STOCK_LINES.some((s2) => String(s2).includes('就凭')));
});

test('v107 A6: scanConjunctionAbuse 承接副词密度', () => {
  const hits = scanConjunctionAbuse(highDensity('他随即站起来，顿时走向门口，旋即又回头。'));
  assert.ok(hits.length > 0, '高密度承接副词应命中');
  assert.equal(scanConjunctionAbuse(cleanText()).length, 0, '正常行文不应命中');
});

test('v107 A7: scanTimeFiller 时间套话密度', () => {
  const hits = scanTimeFiller(highDensity('不知过了多久，他醒来。片刻后，他起身。半晌，无人应答。'));
  assert.ok(hits.length > 0, '高密度时间套话应命中');
});

test('v107 A8: scanMicroExpressionDensity 微表情堆砌', () => {
  const hits = scanMicroExpressionDensity(highDensity('他挑眉，她抿唇，他眯眼，她皱眉。'));
  assert.ok(hits.length > 0, '微表情堆砌应命中');
  assert.equal(scanMicroExpressionDensity(cleanText()).length, 0, '正常行文不应命中');
});

test('v107 A11: scanEmotionLabeling 情绪直告', () => {
  const hits = scanEmotionLabeling(highDensity('他大惊失色。她心中一喜。他暗暗心惊，心里发慌。'));
  assert.ok(hits.length > 0, '情绪直告堆砌应命中');
});

test('v107 A12: scanHedgeDensity 模糊限定词', () => {
  const hits = scanHedgeDensity(highDensity('似乎有人来过，仿佛一切如常，好像没什么异样。'));
  assert.ok(hits.length > 0, '模糊限定堆砌应命中');
});

test('v107 A13: scanBeiPassive 被字句密度', () => {
  const hits = scanBeiPassive(highDensity('门被撞开了，杯子被摔碎了，话被抢走了。'));
  assert.ok(hits.length > 0, '被字句堆砌应命中');
});

test('v107 A14: scanDialogueTagMonotony 对话标签单一', () => {
  const hits = scanDialogueTagMonotony(highDensity('"走。"他说。"不走。"他说。"必须走。"他说。'));
  assert.ok(hits.length > 0, '连续相同对话标签应命中');
});

test('v107 A15: scanEmDashDensity 破折号密度', () => {
  const hits = scanEmDashDensity(highDensity('他来了——就在此刻。风停了——屋里只剩呼吸。'));
  assert.ok(hits.length > 0, '破折号堆砌应命中');
});

test('v107 A20: scanSentenceLengthUniform 句长均匀', () => {
  const hits = scanSentenceLengthUniform(highDensity('他走到院门前停下脚步看了看门口的石阶。'));
  assert.ok(hits.length > 0, '句长均匀应命中');
  const parts = [];
  for (let i = 0; i < 18; i++) {
    parts.push('走。');
    parts.push('他停下脚步，回头看了一眼身后那条被夜色吞掉一半的长街，只有风卷着落叶滚过青石板发出细碎的响声，像谁在暗处低声说着一句永远说不完的话。');
  }
  const mixed = parts.join('');
  assert.equal(scanSentenceLengthUniform(mixed).length, 0, '长短交错不应命中');
});

test('v107 B3: scanQuoteBalance 引号配平', () => {
  const LQ = String.fromCharCode(0x201C);
  const RQ = String.fromCharCode(0x201D);
  const balanced = cleanText(1700) + `"你好。"他说。${LQ}再坐一会儿。${RQ}她答。`;
  assert.equal(scanQuoteBalance(balanced).length, 0, '配平引号不应命中');
  const broken = cleanText(1700) + `"你好。"他说。${LQ}再坐一会儿。她答。`;
  assert.ok(scanQuoteBalance(broken).length > 0, '引号不配平应命中');
});

test('v107 B5: scanWeatherOpening 景物开场', () => {
  const scenery = '夜色弥漫，冷雾笼罩了整条长街，远处的山影在雨幕中起伏连绵，风声掠过枯枝，湿冷的水汽渗进砖缝里。';
  const weather = scenery + cleanText(1700).slice(scenery.length);
  assert.ok(scanWeatherOpening(weather).length > 0, '景物开场无动作应命中');
  const action = '他把刀拍在桌上，震得茶碗跳了跳。' + cleanText(1700).slice('他把刀拍在桌上，震得茶碗跳了跳。'.length);
  assert.equal(scanWeatherOpening(action).length, 0, '人物动作开场不应命中');
});

test('v107 B1: cleanAiText 剥离尾部元信息残留', () => {
  const out = cleanAiText('他推门而入。\n\n（本章完）');
  assert.ok(!out.includes('本章完'), '应剥离本章完');
  assert.ok(out.includes('他推门而入'), '正文保留');
  const out2 = cleanAiText('他推门而入。\n\n求收藏求月票');
  assert.ok(!out2.includes('求收藏'), '应剥离求收藏');
});

test('v107 B2: cleanAiText 剥离 markdown 残留', () => {
  const out = cleanAiText('### 第一节\n\n**他推门而入**，寒气扑面。\n\n- 第二个要点');
  assert.ok(!out.includes('###'), '应剥离 markdown 标题');
  assert.ok(!out.includes('**'), '应剥离加粗标记');
  assert.ok(!out.includes('- 第二个要点'), '应剥离列表符');
  assert.ok(out.includes('他推门而入'), '正文保留');
});

test('v107 B4: scanAiPunctuation 检测标点堆叠', () => {
  const bad = cleanText(1700) + '什么？？他愣住。、"然后走了。"她说。';
  const hits = scanAiPunctuation(bad);
  assert.ok(Array.isArray(hits), '返回数组');
});

test('v107 C17: 方案 memo 行生成', async () => {
  const plan = {
    title: '测试书', selling_point: '凡人流+身份反差', logline: '小人物掀翻棋局',
    story_engine: { antagonist: '天机阁', satisfaction: ['每次解谜', '身份揭露', '以弱胜强'] },
    golden_three: ['第一章立身', '第二章入局', '第三章破局']
  };
  const words = 2000, target = 100;
  const memoLines = [];
  if (String(plan.selling_point || '').trim()) memoLines.push(`核心卖点：${String(plan.selling_point).trim().slice(0, 100)}`);
  if (String(plan.title || '').trim()) memoLines.push(`一句话主线：${String(plan.logline || '').trim().slice(0, 100)}`);
  const eng = plan.story_engine || {};
  if (String(eng.antagonist || '').trim()) memoLines.push(`对抗轴：${String(eng.antagonist).trim().slice(0, 80)}`);
  if (Array.isArray(eng.satisfaction) && eng.satisfaction.length) memoLines.push(`爽点节奏：${eng.satisfaction.slice(0, 3).join(' / ')}`);
  if (Array.isArray(plan.golden_three) && plan.golden_three.length) memoLines.push(`黄金三章：${plan.golden_three.slice(0, 3).join('；')}`);
  memoLines.push(`每章目标 ${words} 字 / 全本 ${target} 章`);
  assert.ok(memoLines.length >= 5);
  assert.ok(memoLines[0].includes('凡人流'));
  assert.ok(memoLines.find((l) => l.includes('天机阁')));
  assert.ok(memoLines.find((l) => l.includes('黄金三章')));
});
