// v1.4.108 形容词专项 + 题材扩充测试：
// 1) 10 个新形容词检测器（scanDeAdjChain/scanErPairDensity/scanShiAdjJudge/scanAdjNounCliche/
//    scanDiAdverbChain/scanAdjDensity/scanFeelAdjTemplate/scanTripleEr/scanYouPairDensity/scanAdjSimileStack）
// 2) 创意文案形容词门禁 scanIdeaAdjHeavy
// 3) blacklistFlagWords 长描述截断
// 4) 10 个新题材指南接线 + 映射覆盖
// 5) POLISH/CHAPTER/REVISE 形容词军规文案
// 6) AI_BLACKLIST 形容词扩充词
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v108';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

const lib = await import('../src/lib.js');
const prompts = await import('../src/prompts.js');
const {
  scanAiPatterns,
  scanDeAdjChain,
  scanErPairDensity,
  scanShiAdjJudge,
  scanAdjNounCliche,
  scanDiAdverbChain,
  scanAdjDensity,
  scanFeelAdjTemplate,
  scanTripleEr,
  scanYouPairDensity,
  scanAdjSimileStack,
  scanIdeaAdjHeavy,
  blacklistFlagWords,
  AI_BLACKLIST
} = lib;

// 干净垫文：无 AI 特征、无形容词堆叠
const PAD = '他说完这句话，屋里静了片刻。桌上的茶已经凉了，他伸手端起来又放下。街口红灯变绿，几个骑手冲了出去。\n';
const pad = (target) => PAD.repeat(Math.ceil(target / PAD.length) + 1);

function hasWord(hits, kw) {
  return hits.some((h) => String(h.word).includes(kw));
}

// ===== 1. scanDeAdjChain 定语链 =====
test('scanDeAdjChain: 三层"的"字定语链命中', () => {
  const text = '他握着那把冰冷的锋利的沉重的刀站在门口。'.repeat(20) + pad(1200);
  const hits = scanDeAdjChain(text);
  assert.ok(hits.length >= 1, '应命中定语链');
  assert.ok(String(hits[0].word).includes('定语链'));
});

test('scanDeAdjChain: 单层定语不误伤', () => {
  const text = '他握着那把锋利的刀站在门口，没说话。风把门口的塑料布吹得哗哗响。'.repeat(20) + pad(800);
  assert.equal(scanDeAdjChain(text).length, 0);
});

// ===== 2. scanErPairDensity "X而Y" =====
test('scanErPairDensity: X而Y 形容并列高密度命中', () => {
  const text = '这刀冰冷而坚硬，那火温暖而明亮。'.repeat(15) + pad(1500);
  const hits = scanErPairDensity(text);
  assert.ok(hits.length >= 1, '应命中 X而Y');
});

test('scanErPairDensity: 而是而非等虚词连接不误伤', () => {
  const text = '这不是拖延，而是时间不够。他之所以拒绝，并非不想帮，而是帮不上。结果反而更好，因而作罢。'.repeat(12) + pad(1500);
  assert.equal(scanErPairDensity(text).length, 0);
});

// ===== 3. scanShiAdjJudge 判断式形容 =====
test('scanShiAdjJudge: "是……的"判断句高密度命中', () => {
  const text = '他的目光是深邃的，声音是沙哑的，笑是温暖的，夜是冰冷的。'.repeat(10) + pad(1500);
  const hits = scanShiAdjJudge(text);
  assert.ok(hits.length >= 1);
});

test('scanShiAdjJudge: 偶尔一两个判断句不误伤', () => {
  const text = '他说这碗面是家里最热的。老周蹲在门口抽烟。'.repeat(20) + pad(1500);
  assert.equal(scanShiAdjJudge(text).length, 0);
});

