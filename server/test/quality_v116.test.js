// v1.4.116 回归测试
// 覆盖：ANTI_AI_STYLE 改写对照示范+落笔自查（写作源头人味教学）、
// 章尾/开局定向重写系统提示（TAIL_REWRITE_SYSTEM/OPENING_REWRITE_SYSTEM）、
// 质量门首尾外科手术接线（替代整章重生成）、章首/章尾检测器回归
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v116';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc;
let libFns;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
  const lib = await import('../src/lib.js');
  libFns = {
    scanOpeningCliche: lib.scanOpeningCliche,
    scanEndingHookCliche: lib.scanEndingHookCliche,
    scanChapterEndHook: lib.scanChapterEndHook
  };
});

// ===== 1. ANTI_AI_STYLE 写作源头教学 =====

test('v116: ANTI_AI_STYLE 含改写对照示范（AI 腔 vs 人味）', () => {
  const m = promptsSrc.match(/export const ANTI_AI_STYLE = `[\s\S]*?`;/);
  assert.ok(m, 'prompts.js 应包含 ANTI_AI_STYLE');
  const body = m[0];
  // v1.4.117 对照示范提取为 STYLE_EXEMPLARS 后由 ANTI_AI_STYLE 插值引用
  assert.ok(body.includes('${STYLE_EXEMPLARS}') || body.includes('【改写对照示范'), '应引用或内含改写对照示范');
  assert.ok(promptsSrc.includes('【改写对照示范'), '应存在改写对照示范块');
  assert.ok(promptsSrc.includes('AI 腔：') && promptsSrc.includes('人味：'), '应含前后对照标记');
  assert.ok((promptsSrc.match(/AI 腔：/g) || []).length >= 3, '至少 3 组对照示例');
});

test('v116: ANTI_AI_STYLE 含落笔前自查清单', () => {
  const body = promptsSrc.match(/export const ANTI_AI_STYLE = `[\s\S]*?`;/)[0];
  assert.ok(body.includes('【落笔前 30 秒自查'), '应含落笔前自查块');
  assert.ok(body.includes('对话标签九成以上是"他说/她说"'), '应含对话标签约束');
  assert.ok(body.includes('结尾最后一句停在具体的动作、对话或信息上'), '应含章尾约束');
});

// ===== 2. 定向重写 SYSTEM 导出 =====

test('v116: TAIL_REWRITE_SYSTEM 章尾定向重写提示词', () => {
  const m = promptsSrc.match(/export const TAIL_REWRITE_SYSTEM = `[\s\S]*?`;/);
  assert.ok(m, 'prompts.js 应导出 TAIL_REWRITE_SYSTEM');
  const body = m[0];
  assert.ok(body.includes('只写最后 2-3 段'), '限定只改章尾');
  assert.ok(body.includes('剧情功能不变'), '剧情信息必须保留');
  assert.ok(body.includes('具体的未完成动作或新信息'), '新收束方式要求');
  assert.ok(body.includes('删掉"风更冷了'), '明确删除伪景语');
});

test('v116: OPENING_REWRITE_SYSTEM 开局定向重写提示词', () => {
  const m = promptsSrc.match(/export const OPENING_REWRITE_SYSTEM = `[\s\S]*?`;/);
  assert.ok(m, 'prompts.js 应导出 OPENING_REWRITE_SYSTEM');
  const body = m[0];
  assert.ok(body.includes('删除全部唤醒句式'), '删除唤醒模板');
  assert.ok(body.includes('事件中途切入'), '事件中途切入要求');
  assert.ok(body.includes('剧情功能不变'), '原开头信息保留');
});

// ===== 3. 质量门首尾外科手术接线 =====

test('v116: 质量门先做定向重写再做整章重生成判定', () => {
  assert.ok(routesSrc.includes('const tailIssues = scanEndingHookCliche(full)'), '章尾模板结果应存入 tailIssues');
  assert.ok(routesSrc.includes('const openIssues = scanOpeningCliche(full)'), '开局模板结果应存入 openIssues');
  assert.ok(routesSrc.includes("content: TAIL_REWRITE_SYSTEM }"), '章尾定向重写应接入质量门');
  assert.ok(routesSrc.includes("content: OPENING_REWRITE_SYSTEM }"), '开局定向重写应接入质量门');
});

test('v116: 手术后复检干净才放行，失败升级硬伤', () => {
  // v1.4.117 复检逻辑提取进 tailSurgery（recheck 参数）
  assert.ok(routesSrc.includes('recheck && recheck(cand)'), '章尾重写产物应经 recheck 复检');
  assert.ok(routesSrc.includes('!scanOpeningCliche(cand).length'), '开头重写产物应复检');
  assert.ok(routesSrc.includes('if (!tailFixed)'), '手术失败应回退硬伤判定');
  assert.ok(routesSrc.includes('if (!openFixed)'), '开局手术失败应回退硬伤判定');
});

test('v116: 手术消耗整章改写预算', () => {
  // 手术块内应扣减 llmRewriteBudget（与衔接重写同一预算池）
  const gate = routesSrc.match(/const tailIssues = scanEndingHookCliche\(full\)[\s\S]*?if \(!openFixed\)/);
  assert.ok(gate, '应存在手术块');
  assert.ok(gate[0].includes('llmRewriteBudget -= 1'), '每次手术应扣预算');
  assert.ok(gate[0].includes('problems.length === 0'), '前面硬伤未过时跳过手术');
});

// ===== 4. 检测器回归 =====

test('v116: scanOpeningCliche 识别唤醒模板', () => {
  const hit = libFns.scanOpeningCliche('李闲是被一股焦味熏醒的。他趴在硬邦邦的桌面上，胳膊麻得没了知觉。屋里黑沉沉的，只有一线光从窗缝透着。'.repeat(3));
  assert.ok(hit.length >= 1, '唤醒模板应命中');
  assert.ok(hit[0].includes('唤醒') || hit[0].includes('模板'), '命中信息应说明模板');
});

test('v116: scanOpeningCliche 放行健康开局', () => {
  const ok = libFns.scanOpeningCliche('李闲把最后一枚铜钱按进钱袋，抽绳勒紧，抬头时当铺柜台后的人已经把契纸推了过来。"画押。"对方说。'.repeat(2));
  assert.equal(ok.length, 0, '事件中途切入不应命中');
});

test('v116: scanEndingHookCliche 识别伪悬念收尾', () => {
  const hit = libFns.scanEndingHookCliche('前文铺垫。'.repeat(30) + '夜色渐深。他知道，真正的考验才刚刚开始。这不是结束，而是开始。');
  assert.ok(hit.length >= 1, '伪悬念收尾应命中');
  assert.ok(hit[0].includes('章尾钩子模板'), '命中应标注章尾钩子模板');
});

test('v116: scanChapterEndHook 无钩子识别仍在', () => {
  const calm = '他处理完账目，把笔搁回笔架，窗外的市声渐渐平息下来。日子一如既往地过。'.repeat(36);
  assert.ok(libFns.scanChapterEndHook(calm), '平静收尾应报无钩子');
});

// ===== 5. 版本号 =====

test('v116: 版本号已升至 1.4.116 或更高', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const [a, b, c] = String(pkg.version || '').split('.').map(Number);
  assert.ok(a > 1 || b > 4 || c >= 116, `版本 ${pkg.version} 应不低于 1.4.116`);
});
