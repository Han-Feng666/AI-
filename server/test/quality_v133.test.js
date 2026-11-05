import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v133';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, longestCommonSubstring;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  // 源码提取 LCS 函数（模块级未导出，eval 提取验证行为——项目正则提取同模式）
  const fnSrc = routesSrc.match(/function longestCommonSubstring[\s\S]*?\n}/)[0];
  longestCommonSubstring = eval('(' + fnSrc + ')');
});

// ===== 1. 章法原句搬用检测（v1.4.132 章法通道的照抄兜底） =====

test('v133: 成章校验链含章法原句搬用检测', () => {
  const seg = routesSrc.match(/v1\.4\.133 章法原句搬用检测[\s\S]{0,2000}?craftLifted\.length >= 3\) break;/);
  assert.ok(seg, '应存在章法搬用检测段');
  assert.ok(seg[0].includes('longestCommonSubstring(line, full)'), '应用 LCS 比对章法行与成章正文');
  assert.ok(seg[0].includes('seg.length >= 12'), '重合门槛应为 12 字连续（v128 换皮查重同标定）');
  assert.ok(routesSrc.includes('照抄参考作品章法原句'), '拒绝原因应含"照抄/参考作品"（regen 降级正则双命中）');
  assert.ok(routesSrc.includes('严禁原样搬入本书'), '应给出"保留手法改编要素"的修复指引（v134 口径校准后）');
});

test('v133: 搬用命中应跳过 LLM 深度检测（章节已注定重生成）', () => {
  const seg = routesSrc.match(/const skipDeepDetect =[\s\S]{0,300}?\|\| \(adjHits\.length >= 2 && problems\.length === 0\);/);
  assert.ok(seg, '应存在 skipDeepDetect');
  assert.ok(seg[0].includes('craftLifted.length > 0'), '章法搬用命中应加入跳过条件');
});

test('v133: 检测仅覆盖章法块不覆盖 few-shot 范文切片', () => {
  const seg = routesSrc.match(/v1\.4\.133 章法原句搬用检测[\s\S]{0,900}?章法块是"描述\+原句引用"结构/);
  assert.ok(seg, '应注释范围边界：范文切片是文风模仿通道，LCS 门槛会误伤');
  assert.ok(routesSrc.includes('if (chapterCraftBlock && problems.length === 0)'), '检测应只查 chapterCraftBlock');
});

// ===== 2. 行为校准：命中搬用 / 不误伤原创 =====

test('v133: LCS 校准——真搬用命中，学手法换词表达不误伤', () => {
  const craftLine = '◆ 《测》第1段：过渡：场景切换用时间跳跃+物件呼应，引用"茶凉了。他站到天亮，檐角的雨停了。"｜伏笔：埋设断剑';
  // 真搬用：正文整句搬了章法块里的原句引用
  const lifted = longestCommonSubstring(craftLine, '他推开柴门。茶凉了。他站到天亮，檐角的雨停了。远处传来第二声鸡鸣。');
  assert.ok(lifted.length >= 12, `整句搬用应命中（实际 ${lifted.length} 字：${lifted}）`);
  // 学手法：同场景同结构（时间跳跃+物件呼应），全部换成原创词句
  const safe = longestCommonSubstring(craftLine, '他推开柴门，茶早凉透了。站到天光放亮，屋檐不再滴水，远处鸡叫第二遍。');
  assert.ok(safe.length < 12, `原创近似表达不应误伤（实际 ${safe.length} 字：${safe}）`);
  // 短句零散重合（"场景""伏笔"类标签词）不构成连续 12 字
  const tags = longestCommonSubstring(craftLine, '这一场戏的场景切换很自然，伏笔也埋得巧妙，节奏张弛有度，过渡手法值得学习。');
  assert.ok(tags.length < 12, `方法论描述与正文闲聊式提及不应误伤（实际 ${tags.length} 字）`);
});