// ===== 4. scanAdjNounCliche 套版修饰 =====
test('scanAdjNounCliche: 套版形容搭配高密度命中', () => {
  const text = '苍白的嘴唇，修长的手指，清冷的嗓音，锐利的眼神。'.repeat(10) + pad(1800);
  const hits = scanAdjNounCliche(text);
  assert.ok(hits.length >= 1);
  assert.ok(String(hits[0].word).includes('套版修饰'));
});

test('scanAdjNounCliche: 每种搭配一两次不误伤', () => {
  const text = '他盯着她的侧脸看了两秒，把烟掐了。老周端着茶进来，放在桌角，又退出去带上门。'.repeat(12) + pad(1800);
  assert.equal(scanAdjNounCliche(text).length, 0);
});

// ===== 5. scanDiAdverbChain "地"字状语 =====
test('scanDiAdverbChain: 副词+地 高密度命中', () => {
  const text = '他缓缓地站起来，冷冷地说道，狠狠地瞪着，慢慢地踱步，淡淡地开口。'.repeat(10) + pad(1500);
  const hits = scanDiAdverbChain(text);
  assert.ok(hits.length >= 1);
});

test('scanDiAdverbChain: "地皮/地板"名词性地不误伤', () => {
  const text = '报纸贴着地皮翻滚。他弯腰检查地板，地砖缝里塞着一张发票。地板上还有灰。'.repeat(15) + pad(1500);
  assert.equal(scanDiAdverbChain(text).length, 0);
});

// ===== 6. scanAdjDensity 总密度 =====
test('scanAdjDensity: 形容词总密度超标命中', () => {
  const core = '深邃的目光，苍白的嘴唇，冰冷的刀锋，修长的手指，清冷的嗓音，锐利的眼神。';
  const text = core.repeat(12) + pad(2500);
  const hits = scanAdjDensity(text);
  assert.ok(hits.length >= 1);
  assert.ok(String(hits[0].word).includes('形容词密度'));
});

test('scanAdjDensity: 正常叙述密度不命中', () => {
  const text = ('老周把扳手丢回工具箱，蹲下来看车底。油底壳渗油，垫圈老化了。他拿手电照了一圈，说换个垫圈就行。林秋点头，骑车走了。风从巷口灌进来，报纸贴着地皮翻滚。').repeat(12) + pad(200);
  assert.equal(scanAdjDensity(text).length, 0);
});

// ===== 7. scanFeelAdjTemplate "感到+修饰" =====
test('scanFeelAdjTemplate: 感到+修饰高密度命中', () => {
  const text = '她感到一阵莫名的慌乱。他感到一种刺骨的寒意。'.repeat(12) + pad(1500);
  const hits = scanFeelAdjTemplate(text);
  assert.ok(hits.length >= 1);
});

// ===== 8. scanTripleEr 三连"而" =====
test('scanTripleEr: 三连而命中', () => {
  const text = '那刀冰冷而坚硬而锋利，映着他的脸。'.repeat(15) + pad(1200);
  const hits = scanTripleEr(text);
  assert.ok(hits.length >= 1);
});

test('scanTripleEr: 无三连不命中', () => {
  const text = '刀面冰冷而坚硬，磨得很亮。'.repeat(15) + pad(1200);
  assert.equal(scanTripleEr(text).length, 0);
});

// ===== 9. scanYouPairDensity 又X又Y =====
test('scanYouPairDensity: 又X又Y高密度命中', () => {
  const text = '她又冷又饿，又累又怕。'.repeat(12) + pad(1500);
  const hits = scanYouPairDensity(text);
  assert.ok(hits.length >= 1);
});

// ===== 10. scanAdjSimileStack 比喻内堆形容词 =====
test('scanAdjSimileStack: 比喻内形容词堆叠命中', () => {
  const text = '像被一只冰冷的看不见的大手狠狠地掐住脖子。'.repeat(10) + pad(1500);
  const hits = scanAdjSimileStack(text);
  assert.ok(hits.length >= 1);
});

