import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  normalizeSourceUrl, validateMarketIndex, validatePluginContent, isSafeRemoteUrl,
  installPlugin, uninstallPlugin, aggregatePlugins, listSources, __setPluginFileFetcher
} from '../src/plugin_store.js';
import { db, getSetting, setSetting } from '../src/db.js';
import { getEnabledPluginPoisonRules } from '../src/poison_store.js';
import { buildPoisonBanBlock, buildEmotionPoisonBlock, detectConceptViolations } from '../src/prompts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const marketDir = join(__dirname, '..', 'market');
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.0 插件市场：多市场源 / 四类插件安装更新卸载 / 毒点规则数据化 + extraRules 注入

// 官方市场索引直接喂给校验器 + 本地文件模拟下载（零网络，走 __setPluginFileFetcher 注入）
const idx = JSON.parse(readFileSync(join(marketDir, 'market.json'), 'utf8'));

test('v163: 官方市场仓库索引与 8 个插件文件全部合法', () => {
  assert.equal(validateMarketIndex(idx), null, '索引格式须通过校验');
  assert.ok(idx.plugins.length >= 8, '示例插件须至少 8 个');
  for (const p of idx.plugins) {
    const text = readFileSync(join(marketDir, p.files[0]), 'utf8');
    assert.equal(validatePluginContent(p.type, text, p.files[0]), null, `${p.id} 须通过内容校验`);
  }
  // 四类齐备
  const types = new Set(idx.plugins.map((p) => p.type));
  for (const t of ['technique', 'style', 'poison', 'knowledge']) {
    assert.ok(types.has(t), `示例插件须含 ${t} 类型`);
  }
});

test('v163: 源地址归一与 SSRF 防护', () => {
  // GitHub 仓库地址归一为 raw market.json
  assert.equal(
    normalizeSourceUrl('https://github.com/ai-novel-studio/market').url,
    'https://raw.githubusercontent.com/ai-novel-studio/market/main/market.json'
  );
  // 带 branch
  assert.equal(
    normalizeSourceUrl('https://github.com/foo/bar/tree/master').url,
    'https://raw.githubusercontent.com/foo/bar/master/market.json'
  );
  // market.json 直链保留
  assert.equal(
    normalizeSourceUrl('https://example.com/market.json').url,
    'https://example.com/market.json'
  );
  // 非法地址拒绝
  for (const bad of ['http://192.168.1.1/market.json', 'http://10.0.0.5/x.json', 'http://127.0.0.1/market.json', 'ftp://example.com/market.json', 'not a url']) {
    assert.ok(normalizeSourceUrl(bad).error, `须拒绝：${bad}`);
    assert.equal(isSafeRemoteUrl(bad), false);
  }
  // 公网地址放行
  assert.equal(isSafeRemoteUrl('https://example.com/market.json'), true);
});

test('v163: 索引格式校验拦下常见错误', () => {
  assert.ok(validateMarketIndex(null).includes('对象'));
  assert.ok(validateMarketIndex({}).includes('name'));
  assert.ok(validateMarketIndex({ name: 'x', plugins: 'oops' }).includes('plugins'));
  assert.ok(validateMarketIndex({ name: 'x', plugins: [{ id: 'a', type: 'bad', version: '1', name: 'n', files: ['f'] }] }).includes('type'));
  assert.ok(validateMarketIndex({ name: 'x', plugins: [{ id: 'a', type: 'technique', version: '1', name: 'n' }] }).includes('files'));
});

test('v163: 四类插件内容校验器', () => {
  // technique：空内容拒绝
  assert.ok(validatePluginContent('technique', '', 'a.md').includes('为空'));
  // style：缺 analysis 拒绝
  assert.ok(validatePluginContent('style', JSON.stringify({ name: 'x' })).includes('analysis'));
  // poison：正则不可编译拒绝
  const badPoison = JSON.stringify({ name: 'x', rules: [{ pattern: '([unclosed', guidance: 'g' }] });
  assert.ok(validatePluginContent('poison', badPoison).includes('正则无法编译'));
  // poison：缺 rules 拒绝
  assert.ok(validatePluginContent('poison', JSON.stringify({ name: 'x' })).includes('rules'));
  // knowledge：缺 samples 拒绝
  assert.ok(validatePluginContent('knowledge', JSON.stringify({ title: 'x' })).includes('samples'));
  // 非 JSON 拒绝（style/poison/knowledge）
  assert.ok(validatePluginContent('style', 'not json').includes('JSON'));
});

