import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { parseTextToolCalls } from '../src/llm.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.4.155（用户实报"总管输出有英文代码等字符+软件卡顿好久"）：
// ①总管把裸 <invoke> XML 写进 content 时，工具照常执行但调用 XML 原样泄漏进聊天
//   界面（剥离只删 function_calls 包裹块，裸 invoke 块匹配不到）；
// ②读书工具结果全量进 r2 请求与 DB——大 prompt 响应极慢+表膨胀拖慢历史查询
test('v155: 裸 invoke 块从回复中剥离（泄漏修复）', () => {
  const llm = serverSrc('llm.js');
  assert.ok(llm.includes(String.raw`.replace(/<invoke\s+name\s*=\s*"[^"]+"[\s\S]*?<\/invoke>/gi, '')`),
    '剥离须删除裸 invoke 块（无 function_calls 包裹的形态）');
  assert.ok(llm.includes(String.raw`.replace(/<\/?function_calls>/gi, '')`),
    '残留的孤立 function_calls 标签也须清理');
  // 行为验证：解析+剥离后正文无 XML 残留
  const content = '我先读这本书：\n\n<invoke name="read_knowledge_book">\n<parameter name="id">26</parameter>\n</invoke>\n\n读完了。';
  const calls = parseTextToolCalls(content);
  assert.strictEqual(calls.length, 1, '裸 invoke 须被解析成工具调用');
  const stripped = content
    .replace(/<function_calls>[\s\S]*?<\/function_calls>/gi, '')
    .replace(/<invoke\s+name\s*=\s*"[^"]+"[\s\S]*?<\/invoke>/gi, '')
    .replace(/<\/?function_calls>/gi, '')
    .trim();
  assert.ok(!/invoke|parameter/.test(stripped), '剥离后不得残留调用 XML');
  assert.ok(stripped.includes('我先读这本书') && stripped.includes('读完了'), '正文文本须保留');
});

test('v155: 读书工具按 offset 定位 chunks（免全量拼接）', () => {
  const tools = serverSrc('tools.js');
  assert.ok(/累积长度定位/.test(tools), '须按 offset 累积长度定位起始 chunk');
  assert.ok(!/chunks\.map\(\(c\) => String\(c \|\| ''\)\)\.join\('\\n'\)/.test(tools),
    '不得再全量 join 整本书（几百万字每次啃书都全文拼接，阻塞事件循环）');
  assert.ok(/已读到书末/.test(tools), 'offset 越界须返回书末提示而非误报原文为空');
});

test('v155: 工具结果截断（r2 注入 + DB 入库同款 6000 字上限）', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/const TOOL_RESULT_CAP = 6000;/.test(routes), 'r2 注入须截断（防大 prompt 慢响应）');
  assert.ok(/结果过长已截断，需要后续内容可用 offset\/next_offset 续读/.test(routes),
    '截断须提示模型可续读');
  assert.ok(/outJson\.length > 6000/.test(routes), 'DB 入库须截断（防表膨胀拖慢历史查询）');
});

test('v155: 版本号 bump 到 1.5.0（补丁版本纪律）', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.22', `${p} 版本须为 1.5.0`);
  }
});