// ===== 11. 聚合注册验证 =====
test('scanAiPatterns 聚合包含 v1.4.108 形容词专项', () => {
  const core = '他的目光是深邃的。苍白的嘴唇，修长的手指。她感到一阵莫名的慌乱。又冷又饿。冰冷而坚硬。';
  const text = core.repeat(10) + pad(2000);
  const hits = scanAiPatterns(text);
  assert.ok(hits.some((h) => String(h.word).includes('判断句')), '聚合应含判断式形容');
  assert.ok(hits.some((h) => String(h.word).includes('套版修饰')), '聚合应含套版修饰');
});

// ===== 12. scanIdeaAdjHeavy 创意门禁 =====
test('scanIdeaAdjHeavy: 形容堆砌创意命中', () => {
  const bad = '在冰冷残酷的末世废土上，孤独坚韧的神秘少女苏晚觉醒了诡异莫测的净化异能，踏上漫长艰难的救赎之路。';
  const r = scanIdeaAdjHeavy(bad);
  assert.ok(r, '应命中');
  assert.ok(r.count >= 3 && r.ratio > 0.15);
});

test('scanIdeaAdjHeavy: 动词驱动创意放行', () => {
  const good = '懦弱账房顾云舟偶得阳间账本，替死人讨债，从衙门小吏杀到朝堂。';
  assert.equal(scanIdeaAdjHeavy(good), null);
  const good2 = '被全网群嘲的三流主播李锐意外绑定了系统，观众打赏越多他活得越久，可他直播间里坐着一个不存在的人。';
  assert.equal(scanIdeaAdjHeavy(good2), null);
});

test('scanIdeaAdjHeavy: 超短文本跳过', () => {
  assert.equal(scanIdeaAdjHeavy('冰冷的世界'), null);
});

// ===== 13. blacklistFlagWords 长描述截断 =====
test('blacklistFlagWords: 长检测描述截断为短标签', () => {
  const text = '他的目光是深邃的，声音是沙哑的。'.repeat(20) + pad(2000);
  const flags = blacklistFlagWords(scanAiPatterns(text), text.length);
  for (const w of flags) {
    assert.ok(w.length <= 26, `flag 应为短标签: ${w}`);
  }
  assert.ok(flags.some((w) => w.includes('判断句')), '保留词头');
});

// ===== 14. AI_BLACKLIST 形容词扩充 =====
test('AI_BLACKLIST 包含 v1.4.108 形容词专项词', () => {
  for (const w of ['说不清道不明', '难以言喻', '死一般的寂静', '锋利的棱角', '白皙修长的手指', '刺骨的寒意']) {
    assert.ok(AI_BLACKLIST.includes(w), `缺少 ${w}`);
  }
});

// ===== 15. 题材指南接线 =====
test('10 个新题材指南全部接线', () => {
  const cases = [
    ['年代文/七零', '年代'], ['官场/仕途', '官场'], ['直播/网红', '直播'],
    ['御兽/召唤', '御兽'], ['同人/衍生', '同人'], ['赶海/渔猎', '赶海'],
    ['探险/盗墓', '探险'], ['复仇/逆袭', '复仇'], ['奶爸/萌宝', '奶爸'],
    ['诸天流/无限流', '诸天']
  ];
  for (const [genre, kw] of cases) {
    const guides = prompts.getGenreGuides(genre);
    assert.ok(guides.length >= 1, `${genre} 应有指南`);
    assert.ok(guides[0].includes(kw), `${genre} 指南应含关键词 ${kw}`);
  }
});

test('GENRE_GUIDE_MAP 覆盖前端常用新题材词', () => {
  for (const g of ['年代文', '官场', '直播', '同人', '御兽', '赶海', '探险', '复仇', '奶爸', '诸天流', '诸天万界', '重生七零', '奶爸', '萌宝', '团宠']) {
    assert.ok(prompts.getGenreGuide(g), `映射缺失: ${g}`);
  }
});

