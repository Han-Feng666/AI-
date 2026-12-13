import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath as furl } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');

// v1.5.4（用户实报两问题）：
// 1. "查看前几轮思考过程，结果还是显示思考中"——think_start/snapshot 无条件把
//    activeId 拉回最新轮：生成流程的质检/续写循环连续开新思考会话，用户切到
//    历史轮查看时每次都被拉回正在思考的新轮
// 2. "继续优化正文真人感"——句式/节奏/明喻类检测命中从不进重写清单（只有形容词
//    与逻辑类有白名单），模型重写时不知道具体问题在哪；生成端缺段落配方与
//    非视觉感官指令

test('v167: 思考面板——用户切历史轮后不被新会话/重连快照抢占', () => {
  const store = webSrc('stores/thinking.js');
  assert.ok(/followLatest: true/.test(store), 'store 须有跟随最新标志');
  assert.ok(/if \(this\.followLatest\) this\.activeId = msg\.id;/.test(store), 'think_start 仅在跟随模式下切视图');
  assert.ok(/const keep = !prevFollow && prevActiveId && this\.sessions\.some/.test(store), '重连 snapshot 保持用户已选历史轮');
  assert.ok(/this\.followLatest = !id \|\| id === \(this\.sessions\[0\]\?\.id \?\? null\)/.test(store), '选回最新轮恢复跟随，选历史轮停止');
  assert.ok(/this\.followLatest = true;/.test(store), '清空恢复跟随');
});

test('v167: 思考面板——服务端僵尸会话超时收尾兜底', async () => {
  const busSrc = serverSrc('thinkingBus.js');
  assert.ok(/STALE_SESSION_MS = 10 \* 60 \* 1000/.test(busSrc), '须有 10 分钟超时常量');
  assert.ok(/function reapStaleSessions\(\)/.test(busSrc), '须有惰性清理函数');
  assert.ok(/reapStaleSessions\(\);\s*\n\s*sessionCounter \+= 1;/.test(busSrc), 'beginSession 时清扫');
  assert.ok(/reapStaleSessions\(\);\s*\n\s*const acts =/.test(busSrc), 'getSnapshot 时清扫');
});

test('v167: 润色循环——句式/节奏/明喻类命中进入下一轮逐条重写清单', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/const styleIssues = hitsAfter/.test(routes), '须新增句式与节奏类 issue 提取');
  assert.ok(/carryIssues = \[\.\.\.adjIssues, \.\.\.logicIssues, \.\.\.styleIssues\];/.test(routes), '三类 issue 合入传递清单');
  assert.ok(/\[\.\.\.carryIssues, \.\.\.\(lastDetect\.issues \|\| \[\]\)\]/.test(routes), '机械命中排在 AI 判分前面（不被 slice(0,8) 截掉）');
});

test('v167: 正文真人感——段落配方与感官指令、节奏对照示范', () => {
  const prompts = serverSrc('prompts.js');
  assert.ok(/段落配方必须打散/.test(prompts), '须有段落配方打散指令');
  assert.ok(/全章至少一处非视觉感官/.test(prompts), '须有非视觉感官指令');
  assert.ok(/例四（段落节奏）/.test(prompts), '须有段落节奏对照示范');
  assert.ok(/每段都"齐全"就是机器拼装/.test(prompts), '示范须点明配方机械感成因');
});
