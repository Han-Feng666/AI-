import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v131';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc, storeSrc, db, formatKnowledgeBlock, createCorpus, updateCorpusStatus;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  storeSrc = fs.readFileSync(path.join(__dirname, '../src/knowledge_store.js'), 'utf8');
  ({ db } = await import('../src/db.js'));
  const store = await import('../src/knowledge_store.js');
  formatKnowledgeBlock = store.formatKnowledgeBlock;
  createCorpus = store.createCorpus;
  updateCorpusStatus = store.updateCorpusStatus;
});

// ===== 1. 块分析扩维（学不透的结构性根因） =====

test('v131: 块分析应含过渡/伏笔/节奏三个结构技法维度且要求引用原句', () => {
  const m = promptsSrc.match(/export const PER_CHUNK_ANALYSIS_SYSTEM = `[\s\S]*?`;/);
  assert.ok(m, '应存在 PER_CHUNK_ANALYSIS_SYSTEM');
  const s = m[0];
  for (const f of ['transition_craft', 'foreshadowing', 'pacing_rhythm']) {
    assert.ok(s.includes(`"${f}"`), `块分析 schema 应含新维度 ${f}`);
  }
  // 结构维度必须"可操作"：引用过渡处/埋设处原句，否则综合阶段又是无米之炊
  assert.ok(s.includes('引用过渡处的原句'), '过渡维度应要求引用原句');
  assert.ok(s.includes('埋设处和回收处原句'), '伏笔维度应要求引用埋设与回收原句');
  assert.ok(s.includes('没有则如实写'), '伏笔维度应允许如实报告"无"，防止编造');
  // 深度升级：1-2 句 → 2-4 句
  assert.ok(!s.includes('1-2 句话'), '块分析不应停留在 1-2 句概括');
  assert.ok(s.includes('2-4 句话'), '块分析应输出 2-4 句实质描述');
  assert.ok(s.includes('不要泛泛而谈'), '应明确禁止"文笔很好"式空话');
});

test('v131: 综合报告 schema 应与块分析 11 维对齐（v125 对齐教训）', () => {
  const m = promptsSrc.match(/export const FINAL_SYNTHESIS_SYSTEM = `[\s\S]*?`;/);
  assert.ok(m, '应存在 FINAL_SYNTHESIS_SYSTEM');
  const s = m[0];
  for (const f of ['transition_craft', 'foreshadowing', 'pacing_rhythm']) {
    assert.ok(s.includes(`"${f}"`), `综合 schema 应含 ${f}——块分析提取了、综合却不要求，等于白提取`);
  }
});

// ===== 2. 输出预算与紧凑化配套 =====

test('v131: 块分析 maxTokens 1200→3000（11 维装不进 1200 会被截断成非法 JSON）', () => {
  const m = routesSrc.match(/PER_CHUNK_ANALYSIS_SYSTEM[\s\S]{0,200}?maxTokens: (\d+)/);
  assert.ok(m, '块分析应配置 maxTokens');
  assert.equal(m[1], '3000', '11 维 2-4 句的输出空间应为 3000');
});

