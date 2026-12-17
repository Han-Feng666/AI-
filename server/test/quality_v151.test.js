import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { stripThinkBlocks, createThinkFilter } from '../src/llm.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const llmSrc = readFileSync(join(__dirname, '..', 'src', 'llm.js'), 'utf8');
const localSrc = readFileSync(join(__dirname, '..', 'src', 'local_llm.js'), 'utf8');

const THINK_OPEN = '<' + 'think>';
const THINK_CLOSE = '</' + 'think>';

// v1.4.151 用户实报：生成的正文内容里有乱码和英文等乱七八糟的字——推理模型经中转网关
// 把思考过程包在 content 的  标签里返回（而非结构化 reasoning_content 字段），
// 大段英文思考直接污染正文。两层防御：静态剥离 + 流式状态机过滤（标签跨帧切开也能识别）
test('v151: think 标签静态剥离', () => {
  assert.strictEqual(
    stripThinkBlocks(`前言OK。${THINK_OPEN}Let me think... user wants a novel.${THINK_CLOSE}正文段落。`),
    '前言OK。正文段落。',
    '完整块连同闭合侧换行剥离'
  );
  assert.strictEqual(
    stripThinkBlocks(`OK前段。${THINK_OPEN}思考被截断没闭合`),
    'OK前段。',
    '未闭合截断残段全部剥掉'
  );
  assert.strictEqual(stripThinkBlocks('纯正文没有标签'), '纯正文没有标签', '无标签直通');
  assert.strictEqual(stripThinkBlocks(`A${THINK_OPEN}x${THINK_CLOSE}B`), 'AB', '首尾无换行也剥净');
});

test('v151: think 标签流式状态机（跨帧切开的标签也能识别）', () => {
  const runStream = (frames) => {
    let out = '';
    let reason = '';
    const f = createThinkFilter((r) => { reason += r; });
    for (const fr of frames) { const o = f.feed(fr); if (o) out += o; }
    const tail = f.flush();
    if (tail) out += tail;
    return { out, reason };
  };
  // 标签被 delta 帧极端切开（< | th | ink>）
  const r1 = runStream(['他走了。', '<', 'th', `ink>${'\\n'}English thinking`, ' blah', '</th', 'ink>' + '\n', '然后他回头。']);
  assert.strictEqual(r1.out, '他走了。然后他回头。', '跨帧标签正文干净');
  assert.ok(r1.reason.includes('English thinking'), '跨帧思考收集进 onReason');
  // 闭合标签跨帧
  const r2 = runStream(['开头。', '<thi', 'nk>思考', THINK_CLOSE, '结尾。']);
  assert.strictEqual(r2.out, '开头。结尾。', '闭合跨帧剥净');
  // 无标签多帧零丢失
  assert.strictEqual(runStream(['一。', '二。', '三。']).out, '一。二。三。', '无标签零丢失');
  // 流截断未闭合：正文只留前段，残段进思考
  const r3 = runStream(['正文A。', THINK_OPEN, '思考没闭合就断了']);
  assert.strictEqual(r3.out, '正文A。', '流截断未闭合');
  // 正文含裸 < 不误吞
  const r4 = runStream(['他小于', '<三岁', '就会算术', '。']);
  assert.strictEqual(r4.out, '他小于<三岁就会算术。', '尖括号不误吞');
});

test('v151: llm.js 云端链路接线（流式/非流式/重试三路全接）', () => {
  assert.ok(llmSrc.includes('export function stripThinkBlocks'), '须导出静态剥离');
  assert.ok(llmSrc.includes('export function createThinkFilter'), '须导出流式过滤器');
  assert.ok(llmSrc.includes('const thinkFilter = createThinkFilter(onReason);'), '流式读取器须接过滤器');
  assert.ok(/const cleanDelta = delta \? thinkFilter\.feed\(delta\)/.test(llmSrc), '流式 delta 须先过滤再进 full/onDelta');
  assert.ok(llmSrc.includes('thinkFilter.flush()'), '流末须清 holdback 残留');
  assert.ok(llmSrc.includes('if (content.includes(THINK_OPEN))'), '非流式主路须剥 think 块');
  // 非流式须有 2 处剥块（主路 + max_tokens 重试路），流式 buffer 残留帧同样过滤
  const stripCount = (llmSrc.match(/stripThinkBlocks\(content\)/g) || []).length;
  assert.ok(stripCount >= 2, `非流式主路与重试路都须剥块（实际 ${stripCount} 处）`);
  assert.ok(/if \(buffer\.trim\(\)\)/.test(llmSrc) && /thinkFilter\.feed\(delta\)[\s\S]{0,400}thinkFilter\.flush\(\)/.test(llmSrc), 'buffer 残留帧与流末 flush 都须过过滤');
});

test('v151: 本地 Ollama 链路同样接线', () => {
  assert.ok(localSrc.includes("from './llm.js'"), 'local_llm 须引入过滤函数');
  assert.ok(/return \{ content: stripThinkBlocks\(data\.message\?\.content \|\| ''\)/.test(localSrc), '本地非流式须剥块');
  assert.ok(localSrc.includes('const thinkFilter = createThinkFilter(null);'), '本地流式须接过滤器');
  assert.ok(/const clean = thinkFilter\.feed\(json\.message\.content\)/.test(localSrc), '本地流式 delta 须先过滤');
});

test('v151: 版本号 bump 到 1.5.0（后续轮次沿用最新版本号断言）', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.27', `${p} 版本须为 1.5.0`);
  }
});

// v1.4.151 用户定型穿书反派形态：必须身穿（严禁魂穿/附身/穿成原主）；
// 两种开局（娘胎起穿+成年第一次进剧情 / 成年直穿+记忆灌入）；此类反派文标配系统
test('v151: 穿书反派身穿铁律与系统标配', () => {
  assert.ok(routesSrc.includes('身穿铁律'), 'villainBlock 须有身穿铁律');
  assert.ok(routesSrc.includes('严禁魂穿、附身、夺舍、穿成原主'), '须严禁魂穿/附身/夺舍/穿成原主');
  assert.ok(routesSrc.includes('娘胎/幼年身穿流'), '须有娘胎/幼年身穿开局');
  assert.ok(routesSrc.includes('成年直穿+记忆灌入流'), '须有成年直穿+记忆灌入开局');
  assert.ok(routesSrc.includes('成年后第一次踏入原书剧情'), '开篇时点须锁定成年首次进剧情');
  assert.ok(routesSrc.includes('系统标配（本题材硬规则）'), '须声明系统标配硬规则');
  assert.ok(routesSrc.includes('剧情记忆+系统双核'), '金手指须锁剧情记忆+系统双核');
});
