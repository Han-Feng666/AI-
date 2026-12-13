// v1.4.111 参考作品人物隔离 + 世界观规模量化测试：
// 1) 学习分析提示词含 characters 字段（人名/称谓黑名单数据源）
// 2) getCorpusBorrowedNames / getStylesBorrowedNames 黑名单提取
// 3) scanBorrowedNames 人名挪用检测（命中/不命中/去重/短名跳过）
// 4) buildBorrowedNamesBlock 隔离铁律块（空名单/有人名/去重）
// 5) buildPlanScaleBlock 规模量化（分档/位面展开/现实向不设境界）
// 6) buildChapterSystem / buildPolishSystem 黑名单块注入
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v111';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let db, createCorpus, updateCorpusStatus, getCorpusBorrowedNames;
let getStylesBorrowedNames, scanBorrowedNames;
let PER_CHUNK_ANALYSIS_SYSTEM, FINAL_SYNTHESIS_SYSTEM, STYLE_ANALYZE_SYSTEM;
let buildBorrowedNamesBlock, buildPlanScaleBlock, buildChapterSystem, buildPolishSystem;

before(async () => {
  ({ db } = await import('../src/db.js'));
  const ks = await import('../src/knowledge_store.js');
  createCorpus = ks.createCorpus;
  updateCorpusStatus = ks.updateCorpusStatus;
  getCorpusBorrowedNames = ks.getCorpusBorrowedNames;
  const lib = await import('../src/lib.js');
  getStylesBorrowedNames = lib.getStylesBorrowedNames;
  scanBorrowedNames = lib.scanBorrowedNames;
  const prompts = await import('../src/prompts.js');
  PER_CHUNK_ANALYSIS_SYSTEM = prompts.PER_CHUNK_ANALYSIS_SYSTEM;
  FINAL_SYNTHESIS_SYSTEM = prompts.FINAL_SYNTHESIS_SYSTEM;
  STYLE_ANALYZE_SYSTEM = prompts.STYLE_ANALYZE_SYSTEM;
  buildBorrowedNamesBlock = prompts.buildBorrowedNamesBlock;
  buildPlanScaleBlock = prompts.buildPlanScaleBlock;
  buildChapterSystem = prompts.buildChapterSystem;
  buildPolishSystem = prompts.buildPolishSystem;
});

// ========== 1. 学习分析提示词 characters 字段 ==========

test('PER_CHUNK/FINAL/STYLE 三份分析提示词都要求提取 characters', () => {
  assert.ok(PER_CHUNK_ANALYSIS_SYSTEM.includes('"characters"'), '逐块分析应含 characters 字段');
  assert.ok(PER_CHUNK_ANALYSIS_SYSTEM.includes('称谓'), '应要求提取尊号/称谓');
  assert.ok(FINAL_SYNTHESIS_SYSTEM.includes('"characters"'), '综合分析应含 characters 字段');
  assert.ok(STYLE_ANALYZE_SYSTEM.includes('"characters"'), '风格分析应含 characters 字段');
  // formatKnowledgeBlock 只渲染固定字段，characters 不会流回生成提示词（黑名单专用）
});

// ========== 2. 黑名单提取 ==========

test('getCorpusBorrowedNames 从已学习语料提取人名', () => {
  const id = createCorpus({ title: '黑名单测试', genre: '玄幻' });
  updateCorpusStatus(id, 'learned', {
    analysis: JSON.stringify({
      writing_style: '冷硬快节奏',
      characters: ['萧炎', '青云剑尊', '老者'] // 老者是泛称但入库不校验，提取层原样返回
    })
  });
  const names = getCorpusBorrowedNames([id]);
  assert.ok(names.includes('萧炎') && names.includes('青云剑尊'), `应提取到人名，实际 ${JSON.stringify(names)}`);
});

test('getCorpusBorrowedNames 未学习/不存在语料安全返回空', () => {
  assert.deepEqual(getCorpusBorrowedNames([]), []);
  assert.deepEqual(getCorpusBorrowedNames([987654321]), []);
  const id = createCorpus({ title: '未学习语料', genre: '都市' });
  updateCorpusStatus(id, 'imported', { analysis: JSON.stringify({ characters: ['张三'] }) });
  assert.deepEqual(getCorpusBorrowedNames([id]), [], '未 learned 的语料不进黑名单');
});

