import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { detectTopicSwitch, detectWriteIntent } from '../src/writeIntent.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');

// v1.4.158（用户实报两个问题）：
// ① "和总管聊设定，明确说了是当前这本书，还是出错"——否定式指认（"不是新书，
//    就是当前这本"）会命中切换关键词（"新书"），被误判成话题切换，触发切换
//    干预后总管疏远当前书；
// ② "创作设置页灵感想法框还是第一版设定，后面修改的并没有更新"——总管只有
//    update_outline（改大纲）update_character（改角色），没有写 novels.concept
//    的工具，灵感框自建书后永远不变，作者以为修改没生效
test('v158: 话题切换否定语境豁免（行为级）', () => {
  // 否定式指认当前书：豁免（不得误判切换）
  assert.equal(detectTopicSwitch('不是新书，就是当前这本'), false, '否定式豁免');
  assert.equal(detectTopicSwitch('不是另外一本，就改当前这本'), false, '否定式豁免2');
  assert.equal(detectTopicSwitch('就是当前这本书'), false, '正面指认不切换');
  // 真切换：保持命中
  assert.equal(detectTopicSwitch('我在写一本新的小说'), true, '真切换：新书想法');
  assert.equal(detectTopicSwitch('换个题材聊'), true, '真切换：换题材');
  assert.equal(detectTopicSwitch('我说的不是这本书'), true, '真切换：不是这本');
});

test('v158: 话题切换检测源码有否定豁免逻辑', () => {
  const src = serverSrc('writeIntent.js');
  assert.ok(src.includes('否定语境豁免'), '须有否定语境豁免注释说明');
  assert.ok(src.includes('const before = text.slice(Math.max(0, m.index - 3), m.index);'),
    '匹配前 3 字窗口查否定词');
  assert.ok(src.includes('if (/(不是|并非|没|别|不|非)/.test(before)) return false;'),
    '否定词命中须返回 false');
});

test('v158: 新增 update_concept 工具（灵感想法写入口）', () => {
  const tools = serverSrc('tools.js');
  assert.ok(/update_concept: \{/.test(tools), '须注册 update_concept 工具');
  assert.ok(/UPDATE novels SET concept = \?/.test(tools), 'executor 须写 novels.concept');
  const routes = serverSrc('routes.js');
  assert.ok(/19\. update_concept（写类·需授权）/.test(routes), '总管工具清单须含 update_concept');
  // 写意图检测：更新灵感想法须命中（否则授权条兜底失灵）
  assert.equal(detectWriteIntent('把灵感想法更新成刚才聊的设定'), true, '更新灵感想法须命中写意图');
  assert.equal(detectWriteIntent('更新核心设定'), true, '更新核心设定须命中写意图');
});

test('v158: 前端授权后灵感框刷新接线', () => {
  const store = webSrc('stores/manager.js');
  assert.ok(/meta\?\.name === 'update_concept'/.test(store), 'authorize 须处理 update_concept');
  assert.ok(/update_concept[\s\S]{0,200}outlineUpdated/.test(store), '须发事件触发编辑器/设置页刷新');
  const panel = webSrc('components/ChatPanel.vue');
  assert.ok(/update_concept: `更新/.test(panel), '授权条须有 update_concept 友好描述');
});

test('v158: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.23', `${p} 版本须为 1.5.0`);
  }
});
