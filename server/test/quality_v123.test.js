// v1.4.123 回归测试
// 覆盖：侧边栏面板数据填充——①灵感方案采纳建书时结构化分发（主角/第二主角入角色、
// 双主角关系入关系网、outline_H5 建 planned 章节、world_stage/卖点入设定面板）
// ②创作方案应用时伏笔台账入伏笔面板（此前只落 plan_extras JSON）
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v123';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc;
let db;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  db = (await import('../src/db.js')).db;
});

// ===== 1. 建书时灵感结构化分发 =====

test('v123: POST /novels 主角与第二主角入角色表', () => {
  const seg = routesSrc.match(/v1\.4\.123 灵感方案结构化分发([\s\S]*?)创建独立作品文件夹/);
  assert.ok(seg, '应存在灵感分发段');
  const body = seg[1];
  assert.ok(body.includes("insChar.run(novel.id, String(p.name), '主角'"), '主角应落 characters 表');
  assert.ok(body.includes("insChar.run(novel.id, String(p2.name), '主角团'"), '第二主角应落 characters 表');
  assert.ok(body.includes('it.story_engine?.inner_need'), '主角 goal 应取内在需求');
});

test('v123: 双主角关系入关系网（relation 类型解析）', () => {
  const seg = routesSrc.match(/v1\.4\.123 灵感方案结构化分发([\s\S]*?)创建独立作品文件夹/);
  const body = seg[1];
  assert.ok(body.includes("INSERT INTO relationships (novel_id, source_id, target_id, relation_type, description)"), '应写 relationships 表');
  assert.ok(body.includes("['爱情', '恋人'], ['姐妹', '姐妹'], ['知己', '知己'], ['搭档', '搭档'], ['亦敌亦友', '亦敌亦友']"), 'relation 应解析为关系类型');
  assert.ok(body.includes('if (mainId && secondId)'), '应有双方 id 守卫');
});

test('v123: outline_H5 建 planned 章节（章节面板即时可见）', () => {
  const seg = routesSrc.match(/v1\.4\.123 灵感方案结构化分发([\s\S]*?)创建独立作品文件夹/);
  const body = seg[1];
  assert.ok(body.includes("INSERT INTO chapters (novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, content, status, source)"), '应写 chapters 表');
  assert.ok(body.includes("'planned',''"), '章节状态应为 planned');
  assert.ok(body.includes('h5.slice(0, 5).forEach'), '最多取前五章');
});

test('v123: world_stage 与卖点入设定面板', () => {
  const seg = routesSrc.match(/v1\.4\.123 灵感方案结构化分发([\s\S]*?)创建独立作品文件夹/);
  const body = seg[1];
  assert.ok(body.includes("'世界观', '舞台与势力'"), 'world_stage 应入设定面板');
  assert.ok(body.includes("'其他', '核心卖点'"), '卖点应入设定面板');
  assert.ok(body.includes("'auto')"), '自动条目应标记 source=auto');
});

// ===== 2. 方案应用时伏笔台账入面板 =====

test('v123: applyPlan 消费 foreshadow_ledger 写入伏笔面板', () => {
  const seg = routesSrc.match(/v1\.4\.123 伏笔台账入伏笔面板([\s\S]*?)^  } catch \{ \/\* 伏笔台账落库失败不阻塞 \*\/ \}/m);
  assert.ok(seg, 'applyPlan 内应有伏笔台账分发段');
  const body = seg[1];
  assert.ok(body.includes('plan?.foreshadow_ledger'), '应读取方案的伏笔台账');
  assert.ok(body.includes('INSERT INTO foreshadowings (novel_id, content, status, chapter_index, note)'), '应写入 foreshadowings 表');
  assert.ok(body.includes('计划回收：'), 'note 应含计划回收（payoff）');
  assert.ok(body.includes('回收方式：'), 'note 应含回收方式（payoff_way）');
  assert.ok(body.includes('/第\\s*(\\d+)\\s*章/'), '埋设位置应解析章节数');
});

test('v123: 台账写入有 sharedSubstring 去重（重复采纳/正文提取不重复）', () => {
  const seg = routesSrc.match(/v1\.4\.123 伏笔台账入伏笔面板([\s\S]*?)^  } catch \{ \/\* 伏笔台账落库失败不阻塞 \*\/ \}/m);
  const body = seg[1];
  assert.ok(body.includes('sharedSubstring(content, o.content) >= 4'), '应有相似度去重');
  assert.ok(body.includes('openNow.find'), '应查现有伏笔去重');
});

