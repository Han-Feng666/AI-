import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');

test('v1.4.144 新增四池：武侠/军事/年代/体育竞技且零烂模板条目', () => {
  const pools = { CONFLICT_WUXIA: 5, CONFLICT_MILITARY: 5, CONFLICT_ERA: 5, CONFLICT_SPORTS: 5 };
  for (const [name, min] of Object.entries(pools)) {
    const m = routesSrc.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
    assert.ok(m, `${name} 池必须存在`);
    const count = (m[1].match(/^\s{4}'/gm) || []).length;
    assert.ok(count >= min, `${name} 至少 ${min} 项，实际 ${count}`);
    assert.ok(!/吞噬|预知未来|憋了|把[^']*年的话|杂役|查案|悬念|看点/.test(m[1]), `${name} 池严禁含已治理烂模板条目`);
    assert.ok(/终局指向/.test(m[1]), `${name} 池条目须是展开句（含终局指向）`);
  }
  for (const kw of ['江湖仇杀复仇线', '战场崛起线', '谍战暗涌线', '重活先机线', '天赋兑现线', '伤病归来线']) {
    assert.ok(routesSrc.includes(kw), `新池须含判例：${kw}`);
  }
});

test('v1.4.144 路由：四个新分支存在且顺序正确', () => {
  const order = [
    ['if (isRomance) return CONFLICT_RELATIONAL', 'return CONFLICT_ERA'],
    ['return CONFLICT_ERA', 'return CONFLICT_HISTORY'],
    ['return CONFLICT_HISTORY', 'return CONFLICT_WUXIA'],
    ['return CONFLICT_WUXIA', 'return CONFLICT_MILITARY'],
    ['return CONFLICT_GAME', 'return CONFLICT_URBAN'],
    ['return CONFLICT_URBAN', 'return CONFLICT_SPORTS'],
  ];
  for (const [a, b] of order) {
    assert.ok(routesSrc.indexOf(a) < routesSrc.indexOf(b), `路由顺序：${a} 须先于 ${b}`);
  }
  // 星战强词特判须先于泛超凡判断（星际争霸不得被截胡进玄幻池）
  assert.ok(routesSrc.indexOf('/星际争霸|太空歌剧/') < routesSrc.indexOf('hasTrueFantasyTag(joined)'), '星战特判须先于泛超凡判断');
});

test('v1.4.144 HISTORY 正则移除争霸词（星际争霸误路由回归防护）', () => {
  const m = routesSrc.match(/if \(\/历史\|架空\|王朝\|官场\|历史穿越\|种田[^/]*\/\.test\(joined\)\) return CONFLICT_HISTORY/);
  assert.ok(m, 'HISTORY 分支存在');
  assert.ok(!m[0].includes('争霸'), 'HISTORY 正则严禁含争霸（星际争霸/玄幻争霸须走各自池）');
  for (const kw of ['权谋', '谋士', '军师', '帝王', '皇后']) {
    assert.ok(m[0].includes(kw), `HISTORY 正则须含历史权谋词：${kw}`);
  }
});

test('v1.4.144 正则补词：GENRES 漏网题材回流对应池', () => {
  const checks = [
    ['法医|社会派|烧脑|高智商|心理战|博弈|密室|神秘|超自然|古墓|考古|寻宝|禁区', 'CONFLICT_MYSTERY'],
    ['副本|地下城|塔防|全服第一|竞技场|排位|团战|迷宫', 'CONFLICT_GAME'],
    ['豪门|办公室|单亲|旅店|明星|偶像|选秀|综艺|主播|短视频|奶爸|萌宝|团宠', 'CONFLICT_URBAN'],
    ['宇宙|舰队|殖民|平行宇宙|机师', 'CONFLICT_SCIFI'],
    ['仙魔|正邪', 'CONFLICT_WUXIA'],
    ['基建', 'CONFLICT_ERA'],
    ['漫威|DC|哈利波特', 'CONFLICT_FANTASY'],
  ];
  for (const [words, pool] of checks) {
    const re = new RegExp(`if \\(/${words}/\\.test\\(joined\\)\\) return ${pool}`);
    if (re.test(routesSrc)) continue;
    // 词在长正则中间/末尾的形态（如 ERA 正则末尾的"基建"）
    assert.ok(new RegExp(`${words}/\\.test\\(joined\\)\\) return ${pool}`).test(routesSrc), `补词须回流：${words} → ${pool}`);
  }
});
