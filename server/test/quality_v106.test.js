import { test, before } from 'node:test';
import assert from 'node:assert/strict';

// 使用临时数据目录，避免污染 src/data 下的真实库
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v106';

let lib, prompts, db, memory;
before(async () => {
  lib = await import('../src/lib.js');
  prompts = await import('../src/prompts.js');
  db = await import('../src/db.js');
  memory = await import('../src/memory.js');
});

// 测试里直接写库用 db.db（db.js 导出的 DatabaseSync 实例）

// ============ B4 对话占比检测 ============

// 把基础段落循环拼接，凑过函数的最短长度门槛（1500/2000 字）
function pad(text, target) {
  let out = text;
  while (out.length < target) out += '\n' + text;
  return out;
}

test('scanDialogueRatio：对话过少给出提示', () => {
  const line = '他沿着山路走了很久，一路都在回想白天发生的事情，心里五味杂陈。';
  const text = pad(Array.from({ length: 20 }, () => line).join('\n'), 1600);
  const r = lib.scanDialogueRatio(text);
  assert.ok(r, '应返回结果');
  assert.ok(r.ratio < 0.12, `占比应低于 12%，实际 ${(r.ratio * 100).toFixed(1)}%`);
  assert.ok(r.hint, '应有润色提示');
});

test('scanDialogueRatio：正常对话比例不提示', () => {
  const pair = '他放下碗，看着窗外的雨发呆，心里盘算着明天要走的路，还有那些没办完的事。\n"这雨一时半会儿停不了，明天怕是又要耽误一天。"他说。\n';
  const r = lib.scanDialogueRatio(pad(pair.repeat(10), 1700));
  assert.equal(r.hint, null, '正常比例不应提示');
});

test('scanDialogueRatio：对话占比过高提示像剧本', () => {
  const dlg = '"这个方案到底行不行，你倒是给个痛快话啊，别这么吞吞吐吐的。"\n他问。\n"我也不知道，上面的意思谁看得懂，你就别为难我了。"\n她说。\n';
  const text = pad(dlg.repeat(6), 1600);
  const r = lib.scanDialogueRatio(text);
  assert.ok(r, '应返回结果');
  assert.ok(r.ratio > 0.65, `占比应高于 65%，实际 ${(r.ratio * 100).toFixed(1)}%`);
  assert.ok(r.hint.includes('剧本'), '提示应涉及剧本化');
});

// ============ B5 段落节奏均匀度检测 ============

test('scanParagraphUniformity：段落长度高度均匀时提示', () => {
  // 10 段每段字数完全一致，CV 接近 0
  const base = '事情的发展出乎意料又在情理之中，他只能硬着头皮继续往前走，一步都不敢停。'.repeat(6);
  const paras = Array.from({ length: 10 }, (_, i) => `第${i}件事，${base}`);
  const r = lib.scanParagraphUniformity(paras.join('\n\n'));
  assert.ok(r, '均匀段落应提示');
  assert.ok(r.includes('长短段交错'), '提示应含改进方向');
});

test('scanParagraphUniformity：长短交错不提示', () => {
  const paras = [
    '短。',
    '他走了。'.repeat(110),
    '雨停了。',
    '很长很长的段落。'.repeat(130),
    '好。',
    '又一段中等长度的段落，讲一点过渡的内容就够了，不算太长也不算太短。',
    '快跑！',
    '终章长段。'.repeat(160),
    '嗯。',
    '收尾的中等段落，平稳地交代了一下后续的安排，就这样吧。'
  ];
  assert.ok(paras.join('').length >= 2000, '测试文本应过函数长度门槛，真正覆盖 CV 分支');
  const r = lib.scanParagraphUniformity(paras.join('\n\n'));
  assert.equal(r, null, '长短交错不应提示');
});

test('scanParagraphUniformity：短文本或段落过少直接跳过', () => {
  assert.equal(lib.scanParagraphUniformity('太短'), null);
  assert.equal(lib.scanParagraphUniformity('段落'.repeat(400) + '\n\n' + '另一段'.repeat(200)), null);
});

// ============ B6 章尾钩子检测 ============

test('scanChapterEndHook：平淡收尾提示补钩子', () => {
  const calm = '他把所有事情都安排妥当了，然后回到房间休息，一切都恢复了平静。他睡了一个好觉，第二天照常起床吃饭。'.repeat(45);
  const r = lib.scanChapterEndHook(calm);
  assert.ok(r, '平淡收尾应提示');
  assert.ok(r.includes('钩子'), '提示应涉及钩子');
});