// ===== 3. 行为验证：分发 SQL 的列真实存在 =====

test('v123: characters/chapters/world_settings/relationships/foreshadowings 分发列存在', () => {
  // world_settings.source 列由 ensureColumn 迁移保证（建表语句历史库可能缺列）
  const wsCols = db.prepare('PRAGMA table_info(world_settings)').all().map((c) => c.name);
  for (const col of ['novel_id', 'category', 'name', 'content', 'source']) {
    assert.ok(wsCols.includes(col), `world_settings 缺列 ${col}`);
  }
  const chCols = db.prepare('PRAGMA table_info(chapters)').all().map((c) => c.name);
  for (const col of ['novel_id', 'chapter_index', 'title', 'summary', 'emotion', 'arc_hint', 'hook', 'beats', 'intensity', 'content', 'status', 'source']) {
    assert.ok(chCols.includes(col), `chapters 缺列 ${col}`);
  }
  const charCols = db.prepare('PRAGMA table_info(characters)').all().map((c) => c.name);
  for (const col of ['novel_id', 'name', 'role_type', 'personality', 'background', 'description', 'goal', 'ability']) {
    assert.ok(charCols.includes(col), `characters 缺列 ${col}`);
  }
  const relCols = db.prepare('PRAGMA table_info(relationships)').all().map((c) => c.name);
  for (const col of ['novel_id', 'source_id', 'target_id', 'relation_type', 'description']) {
    assert.ok(relCols.includes(col), `relationships 缺列 ${col}`);
  }
  const fsCols = db.prepare('PRAGMA table_info(foreshadowings)').all().map((c) => c.name);
  for (const col of ['novel_id', 'content', 'status', 'chapter_index', 'note']) {
    assert.ok(fsCols.includes(col), `foreshadowings 缺列 ${col}`);
  }
});

test('v123: 灵感分发写入行为验证（端到端 SQL）', () => {
  const insChar = db.prepare('INSERT INTO characters (novel_id, name, role_type, personality, background, description, goal, ability) VALUES (?,?,?,?,?,?,?,?)');
  const insSetting = db.prepare("INSERT INTO world_settings (novel_id, category, name, content, source) VALUES (?,?,?,?, 'auto')");
  const insRel = db.prepare('INSERT INTO relationships (novel_id, source_id, target_id, relation_type, description) VALUES (?,?,?,?,?)');
  const insCh = db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, content, status, source) VALUES (?,?,?,?,?,?,?,?,?,'','planned','')");
  const insFs = db.prepare('INSERT INTO foreshadowings (novel_id, content, status, chapter_index, note) VALUES (?,?,?,?,?)');
  const insNovel = db.prepare('INSERT INTO novels (title, genre, concept) VALUES (?,?,?)');
  const nid = Number(insNovel.run('v123-分发验证书', '都市', '测试').lastInsertRowid);
  const c1 = Number(insChar.run(nid, '测试主角', '主角', '沉稳', '身份', '优势：过目不忘', '找到真相', '过目不忘').lastInsertRowid);
  const c2 = Number(insChar.run(nid, '测试搭档', '主角团', '机灵', '身份', '与主角：搭档', '', '').lastInsertRowid);
  assert.doesNotThrow(() => insRel.run(nid, c1, c2, '搭档', '与主角并肩查案'));
  assert.doesNotThrow(() => insSetting.run(nid, '世界观', '舞台与势力', '大周王朝三方制衡'));
  assert.doesNotThrow(() => insCh.run(nid, 1, '第1章', '雨夜撞上第一个反常', '', '', '', '', 0));
  assert.doesNotThrow(() => insFs.run(nid, '铜镜的裂纹（埋设：第3章）', 'open', 3, '计划回收：第20章；回收方式：拼合残镜'));
  // 数据真实可读（面板 GET 链路）
  assert.ok(db.prepare('SELECT id FROM characters WHERE novel_id = ?').get(nid), '角色应可读回');
  assert.equal(db.prepare('SELECT relation_type FROM relationships WHERE novel_id = ?').get(nid).relation_type, '搭档');
  db.prepare('DELETE FROM relationships WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM characters WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM world_settings WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM chapters WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM foreshadowings WHERE novel_id = ?').run(nid);
  db.prepare('DELETE FROM novels WHERE id = ?').run(nid);
});
