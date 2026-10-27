// v1.4.119 回归测试
// 覆盖：穿越者/重生者知识边界治理——①SCENE_LOGIC_PRECHECK 清单五【知识边界表】（生成侧预防）
// ②PLOT_CONSISTENCY_CHECK_SYSTEM 维度 32（判官拦截）③checkPlotConsistency 向判官注入灵感设定
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v119';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let promptsSrc, memorySrc;
let promptMod;

before(async () => {
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  memorySrc = fs.readFileSync(path.join(__dirname, '../src/memory.js'), 'utf8');
  promptMod = await import('../src/prompts.js');
});

// ===== 1. 动笔前清单五【知识边界表】 =====

test('v119: SCENE_LOGIC_PRECHECK 新增清单五知识边界表', () => {
  const m = promptsSrc.match(/export const SCENE_LOGIC_PRECHECK = `([\s\S]*?)`;/);
  assert.ok(m, 'SCENE_LOGIC_PRECHECK 应存在');
  const body = m[1];
  assert.ok(body.includes('清单五【知识边界表】'), '应含清单五知识边界表');
  assert.ok(body.includes('穿越者/重生者'), '应覆盖穿越/重生题材');
  assert.ok(body.includes('物价') && body.includes('问路'), '应含物价与问路获取方式');
  assert.ok(body.includes('像一直生活在这个世界') || body.includes('穿越者全知'), '应点名"穿越者全知"事故');
  // 原有四清单不回退
  for (const k of ['清单一【在场人物表】', '清单二【时刻推进表】', '清单三【对话目的表】', '清单四【因果链表】']) {
    assert.ok(body.includes(k), `原有 ${k} 不应丢失`);
  }
});

test('v119: 知识边界白名单（前世记忆/原身记忆/系统金手指条件化）', () => {
  const body = promptsSrc.match(/export const SCENE_LOGIC_PRECHECK = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('前世/现代知识'), '应保留前世/现代知识依赖');
  assert.ok(body.includes('原身残留记忆（仅灵感明确写了才有）'), '原身记忆应条件化');
  assert.ok(body.includes('系统金手指（仅灵感明确写了才有）'), '系统金手指应条件化');
});

// ===== 2. 判官维度 32 =====

test('v119: PLOT_CONSISTENCY_CHECK_SYSTEM 新增维度32穿越者知识边界', () => {
  const m = promptsSrc.match(/export const PLOT_CONSISTENCY_CHECK_SYSTEM = `([\s\S]*?)`;/);
  assert.ok(m, 'PLOT_CONSISTENCY_CHECK_SYSTEM 应存在');
  const body = m[1];
  assert.ok(body.includes('32. 穿越者/重生者知识边界'), '应含维度 32');
  assert.ok(body.includes('地理与方位') && body.includes('物价') && body.includes('人物关系与朝局') && body.includes('习俗忌讳'), '四类边界应齐全');
  assert.ok(body.includes('报 high'), '应要求报 high 严重度');
  // 原有维度 31 不回退
  assert.ok(body.includes('31. 称呼与身份一致性'), '维度 31 不应丢失');
});

// ===== 3. 判官输入注入灵感设定 =====

test('v119: checkPlotConsistency 查询并注入灵感设定', () => {
  assert.ok(/SELECT title, genre, world_view, outline, concept FROM novels/.test(memorySrc), '查询应包含 concept 字段');
  assert.ok(memorySrc.includes('【灵感设定（穿越/重生/金手指判定依据）】'), '判官 user 提示应含灵感设定块');
  assert.ok(memorySrc.includes("String(novel.concept || '').slice(0, 400)"), '灵感应截取 400 字');
});

// ===== 4. 注入链路不回退 =====

test('v119: 清单随 buildChapterSystem 注入首稿链路的机制保留', () => {
  assert.ok(promptsSrc.includes('opts.scenePrecheck !== false') && promptsSrc.includes('SCENE_LOGIC_PRECHECK}`;'), '清单注入机制应保留');
});