// ===== 16. 形容词军规文案 =====
test('POLISH_SYSTEM 含形容词配额与定语链军规', () => {
  assert.ok(prompts.POLISH_SYSTEM.includes('形容词配额制'));
  assert.ok(prompts.POLISH_SYSTEM.includes('定语链拆除'));
  assert.ok(prompts.POLISH_SYSTEM.includes('套版修饰替换'));
  assert.ok(prompts.POLISH_SYSTEM.includes('状语瘦身'));
  assert.ok(prompts.POLISH_SYSTEM.includes('"X而Y"对偶形容拆除'));
});

test('CHAPTER_SYSTEM 含形容词配额与判断式形容铁律', () => {
  assert.ok(prompts.CHAPTER_SYSTEM.includes('形容词配额制'));
  assert.ok(prompts.CHAPTER_SYSTEM.includes('判断式形容'));
});

test('REVISE_CHAPTER_SYSTEM 含形容词密度克制要求', () => {
  assert.ok(prompts.REVISE_CHAPTER_SYSTEM.includes('形容词密度克制'));
});

// ===== 17. 回归：既有检测器不受影响 =====
test('v1.4.107 检测器回归：量词/副词/成语堆砌仍工作', () => {
  const core = '一丝不安，一抹冷笑，一股寒意。非常突然，十分异常。';
  const text = core.repeat(15) + pad(2000);
  const hits = scanAiPatterns(text);
  assert.ok(hits.length >= 1, '至少命中一个');
});

// ===== 18. cleanAiText v1.4.108 形容词清洗步 =====
test('cleanAiText: 相邻重复形容折叠', () => {
  assert.equal(lib.cleanAiText('他握着冰冷的冰冷的刀。'), '他握着冰冷的刀。');
});

test('cleanAiText: 套版修饰具体化替换', () => {
  const out = lib.cleanAiText('她用修长的手指翻书，用清冷的嗓音说话，屋内是死一般的寂静。');
  assert.ok(out.includes('指节分明'));
  assert.ok(out.includes('淡声'));
  assert.ok(out.includes('没人出声'));
  assert.ok(!out.includes('修长的手指'));
});

test('cleanAiText: 定语链压缩保留一层', () => {
  const out = lib.cleanAiText('那是一把冰冷的锋利的沉重的刀，躺在桌上。');
  assert.ok(!/冰冷的锋利的沉重的/.test(out), `应压缩定语链: ${out}`);
});

// ===== 19. scanAdjectivePileup 成对形容连环 =====
test('scanAdjectivePileup: 成对形容连环命中', () => {
  const text = '这刀冰冷而坚硬，那火温暖而明亮。他的心冰冷而坚硬，她的话温暖而明亮。'.repeat(8) + pad(1200);
  const fixes = lib.scanAdjectivePileup(text);
  assert.ok(fixes.some((f) => f.includes('成对形容连环')), JSON.stringify(fixes).slice(0, 80));
});

// ===== 20. prompt 层形容词约束 =====
test('WRITING_ELEVATE 含加细节不加形容词禁令', () => {
  assert.ok(prompts.WRITING_ELEVATE_SYSTEM.includes('加细节不加形容词'));
  assert.ok(prompts.WRITING_ELEVATE_SYSTEM.includes('形容词总量不得超过原稿'));
});

test('IDEAS_SYSTEM 含形容词克制要求', () => {
  assert.ok(prompts.IDEAS_SYSTEM.includes('形容词克制'));
});

test('JUNCTION_REWRITE/AUTO_SUMMARY/PLAN_BEATS 含形容词约束', () => {
  assert.ok(prompts.JUNCTION_REWRITE_SYSTEM.includes('形容词克制'));
  assert.ok(prompts.AUTO_SUMMARY_SYSTEM.includes('白描记事'));
  assert.ok(prompts.PLAN_BEATS_SYSTEM.includes('禁堆形容词'));
});