test('scanChapterEndHook：有悬念的结尾不提示', () => {
  const body = '这一天风平浪静，他处理完了手头所有的事情，天色渐晚便收了工。'.repeat(45);
  const text = body + '他刚想转身离开，身后忽然传来一个熟悉的声音："站住——你手里的东西，是哪来的？"';
  assert.ok(text.length >= 1200, '测试文本应过函数长度门槛，真正覆盖尾段信号判定');
  const r = lib.scanChapterEndHook(text);
  assert.equal(r, null, '有钩子结尾不应提示');
});

// ============ B1/B2/B8 章节分型注入块 ============

test('buildChapterTypeBlock：开篇章含黄金三章与信息量要求', () => {
  const gt = ['第1章：主角带着穿来的身体在陌生坊市求生', '第2章：金手指首次兑现', '第3章：看清主线与第一层对手'];
  const block = prompts.buildChapterTypeBlock({ idx: 1, intensity: 4, goldenThree: gt });
  assert.ok(block.includes('黄金三章'), '应含开篇章标记');
  assert.ok(block.includes('陌生坊市求生'), '应注入本章黄金三章目标');
  assert.ok(block.includes('100 字'), '应含前 100 字主角要求');
});

test('buildChapterTypeBlock：第 3 章含收束要求', () => {
  const block = prompts.buildChapterTypeBlock({ idx: 3, intensity: 4, goldenThree: [] });
  assert.ok(block.includes('收束'), '第 3 章应含黄金三章收束要求');
});

test('buildChapterTypeBlock：高潮章含代价与烈度要求', () => {
  const block = prompts.buildChapterTypeBlock({ idx: 20, intensity: 5, goldenThree: [] });
  assert.ok(block.includes('高潮'), 'intensity>=4 应按高潮章处理');
  assert.ok(block.includes('代价'), '应含代价后果要求');
});

test('buildChapterTypeBlock：低强度章给余韵指引', () => {
  const block = prompts.buildChapterTypeBlock({ idx: 8, intensity: 1, goldenThree: [] });
  assert.ok(block.includes('低强度') || block.includes('余韵'), 'intensity<=2 应按低强度章处理');
});

test('buildChapterTypeBlock：普通章返回通用块或空', () => {
  const block = prompts.buildChapterTypeBlock({ idx: 15, intensity: 3, goldenThree: [] });
  assert.equal(typeof block, 'string', '应返回字符串');
});

// ============ A1 方案骨架新字段 / E1 灵感 opening_hook ============

test('PLAN_SKELETON_SYSTEM 含黄金三章/卷结构/伏笔台账要求', () => {
  assert.ok(prompts.PLAN_SKELETON_SYSTEM.includes('golden_three'), '应含 golden_three');
  assert.ok(prompts.PLAN_SKELETON_SYSTEM.includes('volumes'), '应含 volumes');
  assert.ok(prompts.PLAN_SKELETON_SYSTEM.includes('foreshadow_ledger'), '应含 foreshadow_ledger');
});

test('IDEAS_SYSTEM 含第一幕画面 opening_hook', () => {
  assert.ok(prompts.IDEAS_SYSTEM.includes('opening_hook'), 'IDEAS 应含 opening_hook 字段');
});

test('衔接审核与世界观冲突系统提示词存在', () => {
  assert.ok(prompts.JUNCTION_CHECK_SYSTEM.includes('JSON'), '衔接审核应要求 JSON 输出');
  assert.ok(prompts.JUNCTION_REWRITE_SYSTEM.length > 50, '衔接重写系统词应存在');
  assert.ok(prompts.WORLD_CONFLICT_CHECK_SYSTEM.includes('冲突'), '世界观冲突判定词应存在');
});

// ============ C1 质量指标表 ============

