// v1.5.18（用户二次实报，明确"之前已经说过"）：AI 小说工坊灵感生成三条质量红线
// 固化——
// ①主角身份禁小商贩（药贩/货郎/行脚商贩/挑夫/摊主/小贩）、禁商铺打工（伙计/跑堂/
//   店小二/药童）、禁下人/奴隶/奴仆（杂役/婢女/丫鬟/小厮/家丁/下人/仆役/苦力/长工/
//   佃户）——实锤样例主角是"行脚药贩"；
// ②金手指禁"炼化/吞噬废料升级"这类收破烂式设定（炼化残灵/废矿/枯药/废料/垃圾/破烂/
//   古封印，或以己身为炉炼枯血为薪）——实锤样例金手指就是这一挂；
// ③玄幻序列身份池移除低微槽位（杂役/药童/农户/学徒/伙计/守夜）换成有名有姓的位置。
// 三重防线：身份池清洗（源头）+ prompt 红线（管方向）+ 生成后确定性门禁（兜底）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

// 三处 package.json 版本必须齐平 1.5.18（v1.5.17 漏 desktop 的教训）
const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.18', `${p} 版本须为 1.5.18`);
}

// 从源码里抽出实际生效的两个门禁正则（测真身，不测副本）
function extractRegex(name) {
  const m = routesSrc.match(new RegExp(`const ${name} = /(.+?)/;`));
  assert.ok(m, `源码须定义 ${name}`);
  return new RegExp(m[1]);
}

test('v182-1 主角低微身份门禁正则：小商贩/下人/奴隶/商铺打工全拦', () => {
  const re = extractRegex('LOWLY_ID_RE');
  // 用户实锤样例：行脚药贩
  for (const s of ['被判为凡血无品的行脚药贩', '坊市小贩', '卖草药的货郎', '挑夫出身', '集市摊主', '外门杂役', '大户人家的婢女', '跑堂伙计', '药铺药童', '佃户之子']) {
    assert.ok(re.test(s), `应拦截低微身份：${s}`);
  }
  // 合法高身份/独立手艺不得误伤
  for (const s of ['名门真传弟子', '丹道世家子弟', '剑冢守剑人', '巡天剑修', '边荒游侠修士', '散修盟客卿', '军旅斥候', '工造锻造师']) {
    assert.ok(!re.test(s), `不得误伤合法身份：${s}`);
  }
});

test('v182-2 金手指收破烂门禁正则：炼化废料/以身为炉全拦', () => {
  const re = extractRegex('WASTE_GF_RE');
  for (const s of [
    '炼化一切无主残灵、废矿、枯药与古封印',
    '以己身为炉，炼枯血为薪',
    '吞噬残魂与废料升级',
    '收集垃圾破烂炼成实力',
    '人形炉鼎炼化万物',
    '回收枯骨残渣'
  ]) {
    assert.ok(re.test(s), `应拦截收破烂金手指：${s}`);
  }
  // 正经修炼金手指不得误伤
  for (const s of ['剑意顿悟', '残缺功法补全', '本命法宝宝物', '丹道天赋', '灵兽契约', '炼器改良', '血脉神通觉醒', '灵根异变/双灵根']) {
    assert.ok(!re.test(s), `不得误伤正经金手指：${s}`);
  }
});

test('v182-3 玄幻身份池清洗：低微槽位移除、高质量槽位注入', () => {
  // 旧的低微槽位不得再出现在 ID_POOL
  for (const bad of ['外门杂役弟子', '丹房药童', '灵田农户', '坊市学徒', '钟楼守夜弟子', '坊市鉴宝伙计']) {
    assert.ok(!routesSrc.includes(`'${bad}'`), `低微身份槽位应已移除：${bad}`);
  }
  // 新池须含高身份/独立手艺位置
  for (const good of ['名门真传弟子', '丹道世家子弟', '剑冢守剑人', '巡天剑修', '炼器世家传人']) {
    assert.ok(routesSrc.includes(`'${good}'`), `身份池须含：${good}`);
  }
});

test('v182-4 prompt 层双重红线已注入 axisBlock', () => {
  assert.ok(routesSrc.includes('身份低微红线'), '须有主角身份低微红线 prompt 段');
  assert.ok(routesSrc.includes('金手指收破烂红线'), '须有金手指收破烂红线 prompt 段');
  // 红线里要点名的对象与用户样例对齐
  assert.ok(/行脚商贩|药贩/.test(routesSrc), 'prompt 须点名药贩/行脚商贩');
  assert.ok(/炼枯血|残灵|废矿/.test(routesSrc), 'prompt 须点名残灵/废矿/枯血');
});

test('v182-5 门禁已接入 gateIdeas（生成后兜底剔除 + 补齐提示）', () => {
  assert.ok(routesSrc.includes('已剔除主角身份低微的创意'), 'gate 须剔除低微身份并提示');
  assert.ok(routesSrc.includes('已剔除金手指收破烂的创意'), 'gate 须剔除收破烂金手指并提示');
  // 锁定维度豁免：尊重用户显式输入
  assert.ok(routesSrc.includes("hasLockId") && routesSrc.includes("hasLockGf"), '锁定身份/金手指时门禁应豁免');
});
