import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const pvSrc = readFileSync(join(__dirname, '..', 'src', 'planVersions.js'), 'utf8');

// v1.4.152 用户实报：让 AI 总管生成一千多章的创作方案，串行 50+ 批跑了 5 个小时
// 还没完成。修复：章节规划按卷分段并发——段内串行（前情 6 章+上批钩子兑现链完整，
// 剧情连贯不脱节），段间并行（骨架卷划分连续覆盖 [1..target] 时最多 3 路并发，
// 总耗时约除以并发路数）。卷划分缺失/有洞一律退单段=旧串行行为，安全兜底。
test('v152: 章节规划按卷分段并发（段内串行保连贯，段间并行提速）', () => {
  // 切段：卷划分连续覆盖校验，失败退单段
  assert.ok(/if \(!rs\.length\) return single;/.test(routesSrc), '无卷信息须退单段串行');
  assert.ok(/if \(x\.s > cursor\) return single; \/\/ 有洞或重叠：弃用卷划分/.test(routesSrc),
    '卷划分有洞/重叠须退单段');
  assert.ok(/if \(cursor <= target\) return single;/.test(routesSrc), '卷划分没盖到 target 须退单段');
  assert.ok(/const PLAN_CONCURRENCY = Math\.min\(3, planSegments\.length\);/.test(routesSrc),
    '并发路数= min(3, 段数)');
  // 并发池消费段队列
  assert.ok(/await runPool\(planSegments, PLAN_CONCURRENCY, runSegment\);/.test(routesSrc),
    '段队列须以并发池跑（单段时等价旧串行）');
  assert.ok(/骨架分 \$\{planSegments\.length\} 卷，将 \$\{PLAN_CONCURRENCY\} 路并行规划章节/.test(routesSrc),
    '多段时须提示分卷并行');
});

test('v152: 段内连贯性保持（前情/钩子链走段内数组）', () => {
  // 前情从段内稠密数组取（段内串行，编号 segStart 起算）
  assert.ok(/const prevTail = segChapters\.slice\(-6\);/.test(routesSrc), '前情须取段内最近 6 章');
  assert.ok(/第\$\{segStart \+ segChapters\.length - prevTail\.length \+ i\}章/.test(routesSrc),
    '前情章号须按段起点编号');
  // 跨卷衔接：段首无真实前情时用上一卷骨架卷末钩子替代（并行时上一段可能未完成）
  assert.ok(/跨卷衔接：上一卷/.test(routesSrc), '跨卷边界须注入上一卷收束信息');
  assert.ok(/上一卷卷末钩子（本批第一章开头必须自然承接兑现）/.test(routesSrc),
    '段首批须兑现上一卷卷末钩子');
  // 段=卷：本批所属卷由段直接提供
  assert.ok(/const volumeBlock = segVol/.test(routesSrc), '卷信息须由段提供（段=卷）');
});

test('v152: 并发写入与收尾（稀疏数组按编号+占位补洞保编号连续）', () => {
  assert.ok(/const allChapters = new Array\(target\)\.fill\(null\);/.test(routesSrc),
    '全局章节集须为按编号定位的稀疏数组');
  assert.ok(/got\.forEach\(\(c, i\) => \{ if \(!allChapters\[s \+ i - 1\]\) allChapters\[s \+ i - 1\] = c; \}\);/.test(routesSrc),
    '段内批次须按章号写入全局数组');
  assert.ok(/const plannedCount = \(\) => allChapters\.filter\(Boolean\)\.length;/.test(routesSrc),
    '进度统计须按实际章数（filter Boolean）');
  // 收尾补洞：中止/降级残留 null 洞统一占位
  assert.ok(/if \(!allChapters\[k\]\) \{ allChapters\[k\] = generateFallbackChapters\(k \+ 1, k \+ 1, brief\)\[0\]; hadGap = true; \}/.test(routesSrc),
    '收尾须占位补齐 null 洞保编号连续');
  // done 事件章数按实际
  assert.ok(/totalChapters: plannedCount\(\)/.test(routesSrc), '完成事件章数须按实际章数');
  // 段内剩余占位只填 null 洞
  assert.ok(/if \(!allChapters\[k - 1\]\) allChapters\[k - 1\] = generateFallbackChapters\(k, k, brief\)\[0\];/.test(routesSrc),
    '段中止占位须只填 null 洞');
});

test('v152: 并发中止协议（停滞/时限/连续降级置全局标志，其余段占位收尾）', () => {
  assert.ok(/let abortAll = false;/.test(routesSrc), '须有全局中止标志');
  assert.ok(/if \(abortAll\) \{ fillSegmentTail\(s, segEnd\); break; \}/.test(routesSrc),
    '段循环头须检查中止标志并占位收尾');
  assert.ok(/abortAll = true; send\(\{ type: 'status', message: '方案生成已到整体时限/.test(routesSrc),
    '时限到点须置全局中止标志');
  assert.ok(/consecutiveFallbacks >= MAX_CONSECUTIVE_FALLBACKS[\s\S]{0,220}abortAll = true;/.test(routesSrc),
    '连续 3 批降级须置全局中止标志');
  assert.ok(/planLastProgressAt = Date\.now\(\); \/\/ 批次成功即视为有进展，重置停滞计时/.test(routesSrc),
    '批次成功须重置停滞锚点（并发下任一段成功均刷新）');
});

test('v152: 稀疏存档兼容（resume 判定按实际章数，planned 统计 filter Boolean）', () => {
  assert.ok(/prog\.chapters\.filter\(\(c\) => c && c\.title\)\.length/.test(routesSrc),
    'resume 判定须按实际章数（稀疏存档 length 恒等于 target）');
  assert.ok(/const planned = \(Array\.isArray\(chapters\) \? chapters : \[\]\)\.filter\(Boolean\)\.length;/.test(pvSrc),
    '落盘 planned 字段须按实际章数统计');
  // 旧稠密存档兼容：占位章是对象 truthy，计为已规划，编号语义不变
  assert.ok(/\(resumedChapters \|\| \[\]\)\.forEach\(\(c, i\) => \{ if \(i < target && c && c\.title\) allChapters\[i\] = normPlanCh\(c\); \}\);/.test(routesSrc),
    '恢复须按编号填入（旧稠密/新稀疏存档同语义）');
});

// v1.4.152 细纲批间衔接修复：userContent 原在入队时固化（beatsByIndex 尚空，
// prevTails 永远取不到前批末拍），挪到 runBatch 执行时构造——块间串行下块首
// 可稳定拿到前块末拍，批间场景断链提示真正生效
test('v152: 细纲批间衔接（前批末拍执行时构造）', () => {
  assert.ok(/batches\.push\(\{ batchStart, batchEnd, beatsReq \}\);/.test(routesSrc),
    '批次入队只存数据，userContent 须执行时构造');
  assert.ok(/const runBatch = async \(b\) => \{[\s\S]{0,900}const userContent = /.test(routesSrc),
    'userContent 须在 runBatch 内构造（此时前批末拍已可取）');
  assert.ok(!/b\.userContent/.test(routesSrc), '不得再引用入队时固化的 b.userContent');
});