test('v163: 安装/重复拒绝/聚合/卸载全链路（本地 fetcher 零网络）', async () => {
  __setPluginFileFetcher(async (url) => {
    const m = String(url).match(/main\/(.+)$/);
    try { return { text: readFileSync(join(marketDir, m[1]), 'utf8') }; } catch { return { error: '本地无此文件' }; }
  });
  // 测试源：直接写 plugin_sources + 索引缓存（官方源 id=1 也可用，独立插入避免污染官方源状态）
  const testName = 'v163测试源';
  db.prepare('DELETE FROM plugin_sources WHERE name = ?').run(testName);
  const info = db.prepare('INSERT INTO plugin_sources (name, url) VALUES (?,?)')
    .run(testName, 'https://example.com/v163-test-market.json');
  const sid = info.lastInsertRowid;
  setSetting(`plugin_market_index_${sid}`, JSON.stringify(idx));

  try {
    // 清理旧安装
    for (const pid of ['poison-ntr-family', 'tech-suspense-loop', 'knowledge-mountain-sect', 'style-hardboiled-xianxia']) {
      const row = db.prepare('SELECT plugin_id FROM plugins WHERE plugin_id = ?').get(pid);
      if (row) uninstallPlugin(pid);
    }

    // 四类各装一个
    for (const pid of ['tech-suspense-loop', 'style-hardboiled-xianxia', 'poison-ntr-family', 'knowledge-mountain-sect']) {
      const r = await installPlugin(sid, pid);
      assert.ok(r.ok, `${pid} 安装须成功：${r.error || ''}`);
      assert.equal(r.version, '1.0.0');
    }
    // 重复安装拒绝
    const dup = await installPlugin(sid, 'tech-suspense-loop');
    assert.ok(dup.error.includes('已安装'), '重复安装须拒绝并提示');

    // 落库目标验证
    const skill = db.prepare('SELECT * FROM skills WHERE name = ?').get('章末悬念钩子');
    assert.ok(skill, 'technique 须落 skills 表');
    const style = db.prepare('SELECT * FROM styles WHERE name = ?').get('冷硬仙侠文风包');
    assert.ok(style, 'style 须落 styles 表');
    const ruleCount = db.prepare("SELECT COUNT(*) as c FROM poison_rules WHERE source = 'plugin' AND plugin_id = ?").get('poison-ntr-family').c;
    assert.equal(ruleCount, 3, 'poison 须落 3 条规则');
    const corpus = db.prepare('SELECT * FROM knowledge_corpora WHERE title = ?').get('宗门体系常识');
    assert.ok(corpus, 'knowledge 须落语料表');
    const samples = db.prepare('SELECT COUNT(*) as c FROM knowledge_samples WHERE corpus_id = ?').get(corpus.id).c;
    assert.equal(samples, 4, 'knowledge 须落 4 条 samples');

    // 聚合状态：已装的 ntr 须标 installed
    const agg = aggregatePlugins('', 'poison').filter((x) => x.source_id === sid);
    assert.ok(agg.length >= 2, 'poison 类聚合须可见（ntr + cringe）');
    const ntr = agg.find((x) => x.plugin_id === 'poison-ntr-family');
    assert.ok(ntr && ntr.installed, '已装的 ntr 须标 installed');

    // 技能引用清理：造一本书引用后卸载
    const nov = db.prepare('INSERT INTO novels (title, concept, skill_ids) VALUES (?,?,?)')
      .run('v163测试书', '测试', JSON.stringify([skill.id]));
    const u = uninstallPlugin('tech-suspense-loop');
    assert.ok(u.ok, '卸载须成功');
    assert.equal(u.affected_novels, 1, '受影响书数须为 1');
    const after = JSON.parse(db.prepare('SELECT skill_ids FROM novels WHERE id = ?').get(nov.lastInsertRowid).skill_ids || '[]');
    assert.equal(after.length, 0, '书内引用须同步清理');
    assert.ok(!db.prepare('SELECT id FROM skills WHERE name = ?').get('章末悬念钩子'), '卸载须删 skills 行');

    // poison 卸载清规则
    const up = uninstallPlugin('poison-ntr-family');
    assert.ok(up.ok);
    const rc2 = db.prepare("SELECT COUNT(*) as c FROM poison_rules WHERE source = 'plugin' AND plugin_id = ?").get('poison-ntr-family').c;
    assert.equal(rc2, 0, '卸载 poison 须清规则');

    db.prepare('DELETE FROM novels WHERE id = ?').run(nov.lastInsertRowid);
  } finally {
    db.prepare('DELETE FROM plugin_sources WHERE name = ?').run(testName);
    db.prepare('DELETE FROM settings WHERE key = ?').run(`plugin_market_index_${sid}`);
    __setPluginFileFetcher(null);
  }
});

test('v163: 官方源种子与 builtin 毒点规则种子', () => {
  const sources = listSources();
  assert.ok(sources.some((s) => s.name === '官方市场'), '须预置官方源');
  const builtin = db.prepare("SELECT COUNT(*) as c FROM poison_rules WHERE source = 'builtin'").get().c;
  assert.ok(builtin >= 3, '须至少 3 条 builtin 种子规则（重生/绿帽/亲密异性）');
});

