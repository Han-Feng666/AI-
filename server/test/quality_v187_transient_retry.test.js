// v1.5.27（用户实报"云端模型显示格式返回错误或者是其它的，就自动停止了"）：
// streamJsonWithRetry（小说改编/歌词改编/灵感修复共用的 JSON 流式生成入口）此前
// 只重试「JSON 解析失败」，传输类异常（网关超时/过载/网络瞬断/429）直接上抛终止
// 整条生成链——用户在网关侧看到对话"停止"、上下文只消耗 2%。本轮对齐正文/方案
// 生成路径的容错策略，锁死以下行为：
// ①传输类异常必须计入重试（不得直接终止）；
// ②4xx 确定性错误（认证/参数/模型不存在，429 限流除外）快速失败，不浪费重试；
// ③断流残卷先尝试 extractJson 救回（尾部断流时 JSON 往往已完整）；
// ④全部尝试耗尽且从未收到正文时抛真实传输原因（而非误导性的"无法解析"）；
// ⑤坏输出样本日志带 err= 字段，区分传输失败与格式失败。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const { createRequire } = await import('node:module');
const require2 = createRequire(import.meta.url);
for (const p of ['package.json', '../web/package.json', '../desktop/package.json']) {
  const pkg = require2(path.join(ROOT, p));
  assert.equal(pkg.version, '1.5.27', `${p} 版本须为 1.5.27`);
}

function fnBody(name) {
  const start = routesSrc.indexOf(`async function ${name}`);
  assert.ok(start >= 0, `须存在函数 ${name}`);
  // 函数体到下一个顶层 async function 或 export 声明为止
  const next = routesSrc.indexOf('\nasync function ', start + 10);
  const next2 = routesSrc.indexOf('\nfunction ', start + 10);
  const end = Math.min(next > 0 ? next : routesSrc.length, next2 > 0 ? next2 : routesSrc.length);
  return routesSrc.slice(start, end);
}

test('v187-1 streamJsonWithRetry 捕获传输异常并计入重试（不再直接终止生成链）', () => {
  const body = fnBody('streamJsonWithRetry');
  const tryIdx = body.indexOf('try {');
  const runIdx = body.indexOf('await runLLMStream(');
  const catchIdx = body.indexOf('} catch (e) {');
  assert.ok(tryIdx >= 0 && runIdx > tryIdx, 'runLLMStream 须在 try 块内');
  assert.ok(catchIdx > runIdx, '须有 catch 捕获传输异常');
  // 瞬时错误继续重试：catch 分支里有 continue（计入下一轮 attempt）
  assert.ok(/continue;\s*\/\/ 瞬时错误计入重试/.test(body) || /\/\/ 瞬时错误计入重试（下一轮自带退避）\s*\n\s*continue;/.test(body),
    'catch 分支须以 continue 计入重试');
});

test('v187-2 4xx 确定性错误快速失败（429 限流除外仍走重试）', () => {
  const body = fnBody('streamJsonWithRetry');
  // 与 jsonFrom 的既有约定一致：4xx 确定性错误（认证/参数/模型不存在）重试不会成功
  assert.ok(body.includes('if (/HTTP\\s+4\\d\\d/.test(msg) && !/429/.test(msg)) throw e;'),
    '4xx（429 除外）须直接 throw（快速失败）');
});

test('v187-3 断流残卷先尝试解析救回（免整单重发）', () => {
  const body = fnBody('streamJsonWithRetry');
  const catchIdx = body.indexOf('} catch (e) {');
  const afterCatch = body.slice(catchIdx);
  const salvageIdx = afterCatch.indexOf('const salvaged = extractJson(full)');
  assert.ok(salvageIdx >= 0, 'catch 内须对残卷做 extractJson 救回');
  assert.ok(/if \(salvaged\) return salvaged;/.test(afterCatch.slice(salvageIdx)), '救回成功须直接返回');
});

test('v187-4 传输全断时抛真实原因（不再显示误导性的"无法解析"）', () => {
  const body = fnBody('streamJsonWithRetry');
  assert.ok(/if \(lastErr && !gotAnyText\) throw lastErr;/.test(body),
    '从未收到正文时须抛 lastErr 真实原因');
  // 用户主动中止仍走 null 约定
  assert.ok(/AbortError[\s\S]{0,80}ctrl\?\.signal\?\.aborted[\s\S]{0,80}return null;/.test(body),
    '用户中止须保持 return null 约定');
});

test('v187-5 坏输出样本日志带 err= 字段（区分传输失败与格式失败）', () => {
  const body = fnBody('streamJsonWithRetry');
  const logIdx = body.indexOf('bad_json_samples.log');
  assert.ok(logIdx >= 0, '须保留坏样本日志');
  const entryPart = body.slice(logIdx, logIdx + 1200);
  assert.ok(/err=/.test(entryPart), '日志条目须带 err= 字段');
});

test('v187-6 状态提示区分连接异常与格式异常（用户可分辨失败原因）', () => {
  const body = fnBody('streamJsonWithRetry');
  assert.ok(/模型连接异常/.test(body), '传输失败须提示"模型连接异常"');
  assert.ok(/AI 返回格式异常/.test(body), '格式失败保持"AI 返回格式异常"提示');
});

test('v187-7 正文章节生成的瞬时重试未回退（netTry + 过载/超时判定仍在）', () => {
  // 正文生成在路由处理器内（非具名函数），从 netTry 循环标记处切片断言
  const marker = 'for (let netTry = 0; netTry < 3; netTry++)';
  const idx = routesSrc.indexOf(marker);
  assert.ok(idx >= 0, '正文生成须保留 netTry 瞬时重试循环');
  const region = routesSrc.slice(idx, idx + 3500);
  assert.ok(/netTry >= 2/.test(region), '瞬时错误须有 netTry>=2 的重试上限');
  assert.ok(/overloaded|overload/.test(region), '过载判定仍在');
  const draftIdx = routesSrc.indexOf('savePartialDraftOnFailure(novel, idx, full, mode, title)');
  assert.ok(draftIdx > 0, '断流草稿保留机制仍在');
});
