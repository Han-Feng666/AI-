import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  parseGitUrl, installFromGit, __setPluginFileFetcher, installPlugin, uninstallPlugin
} from '../src/plugin_store.js';
import { getGlobalSkillIds, setGlobalSkillIds, mergeSkillIds, formatSkillsBlock } from '../src/skill_store.js';
import { toolRegistry } from '../src/tools.js';
import { db, setSetting } from '../src/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const marketDir = join(__dirname, '..', 'market');
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.1 总管 Git 直装 + 全局技能（装完即用免逐书选用）
const idx = JSON.parse(readFileSync(join(marketDir, 'market.json'), 'utf8'));

test('v164: parseGitUrl 双平台解析', () => {
  const gh = parseGitUrl('https://github.com/foo/bar');
  assert.equal(gh.host, 'github');
  assert.equal(gh.owner, 'foo');
  assert.equal(gh.branch, 'main');
  assert.ok(gh.rawBase.endsWith('/foo/bar/main/'));
  assert.ok(gh.treeUrl.includes('api.github.com'));
  // 带 branch + .git 后缀
  const gh2 = parseGitUrl('https://github.com/foo/bar.git/tree/dev');
  assert.equal(gh2.branch, 'dev');
  const ge = parseGitUrl('https://gitee.com/foo/bar');
  assert.equal(ge.host, 'gitee');
  assert.equal(ge.branch, 'master');
  assert.ok(ge.rawBase.includes('/foo/bar/raw/master/'));
  assert.equal(parseGitUrl('https://example.com/x'), null, '非 Git 仓库地址拒绝');
  assert.equal(parseGitUrl('not a url'), null);
});

test('v164: installFromGit 市场仓库形态（加源+装全部）', async () => {
  // 本地 fetcher：market.json 走 market/，树 API 返回空（市场形态不会用到），插件文件走 market/
  __setPluginFileFetcher(async (url) => {
    const u = String(url);
    if (u.endsWith('market.json')) return { text: readFileSync(join(marketDir, 'market.json'), 'utf8') };
    const m = u.match(/main\/(.+)$/);
    try { return { text: readFileSync(join(marketDir, m[1]), 'utf8') }; } catch { return { error: '本地无此文件' }; }
  });
  try {
    // 清理历史残留（本测试自身可能已跑过：源名是 owner/repo）
    db.prepare("DELETE FROM plugin_sources WHERE url LIKE '%v164/market-repo%'").run();
    for (const p of idx.plugins) { try { uninstallPlugin(p.id); } catch { /* 未装 */ } }
    const r = await installFromGit('https://github.com/v164/market-repo');
    assert.equal(r.kind, 'market', '应识别为市场仓库');
    assert.equal(r.source_id > 0, true);
    assert.ok(r.results.filter((x) => x.ok).length >= 8, '至少 8 个插件安装成功');
    // 源已入库
    const src = db.prepare('SELECT * FROM plugin_sources WHERE id = ?').get(r.source_id);
    assert.ok(src, '市场仓库须已加为源');
    // 技能落库
    assert.ok(db.prepare('SELECT id FROM skills WHERE name = ?').get('章末悬念钩子'), '技能须落库');
    // 毒点规则落库
    const rc = db.prepare("SELECT COUNT(*) as c FROM poison_rules WHERE source = 'plugin' AND plugin_id = ?").get('poison-cringe-system').c;
    assert.equal(rc, 3, '尬点包规则须落库');
  } finally {
    db.prepare("DELETE FROM plugin_sources WHERE url LIKE '%v164/market-repo%'").run();
    for (const p of idx.plugins) { try { uninstallPlugin(p.id); } catch { /* 未装 */ } }
    __setPluginFileFetcher(null);
  }
});

test('v164: installFromGit 技能仓库形态（SKILL.md 集合导入）', async () => {
  const repo = { tree: [
    { type: 'blob', path: 'README.md' },
    { type: 'blob', path: 'skills/suspense/SKILL.md' },
    { type: 'blob', path: 'skills/dialogue/SKILL.md' },
    { type: 'blob', path: 'src/main.js' },
  ] };
  __setPluginFileFetcher(async (url) => {
    const u = String(url);
    if (u.includes('git/trees')) return { text: JSON.stringify(repo) };
    if (u.endsWith('market.json')) return { error: 'HTTP 404' };
    if (u.endsWith('skills/suspense/SKILL.md')) {
      return { text: '---\nname: 悬念钩子\n---\n每章结尾留钩子' };
    }
    if (u.endsWith('skills/dialogue/SKILL.md')) {
      return { text: '---\nname: 对话技巧\n---\n对话要有潜台词' };
    }
    return { error: '本地无此文件' };
  });
  try {
    db.prepare('DELETE FROM skills WHERE name IN (?,?)').run('悬念钩子', '对话技巧');
    db.prepare("DELETE FROM plugins WHERE plugin_id LIKE 'git:v164/skill-repo:%'").run();
    const r = await installFromGit('https://github.com/v164/skill-repo');
    assert.equal(r.kind, 'skills', '应识别为技能仓库');
    assert.equal(r.ok_count, 2, '2 个 SKILL.md 导入成功（README 排除）');
    // 技能落库
    assert.ok(db.prepare('SELECT id FROM skills WHERE name = ?').get('悬念钩子'), '技能须落库');
    // 安装登记（供总管卸载）
    const rec = db.prepare('SELECT * FROM plugins WHERE plugin_id LIKE ?').get('git:v164/skill-repo:%');
    assert.ok(rec, 'Git 导入技能须写安装登记');
    assert.equal(rec.type, 'technique');
    // 卸载走 uninstallPlugin
    const u = uninstallPlugin(rec.plugin_id);
    assert.ok(u.ok, '总管卸载 Git 技能须可用');
    assert.ok(!db.prepare('SELECT id FROM skills WHERE name = ?').get('悬念钩子'), '卸载须删技能');
  } finally {
    db.prepare("DELETE FROM plugins WHERE plugin_id LIKE 'git:v164/skill-repo:%'").run();
    db.prepare('DELETE FROM skills WHERE name IN (?,?)').run('悬念钩子', '对话技巧');
    __setPluginFileFetcher(null);
  }
});

