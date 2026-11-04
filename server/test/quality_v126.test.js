// v1.4.126 回归测试
// 覆盖：生成方案途中停止/章节丢失治理——①applyPlan AI 章节正文按序号强制恢复
// （原设计仅 user 来源按序号恢复，AI 章节靠标题+概要逐字匹配——重新生成方案必然
// 重写概要，匹配永远失败，已写正文直接丢失）②重建前全量备份进 chapter_backups
// ③txt 副本回填兜底 recoverChaptersFromFiles ④手动提交正文覆盖前备份原章节
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v126';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, storageSrc, db, applyPlan, novelFolderPath, getNovelsRoot;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  storageSrc = fs.readFileSync(path.join(__dirname, '../src/storage.js'), 'utf8');
  db = (await import('../src/db.js')).db;
  applyPlan = (await import('../src/routes.js')).applyPlan;
  ({ novelFolderPath, getNovelsRoot } = await import('../src/storage.js'));
});

// ===== 1. 源码断言：恢复条件放宽 =====

test('v126: applyPlan AI 章节按序号强制恢复正文（不再依赖标题+概要精确匹配）', () => {
  const seg = routesSrc.match(/const writtenByKey = new Map\(\);([\s\S]*?)^  \}/m);
  assert.ok(seg, '应存在快照建 map 段');
  assert.ok(seg[1].includes('writtenByUserIndex.set(w.chapter_index, w);'), '所有有正文章节应无条件按序号入恢复 map');
  const cond = seg[1].match(/if \(String\(w\.source[\s\S]*?writtenByUserIndex\.set/);
  assert.ok(!cond, '不应再保留仅 user 来源入 map 的条件分支');
});

test('v126: 恢复循环区分 user/ai 来源（ai 章节标题/概要跟新方案走）', () => {
  const seg = routesSrc.match(/const keptByIndex = writtenByUserIndex\.get\(i \+ 1\);([\s\S]*?)preservedChapters\+\+;\s*\n      continue;/);
  assert.ok(seg, '应存在序号恢复分支');
  const body = seg[1];
  assert.ok(body.includes("String(keptByIndex.source || '') === 'user'"), '应区分 user 来源');
  assert.ok(body.includes('isUserKept'), 'user/ai 标题概要来源应有分支变量');
  assert.ok(!body.includes("?,'done',?,?,'user')"), '不应再硬编码 user 来源落库');
});

test('v126: 重建前全量备份有正文章节进 chapter_backups', () => {
  const seg = routesSrc.match(/v1\.4\.126：重建前把有正文的章节全量备份([\s\S]*?)const writtenByKey/);
  assert.ok(seg, '应存在快照备份段');
  assert.ok(seg[1].includes("'apply_plan_snapshot'"), '备份应带 apply_plan_snapshot 标记');
  assert.ok(seg[1].includes("INSERT INTO chapter_backups (novel_id, chapter_index, title, content, reason)"), '应写备份表');
});

test('v126: 手动提交正文覆盖前备份原章节', () => {
  const seg = routesSrc.match(/existing_submit_overwrite/);
  assert.ok(seg, '覆盖已有章节前应有 existing_submit_overwrite 备份');
});

test('v126: applyPlan 后调用 txt 回填兜底', () => {
  assert.ok(routesSrc.includes('await recoverChaptersFromFiles(novel)'), 'applyPlan 应调用 txt 回填');
  assert.ok(routesSrc.includes('recovered_from_files'), '回填数量应随结果返回');
});

test('v126: preservedChapters 声明在事务块外（作用域越界是"方案生成途中停止失败"现行 bug）', () => {
  const decls = [...routesSrc.matchAll(/let preservedChapters = 0;/g)];
  assert.equal(decls.length, 1, '声明应唯一');
  const fnStart = routesSrc.indexOf('async function applyPlan');
  const beginIdx = routesSrc.indexOf("db.exec('BEGIN')", fnStart);
  const useIdx = routesSrc.indexOf('updated.preserved_chapters = preservedChapters', fnStart);
  assert.ok(fnStart >= 0 && beginIdx > fnStart, 'applyPlan 内应有 BEGIN 事务');
  assert.ok(decls[0].index < beginIdx, '声明应在 BEGIN 之前（try 块外），否则块外使用处 ReferenceError');
  assert.ok(useIdx > 0, '使用处应存在');
});

// ===== 2. recoverChaptersFromFiles 行为验证（端到端） =====

test('v126: recoverChaptersFromFiles 从 txt 回填空章节且不动已有正文', async () => {
  const { recoverChaptersFromFiles } = await import('../src/storage.js');
  const insNovel = db.prepare('INSERT INTO novels (title, genre, concept) VALUES (?,?,?)');
  const nid = Number(insNovel.run('v126-回填验证书', '都市', '测试').lastInsertRowid);
  const novel = db.prepare('SELECT * FROM novels WHERE id = ?').get(nid);
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, status, source) VALUES (?,?,?,'','planned','ai')").run(nid, 2, '第二章占位');
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, status, source) VALUES (?,?,?,?,'done','ai')").run(nid, 3, '第三章已有', '数据库已有正文不应被覆盖');

  const folder = novelFolderPath(novel);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '第2章-雨夜追踪.txt'), '雨夜追踪\n\n雨夜的巷口，他终于追上了那辆车。\n车牌被泥浆糊住了一半。\n', 'utf8');
  fs.writeFileSync(path.join(folder, '第3章-不该覆盖.txt'), '不该覆盖\n\n这段正文不应回填覆盖 DB 已有内容。', 'utf8');

  const n = await recoverChaptersFromFiles(novel);
  assert.equal(n, 1, '应只回填 1 章（空章节）');

  const ch2 = db.prepare('SELECT title, content, word_count, status FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(nid, 2);
  assert.equal(ch2.title, '雨夜追踪', '标题应取 txt 首行');
  assert.ok(ch2.content.includes('追上了那辆车'), '正文应从 txt 回填');
  assert.equal(ch2.status, 'done', '回填后状态应为 done');
  assert.ok(ch2.word_count > 0, '字数应重算');

  const ch3 = db.prepare('SELECT content FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(nid, 3);
  assert.equal(ch3.content, '数据库已有正文不应被覆盖', 'DB 已有内容以 DB 为准，txt 不覆盖');

  // 清理测试数据与临时文件
  db.prepare('DELETE FROM chapters WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM chapter_backups WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM novels WHERE id = ?').run(nid);
  for (const f of ['第2章-雨夜追踪.txt', '第3章-不该覆盖.txt']) {
    try { fs.rmSync(path.join(folder, f), { force: true }); } catch { /* 清理失败不阻塞 */ }
  }
});

