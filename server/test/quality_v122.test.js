// v1.4.122 回归测试
// 覆盖：达标提优（质感提升）可读性驱动——可读性"及格但平庸"（6-7 分 pass）的章节
// 之前零提优直接落库，现在把评审短板注入增强清单；产物守卫补强（长度上下限 + 正则 AI 味不反弹）
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v122';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc;
let promptMod;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  promptMod = await import('../src/prompts.js');
});

// ===== 1. rdInfo 提升变量 =====

test('v122: rdInfo 声明于外层作用域并在可读性检测后赋值', () => {
  assert.ok(routesSrc.includes('let rdInfo = null;'), '应在章节生成外层声明 rdInfo');
  const assign = routesSrc.match(/rd = await runReadability\(config, rdText\);\s*\n\s*rdInfo = \{ average: rd\.average, verdict: rd\.verdict, issues: rd\.issues \|\| \[\] \};/);
  assert.ok(assign, 'runReadability 返回后应立即把结果提升到 rdInfo');
});

// ===== 2. 可读性驱动提优 =====

test('v122: elevate 新增可读性驱动路径（及格但平庸 6-7 分）', () => {
  const cond = routesSrc.match(/if \(!elevateIssues\.length && rdInfo && rdInfo\.verdict === 'pass'\s*\n\s*&& rdInfo\.average > 0 && rdInfo\.average <= 7\)/);
  assert.ok(cond, '应在正则扫描零命中时按可读性平庸触发提优');
  assert.ok(routesSrc.includes('let mediocreDriven = false;'), '应有驱动来源标记');
  assert.ok(routesSrc.includes("for (const i of rdInfo.issues.slice(0, 4))"), '应消费可读性评审短板（最多 4 条）');
  assert.ok(routesSrc.includes('i.dimension || \'可读性短板\''), '短板条目应带维度类型');
});

test('v122: 评审短板为空时有整体平庸兜底条目', () => {
  assert.ok(routesSrc.includes("elevateIssues.push({ type: '整体平庸', desc: `可读性评分仅 ${rdInfo.average}/10"), 'rd.issues 全空时应注入整体平庸兜底条目');
});

test('v122: 双状态消息区分驱动来源', () => {
  assert.ok(routesSrc.includes("mediocreDriven\n              ? `章节质检通过但可读性平庸（${rdInfo.average}/10），正在做加法增强…`"), '平庸驱动应有专属状态消息');
  assert.ok(routesSrc.includes('`检测到质感提升空间（${elevateIssues.map((i) => i.type).join(\'、\')}），正在做加法增强…`'), '正则驱动保留原消息');
});

// ===== 3. 产物守卫补强 =====

test('v122: elevate 产物守卫含长度上下限与正则 AI 味不反弹', () => {
  const guard = routesSrc.match(/const lenOk = elevated\.length >= Math\.floor\(full\.length \* 0\.7\)\s*\n\s*&& elevated\.length <= Math\.ceil\(full\.length \* 1\.3\);/);
  assert.ok(guard, '长度守卫应有 0.7 下限与 1.3 上限（防漏改/截断/注水）');
  const regexGuard = routesSrc.match(/const regexOk = lenOk && scanAiPatterns\(elevated\)\.length <= scanAiPatterns\(full\)\.length;/);
  assert.ok(regexGuard, '加法增强不允许正则 AI 味命中变多');
  assert.ok(routesSrc.includes("send({ type: 'status', message: '质感提升产物异常，已保留质检通过版' })"), '守卫失败应回滚并告知');
  // 旧守卫（仅下限）应已被替换
  assert.ok(!/if \(elevated && elevated\.length >= Math\.floor\(full\.length \* 0\.7\)\) \{/.test(routesSrc), '旧的仅下限守卫应移除');
});

// ===== 4. buildElevateSystem 消费格式 =====

test('v122: buildElevateSystem 注入薄弱处清单（编号列表，截 6 条）', () => {
  const sys = promptMod.buildElevateSystem([], '', '', [], {
    elevateIssues: [
      { type: '张力', desc: '中段冲突力度不足' },
      { type: '钩子', desc: '章尾钩子力度弱' }
    ]
  });
  assert.ok(sys.includes('【检测标注的薄弱处（只增强这些，其余逐字保留）】'), '应有薄弱处清单段');
  assert.ok(sys.includes('1. 【张力】中段冲突力度不足'), '条目应编号注入');
  assert.ok(sys.includes('2. 【钩子】章尾钩子力度弱'), '第二条应注入');
  const empty = promptMod.buildElevateSystem([], '', '', [], { elevateIssues: [] });
  assert.ok(empty.includes('通读全章后自行判断1-2处最平面的段落'), '零条目时应有自行判断兜底');
});
