import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { toSimplified } from '../src/t2s.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.4.154（用户实报"下载的小说有些是繁体字"）：繁体源文本三实害——
// ①隔离名单是繁体人名，扫不中简体生成文本（蕭炎≠萧炎，隔离失效）；
// ②繁体片段/范文注入生成 prompt，正文文风被传染混入繁体字；
// ③知识采样按精确字符串匹配，繁简互查落空。
// 策略：入库侧转换（新库干净）+ 读取出口转换（存量繁体书同治）
test('v154: toSimplified 繁→简转换（含用词）', () => {
  assert.strictEqual(toSimplified('蕭炎林動鬥破蒼穹'), '萧炎林动斗破苍穹', '人名书名转换');
  assert.strictEqual(toSimplified('這裡是修煉世界'), '这里是修炼世界', '用词转换（裡→里）');
  assert.strictEqual(toSimplified('简体原文不变'), '简体原文不变', '简体幂等');
  assert.strictEqual(toSimplified(''), '', '空串原样');
  assert.strictEqual(toSimplified(null), null, '非字符串原样返回');
});

test('v154: 入库侧转换（新库干净）', () => {
  const ks = serverSrc('knowledge_store.js');
  assert.ok(/stmt\.run\(corpusId, i, toSimplified\(c\), '', ''\);/.test(ks),
    '知识库 chunk 入库须转简体');
  assert.ok(/stmt\.run\(corpusId, c\.slice_index \?\? i, toSimplified\(c\.text\)/.test(ks),
    '结构化 chunk 入库须转简体');
  const routes = serverSrc('routes.js');
  assert.ok(/toSimplified\(sampleText\)/.test(routes), '风格库导入 source_text 入库须转换');
  assert.ok(/toSimplified\(samples\.map\(\(s\) => s\.text\)\.join/.test(routes),
    '知识库→风格库衍生 source_text 须转换');
});

test('v154: 读取出口转换（存量繁体书同治）', () => {
  const ks = serverSrc('knowledge_store.js');
  // 知识采样（两个分支：query 检索 + 均匀散布）与剧情脉络
  assert.ok((ks.match(/return toSimplified\(result\.trim\(\)\)/g) || []).length >= 2,
    'getSampleSnippets 两个出口都须转换');
  assert.ok(/return toSimplified\(out\.join\('\\n'\)\);/.test(ks), '剧情脉络采样出口须转换');
  // 人名名单简体化（繁体名扫不中简体生成文本 = 隔离失效）
  assert.ok(/names\.map\(\(n\) => toSimplified\(String\(n \|\| ''\)\.trim\(\)\)\)/.test(ks),
    '知识库人名名单出口须简体化');
  const lib = serverSrc('lib.js');
  assert.ok(/names\.map\(\(n\) => toSimplified\(String\(n \|\| ''\)\.trim\(\)\)\)/.test(lib),
    '风格库人名名单出口须简体化');
});

test('v154: 生成注入通道全简体（文风传染治理）', () => {
  const ss = serverSrc('slice_store.js');
  assert.ok(/const snippets = toSimplified\(slices/.test(ss), '风格范文出口须转换（文风传染主通道）');
  assert.ok(/snippets: toSimplified\(slices\.map/.test(ss), '知识片段出口须转换');
});

test('v154: 版本号 bump 到 1.5.0（补丁版本纪律）', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.21', `${p} 版本须为 1.5.0`);
  }
});
