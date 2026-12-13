import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

test('v1.4.142 校园青春专用冲突池：零比赛条目', () => {
  const m = routesSrc.match(/const CONFLICT_YOUTH = \[([\s\S]*?)\];/);
  assert.ok(m, 'CONFLICT_YOUTH 池必须存在');
  assert.ok(!/比赛|竞赛|大赛|夺冠/.test(m[1]), '青春池严禁含比赛条目');
  const count = (m[1].match(/^\s{4}'/gm) || []).length;
  assert.ok(count >= 10, `青春池至少 10 项骨架，实际 ${count}`);
  assert.ok(m[1].includes('双向心动'), '须含言情骨架');
  assert.ok(m[1].includes('梦想与家庭的撕扯'), '须含成长/家庭骨架');
  // v1.4.143 路由重构：青春池改为 pickSpinePool 内的优先级分支（行为等价）
  assert.ok(routesSrc.includes('if (isYouth) return CONFLICT_YOUTH;'), '校园青春题材须优先走青春池');
});

test('v1.4.142 预扫比赛分支：CONTEST_RE 与放行条件', () => {
  const m = routesSrc.match(/const CONTEST_RE = (\/[^/]+\/);/);
  assert.ok(m, 'CONTEST_RE 必须存在');
  // eslint-disable-next-line no-eval
  const CONTEST_RE = eval(m[1]);
  for (const s of ['才艺大赛', '篮球比赛夺冠', '知识竞赛的决赛', '锦标赛名次就是一切', '选拔赛即将开始']) {
    assert.ok(CONTEST_RE.test(s), `应命中：${s}`);
  }
  for (const s of ['升学考试的倒计时', '艺考集训的学费压力', '高考志愿的选择']) {
    assert.ok(!CONTEST_RE.test(s), `不应误伤（考试/升学合法）：${s}`);
  }
  assert.ok(routesSrc.includes('seedAllowsContest'), 'seed 点名比赛须放行');
  assert.ok(routesSrc.includes('isSportsGenre'), '竞技/体育/电竞题材须放行');
  assert.ok(routesSrc.includes('isYouth && !seedAllowsContest && !isSportsGenre && CONTEST_RE.test(mainBlobOf(it))'), '比赛检测须限定校园题材+主线字段');
  assert.ok(routesSrc.includes('番茄/七猫青春言情的真实骨架'), 'reason 须给出平台骨架参照');
});

test('v1.4.142 青春引擎无言情分支：竞赛名次从长线标的清单移除', () => {
  assert.ok(promptsSrc.includes('严禁把"竞赛名次/比赛夺冠"当长线标的'), '无言情分支须禁竞赛长线');
  assert.ok(promptsSrc.includes('家庭变故的应对与翻身'), '须补非比赛类长线标的');
});

test('v1.4.142 世界观舞台形态轴', () => {
  const m = routesSrc.match(/const STAGE_PATTERNS = \[([\s\S]*?)\];/);
  assert.ok(m, 'STAGE_PATTERNS 必须存在');
  const count = (m[1].match(/^\s{4}'/gm) || []).length;
  assert.equal(count, 7, '舞台池 7 项');
  assert.ok(routesSrc.includes('const stageSlots = shuffle(STAGE_PATTERNS).slice(0, ideaCount)'), '舞台须按序硬分配');
  assert.ok(routesSrc.includes('候选世界观舞台形态（按序分配，形态不得替换）'), 'axisBlock 须声明舞台轴');
  assert.ok(routesSrc.includes('三条创意全发生在同一个组织/同一类场景就是舞台收敛'), '须声明舞台收敛禁令');
});

test('v1.4.142 金手指成长线与钩子爽点要求', () => {
  assert.ok(routesSrc.includes('金手指必须自带可反复使用的成长线（收集什么/升级什么/解锁什么'), 'axisBlock 须有成长线要求');
  assert.ok(routesSrc.includes('无升级路径的"死能力"不算完整金手指'), '须排除死能力');
  // v1.4.149：爽点要求从"预期可见"升级为"当场兑现 + 主角获胜"（用户实报
  // 三条 hook 全是被动挨打零爽点：被反咬/被催债/被烧棚子）
  assert.ok(routesSrc.includes('每条创意的 hook 里要能看见一个"当场兑现"的爽点时刻'), 'axisBlock 须有爽点当场兑现要求');
  assert.ok(routesSrc.includes('主角必须是主动出手方与获胜方'), '爽点兑现必须主角获胜');
  const hookM = promptsSrc.match(/- hook_power 看点强度：[^\n]+/);
  assert.ok(hookM, 'hook_power 维存在');
  assert.ok(hookM[0].includes('预期爽点/反转点'), '评审 hook_power 须含爽点可见性');
  const logicM = promptsSrc.match(/- logic 常理逻辑：[^\n]+/);
  assert.ok(logicM[0].includes('金手指是否缺可反复使用的成长线'), '评审 logic 须含成长线判定');
  assert.ok(logicM[0].includes('校园青春题材的主线是否撞"比赛/竞赛/夺冠"骨架'), '评审 logic 须含校园比赛判定');
  const disM = promptsSrc.match(/- distinctiveness 批内区分度：[^\n]+/);
  assert.ok(disM[0].includes('世界观舞台形态相同'), '评审 distinctiveness 须含舞台同形判例');
});

test('v1.4.142 rewritePrompt 同步三项', () => {
  const m = routesSrc.match(/const rewritePrompt = `[\s\S]{0,2600}?\`;/);
  assert.ok(m, 'rewritePrompt 存在');
  const src = m[0];
  assert.ok(src.includes('金手指必须自带可反复使用的成长线'), '重写须含成长线要求');
  assert.ok(src.includes('校园青春题材严禁把"比赛/竞赛/夺冠"当主线'), '重写须含比赛禁令');
  assert.ok(src.includes('每条创意的钩子要能看见一个具体的预期爽点/反转点'), '重写须含爽点要求');
  assert.ok(src.includes('世界观舞台按分配形态落地'), '重写须含舞台分配');
});
