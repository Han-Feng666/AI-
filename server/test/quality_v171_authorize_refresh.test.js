import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v1.5.8（用户实报"授权了但设定方案没改"）：v1.5.3 在 _authorize 加 r.reply
// 展示时误把 return r; 插到 workspaceEventBus 事件链之前，9 个 emit 全成
// 死代码——update_concept/update_outline 执行已落库，但界面永不刷新，用户
// 看到的就是"授权了没修改"。修复：return 移回事件链之后。

const managerSrc = readFileSync(new URL('../../web/src/stores/manager.js', import.meta.url), 'utf8');

test('v171: _authorize 中 return r 位于全部 workspaceEventBus emit 之后（事件链可达）', () => {
  const authIdx = managerSrc.indexOf('async _authorize');
  assert.ok(authIdx > 0, '_authorize 函数存在');
  const seg = managerSrc.slice(authIdx, managerSrc.indexOf('async ', authIdx + 10));
  // 过滤注释行里的假 return（v1.5.8 注释提到 "return r;"）
  const codeLines = seg.split('\n').filter((l) => !/^\s*\/\//.test(l));
  const code = codeLines.join('\n');
  const rets = [...code.matchAll(/return r;/g)].map((m) => m.index);
  const emits = [...code.matchAll(/workspaceEventBus\.emit/g)].map((m) => m.index);
  assert.ok(emits.length >= 8, `授权后应触发多条刷新事件（实际 ${emits.length} 条）`);
  assert.equal(rets.length, 1, `_authorize 应只有一个 return r（实际 ${rets.length} 个——多个即提前返回短路事件链）`);
  assert.ok(Math.max(...emits) < rets[0], 'return r 必须在最后一个 emit 之后，否则刷新事件永不执行');
});

test('v171: 授权刷新事件覆盖 update_concept / update_outline / update_character', () => {
  const authIdx = managerSrc.indexOf('async _authorize');
  const seg = managerSrc.slice(authIdx, managerSrc.indexOf('async ', authIdx + 10));
  assert.ok(/meta\?\.name === 'update_concept'/.test(seg) && /novel:outlineUpdated/.test(seg), 'update_concept 触发灵感框刷新');
  assert.ok(/meta\?\.name === 'update_outline'/.test(seg) && /novel:outlineUpdated/.test(seg), 'update_outline 触发大纲刷新');
  assert.ok(/meta\?\.name === 'update_character'/.test(seg) && /novel:characterUpdated/.test(seg), 'update_character 触发角色刷新');
});
