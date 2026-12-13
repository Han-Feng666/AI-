import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { detectTopicSwitch, detectCurrentBookRefocus, detectWriteIntent } from '../src/writeIntent.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.0（用户实报两个严重问题）：
// ① 聊新书设定（未建书）途中点开某本旧书——前端路由变化让"当前打开的书"变成旧书，
//    "改设定"又触发写意图兜底强逼总管对旧书发起修改 → 会话级话题粘性：
//    topic_mode 记住 switched 状态，翻看书籍不改变话题，兜底在此模式下禁用
// ② 发给总管读的书"转头就忘"——tool 消息不进重放历史，读书内容只活一轮
//    → book_digest 档案消息随历史重放
test('v159: 话题回焦点检测（行为级）', () => {
  assert.equal(detectCurrentBookRefocus('就改当前这本'), true, '就改当前这本');
  assert.equal(detectCurrentBookRefocus('回到当前这本继续'), true, '回到当前这本');
  assert.equal(detectCurrentBookRefocus('继续改这本书'), true, '继续改这本');
  assert.equal(detectCurrentBookRefocus('就是这本，别搞错了'), true, '就是这本');
  // 负面：聊新书/普通翻看不算指认
  assert.equal(detectCurrentBookRefocus('我在想一本新的小说'), false, '新书想法不算指认');
  assert.equal(detectCurrentBookRefocus('把主角改成少年'), false, '普通修改讨论不算指认');
});

test('v159: 会话级话题粘性（switched 状态机）', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/topic_mode/.test(serverSrc('db.js')), 'DB 须有 topic_mode 列迁移');
  assert.ok(routes.includes("db.prepare('UPDATE manager_sessions SET topic_mode = ?"), '消息处理须更新话题状态');
  // 兜底禁用：switched 模式下不得强逼对当前书写
  assert.ok(routes.includes('&& topicMode !== \'switched\''),
    '写意图兜底须在 switched 模式下禁用（防对错书发起修改）');
  // 延续标注：switched 模式下每条消息自带话题锚
  assert.ok(routes.includes('【系统标注：话题延续】'), '须有话题延续标注');
  // 系统提示：翻看书籍不切话题
  assert.ok(routes.includes('作者在软件里翻看/点开某本书只是查看'), '系统提示须声明翻看不切话题');
});

test('v159: 读书档案消息（读书不再转头就忘）', () => {
  const routes = serverSrc('routes.js');
  assert.ok(routes.includes("'book_digest'"), '读书后须落 book_digest 档案消息');
  assert.ok(routes.includes('内容摘录（前 1200 字）'), '档案须含内容摘录');
  assert.ok(/offset=\$\{out\.next_offset\}/.test(routes), '档案须带续读指引（未读完时）');
  // 只对读书类工具落档案，且执行成功才落
  assert.ok(routes.includes("(tc.name === 'read_knowledge_book' || tc.name === 'read_txt_file') && out && !out.error"), '仅读书类工具成功执行才落档案');
  // 档案是 assistant 消息（role='assistant'）——cleanHistory 只滤空 tool_request，档案正常重放
  assert.ok(/'assistant', `\$\{digestHeader\}/.test(routes), '档案须以 assistant 角色落库（进重放历史）');
});

test('v159: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.17', `${p} 版本须为 1.5.0`);
  }
});
