import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');

test('v1.4.143 全题材骨架池：六池存在且零烂模板条目', () => {
  const pools = { CONFLICT_URBAN: 8, CONFLICT_HISTORY: 6, CONFLICT_SCIFI: 6, CONFLICT_MYSTERY: 5, CONFLICT_GAME: 4, CONFLICT_ANCIENT_ROMANCE: 5 };
  for (const [name, min] of Object.entries(pools)) {
    const m = routesSrc.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
    assert.ok(m, `${name} 池必须存在`);
    const count = (m[1].match(/^\s{4}'/gm) || []).length;
    assert.ok(count >= min, `${name} 至少 ${min} 项，实际 ${count}`);
    assert.ok(!/吞噬|预知未来|憋了|把[^']*年的话|杂役|查案/.test(m[1]), `${name} 池严禁含已治理烂模板条目`);
    assert.ok(!/悬念|看点|看点十足/.test(m[1]), `${name} 池条目须是骨架句而非评价词`);
  }
});

test('v1.4.143 骨架池路由：pickSpinePool 覆盖全部大类', () => {
  assert.ok(routesSrc.includes('const pickSpinePool = (genres)'), '路由函数必须存在');
  assert.ok(routesSrc.match(/const conflictPool = pickSpinePool\(genreList\);/), 'conflictPool 必须走路由');
  // 顺序敏感断言（先后次序即优先级）
  const order = routesSrc.indexOf('hasTrueFantasyTag(joined)') < routesSrc.indexOf('isYouth) return CONFLICT_YOUTH');
  assert.ok(order, '玄幻池须先于青春池');
  assert.ok(routesSrc.indexOf('/宫廷|宅斗|侯府|王妃|古言|闺阁|妃嫔|古代言情/') < routesSrc.indexOf('if (isRomance) return CONFLICT_RELATIONAL'), '古言池须先于言情池');
  assert.ok(routesSrc.indexOf('if (isRomance) return CONFLICT_RELATIONAL') < routesSrc.indexOf('/历史|架空|王朝|官场|历史穿越|种田|权谋|谋士|军师|帝王|皇后/'), '言情池须先于历史池');
});

test('v1.4.143 路由关键词覆盖主流题材清单', () => {
  const routeBlock = routesSrc.match(/const pickSpinePool = \(genres\) => \{([\s\S]*?)\n  \};/);
  assert.ok(routeBlock, '路由函数体存在');
  const src = routeBlock[1];
  for (const kw of ['宫廷', '宅斗', '种田', '历史', '架空', '王朝', '科幻', '星际', '机甲', '末世', '废土', '无限流', '悬疑', '推理', '刑侦', '灵异', '怪谈', '盗墓', '探险', '游戏', '电竞', '网游', '都市', '职场', '商战', '豪门', '娱乐圈', '直播']) {
    assert.ok(src.includes(kw), `路由须覆盖题材关键词：${kw}`);
  }
  assert.ok(src.includes('hasTrueFantasyTag(joined)'), '玄幻/仙侠/西幻类须走 hasTrueFantasyTag 判断');
  assert.ok(src.includes('if (isYouth) return CONFLICT_YOUTH'), '校园/青春/甜宠类须走 isYouth 判断');
  assert.ok(src.includes('if (isRomance) return CONFLICT_RELATIONAL'), '言情/恋爱类须走 isRomance 判断');
});

test('v1.4.143 axisBlock：池子来源说明与展开句要求', () => {
  assert.ok(routesSrc.includes('候选机制参考主流平台番茄/七猫/起点真实在售题材的主线结构'), 'axisBlock 须声明平台参照');
  assert.ok(routesSrc.includes('严禁只复述骨架词'), '须要求展开句落地');
});
