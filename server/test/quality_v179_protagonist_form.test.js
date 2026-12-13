// v1.5.15 两批改动：
// ①主角形态全局铁律（用户明令）：主角不能有魂穿/夺舍/重生设定（穿越只能是身穿），
//   细纲/正文/总管三层拦截+创意池去重生化；感情污点总括条款并入情感铁律。
// ②方案断点续跑感知（用户实报"剩 10 章没余额，前面生成的全丢了"）：进度每批
//   其实已落 plan_progress——失败消息带已保存进度与续跑指引；OutlinePanel
//   「重新生成方案」补 resume 检测（同 SetupPanel），默认从中断处继续。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesSrc = readFileSync(path.join(ROOT, 'src/routes.js'), 'utf-8');
const promptsSrc = readFileSync(path.join(ROOT, 'src/prompts.js'), 'utf-8');
const panelSrc = readFileSync(path.join(ROOT, '..', 'web', 'src', 'components', 'OutlinePanel.vue'), 'utf-8');

const mod = await import(path.join(ROOT, 'src/prompts.js'));

const BAD = ['他魂穿成了一个落魄书生', '夺舍了将军的身体', '借尸还魂重新做人', '他穿成原主后继承了未婚妻', '灵魂穿越到异界', '重生回到十年前', '重回五年前', '死而复生回到了二十年前'];
const OK = ['主角肉身穿越到书中世界', '带着完整记忆穿进书中世界', '他穿越到异界大陆，身份自己挣'];

test('v179-1 主角形态毒点正则：命中魂穿/夺舍/重生，不误伤身穿', () => {
  for (const s of BAD) assert.ok(mod.PROTAG_FORM_TROPE_RE.test(s), `应命中: ${s}`);
  for (const s of OK) assert.ok(!mod.PROTAG_FORM_TROPE_RE.test(s), `不应误伤身穿: ${s}`);
});

test('v179-2 形态铁律文本块+毒点禁令块组装（源码断言）', () => {
  assert.ok(promptsSrc.includes('PROTAG_FORM_CORE'), '应定义形态铁律块');
  assert.ok(mod.PROTAG_FORM_CORE.includes('主角不能有魂穿、夺舍、重生的设定'), '铁律文本应含禁令原话');
  assert.ok(mod.PROTAG_FORM_CORE.includes('穿越只能是身穿'), '应指明身穿是唯一合法形态');
  const built = mod.buildPoisonBanBlock('', []);
  assert.ok(built.includes('【主角形态全局铁律'), '毒点禁令块应含形态铁律（全局，不依赖灵感 flags）');
  const emotionBuilt = mod.buildEmotionPoisonBlock([]);
  assert.ok(emotionBuilt.includes('【情感毒点全局铁律'), '情感毒点块仍含情感铁律');
  assert.ok(emotionBuilt.includes('【主角形态全局铁律'), '情感毒点块应同时含形态铁律');
});

test('v179-3 情感铁律补感情污点总括条款', () => {
  assert.ok(mod.EMOTION_POISON_CORE.includes('不能有任何感情上的污点'), '应含感情污点条款');
  assert.ok(mod.EMOTION_POISON_CORE.includes('婚约、订亲、暗恋对象'), '应列举污点形态');
});

test('v179-4 三层形态检测挂接：细纲主链路+授权链路+正文层（源码断言）', () => {
  const hits = routesSrc.match(/PROTAG_FORM_TROPE_RE/g) || [];
  assert.ok(hits.length >= 4, `应有 4 处引用（import+3 层检测），实际 ${hits.length}`);
  assert.ok(routesSrc.includes('作者明令全局禁止魂穿/夺舍/重生设定，细纲却出现'), '细纲层应有检测');
  assert.ok(routesSrc.includes('作者明令全局禁止魂穿/夺舍/重生设定，正文却出现'), '正文层应有检测');
});

test('v179-5 总管系统提示含主角形态全局立场段（源码断言）', () => {
  assert.ok(routesSrc.includes('【主角形态全局立场（作者明令，所有书一律执行，修改设定时同样遵守）】'), '总管提示应含形态立场段');
  assert.ok(routesSrc.includes('作者明令全局禁止魂穿/夺舍/重生设定'), '总管提示应含禁令原话');
});

test('v179-6 创意池去重生化（源码断言）', () => {
  assert.ok(!routesSrc.includes('重生/回归者'), '创意池不应再有重生骨架');
  assert.ok(routesSrc.includes('离家多年的回归者的先机争夺'), '应改为离家多年回归');
});

test('v179-7 方案失败消息带已保存进度与续跑指引（源码断言）', () => {
  assert.ok(routesSrc.includes('已规划 ${planned}/${prog.target} 章并已保存'), '失败消息应带进度');
  assert.ok(routesSrc.includes('只需支付剩余章节的费用'), '应说明续跑只花剩余章节的钱');
});

test('v179-8 OutlinePanel 重新生成补 resume 检测（前端源码断言）', () => {
  assert.ok(panelSrc.includes('getPlanProgress(store.novelId)'), '应查方案进度');
  assert.ok(panelSrc.includes('从中断处继续（推荐）'), '应有续跑选项');
  assert.ok(panelSrc.includes("resume: true"), '续跑分支应传 resume');
  assert.ok(panelSrc.includes('import { ElMessage, ElMessageBox }'), '应显式导入 ElMessageBox');
});
