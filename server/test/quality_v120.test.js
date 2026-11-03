// v1.4.120 回归测试
// 覆盖：金手指反"强制代价"治理——IDEAS_SYSTEM 去三处代价强制令、新增金手指设计风向段、
// buildXuanhuanCanonBlock 去修炼资源代价强制、评审 logic 维加牺牲型代价降分条款
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v120';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let promptsSrc;
let promptMod;

before(async () => {
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  promptMod = await import('../src/prompts.js');
});

// ===== 1. IDEAS_SYSTEM 去代价强制令 =====

test('v120: IDEAS_SYSTEM 不再强制写金手指代价', () => {
  const m = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/);
  assert.ok(m, 'IDEAS_SYSTEM 应存在');
  const body = m[1];
  assert.ok(!body.includes('代价写反噬/入魔/境界反跌'), '①条不应再指示"代价写反噬/入魔/境界反跌"');
  assert.ok(!body.includes('无代价的优势撑不起长篇冲突'), '⑧条不应再有"无代价的优势撑不起长篇冲突"');
  assert.ok(!body.includes('金手指及代价）'), 'schema 字段不应再要求"金手指及代价"');
  assert.ok(body.includes('限制走成长线'), '应改为"限制走成长线"导向');
  // v1.4.121：负面词汇枚举已移除（防大象效应），断言演进为正向表述
  assert.ok(body.includes('每一次使用都让主角保持完整') || body.includes('严禁默认写牺牲型代价'), '应禁默认牺牲型代价');
});

test('v120: IDEAS_SYSTEM 新增金手指设计风向段（2015-2025 市场实证）', () => {
  const body = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('金手指设计风向') && body.includes('2015-2025'), '应含金手指设计风向段');
  for (const kw of ['签到打卡', '模拟器', '词条', '属性面板', '随身空间']) {
    assert.ok(body.includes(kw), `风向段应列主流形态 ${kw}`);
  }
  assert.ok(body.includes('用户灵感明确要求'), '应保留用户灵感明确要求时的例外');
});

test('v120: schema golden_finger 字段描述改为成长线限制', () => {
  const body = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('超凡=金手指及其成长线限制：等级/次数/冷却/解锁条件'), 'golden_finger 字段应写成长线限制');
  assert.ok(!body.includes('金手指及代价）'), '字段不应要求"金手指及代价"');
});

// ===== 2. buildXuanhuanCanonBlock 去修炼资源代价强制 =====

test('v120: 玄幻正统约束不再强制修炼资源代价', () => {
  const block = promptMod.buildXuanhuanCanonBlock(['玄幻']);
  assert.ok(block, '玄幻题材应产出正统约束块');
  assert.ok(!block.includes('金手指代价必须是修炼资源代价'), '不应再强制"代价必须是修炼资源代价"');
  assert.ok(!block.includes('寿元、丹毒'), '不应再列出寿元/丹毒代价清单');
  assert.ok(block.includes('限制走修炼成长线'), '应改为成长线限制导向');
  assert.ok(block.includes('严禁猎奇自残'), '猎奇自残禁令保留');
});

// ===== 3. 评审维度拦截牺牲型代价 =====

test('v120: 评审 logic 维含牺牲型代价降分条款', () => {
  const m = promptsSrc.match(/export const IDEAS_QUALITY_REVIEW_SYSTEM = `([\s\S]*?)`;/);
  assert.ok(m, 'IDEAS_QUALITY_REVIEW_SYSTEM 应存在');
  const body = m[1];
  assert.ok(body.includes('金手指是否默认写了燃烧寿命/失去记忆/献祭情感类牺牲型代价'), 'logic 维应含牺牲型代价检查');
  assert.ok(body.includes('命中本维 ≤3'), '命中应降分触发弱创意重写');
});

// ===== 4. 非代价相关能力不回退 =====

test('v120: IDEAS_SYSTEM 反差核/差异化/合格线机制保留', () => {
  const body = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  for (const kw of ['core_contrast', 'story_engine', '一问换皮', '二问追问', '三问常理', '创意俗套自检']) {
    assert.ok(body.includes(kw), `既有机制 ${kw} 不应丢失`);
  }
});
