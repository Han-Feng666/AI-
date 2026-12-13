import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.6（用户实报"总管对话一直 429，其他功能正常"）：
// 1. compressManagerMemoryIfNeeded 的 INSERT 引用了未定义的 novelId——ReferenceError
//    被 catch 吞掉，摘要永远写不进 manager_memory，而旧消息照删（记忆静默丢失）；
//    且摘要请求不带 task，不走全局限速器，与 r1 连发抢占渠道 RPM 配额
// 2. 429 文案须给自助路径：换模型路由/等待，而不是笼统的"请稍后重试或检查余额"

test('v169: 记忆压缩——novelId 未定义 bug 修复 + 摘要走限速通道', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/novelIdForMemory = \[\.\.\.oldRows\]\.reverse\(\)\.find\(\(r\) => r\.novel_id != null\)\?\.novel_id \|\| null;/.test(routes), '须从待压缩消息取真实 novel_id（不再引用未定义变量）');
  assert.ok(/\.run\(novelIdForMemory, 'summary', summary\);/.test(routes), 'INSERT 须用取到的 novel_id');
  assert.ok(/SELECT id, novel_id, role, content, tool_name FROM manager_messages[\s\S]{0,80}ORDER BY id ASC LIMIT \?/.test(routes), '待压缩查询须包含 novel_id 列');
  assert.ok(/task: 'summary',\s*\n\s*messages: \[\s*\n\s*\{ role: 'system', content: '你是 AI 小说工坊总管 AI 的记忆压缩器/.test(routes), '摘要请求须带 task=summary（走全局限速器，避免与 r1 连发抢占渠道 RPM）');
});

test('v169: 429 错误文案——带模型名与自助路径指引', () => {
  const llm = serverSrc('llm.js');
  assert.ok(/err429ScopeHint/.test(llm), '须有 429 场景提示函数');
  assert.ok(/渠道限流或当日额度用完/.test(llm), '须说明限流/日配额成因');
  assert.ok(/若反复出现且其他功能正常，说明该渠道对此模型限流/.test(llm), '须点明"部分功能 429 = 渠道对该模型限流"');
  assert.ok(/设置→模型路由把\$\{o\?\.task === 'chat' \? '「总管对话」' : '该任务'\}换到另一个模型/.test(llm), '须给模型路由替换指引（chat 任务点名总管对话）');
});
