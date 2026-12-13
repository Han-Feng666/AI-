// v1.5.14（用户实报 DeepSeek 官方 API）：①总管聊天出现 <｜｜DSML｜｜ calls> 内部标记
// 原文——deepseek 系模型偶发把工具调用以官方 DSML 标记写进 content，原解析器只认
// <invoke> XML，工具不执行、标记泄漏给用户。parseTextToolCalls 新增 DSML 分支
// （全角竖线 U+FF5C 分隔符+变体宽容），调用点同步判定+整块剥离；②v1.5.12 历史
// 16→10 砍太狠致"总管丢失记忆/任务搞混"（10 条仅 5 轮），回调 14 条。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const llmSrc = readFileSync(path.join(ROOT, 'src/llm.js'), 'utf-8');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');

const { parseTextToolCalls } = await import(path.join(ROOT, 'src/llm.js'));

// 用户实报原文（DeepSeek 官方 DSML 格式，全角竖线 U+FF5C）
const DSML_SAMPLE = `<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="outline_doctor">
<｜｜DSML｜｜ parameter name="novel_id" string="false">67</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>`;

test('v178-1 DSML 工具调用被解析为 toolCalls（用户实报原文）', () => {
  const calls = parseTextToolCalls(DSML_SAMPLE);
  assert.equal(calls.length, 1, '应解析出 1 个调用');
  assert.equal(calls[0].name, 'outline_doctor');
  const args = JSON.parse(calls[0].args);
  assert.equal(args.novel_id, 67, 'string="false" 的数字参数应解析为数字');
});

test('v178-2 DSML 变体宽容（竖线数量/空格/半角竖线）', () => {
  const calls = parseTextToolCalls('<|DSML| invoke name="get_novel_progress"><|DSML| parameter name="novel_id">12</|DSML| parameter></|DSML| invoke>');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'get_novel_progress');
  assert.equal(JSON.parse(calls[0].args).novel_id, 12);
});

test('v178-4 调用点判定含 DSML 分支且优先级括号正确（源码断言）', () => {
  assert.ok(llmSrc.includes('!toolCalls.length && (/<function_calls>|<invoke\\s+name/i.test(content) || /<'), '判定应带括号且含 DSML 分支');
  assert.ok(llmSrc.includes('dsmlTag'), '剥离应使用 DSML 标签正则');
  assert.ok(llmSrc.includes('calls\\\\s*>[\\\\s\\\\S]*?</'), '应整块剥离 DSML calls 块');
});

test('v178-3 原 <invoke> XML 解析不受影响（回归）', () => {
  const calls = parseTextToolCalls('<invoke name="read_chapter"><parameter name="index">3</parameter></invoke>');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'read_chapter');
  assert.equal(JSON.parse(calls[0].args).index, 3);
});


test('v178-5 总管历史回调 14 条（丢记忆修复，源码断言）', () => {
  assert.ok(/ORDER BY id DESC LIMIT 14'\)\.all\(sessionId\)/.test(routesSrc), 'r1 历史应为 14 条');
  assert.ok(!/manager_messages[^;]*LIMIT 10/.test(routesSrc), 'manager_messages 查询不应残留 10 条');
  assert.ok(/ORDER BY id DESC LIMIT 16'\)\.all\(sessionIdAuth\)/.test(routesSrc), '授权链路保持 16 条');
});
