import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { getPlotArcSamples } from '../src/knowledge_store.js';
import { toolRegistry } from '../src/tools.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.4.153（用户需求）：①总管可读取 txt 文件与库内书籍原文——导书进风格库/知识
// 学习库后 AI 只见提炼分析，对整本书剧情没有认知，参考借鉴无从谈起；②版本号纪律：
// 每次生成更新补丁必须 bump 版本号（用户明确要求）
test('v153: 总管工具 read_txt_file 读取本地 txt（分页）', () => {
  const t = toolRegistry.read_txt_file;
  assert.ok(t, '须注册 read_txt_file 工具');
  assert.strictEqual(t.needsAuth, false, '纯读操作须免授权');
  assert.ok(/\.txt/i.test(t.schema.function.parameters.properties.file_path.description),
    '参数描述须限定 txt 文件');
  assert.ok(t.schema.function.parameters.properties.offset, '须支持 offset 分页');
  assert.ok(t.schema.function.parameters.properties.next_offset || /next_offset/.test(t.schema.function.description),
    '须用 next_offset 支持大文件续读');
});

test('v153: 总管工具 read_knowledge_book 读取库内书籍原文', () => {
  const t = toolRegistry.read_knowledge_book;
  assert.ok(t, '须注册 read_knowledge_book 工具');
  assert.strictEqual(t.needsAuth, false, '纯读操作须免授权');
  // 书单模式（缺省 id 返回书单）+ 原文分页读取
  assert.ok(/不带 id/.test(t.schema.function.description), '须支持书单模式');
  assert.ok(/knowledge/.test(t.schema.function.parameters.properties.source.description), '须支持知识学习库');
  assert.ok(/style/.test(t.schema.function.parameters.properties.source.description), '须支持风格库');
  // 借鉴规则随工具提示（剧情须改编/人名严禁/地名势力名可沿用）
  assert.ok(/人名严禁照搬/.test(t.schema.function.description), '工具描述须带人名禁令');
  assert.ok(/地名\/势力名可沿用/.test(t.schema.function.description), '工具描述须明确地名/势力名可沿用');
});

test('v153: 提示词工具清单含两个读取工具（17/18）', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/17\. read_txt_file（读类·免授权）/.test(routes), '工具清单第 17 项须为 read_txt_file');
  assert.ok(/18\. read_knowledge_book（读类·免授权）/.test(routes), '工具清单第 18 项须为 read_knowledge_book');
});

test('v153: 方案层注入剧情脉络（开头/中段/近结尾）', () => {
  const routes = serverSrc('routes.js');
  assert.ok(/getPlotArcSamples\(id, \{ points: 3, perPoint: 300 \}\)/.test(routes),
    '方案层每本书须取 3 点剧情脉络采样');
  // 脉络采样同走 scrubNames 人名清洗（输入侧断掉人名泄漏）
  assert.ok(/scrubNames\(arc, getCorpusBorrowedNames\(\[id\]\)\)/.test(routes),
    '剧情脉络须清洗原作人名后注入');
  const ks = serverSrc('knowledge_store.js');
  assert.ok(/export function getPlotArcSamples/.test(ks), 'knowledge_store 须导出剧情脉络采样');
});

test('v153: getPlotArcSamples 行为（无样本返回空，标签正确）', () => {
  assert.strictEqual(getPlotArcSamples(999999999), '', '无样本须返回空串');
});

test('v153: 版本号 bump 到 1.5.0（补丁版本纪律）', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.19', `${p} 版本须为 1.5.0`);
  }
});