test('v164: installFromGit 两种形态都不是时报错明确', async () => {
  __setPluginFileFetcher(async (url) => {
    const u = String(url);
    if (u.includes('git/trees')) return { text: JSON.stringify({ tree: [{ type: 'blob', path: 'README.md' }] }) };
    return { error: 'HTTP 404' };
  });
  try {
    const r = await installFromGit('https://github.com/v164/empty-repo');
    assert.ok(r.error.includes('没有'), '空仓库须报明确错误');
  } finally {
    __setPluginFileFetcher(null);
  }
});

test('v164: 全局技能（装完即用，免逐书选用）', () => {
  // 造技能 + 书
  const info = db.prepare('INSERT INTO skills (name, content, type) VALUES (?,?,?)').run('v164全局测试技', '全局注入测试内容', 'technique');
  const skillId = info.lastInsertRowid;
  const nov = db.prepare('INSERT INTO novels (title, concept) VALUES (?,?)').run('v164全局测试书', '测试');
  const novelId = nov.lastInsertRowid;
  try {
    // 默认：全局列表为空时合并不含该技能
    setGlobalSkillIds([]);
    assert.equal(mergeSkillIds({ skill_ids: '[]' }).includes(skillId), false);
    // 设全局后：书没选用也注入
    setGlobalSkillIds([skillId]);
    assert.deepEqual(getGlobalSkillIds(), [skillId]);
    const merged = mergeSkillIds({ skill_ids: '[]' });
    assert.ok(merged.includes(skillId), '全局技能须进合并列表');
    // 书选用 + 全局去重
    const other = db.prepare('INSERT INTO skills (name, content, type) VALUES (?,?,?)').run('v164另一技', 'x', 'technique').lastInsertRowid;
    const merged2 = mergeSkillIds({ skill_ids: JSON.stringify([other]) });
    assert.equal(merged2.length, 2, '书选 + 全局合并');
    assert.ok(merged2.includes(other) && merged2.includes(skillId));
    // formatSkillsBlock 渲染全局技能
    const block = formatSkillsBlock(merged);
    assert.ok(block.includes('v164全局测试技'), '技能块须含全局技能内容');
    // setGlobalSkillIds 去重
    setGlobalSkillIds([skillId, skillId, 'x', 0]);
    assert.deepEqual(getGlobalSkillIds(), [skillId], '非法/重复 id 须过滤');
  } finally {
    db.prepare('DELETE FROM skills WHERE id IN (?,?)').run(skillId, skillId + 1);
    db.prepare('DELETE FROM novels WHERE id = ?').run(novelId);
    setGlobalSkillIds([]);
  }
});

test('v164: 写作链路三处接全局技能合并', () => {
  const routes = serverSrc('routes.js');
  const merged = (routes.match(/mergeSkillIds\(novel\)/g) || []).length;
  assert.ok(merged >= 3, `三处写作链路（方案/正文/质检）须用 mergeSkillIds（实际 ${merged} 处）`);
  assert.ok(routes.includes("get('/skills/global'"), '须有全局技能查询 API');
  assert.ok(routes.includes("put('/skills/global'"), '须有全局技能设置 API');
});

test('v164: 总管四工具注册与系统提示', () => {
  for (const name of ['install_from_git', 'list_plugins', 'install_plugin', 'uninstall_plugin']) {
    assert.ok(toolRegistry[name], `总管工具 ${name} 须注册`);
    assert.equal(typeof toolRegistry[name].executor, 'function');
  }
  const routes = serverSrc('routes.js');
  assert.ok(routes.includes('20. install_from_git'), '系统提示须含 install_from_git 说明');
  assert.ok(routes.includes('21. list_plugins'), '系统提示须含 list_plugins 说明');
  assert.ok(routes.includes('23. uninstall_plugin'), '系统提示须含 uninstall_plugin 说明');
  // 前端全局开关
  const skillsVue = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'SkillsLibrary.vue'), 'utf8');
  assert.ok(skillsVue.includes('toggleGlobal'), '技能页须有全局开关');
  assert.ok(skillsVue.includes('getGlobalSkills'), '须接全局技能 API');
});

test('v164: 版本号 bump 到 1.5.1', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.27', `${p} 版本须为 1.5.1`);
  }
});