test('getStylesBorrowedNames 从风格库 analysis 提取人名', () => {
  const r = db.prepare("INSERT INTO styles (name, analysis) VALUES (?, ?)").run(
    '风格黑名单测试',
    JSON.stringify({ overview: '冷峻', characters: ['李慕白', '玉娇龙'] })
  );
  const names = getStylesBorrowedNames([r.lastInsertRowid]);
  assert.ok(names.includes('李慕白') && names.includes('玉娇龙'), `应提取到人名，实际 ${JSON.stringify(names)}`);
  // 非 JSON analysis 安全返回空
  const r2 = db.prepare("INSERT INTO styles (name, analysis) VALUES (?, ?)").run('纯文本风格', '这不是JSON');
  assert.deepEqual(getStylesBorrowedNames([r2.lastInsertRowid]), []);
  assert.deepEqual(getStylesBorrowedNames([]), []);
});

// ========== 3. scanBorrowedNames ==========

test('scanBorrowedNames 命中黑名单人名', () => {
  const hits = scanBorrowedNames('萧炎站在山巅，青云剑尊从天而降。', ['萧炎', '青云剑尊']);
  assert.equal(hits.length, 2, `应命中 2 个，实际 ${JSON.stringify(hits)}`);
  assert.ok(hits[0].word.includes('萧炎'));
  assert.ok(hits[0].count >= 1);
});

test('scanBorrowedNames 干净文本不误报', () => {
  assert.deepEqual(scanBorrowedNames('陈舟把面碗推到一边，看着窗外的雨。', ['萧炎', '青云剑尊']), []);
  assert.deepEqual(scanBorrowedNames('任何文本', []), []);
  assert.deepEqual(scanBorrowedNames('', ['萧炎']), []);
});

test('scanBorrowedNames 去重且跳过单字名', () => {
  const hits = scanBorrowedNames('林动出现了。林动又出现了。', ['林动', '林', '林动']);
  assert.equal(hits.length, 1, '重复名应去重');
  assert.equal(hits[0].count, 2, '同名出现 2 次');
  // 单字名跳过（误伤率过高，黑名单提取层已过滤泛称）
});

// ========== 4. buildBorrowedNamesBlock ==========

test('buildBorrowedNamesBlock 空名单返回空串', () => {
  assert.equal(buildBorrowedNamesBlock([]), '');
  assert.equal(buildBorrowedNamesBlock(null), '');
});

test('buildBorrowedNamesBlock 有人名时输出隔离铁律', () => {
  const block = buildBorrowedNamesBlock(['萧炎', '青云剑尊', '萧炎']);
  assert.ok(block.includes('参考作品人物隔离铁律'), '应含铁律标题');
  assert.ok(block.includes('萧炎') && block.includes('青云剑尊'), '应列名单');
  assert.ok(block.includes('严禁用作本书任何角色名'), '应含禁用语句');
  assert.ok(block.includes('情节结构'), '应写明允许参考的范围');
  // 去重：名单出现次数
  assert.equal(block.split('萧炎、').length, 2, '重复名应只列一次');
});

// ========== 5. buildPlanScaleBlock ==========

test('buildPlanScaleBlock 短篇返回空串', () => {
  assert.equal(buildPlanScaleBlock(10, ''), '');
  assert.equal(buildPlanScaleBlock(0, ''), '');
});

test('buildPlanScaleBlock 1600 章玄幻给足规模硬下限', () => {
  const block = buildPlanScaleBlock(1600, '三个位面的玄幻争霸故事');
  assert.ok(block.includes('世界观规模硬要求'), '应含规模块');
  // v1.4.152 超大目标（≥800 章）骨架精简档位：势力 12/角色 22/world_view 1000-1600
  // （防单次输出超 token 上限截断，规模在批次与细纲阶段展开）
  assert.ok(block.includes('至少 12 个'), `势力下限 12（超大精简档），实际：${block.slice(0, 200)}`);
  assert.ok(block.includes('至少 22 个'), '角色下限 22（超大精简档）');
  assert.ok(block.includes('至少 20 层'), `境界 ceil(1600/80)=20 层`);
  assert.ok(block.includes('至少分 14 卷'), `分卷 ceil(1600/120)=14 卷`);
  assert.ok(block.includes('1000-1600 字'), 'world_view 字数（超大精简档）');
  assert.ok(block.includes('超大长篇骨架精简铁律'), '超大目标须注入骨架精简铁律');
});

