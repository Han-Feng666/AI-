import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(here, '../src/routes.js'), 'utf8');
const promptsSrc = readFileSync(join(here, '../src/prompts.js'), 'utf8');

// ===== 1. CASE_MAIN_RE 补漏："没说完的话" =====

test('v128: CASE_MAIN_RE 匹配"没说完的话"变体', () => {
  const m = routesSrc.match(/const CASE_MAIN_RE = (\/[\s\S]*?\/);/);
  assert.ok(m, 'CASE_MAIN_RE 应存在');
  const re = new RegExp(m[1].slice(1, -1));
  // v1.4.125 后已有：没说出口的话 / 完成遗愿 / 旧案重启
  assert.ok(re.test('把多年前没说出口的话说出来'));
  assert.ok(re.test('替师父完成遗愿'));
  // v1.4.128 新补：没说完的话（用户原话"多少年前没说完的话"曾漏网）
  assert.ok(re.test('为了把多年前的遗憾了却，说出当年没说完的话'));
  assert.ok(re.test('她决定替母亲传达未说完的话'));
  // 不误伤：遗物不是遗愿
  assert.ok(!re.test('长辈留下一件遗物'));
});

// ===== 2. 换皮查重：导出函数行为 =====

test('v128: 三元组查重——同文换名命中，不同故事放行', async () => {
  const { trigramJaccard, ideaDedupBlobOf } = await import('../src/routes.js');
  const a = {
    title: '杂役的隐秘修行',
    core_contrast: '最低微的杂役掌握着整个宗门最想要的传承',
    hook: '巡查长老走到眼前，他刚吞下的修为差点暴露',
    logline: '外门杂役林凡偷偷在长老眼皮底下修炼吞天功法，瞒过整个宗门，直到大比之日一鸣惊人',
    protagonist: { golden_finger: '吞噬他人修为化作自身底蕴' }
  };
  const renamed = {
    ...a,
    title: '杂役的隐秘修行',
    logline: '外门杂役陈默偷偷在长老眼皮底下修炼噬灵功法，瞒过整个宗门，直到大比之日一鸣惊人'
  };
  const other = {
    title: '灵田风波',
    core_contrast: '种田少年用现代农学知识种出灵植',
    hook: '欠债少年以一亩灵田翻盘',
    logline: '灵田欠债的农户少年用改良灵植还清债务并夺回灵脉',
    protagonist: { golden_finger: '灵植培育天赋' }
  };
  const B = (x) => ideaDedupBlobOf(x, []);
  const dup = trigramJaccard(B(a), B(renamed));
  const diff = trigramJaccard(B(a), B(other));
  assert.ok(dup >= 0.25, `同文换名相似度应过阈值，实测 ${dup.toFixed(3)}`);
  assert.ok(diff < 0.25, `不同故事不应误伤，实测 ${diff.toFixed(3)}`);
});

test('v128: 槽位剔除——同槽位创意不算换皮', async () => {
  const { trigramJaccard, ideaDedupBlobOf } = await import('../src/routes.js');
  const slot = '宗门资源争夺（灵脉/丹药/名额的归属之争）';
  const x = { title: '灵脉之争', logline: `${slot}中杂役少年虎口夺食`, core_contrast: '杂役拿捏灵脉定价', hook: '灵脉开盘', protagonist: { golden_finger: '灵植培育' } };
  const y = { title: '丹方疑云', logline: `${slot}里药童以丹方立威`, core_contrast: '药童垄断丹方', hook: '丹方失窃', protagonist: { golden_finger: '丹道天赋' } };
  const slots = [slot];
  const sim = trigramJaccard(ideaDedupBlobOf(x, slots), ideaDedupBlobOf(y, slots));
  const simNoStrip = trigramJaccard(ideaDedupBlobOf(x, []), ideaDedupBlobOf(y, []));
  assert.ok(simNoStrip > sim, '槽位剔除应降低相似度');
  assert.ok(sim < 0.25, `剔除槽位后合法同槽位创意不应判换皮，实测 ${sim.toFixed(3)}`);
});

// ===== 3. 预扫 1.5 与阈值（源码断言） =====

test('v128: 预扫 1.5 含批内两两比对与跨批次比对，阈值 0.25/12 字', () => {
  assert.ok(routesSrc.includes('预扫 1.5：换皮查重'), '应有确定性换皮查重预扫');
  assert.ok(routesSrc.includes('trigramJaccard(a, b) >= 0.25'), 'Jaccard 阈值应为 0.25（校准：同文换名 0.85/合法 0.02，无人区缓冲）');
  assert.ok(routesSrc.includes('longestCommonSubstring(a, b).length >= 12'), '应有公共子串 12 字阈值');
  assert.ok(routesSrc.includes('与用户已生成过的创意换皮雷同'), '应与 excludeIdeas 历史创意比对');
  assert.ok(routesSrc.includes('exBlobs'), '历史创意应剔除槽位后比对');
});