test('v163: extraRules 注入三层（安装即生效 + 缺省零差分）', async () => {
  __setPluginFileFetcher(async (url) => {
    const m = String(url).match(/main\/(.+)$/);
    try { return { text: readFileSync(join(marketDir, m[1]), 'utf8') }; } catch { return { error: '本地无此文件' }; }
  });
  const testName = 'v163测试源B';
  db.prepare('DELETE FROM plugin_sources WHERE name = ?').run(testName);
  const info = db.prepare('INSERT INTO plugin_sources (name, url) VALUES (?,?)').run(testName, 'https://example.com/v163-b.json');
  const sid = Number(info.lastInsertRowid);
  setSetting(`plugin_market_index_${sid}`, JSON.stringify(idx));
  try {
    // 清理历史包（避免冒烟/前序测试残留干扰计数）
    for (const pid of ['poison-ntr-family', 'poison-cringe-system']) {
      try { uninstallPlugin(pid); } catch { /* 未装 */ }
    }
    await installPlugin(sid, 'poison-ntr-family');
    const extra = getEnabledPluginPoisonRules();
    assert.equal(extra.length, 3, '插件规则须 3 条（NTR 包）');

    // 骨架检测：命中插件规则（壁咚）
    const issues = detectConceptViolations('普通仙侠文', { chapters: [{ summary: '敌国质子将她抵在墙角，她脸颊绯红' }] }, extra);
    assert.ok(issues.some((i) => i.includes('插件毒点规则')), '骨架检测须命中插件规则');

    // 铁律块注入
    assert.ok(buildEmotionPoisonBlock(extra).includes('插件市场毒点规则包'), '铁律块须含插件规则段');
    assert.ok(buildEmotionPoisonBlock(extra).includes('物理接触暧昧桥段'), '铁律块须含插件规则名');
    const ban = buildPoisonBanBlock('不要有转世重生', extra);
    assert.ok(ban.includes('插件毒点规则'), '毒点禁令块须含插件规则');

    // 缺省零差分：不带 extra 输出与 v1.4.162 相同
    assert.ok(!buildEmotionPoisonBlock().includes('插件市场毒点规则包'), '缺省时不得含插件段');
    assert.ok(!buildPoisonBanBlock('不要有转世重生').includes('插件毒点规则'), '缺省时禁令块零差分');
    assert.equal(detectConceptViolations('普通文', { chapters: [{ summary: '普通内容' }] }).length, 0, '缺省检测零差分');

    uninstallPlugin('poison-ntr-family');
    assert.equal(getEnabledPluginPoisonRules().length, 0, '卸载后插件规则须清零');
  } finally {
    db.prepare('DELETE FROM plugin_sources WHERE name = ?').run(testName);
    db.prepare('DELETE FROM settings WHERE key = ?').run(`plugin_market_index_${sid}`);
    try { uninstallPlugin('poison-ntr-family'); } catch { /* 已卸 */ }
    __setPluginFileFetcher(null);
  }
});

test('v163: 路由与前端接线', () => {
  const routes = serverSrc('routes.js');
  for (const r of ['/plugin-market/sources', '/plugin-market/plugins', '/plugin-market/install', '/plugin-market/update', '/plugin-market/uninstall', '/poison-rules']) {
    assert.ok(routes.includes(`'${r}'`), `路由须含 ${r}`);
  }
  // 调用点全部注入 getEnabledPluginPoisonRules
  const emotionCalls = (routes.match(/buildEmotionPoisonBlock\(getEnabledPluginPoisonRules\(\)\)/g) || []).length;
  assert.ok(emotionCalls >= 5, `铁律块调用点须接插件规则（实际 ${emotionCalls} 处）`);
  const banCalls = (routes.match(/buildPoisonBanBlock\([^)]+getEnabledPluginPoisonRules\(\)\)/g) || []).length;
  assert.ok(banCalls >= 3, `禁令块调用点须接插件规则（实际 ${banCalls} 处）`);
  const detectCalls = (routes.match(/detectConceptViolations\([^)]+getEnabledPluginPoisonRules\(\)\)/g) || []).length;
  assert.ok(detectCalls >= 2, `检测调用点须接插件规则（实际 ${detectCalls} 处）`);

  // 前端页面与入口
  assert.ok(readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'PluginMarket.vue'), 'utf8').includes('插件市场'));
  assert.ok(readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'PoisonRules.vue'), 'utf8').includes('毒点规则'));
  const router = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'router', 'index.js'), 'utf8');
  assert.ok(router.includes("'/market'") && router.includes("'/poison-rules'"), '路由须含两页面');
  const app = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'App.vue'), 'utf8');
  assert.ok(app.includes('插件市场') && app.includes('毒点规则'), '侧边栏须含两入口');
});

test('v163: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.22', `${p} 版本须为 1.5.0`);
  }
});
