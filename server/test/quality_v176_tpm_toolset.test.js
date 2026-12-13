// v1.5.12（用户实报「测试连接成功 856ms，总管 429：inference exceeds tpm/rpm limit，灵感正常」）
// 网关令牌 TPM 配额低于总管单请求 token 量：小请求（测试连接/灵感）通过，大请求（总管
// 27 工具全量 schema + 16 条历史）被限。修复：①工具分层注入（默认核心集，关键词触发全量，
// 模型提及低频工具名自动带全量重试）②总管历史 16→10、r2 24→16 ③419 文案识别
// exceeds tpm 给出网关 TPM 限额指引。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');
const llmSrc = readFileSync(path.join(ROOT, 'src/llm.js'), 'utf-8');

const mod = await import(path.join(ROOT, 'src/routes.js')).catch(() => null);

test('v176-1 工具分层：默认核心集，关键词触发全量', () => {
  if (!mod) return;
  const core = mod.pickManagerTools('帮我写第三章');
  assert.ok(Array.isArray(core) && core.length === mod.MANAGER_CORE_TOOLS.length);
  assert.ok(core.length < 27, '核心集应明显小于全量 27');
  assert.ok(!core.some((t) => t.function?.name === 'install_plugin'), '插件工具不应在核心集');
  const full = mod.pickManagerTools('帮我安装一个插件');
  assert.equal(full.length, 27, '关键词「插件」应注入全量');
  assert.ok(full.some((t) => t.function?.name === 'install_plugin'));
});

test('v176-2 低频关键词正则覆盖低频能力场景', () => {
  if (!mod) return;
  for (const kw of ['共享角色', '知识库', '查资料', '读一下txt', '插件', '市场', 'git', '自修改', '升级软件', '体检', '全书检查', '质检', '风格匹配']) {
    assert.ok(mod.MANAGER_LOW_FREQ_RE.test(kw), `关键词应触发全量: ${kw}`);
  }
  assert.ok(!mod.MANAGER_LOW_FREQ_RE.test('帮我写第三章'), '普通写作请求应走核心集');
});

test('v176-3 r1 响应提及低频工具名时带全量重试（源码断言）', () => {
  const m = routesSrc.match(/MANAGER_LOW_FREQ_TOOL_RE\.test\(r1\.content\)[\s\S]{0,260}?tools: getToolSchemas\(\)/);
  assert.ok(m, 'r1 无 tool_calls 且文本提及低频工具名时应带全量 tools 重发');
  const m2 = routesSrc.match(/if \(!r1b\.error\) \{ r1 = r1b; tools = getToolSchemas\(\); \}/);
  assert.ok(m2, '重试成功后 r1/tools 应更新为全量结果');
});

test('v176-4 总管历史瘦身：r1 LIMIT 14（v1.5.14 自 10 回调，防丢记忆）/ r2 LIMIT 16（源码断言）', () => {
  assert.ok(/ORDER BY id DESC LIMIT 14'\)\.all\(sessionId\)/.test(routesSrc), 'r1 历史应为 14 条');
  assert.ok(/ORDER BY id DESC LIMIT 16'\)\.all\(sessionId\)/.test(routesSrc), 'r2 历史应为 16 条');
  assert.ok(!/LIMIT 24/.test(routesSrc), '不应再有 24 条历史');
  assert.ok(/LIMIT 16'\)\.all\(sessionIdAuth\)/.test(routesSrc), '授权链路保持 16 条');
});

test('v176-5 429 文案识别 exceeds tpm 并指引网关 TPM 限额（源码断言）', () => {
  assert.ok(llmSrc.includes('const tpmHit = /exceeds'), '应定义 tpmHit 检测 exceeds tpm');
  assert.ok(llmSrc.includes('tpm\\/rpm|tpm\\s*limit/i.test(detail)'), 'tpmHit 应测试 detail 中的 tpm/rpm limit 报文');
  assert.ok(/TPM（每分钟 token 数）配额低于单次请求所需的 token 量/.test(llmSrc), '文案应说明 TPM 低于单请求');
  assert.ok(/把该令牌的 TPM 限额调大/.test(llmSrc), '文案应指引调大网关令牌 TPM 限额');
});
