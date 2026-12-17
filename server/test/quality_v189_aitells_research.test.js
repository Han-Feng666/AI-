// v1.5.27（用户提供 AI 味特征研究清单：论文腔连接词/虚假范围/否定式煽情/
// 嗅觉意象过载/意义膨胀是现有 40+ 扫描器体系未覆盖的缺口）：
// 本轮按"prompt 红线 + gate 正则"双层落地，锁死以下行为：
// ①论文腔连接词（首先/其次/综上所述等）≥2 处判定，正文是小说不是报告；
// ②虚假范围"从X到Y"硬凑跨度 ≥2 处判定，真实时间/位移不误伤，同处双重形态按跨度去重；
// ③否定式煽情"这不仅是X更是Y" ≥1 处即判（正文出现即错），意义膨胀标签 ≥2 处判定；
// ④嗅觉意象过载：总量 ≥8 或密度 ≥2.5 处/千字判定（AI 嗅觉意象占比 82% vs 人类 57%）；
// ⑤ANTI_AI_STYLE 提示词同步四条红线 + 嗅觉上限 + 环境-心境直译禁令 + 自查第 7 条。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const libSrc = readFileSync(path.join(ROOT, 'src/lib.js'), 'utf-8');
const promptsSrc = readFileSync(path.join(ROOT, 'src/prompts.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.27`);
}

const { scanEssayConnectives, scanFalseRange, scanNegationElevation, scanOlfactoryOverload, scanAiPatterns } = await import('../src/lib.js');
const PAD = '他往城里走，路上的行人渐渐多了。'.repeat(40);

test('v189-1 四个新扫描器已挂进 scanAiPatterns 主链（正文生成/质量分/重写对比全链生效）', () => {
  assert.ok(libSrc.includes('export function scanEssayConnectives'), '须存在 scanEssayConnectives');
  assert.ok(libSrc.includes('export function scanFalseRange'), '须存在 scanFalseRange');
  assert.ok(libSrc.includes('export function scanNegationElevation'), '须存在 scanNegationElevation');
  assert.ok(libSrc.includes('export function scanOlfactoryOverload'), '须存在 scanOlfactoryOverload');
  const hook = libSrc.indexOf('export function scanAiPatterns');
  const body = libSrc.slice(hook);
  for (const fn of ['scanEssayConnectives', 'scanFalseRange', 'scanNegationElevation', 'scanOlfactoryOverload']) {
    assert.ok(body.includes(`hits.push(...${fn}(text))`), `${fn} 须挂进 scanAiPatterns`);
  }
});

test('v189-2 论文腔连接词：≥2 处判定，正常叙述不误伤', () => {
  const bad = scanEssayConnectives(PAD + '首先，他进了城。其次，他买了马。值得一提的是，马是好马。');
  assert.ok(bad.length === 1 && bad[0].count >= 3, '论文腔须命中且计数正确');
  assert.ok(scanEssayConnectives(PAD).length === 0, '正常叙述不得误伤');
});

test('v189-3 虚假范围：硬凑跨度判定，真实时间/位移不误伤，同处去重', () => {
  const bad = scanFalseRange(PAD + '这是一个从街头到庙堂的故事，也是一张从市井到宫廷的浮世绘。');
  assert.ok(bad.length === 1, '虚假范围须命中');
  assert.equal(bad[0].count, 2, '两处独立出现各计一次');
  const dedup = scanFalseRange(PAD + '他讲了一个从街头到庙堂的故事。');
  assert.equal(dedup.length, 0, '单一出现（虽双形态重叠）不达阈值不判');
  assert.ok(scanFalseRange(PAD + '从三点到五点他都在等。列车从北京到上海。').length === 0, '真实时间/位移不得误伤');
});

test('v189-4 否定式煽情出现即判；意义膨胀 ≥2 处判定', () => {
  const neg = scanNegationElevation(PAD + '这不仅仅是一双跑鞋，更是对自律生活方式的承诺。');
  assert.ok(neg.length === 1 && neg[0].count >= 1, '否定式煽情正文出现即判');
  const inf = scanNegationElevation(PAD + '这是前所未有的一战，也是意义深远的一战，注定载入史册。');
  assert.ok(inf.some((h) => h.word.includes('意义膨胀')), '意义膨胀标签须命中');
  assert.ok(scanNegationElevation(PAD).length === 0, '正常文不得误伤');
});

test('v189-5 嗅觉意象过载：总量/密度双阈值，藏动作里的正常量不误伤', () => {
  const bad = scanOlfactoryOverload(PAD + Array.from({ length: 7 }, (_, i) => `他闻到一股刺鼻的气味${i}。`).join(''));
  assert.ok(bad.length === 1, '嗅觉堆砌须命中');
  assert.ok(scanOlfactoryOverload(PAD + '灶上煳味混着油烟漫过来，空气里有淡淡的霉味。').length === 0,
    '藏在动作里的少量嗅觉描写不得误伤');
});

test('v189-6 ANTI_AI_STYLE 提示词与 gate 检测同步四条红线', () => {
  assert.ok(promptsSrc.includes('论文腔连接词全禁'), 'prompt 须有论文腔红线');
  assert.ok(promptsSrc.includes('虚假范围全禁'), 'prompt 须有虚假范围红线');
  assert.ok(promptsSrc.includes('否定式煽情全禁'), 'prompt 须有否定式煽情红线');
  assert.ok(promptsSrc.includes('意义膨胀标签禁'), 'prompt 须有意义膨胀红线');
  assert.ok(/嗅觉是 AI 最先堆的感官——气味类特写全章最多 2 处/.test(promptsSrc), 'prompt 须有嗅觉上限');
  assert.ok(/环境不做内心状态的直译/.test(promptsSrc), 'prompt 须有环境-心境直译禁令');
  assert.ok(/7\. 全文没有"首先\/其次\/综上"式报告骨架/.test(promptsSrc), '自查清单须含第 7 条');
});

test('v189-7 scanAiPatterns 端到端：四类 AI 味在一份文本里全部命中', () => {
  const t = PAD + '首先，他进了城。其次，他买了马。这不仅仅是一双跑鞋，更是对自律生活方式的承诺。' +
    '这是一个从街头到庙堂的故事，也是一张从市井到宫廷的浮世绘。' +
    '他闻到刺鼻的气味，又闻到霉味，还有焦糊味、腥味、酸腐味、恶臭和异香。';
  const words = scanAiPatterns(t).map((h) => h.word);
  assert.ok(words.some((w) => w.includes('论文腔')), '主链须报论文腔');
  assert.ok(words.some((w) => w.includes('虚假范围')), '主链须报虚假范围');
  assert.ok(words.some((w) => w.includes('否定式煽情')), '主链须报否定式煽情');
  assert.ok(words.some((w) => w.includes('嗅觉')), '主链须报嗅觉过载');
});
