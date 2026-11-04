// v1.4.127 回归测试
// 覆盖：正文生成中断兜底——用户实报"生成小说内容的时候会停止，然后内容区域一个字都没有"。
// ①full 声明提升到主 try 外（catch 可访问已生成部分）②savePartialDraftOnFailure 落库草稿
// ③regenerate 模式/已有正文不覆盖 ④流式中断与主 catch 双路径兜底 ⑤字数阈值 300
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v127';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, db, savePartialDraftOnFailure, novelFolderPath;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  db = (await import('../src/db.js')).db;
  ({ savePartialDraftOnFailure } = await import('../src/routes.js'));
  ({ novelFolderPath } = await import('../src/storage.js'));
});

// ===== 1. 源码断言 =====

test('v127: full 声明在正文生成主 try 之外（catch 可访问已生成部分）', () => {
  const routeStart = routesSrc.indexOf("router.post('/novels/:id/chapters/generate'");
  const routeEnd = routesSrc.indexOf('// ===== P0-P3', routeStart);
  const body = routesSrc.slice(routeStart, routeEnd);
  // try 外声明：2 格缩进（主 try 之前）
  const outerDecl = body.match(/\n  let full = '';\n/);
  assert.ok(outerDecl, '主 try 外应有 let full = 声明');
  const tryIdx = body.indexOf('\n  try {');
  assert.ok(outerDecl.index < tryIdx, '声明应在主 try 之前');
  // try 内不应再有重复声明
  const innerDecls = [...body.slice(tryIdx).matchAll(/\n    let full = '';/g)];
  assert.equal(innerDecls.length, 0, '主 try 内不应重复声明 full');
});

test('v127: savePartialDraftOnFailure 存在且带阈值/模式守卫', () => {
  const seg = routesSrc.match(/async function savePartialDraftOnFailure[\s\S]*?\n\}/);
  assert.ok(seg, '应定义 savePartialDraftOnFailure');
  const body = seg[0];
  assert.ok(body.includes('words < 300'), '应有 300 字最小阈值（过短不落库）');
  assert.ok(body.includes("mode === 'regenerate'"), 'regenerate 模式应直接返回（原正文不覆盖）');
  assert.ok(body.includes('cur.content') && body.includes('return 0'), '目标章节已有正文应不覆盖');
  assert.ok(body.includes("status = 'draft'"), '兜底落库应为草稿状态');
  assert.ok(body.includes('writeChapterTxt'), '应同步写 txt 副本');
});

test('v127: 主 catch 与流式中断路径都调用兜底', () => {
  const routeStart = routesSrc.indexOf("router.post('/novels/:id/chapters/generate'");
  const routeEnd = routesSrc.indexOf('// ===== P0-P3 长篇记忆查询 API', routeStart);
  const body = routesSrc.slice(routeStart, routeEnd);
  const calls = [...body.matchAll(/await savePartialDraftOnFailure\(/g)];
  assert.ok(calls.length >= 2, `应有至少 2 处调用（主 catch + 流式中断），实际 ${calls.length}`);
  const catchSeg = body.slice(body.indexOf("} catch (e) {", body.indexOf('完成信号已在正文落库')));
  assert.ok(catchSeg.includes('savePartialDraftOnFailure'), '主 catch 应调用兜底');
  assert.ok(catchSeg.includes('savedWords'), '错误消息应报草稿保留情况');
});

// ===== 2. 行为端到端（真实 DB + 文件） =====

test('v127: 兜底落库行为验证（next 模式草稿/阈值/regenerate 不覆盖）', async () => {
  const insNovel = db.prepare('INSERT INTO novels (title, genre, concept) VALUES (?,?,?)');
  const nid = Number(insNovel.run('v127-兜底验证书', '都市', '测试').lastInsertRowid);
  const novel = db.prepare('SELECT * FROM novels WHERE id = ?').get(nid);
  const folder = novelFolderPath(novel);
  fs.mkdirSync(folder, { recursive: true });

  // 场景 1：next 模式 + planned 空章节 → 落库草稿
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, status, source) VALUES (?,?,?,?, '','planned','')").run(nid, 1, '第一章占位', '概要');
  const longText = '他推开门，雨声灌进走廊。'.repeat(60);
  const w1 = await savePartialDraftOnFailure(novel, 1, longText, 'next', '雨夜开门');
  assert.ok(w1 >= 300, `next 模式应落库草稿（${w1} 字）`);
  const ch1 = db.prepare('SELECT title, content, status, word_count FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(nid, 1);
  assert.equal(ch1.status, 'draft', '状态应为 draft');
  assert.equal(ch1.title, '雨夜开门', '标题应采用兜底传入标题');

  // 场景 2：字数不足 300 → 不落库
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, status, source) VALUES (?,?,?,?, '','planned','')").run(nid, 2, '第二章占位', '概要');
  const w2 = await savePartialDraftOnFailure(novel, 2, '只有一句话。', 'next', null);
  assert.equal(w2, 0, '过短内容不应落库');
  const ch2 = db.prepare('SELECT content, status FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(nid, 2);
  assert.equal(ch2.content, '', '过短内容章节应保持空');

  // 场景 3：regenerate 模式 → 原正文不覆盖
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, word_count, status, source) VALUES (?,?,?,?,?,?,'done','ai')").run(nid, 3, '第三章', '概要', '原正文不该被覆盖。'.repeat(50), 200);
  const w3 = await savePartialDraftOnFailure(novel, 3, longText, 'regenerate', null);
  assert.equal(w3, 0, 'regenerate 模式不应落库');
  const ch3 = db.prepare('SELECT content FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(nid, 3);
  assert.ok(ch3.content.startsWith('原正文'), '原正文应保持');

  // 场景 4：章节不存在（max+1 场景）→ INSERT 草稿
  const w4 = await savePartialDraftOnFailure(novel, 9, longText, 'next', null);
  assert.ok(w4 >= 300, '章节不存在时应 INSERT 草稿');
  const ch9 = db.prepare('SELECT title, content, status FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(nid, 9);
  assert.equal(ch9.status, 'draft');
  assert.equal(ch9.title, '第9章', '无标题时应默认第N章');

  // 场景 5：next 模式但目标章节已有正文（异常态）→ 防御不覆盖
  const w5 = await savePartialDraftOnFailure(novel, 3, longText, 'next', null);
  assert.equal(w5, 0, '已有正文的章节不应被兜底覆盖');

  // 清理
  db.prepare('DELETE FROM chapters WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM chapter_backups WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM novels WHERE id = ?').run(nid);
  try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* 清理失败不阻塞 */ }
});
