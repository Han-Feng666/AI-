import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { detectWriteIntent, detectTopicSwitch } from '../src/writeIntent.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');

// v1.4.151 话题切换敏感（用户实报：正生成 A 书方案时聊 B 新书，总管一直以为在聊 A、
// 以为要修改 A 的创作方案，明说"聊的是另一部"也无效）。
// 根因三处：①currentNovelText 尾行"不要反问是哪本书"把一切话题锚定当前书；
// ②行为准则 3 同样压制；③聊新书想法时"改方案/改设定"命中 detectWriteIntent，
// 兜底 retry 强逼总管对当前书发起修改工具调用。三处全修：
// ①②提示词改话题对象判定（切换敏感+沿用新对象+严禁拉回），③写意图兜底加话题切换放行
test('v151: detectTopicSwitch 话题切换识别', () => {
  // 正例：聊另一部作品/新书想法（含用户实报原话"新的题材类型小说"）
  for (const t of [
    '另外一本小说，我想改成科幻题材的',
    '我在想一部新的修仙小说，主角是个反派',
    '不是这本书，我说的是另外一部作品',
    '换个话题，聊一个新故事',
    '我们来聊聊另一部',
    '新书我想加点设定',
    '说的是另一本书',
    '我要聊的是一个新的题材类型小说',
    '和你说个新的题材类型小说',
    '我想写一部新的题材类型的小说',
  ]) {
    assert.ok(detectTopicSwitch(t), `应识别为话题切换: ${t}`);
  }
  // 反例：确实在聊当前书
  for (const t of [
    '把大纲改成穿越流',
    '修改第3章的打斗',
    '继续写下一章',
    '这本书的主角名字改一下',
  ]) {
    assert.equal(detectTopicSwitch(t), false, `不应误判为话题切换: ${t}`);
  }
});

test('v151: 写意图兜底加话题切换放行', () => {
  assert.ok(/detectWriteIntent\(content\) && !detectTopicSwitch\(content\)/.test(routesSrc),
    '写意图兜底须话题切换时放行（聊另一部作品时不强逼总管对当前书发起修改）');
  assert.ok(routesSrc.includes('detectTopicSwitch'), 'routes.js 须引入 detectTopicSwitch');
  // v1.5.0：import 行新增 detectCurrentBookRefocus（会话话题粘性），包含式匹配
  assert.ok(/import \{ detectWriteIntent, detectTopicSwitch[^}]*\} from '\.\/writeIntent\.js'/.test(routesSrc),
    'writeIntent import 须含 detectTopicSwitch');
  // retry 提示词须警告话题对象（防止 retry 把聊新书的对话逼成对当前书的修改）
  assert.ok(/调用前先确认话题对象/.test(routesSrc), 'retry 提示词须含话题对象确认警告');
});

test('v151: 总管提示词话题对象判定改写', () => {
  // currentNovelText 改写：当前书是背景参考，不是话题默认值
  assert.ok(routesSrc.includes('上面只是作者此刻在软件里打开的书，是背景参考，不是聊天的话题默认值'),
    'currentNovelText 须声明当前书只是背景参考');
  assert.ok(routesSrc.includes('严禁把新话题拉回这本书，更严禁对这本书发起任何修改类工具调用'),
    'currentNovelText 须严禁拉回话题/严禁误发修改');
  assert.ok(routesSrc.includes('话题切换后，后续消息沿用新话题对象'),
    'currentNovelText 须声明话题沿用');
  // 行为准则 3 改写为话题对象判定
  assert.ok(routesSrc.includes('【话题对象判定】'), '行为准则 3 须改为话题对象判定');
  assert.ok(/3\.\s*【话题对象判定】[\s\S]{0,600}严禁把新话题拉回当前打开的书/.test(routesSrc),
    '行为准则 3 须含切换敏感+严禁拉回');
});

test('v152: 话题切换消息级机械干预（用户实报：提示词级修复不够强）', () => {
  // 用户实报：明说"聊新的题材小说"总管仍以为在聊上一部——历史+长期记忆全是上一本书的语境，
  // 系统提示词的切换声明在历史惯性面前太弱。机械方案：检测到话题切换时，
  // 发给 LLM 的最新 user 消息直接加【系统检测：话题切换】强标注（DB 存原文）
  assert.ok(routesSrc.includes('【系统检测：话题切换'), 'user 消息须加话题切换强标注');
  assert.ok(/llmUserContent[\s\S]{0,200}话题已经切换/.test(routesSrc), '标注须声明话题已切换');
  assert.ok(/历史内容只能作背景参考/.test(routesSrc), '标注须声明历史仅背景参考');
  assert.ok(/严禁对之前讨论的那本书发起任何修改类工具调用/.test(routesSrc), '标注须严禁误指向上一本书');
  // 标注只替换发给 LLM 的最新 user 消息（DB 存原文——不污染历史重放）
  assert.ok(/i === cleanHistory\.length - 1 && llmUserContent/.test(routesSrc), '只替换最新一条 user 消息');
  // 版本号 bump 1.4.152（用户强调每轮必须 bump）
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.27', `${p} 版本须为 1.5.0`);
  }
});