test('buildPlanScaleBlock 灵感位面结构强制展开', () => {
  const block = buildPlanScaleBlock(1600, '我想写三个位面的玄幻小说，主角从低位面爬到高位面');
  assert.ok(block.includes('多世界/位面结构展开'), '应含位面展开块');
  assert.ok(block.includes('三个位面'), '应回显灵感中的位面描述');
});

test('buildPlanScaleBlock 中篇规模分档正确', () => {
  const b1 = buildPlanScaleBlock(300, '玄幻');
  assert.ok(b1.includes('至少 10 个') && b1.includes('至少 22 个'), '100-499 章档：势力 10 角色 22');
  assert.ok(b1.includes('至少 8 层'), '境界 8 层');
  const b2 = buildPlanScaleBlock(600, '玄幻');
  assert.ok(b2.includes('至少 12 个') && b2.includes('至少 28 个'), '500-999 章档：势力 12 角色 28');
});

test('buildPlanScaleBlock 现实向题材不设修炼境界', () => {
  const block = buildPlanScaleBlock(300, '都市职场权谋小说');
  assert.ok(block.includes('现实向规则'), '应写现实向力量规则');
  assert.ok(block.includes('不设修炼境界'), '应明确不设境界');
  assert.ok(!block.includes('境界名自创'), '不应出现境界分层要求');
});

// ========== 6. buildChapterSystem / buildPolishSystem 注入 ==========

test('buildChapterSystem 注入 borrowedNamesBlock', () => {
  const block = buildBorrowedNamesBlock(['萧炎']);
  const sys = buildChapterSystem([], '', '', [], { borrowedNamesBlock: block });
  assert.ok(sys.includes('参考作品人物隔离铁律'), 'system 应含隔离铁律');
  const sysClean = buildChapterSystem([], '', '', [], {});
  assert.ok(!sysClean.includes('参考作品人物隔离铁律'), '无名单时不注入');
});

test('buildPolishSystem 注入 borrowedNamesBlock', () => {
  const block = buildBorrowedNamesBlock(['李慕白']);
  const sys = buildPolishSystem([], '', '', [], { borrowedNamesBlock: block });
  assert.ok(sys.includes('参考作品人物隔离铁律'), '润色 system 应含隔离铁律');
  assert.ok(sys.includes('对话与场景逻辑修复军规'), '军规块仍应保留');
});

// ========== 7. scrubNames 人名清洗 ==========

let formatKnowledgeBlock, scrubNames;

before(async () => {
  const ks2 = await import('../src/knowledge_store.js');
  formatKnowledgeBlock = ks2.formatKnowledgeBlock;
  const lib2 = await import('../src/lib.js');
  scrubNames = lib2.scrubNames;
});

test('scrubNames 替换人名为泛称且长名优先', () => {
  const out = scrubNames('萧炎拜入青云剑尊门下。萧炎很高兴。', ['萧炎', '青云剑尊', '萧']);
  assert.ok(!out.includes('萧炎') && !out.includes('青云剑尊'), `应清除人名，实际：${out}`);
  assert.ok(out.includes('原作角色'), '应替换为泛称');
  assert.ok(out.includes('萧炎拜入') === false, '不应残留');
});

test('scrubNames 空输入安全', () => {
  assert.equal(scrubNames('', ['萧炎']), '');
  assert.equal(scrubNames('普通文本', []), '普通文本');
  assert.equal(scrubNames(null, ['萧炎']), '');
});

test('formatKnowledgeBlock 渲染时清洗 character_craft 与范文里的人名', () => {
  const id = createCorpus({ title: '清洗渲染测试', genre: '玄幻' });
  updateCorpusStatus(id, 'learned', {
    analysis: JSON.stringify({
      writing_style: '快节奏升级流',
      character_craft: '萧炎的隐忍通过三次攥拳展现',
      concrete_examples: '萧炎握紧了拳头，指节发白。'
    })
  });
  // 同一语料补 characters 黑名单（updateCorpusStatus 合并 analysis）
  updateCorpusStatus(id, 'learned', {
    analysis: JSON.stringify({
      writing_style: '快节奏升级流',
      character_craft: '萧炎的隐忍通过三次攥拳展现',
      concrete_examples: '萧炎握紧了拳头，指节发白。',
      characters: ['萧炎']
    })
  });
  const block = formatKnowledgeBlock([id]);
  assert.ok(block.includes('快节奏升级流'), '风格字段应保留');
  assert.ok(!block.includes('萧炎'), `渲染块不应残留原作人名，实际：${block.slice(0, 200)}`);
  assert.ok(block.includes('原作角色1'), '应替换为泛称');
});