test('v131: 综合阶段单字段截断 500→800（保住结构维度的原句引用）', () => {
  const m = routesSrc.match(/function compactPartialResults\(results, maxFieldLen = (\d+)/);
  assert.ok(m, '应存在 compactPartialResults');
  assert.equal(m[1], '800', '单字段截断应为 800');
  assert.ok(routesSrc.includes('maxTotal = 60000'), '60K 总封顶应保留');
});

// ===== 3. 体检与注入链路跟进 =====

test('v131: 体检 11 维 + 自适应过半阈值', () => {
  assert.ok(routesSrc.includes("['writing_style', 'plot_patterns', 'logic_rules', 'worldview', 'character_craft', 'scene_patterns', 'transition_craft', 'foreshadowing', 'pacing_rhythm', 'replicable_techniques', 'concrete_examples']"), '体检字段应为 11 维');
  assert.ok(routesSrc.includes('const halfMark = Math.ceil(SE_QUALITY_FIELDS.length / 2)'), '阈值应随维度数自适应过半');
});

test('v131: 注入渲染应含过渡/伏笔/节奏三行', () => {
  assert.ok(storeSrc.includes('过渡：${scrub(parsed.transition_craft)}'), '应渲染过渡维度');
  assert.ok(storeSrc.includes('伏笔：${scrub(parsed.foreshadowing)}'), '应渲染伏笔维度');
  assert.ok(storeSrc.includes('节奏：${scrub(parsed.pacing_rhythm)}'), '应渲染节奏维度');
});

// ===== 4. 行为验证：11 维分析注入生成链路 =====

test('v131: formatKnowledgeBlock 注入 11 维分析文本', () => {
  const analysis = JSON.stringify({
    writing_style: '第三人称限制视角，短句为主，善用环境细节暗示情绪，如"灯芯爆了个火花，他没抬头"。',
    plot_patterns: '冲突前置：每场景开场即交锋，悬念靠信息差（读者知人物不知）驱动。',
    logic_rules: '动机链完整，因果靠物件传递（一封信引出下一场戏）。',
    worldview: '设定随剧情渗出，禁止说明书式开场，信息密度每千字不超 2 个新设定。',
    character_craft: '出场靠动作定性格，口吻按身份分层（老兵短促、文人绕弯）。',
    scene_patterns: '对峙场景情绪走向是压而不爆，收在一句冷话上。',
    transition_craft: '场景切换用时间跳跃+物件呼应：上一场收尾的茶杯，下一场开场冷掉，两句完成过渡，引用"茶凉了。他站到天亮。"',
    foreshadowing: '埋设：主角随手收起的断剑（第三段，被轻描淡写）；本段未回收，无回收原句。',
    pacing_rhythm: '三紧一缓：连续三个冲突段后接一个环境静场，高潮点压在段落五分之四处，用短句加速。',
    replicable_techniques: '用环境暗示心理：先写物象变化再落到人物微表情，两步完成。',
    concrete_examples: '陆沉数着檐角的雨。数到第七滴，门开了。',
    characters: ['陆沉', '断剑老祖']
  }, null, 2);
  const corpusId = createCorpus({ title: '结构技法范本', genre: '仙侠' });
  try {
    updateCorpusStatus(corpusId, 'learned', { analysis });
    const block = formatKnowledgeBlock([corpusId], { maxChars: 8000 });
    assert.ok(block.includes('【参考作品 1】'), '应渲染参考作品块');
    assert.ok(block.includes('过渡：场景切换用时间跳跃'), '注入文本应含过渡技法');
    assert.ok(block.includes('伏笔：埋设：主角随手收起的断剑'), '注入文本应含伏笔技法');
    assert.ok(block.includes('节奏：三紧一缓'), '注入文本应含节奏规律');
    // v1.4.111 人名清洗不回归
    assert.ok(!block.includes('陆沉'), '原作人名不应泄漏进注入文本');
    assert.ok(block.includes('原作角色'), '原作人名应替换为原作角色N');
  } finally {
    db.prepare('DELETE FROM knowledge_corpora WHERE id = ?').run(corpusId);
  }
});

test('v131: 旧 8 维分析（升级前导入的库）仍可注入不报错', () => {
  const analysis = JSON.stringify({
    writing_style: '短句白描，情绪藏在动作里。',
    plot_patterns: '单线推进，章末钩子。',
    characters: ['老陈']
  }, null, 2);
  const corpusId = createCorpus({ title: '旧格式库', genre: '都市' });
  try {
    updateCorpusStatus(corpusId, 'learned', { analysis });
    const block = formatKnowledgeBlock([corpusId], { maxChars: 4000 });
    assert.ok(block.includes('文笔：短句白描'), '旧库旧维度应正常渲染');
    assert.ok(!block.includes('过渡：'), '旧库缺失新维度时不应渲染空行');
  } finally {
    db.prepare('DELETE FROM knowledge_corpora WHERE id = ?').run(corpusId);
  }
});