// ===== 3. applyPlan 恢复行为端到端（核心场景：重新生成方案不丢 AI 正文） =====

test('v126: 重新生成方案 AI 已写正文按序号保留且超额章节追加恢复', async () => {
  const insNovel = db.prepare('INSERT INTO novels (title, genre, concept, chapter_word_count, target_chapters) VALUES (?,?,?,?,?)');
  const nid = Number(insNovel.run('v126-方案重建验证书', '玄幻', '少年修行', 2000, 10).lastInsertRowid);
  const novel = db.prepare('SELECT * FROM novels WHERE id = ?').get(nid);
  const folder = novelFolderPath(novel);
  fs.mkdirSync(folder, { recursive: true });

  // 旧状态：第 1-3 章 AI 已写正文，第 4-5 章 planned，第 6 章 AI 已写（模拟"前 N 章丢失后从 16 章续写"的错位态）
  const oldTitles = ['觉醒之日', '第一次交锋', '宗门来人'];
  for (let i = 1; i <= 3; i++) {
    db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, word_count, status, source) VALUES (?,?,?,?,?,?,'done','ai')")
      .run(nid, i, oldTitles[i - 1], `旧概要${i}`, `旧正文内容${i}。`.repeat(10), 60);
    fs.writeFileSync(path.join(folder, `第${i}章-${oldTitles[i - 1]}.txt`), `${oldTitles[i - 1]}\n\n旧正文内容${i}。\n`, 'utf8');
  }
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, status, source) VALUES (?,?,?,?,'','planned','')").run(nid, 4, '旧第四章', '旧概要4');
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, status, source) VALUES (?,?,?,?,'','planned','')").run(nid, 5, '旧第五章', '旧概要5');
  db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, word_count, status, source) VALUES (?,?,?,?,?,?,'done','ai')")
    .run(nid, 6, '远行', '旧概要6', '第六章旧正文。'.repeat(10), 70);

  // 新方案：全新标题/概要（模拟重新生成方案——旧版恢复条件"标题+概要逐字相同"必然失败），
  // 且新方案只规划 5 章（旧正文覆盖到 6 → 超额追加场景）
  const plan = {
    title: novel.title, genre: '玄幻', world_view: '修行世界', outline: '少年逆袭',
    protagonist_name: '主角', heroine_name: '',
    characters: [{ name: '主角', role_type: '主角', personality: '坚韧' }],
    relationships: [], factions: [],
    chapters: Array.from({ length: 5 }, (_, i) => ({
      title: `新章${i + 1}`, summary: `全新概要${i + 1}，与旧概要完全不同`, emotion: '', arc_hint: '', hook: '', intensity: 3
    }))
  };
  const result = await applyPlan(novel, plan, { words: 2000, target: 5 });
  const chapters = db.prepare('SELECT chapter_index, title, summary, content, word_count, status, source FROM chapters WHERE novel_id = ? ORDER BY chapter_index').all(nid);

  assert.equal(chapters.length, 6, '新方案 5 章 + 超额恢复 1 章');
  for (let i = 1; i <= 3; i++) {
    const ch = chapters[i - 1];
    assert.equal(ch.content, `旧正文内容${i}。`.repeat(10), `第 ${i} 章正文必须保留（核心断言：重新生成方案不丢正文）`);
    assert.equal(ch.status, 'done', `第 ${i} 章应保持 done`);
    assert.equal(ch.title, `新章${i}`, 'AI 章节标题应跟新方案走');
    assert.equal(ch.summary, `全新概要${i + 0}，与旧概要完全不同`.replace('概要0', '概要1'), 'AI 章节概要应跟新方案走');
    assert.equal(ch.source, 'ai', '来源应保留 ai');
  }
  const ch6 = chapters[5];
  assert.equal(ch6.content, '第六章旧正文。'.repeat(10), '超额章节应在新方案之后追加恢复');
  assert.equal(ch6.chapter_index, 6, '超额章节序号顺延');

  // 备份兜底：3 个有正文的旧章节应全量入 chapter_backups
  const backups = db.prepare("SELECT COUNT(*) c FROM chapter_backups WHERE novel_id = ? AND reason = 'apply_plan_snapshot'").get(nid);
  assert.equal(backups.c, 4, '4 个有正文旧章节（1-3、6）应全部备份');

  // 完成消息断言素材：preserved 计数
  assert.ok(result.preserved_chapters >= 4, '保留章数应 >= 4');

  // 清理
  db.prepare('DELETE FROM chapters WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM chapter_backups WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM characters WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM factions WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM world_settings WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM foreshadowings WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM novels WHERE id = ?').run(nid);
  try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* 清理失败不阻塞 */ }
});