test('saveQualityMetric 落库与统计读取', () => {
  const info = db.db.prepare('INSERT INTO novels (title, genre, concept, target_chapters) VALUES (?,?,?,?)').run('质量测试书', '玄幻', '测试', 10);
  const novelId = Number(info.lastInsertRowid);

  db.saveQualityMetric(novelId, 1, { hookOk: 1, dialogRatio: 0.24, junctionOk: true, rewriteCount: 0, durationMs: 65000, wqScore: 82.5 });
  db.saveQualityMetric(novelId, 2, { hookOk: 0, dialogRatio: 0.08, junctionOk: false, rewriteCount: 1, durationMs: 92000, wqScore: 71 });
  // 同章重复落库应被 UNIQUE 约束挡住（幂等）
  db.saveQualityMetric(novelId, 2, { hookOk: 1, dialogRatio: 0.3, junctionOk: true, rewriteCount: 0, durationMs: 50000, wqScore: 90 });

  const metrics = db.getQualityMetrics(novelId);
  assert.equal(metrics.length, 2, '同章重复落库不应产生第二条');
  const ch2 = metrics.find((m) => m.chapter_index === 2);
  assert.equal(ch2.hook_ok, 0, '首次落库的数据应保留（ON CONFLICT DO NOTHING）');
  assert.equal(ch2.junction_ok, 0, 'junctionOk=false 应落 0');

  const stats = db.getQualityStats(novelId);
  assert.equal(stats.chapters, 2);
  assert.equal(stats.hookRate, 50);
  assert.equal(stats.junctionRate, 50);
  assert.ok(stats.avgWqScore > 70 && stats.avgWqScore < 90, `平均文笔分应介于两者之间，实际 ${stats.avgWqScore}`);
  assert.equal(stats.avgDialogRatio, 16);
});

// ============ D2 伏笔逾期统计 ============

test('getOverdueForeshadowStats：expected 缺失按埋设章+20 兜底并按逾期降序', () => {
  const info = db.db.prepare('INSERT INTO novels (title, genre, concept, target_chapters) VALUES (?,?,?,?)').run('逾期测试书', '都市', '测试', 50);
  const novelId = Number(info.lastInsertRowid);
  const ins = db.db.prepare('INSERT INTO foreshadowings (novel_id, content, status, chapter_index, expected_recall_chapter) VALUES (?,?,?,?,?)');
  ins.run(novelId, '早期伏笔A（无预测回收章）', 'open', 1, null);   // 兜底 21，max=30 → 逾期 9
  ins.run(novelId, '明确预测B', 'open', 5, 12);                      // 逾期 18
  ins.run(novelId, '未到期C', 'open', 25, 40);                       // 未逾期
  ins.run(novelId, '已回收D', 'closed', 2, 10);                      // closed 不算

  const stats = memory.getOverdueForeshadowStats(novelId, 30);
  assert.equal(stats.overdueCount, 2, '应只有 2 条逾期');
  assert.equal(stats.overdue[0].content, '明确预测B', '逾期更多的应排在前');
  assert.equal(stats.overdue[0].overdue_by, 18);
  assert.equal(stats.overdue[1].overdue_by, 9, '兜底应为 埋设1+20=21，30-21=9');
});

// ============ A7 章节强度字段 ============

test('chapters 表 intensity 列存在且可写', () => {
  const info = db.db.prepare('INSERT INTO novels (title, genre, concept, target_chapters) VALUES (?,?,?,?)').run('强度测试书', '玄幻', '测试', 5);
  const novelId = Number(info.lastInsertRowid);
  db.db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, intensity, status, content) VALUES (?,?,?,?, 'planned', '')").run(novelId, 1, '第一章', 5);
  const ch = db.db.prepare('SELECT intensity FROM chapters WHERE novel_id = ? AND chapter_index = 1').get(novelId);
  assert.equal(ch.intensity, 5, 'intensity 应成功落库');
});

// ============ A5 plan_extras 字段 ============

test('novels 表 plan_extras 列存在且 getNovel 解析为对象', () => {
  const info = db.db.prepare('INSERT INTO novels (title, genre, concept, target_chapters) VALUES (?,?,?,?)').run('扩展测试书', '玄幻', '测试', 5);
  const novelId = Number(info.lastInsertRowid);
  db.db.prepare("UPDATE novels SET plan_extras = ? WHERE id = ?").run(JSON.stringify({ golden_three: [{ chapter: 1, goal: 'x' }], volumes: [], foreshadow_ledger: [] }), novelId);
  const novel = lib.getNovel(novelId);
  assert.ok(Array.isArray(novel.plan_extras.golden_three), 'plan_extras 应解析为对象');
  assert.equal(novel.plan_extras.golden_three[0].goal, 'x');
});