// ===== 4. 题材错配门（青春/校园） =====

test('v128: 题材错配正则——中年职场主角命中，学生身份放行', () => {
  const idm = routesSrc.match(/const YOUTH_ID_MISMATCH_RE = (\/[\s\S]*?\/);/);
  const mnm = routesSrc.match(/const YOUTH_MAIN_MISMATCH_RE = (\/[\s\S]*?\/);/);
  assert.ok(idm && mnm, '青春题材错配正则应存在');
  const idRe = new RegExp(idm[1].slice(1, -1));
  const mainRe = new RegExp(mnm[1].slice(1, -1));
  // 命中：中年职场主角（用户实报：勾校园/青春/言情出中年职场创意）
  assert.ok(idRe.test('45岁的部门经理'));
  assert.ok(idRe.test('人到中年的单亲妈妈'));
  assert.ok(idRe.test('刚退休的总经理'));
  assert.ok(mainRe.test('中年危机下的职场翻身'));
  // 放行：学生与年轻人
  assert.ok(!idRe.test('高三学生'));
  assert.ok(!idRe.test('单亲家庭的高中生'));
  assert.ok(!idRe.test('刚毕业的实习生'));
  // 叙事文本不查"总监"级配角词（母亲是总监是校园文合法配角）
  assert.ok(!mainRe.test('母亲是公司总监，她只能自己攒学费'));
  assert.ok(routesSrc.includes('isYouth && (YOUTH_ID_MISMATCH_RE.test(idBlobOf(it)) || YOUTH_MAIN_MISMATCH_RE.test(mainBlobOf(it)))'), '预扫一应挂题材错配分支');
});

// ===== 5. axisBlock：冲突轴按序分配 + 收敛许可证移除 =====

test('v128: 冲突机制按序分配，自创收敛许可证已移除', () => {
  const m = routesSrc.match(/const axisBlock = `([\s\S]*?)`;/);
  assert.ok(m, '应定义 axisBlock');
  const body = m[1];
  assert.ok(body.includes('核心冲突机制按序分配'), '冲突轴应为按序分配的硬骨架');
  assert.ok(body.includes('机制不得替换'), '应禁止替换分配到的机制');
  assert.ok(body.includes('全批至多一条'), '比赛/名次主线应有限额');
  assert.ok(body.includes('换皮雷同，必须推倒重想其中一条'), '应有批内换皮定义');
  assert.ok(!body.includes('优先在候选方向之外自创更强的方案'), '自创优先于候选的收敛许可证应移除（用户实报同质化根源）');
  assert.ok(!body.includes('供分散参考，可改可换'), '候选方向应升级为首选基线而非纯参考');
  // v1.4.125 既有断言保持
  assert.ok(body.includes('冲突必须发生在"正在进行的利害"上'));
  assert.ok(body.includes('严禁把"追查多年前旧事/翻旧案/完成遗愿/替人带话/把没说出口的话说出口"当作主线骨架'));
  assert.ok(body.includes('过去的事只能作背景引子'));
});

// ===== 6. 评审五维：distinctiveness 批内区分度 =====

test('v128: 评审升级五维，含 distinctiveness 换皮判定，阈值 24→30', () => {
  const body = promptsSrc.match(/export const IDEAS_QUALITY_REVIEW_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('五维'), '应为五维评审');
  assert.ok(body.includes('distinctiveness 批内区分度'), '应有批内区分度维');
  assert.ok(body.includes('换皮雷同，本维 ≤3'), '换皮应降分触发重写');
  assert.ok(body.includes('总分 <= 30'), '五维总分阈值应为 30');
  assert.ok(body.includes('"distinctiveness":9'), '示例 JSON 应含新维度');
  assert.ok(routesSrc.includes('total > 0 && total <= 30'), '消费端阈值应同步 30');
});

// ===== 7. 定向重写要求同步 =====

test('v128: 定向重写要求含换皮禁令', () => {
  const m = routesSrc.match(/const rewritePrompt = `([\s\S]*?)`;/);
  assert.ok(m, '应定义 rewritePrompt');
  assert.ok(m[1].includes('主角身份档位/金手指成长模式/主线骨架/优势机制/冲突形态/开局行动路径至少两项换新'), '重写应要求骨架级换新（v1.4.136 扩为六项口径）');
  assert.ok(m[1].includes('严禁只换名字换皮'), '重写应禁换名式假重写');
  // v1.4.125 既有要求保持
  assert.ok(m[1].includes('主角能调动的资源与权限必须和身份地位匹配'));
  assert.ok(m[1].includes('追查旧事/遗愿执行骨架'));
});
