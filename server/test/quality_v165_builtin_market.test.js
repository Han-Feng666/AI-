import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  listSources, aggregatePlugins, installPlugin, uninstallPlugin, refreshIndex,
  normalizeSourceUrl, LOCAL_MARKET_URL, __setPluginFileFetcher
} from '../src/plugin_store.js';
import { db } from '../src/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.2（用户实报"插件市场是空的，什么插件都没有"+"HTTP 400 matched user group
// has no available model instance"）：
// 1. 内置离线市场源——随软件分发 server/market/，不联网开箱即用，升级用户自动补插
// 2. 网关 400 错误翻译成人话（令牌分组无可用渠道 → 指引换模型名/查网关后台）

test('v165: 内置离线市场源存在且开箱即用（不联网）', async () => {
  const sources = listSources();
  const local = sources.find((s) => s.url === LOCAL_MARKET_URL);
  assert.ok(local, '内置市场源须自动存在（老库升级按 URL 判定补插）');
  // 聚合：内置源 8 个插件直接可见，无需联网无需刷新
  const agg = aggregatePlugins('', '');
  const fromLocal = agg.filter((x) => x.source_id === local.id);
  assert.ok(fromLocal.length >= 8, `内置源须展示 8 个插件（实际 ${fromLocal.length}）`);
  // 全部可装（安装走本地文件读取）
  __setPluginFileFetcher(async () => ({ error: '不应走网络下载' }));
  try {
    for (const pid of ['tech-suspense-loop', 'poison-ntr-family', 'knowledge-mountain-sect']) {
      try { uninstallPlugin(pid); } catch { /* 未装 */ }
      const r = await installPlugin(local.id, pid);
      assert.ok(r.ok, `内置源安装「${pid}」须成功：${r.error || ''}`);
    }
    assert.ok(db.prepare('SELECT id FROM skills WHERE name = ?').get('章末悬念钩子'), '技能须落库');
    const rc = db.prepare("SELECT COUNT(*) as c FROM poison_rules WHERE source='plugin' AND plugin_id=?").get('poison-ntr-family').c;
    assert.equal(rc, 3, '毒点规则须落库');
  } finally {
    for (const pid of ['tech-suspense-loop', 'poison-ntr-family', 'knowledge-mountain-sect']) {
      try { uninstallPlugin(pid); } catch { /* 已卸 */ }
    }
    __setPluginFileFetcher(null);
  }
  // 刷新内置源：本地校验成功
  const rf = await refreshIndex(local.id);
  assert.ok(rf.ok && rf.pluginCount >= 8, '内置源刷新须成功');
});

test('v165: 内置源防误用（不可手动添加/安装不走网络）', () => {
  const bad = normalizeSourceUrl('local://builtin');
  assert.ok(bad.error, 'local:// 不允许手动添加为源');
  // 官方 GitHub 源仍保留（发布后即可用），且与内置源并存
  const sources = listSources();
  assert.ok(sources.some((s) => s.url.includes('githubusercontent')), '官方 GitHub 源须保留');
});

test('v165: 网关 400 错误翻译（matched user group）', () => {
  const llm = serverSrc('llm.js');
  assert.ok(llm.includes('no available model instance|user group'), '须检测网关分组错误特征');
  assert.ok(llm.includes('令牌分组'), '错误文案须指出令牌分组问题');
  assert.ok(llm.includes('获取模型列表'), '指引须含获取模型列表');
});

test('v165: 内置市场文件随补丁分发（server/market/）', () => {
  const idxPath = join(__dirname, '..', 'market', 'market.json');
  const idx = JSON.parse(readFileSync(idxPath, 'utf8'));
  assert.equal(idx.plugins.length, 8, '内置市场须 8 个插件');
  for (const p of idx.plugins) {
    const f = join(__dirname, '..', 'market', p.files[0]);
    assert.ok(readFileSync(f, 'utf8').length > 50, `${p.id} 文件须存在且非空`);
  }
});

test('v165: 版本号 bump 到 1.5.2', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.22', `${p} 版本须为 1.5.2`);
  }
});
