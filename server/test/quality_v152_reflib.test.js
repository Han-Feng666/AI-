import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { buildBorrowedNamesBlock } from '../src/prompts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');

// v1.4.152 用户需求：AI 生成大纲/章纲/细纲/正文时参考风格库与知识学习库书籍——
// 角色名严禁照搬，地名和势力名可以沿用，剧情可借鉴但须改编融合
test('v152: 人物隔离铁律明确地名/势力名可直接沿用', () => {
  const block = buildBorrowedNamesBlock(['萧炎', '林动']);
  assert.ok(block.includes('地名与势力名可直接沿用'), '铁律须明确地名/势力名允许照搬');
  assert.ok(block.includes('借鉴后须改编融合'), '剧情借鉴须要求改编');
  assert.ok(block.includes('人名只许学"怎么取名"'), '人名仍严禁照搬');
});

test('v152: 章纲与细纲注入参考作品借鉴规则块', () => {
  assert.ok(/参考作品借鉴规则（风格库与知识学习库）/.test(routesSrc), '须有参考借鉴规则块');
  assert.ok(/可参考作品：\$\{planRefTitles\.join/.test(routesSrc), '规则块须带书单');
  assert.ok(/地名、势力名可直接沿用；/.test(routesSrc), '规则须含地名/势力名沿用');
  // 章纲批次（含开篇重写）注入：PLAN_CHAPTERS_SYSTEM + 隔离 + 参考块
  assert.ok((routesSrc.match(/PLAN_CHAPTERS_SYSTEM \+ planBorrowedNamesBlock \+ planChapterRefBlock/g) || []).length >= 2,
    '章纲两处（批次+开篇重写）须注入参考块');
  // 细纲批次（含重试）注入：此前细纲连人物隔离都缺（正文按细纲写，细纲漏人名则正文必错）
  assert.ok((routesSrc.match(/PLAN_BEATS_SYSTEM \+ planBorrowedNamesBlock \+ planChapterRefBlock/g) || []).length >= 2,
    '细纲两处（批次+重试）须注入隔离+参考块');
});

test('v152: 骨架与正文层参考规则统一（剧情可借鉴须改编/人名严禁/地名势力名可复用）', () => {
  // 骨架层剧情参考
  assert.ok(/地名\/势力名可复用/.test(routesSrc), '骨架层剧情参考文案须含势力名可复用');
  // 正文/灵感层知识参考
  assert.ok(/剧情可借鉴但须改编融合，人名严禁照搬，地名\/势力名可沿用/.test(routesSrc),
    '正文层知识参考文案须与新规则一致');
});
