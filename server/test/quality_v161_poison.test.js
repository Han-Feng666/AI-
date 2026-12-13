import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  analyzeConceptConstraints, detectConceptViolations, buildPoisonBanBlock, buildConceptFidelityRule,
  NO_REBIRTH_RE, REBIRTH_TROPE_RE, CUCKOLD_TROPE_RE
} from '../src/prompts.js';
import { AI_BLACKLIST, scanAiPatterns } from '../src/lib.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.0（用户实报两项）：
// 1. 方案违反明令禁令——灵感写"不要有转世重生的设定"方案仍写转世重生；
//    女主喜欢"万古前剑修的爱人，等他轮回归来"绿帽毒点照出（用户明令禁止）
// 2. 正文仍有明显 AI 味——黑名单补高频动作模板词

test('v161: 毒点否定语境检测（不误伤重生题材文）', () => {
  // 否定语境命中
  assert.ok(NO_REBIRTH_RE.test('本书不要有转世重生的设定'), '"不要有转世重生"须命中');
  assert.ok(NO_REBIRTH_RE.test('禁止轮回转世情节'), '"禁止轮回转世"须命中');
  assert.ok(NO_REBIRTH_RE.test('不要出现穿越轮回的设定'), '"不要出现穿越轮回"须命中');
  assert.ok(analyzeConceptConstraints('绝对不要绿帽').noCuckold, '"绝对不要绿帽"须命中');
  assert.ok(analyzeConceptConstraints('NTR是毒点，绝对不要').noCuckold, '"NTR是毒点"须命中');
  assert.ok(analyzeConceptConstraints('不接受女主有未婚夫等别的男人').noCuckold, '情感归属否定须命中');
  // 重生题材文不误伤
  assert.ok(!NO_REBIRTH_RE.test('主角重生回到十年前，都市重生文，一路逆袭'), '重生题材灵感不得误伤');
  assert.ok(!analyzeConceptConstraints('废柴流逆袭，一路打脸升级').noRebirth, '无否定灵感不得误伤');
  assert.ok(!analyzeConceptConstraints('废柴流逆袭').noCuckold, '无否定灵感不得误伤');
});

test('v161: 方案层毒点机械拦截（detectConceptViolations）', () => {
  // 用户实报案例：女主心里装着万古前剑修的爱人等他轮回归来
  const plan = {
    world_view: '九剑大陆',
    chapters: [
      { title: '第一章', summary: '女主苏瑶心里一直装着万古前剑修的爱人，等他轮回归来' },
      { title: '第二章', summary: '主角觉醒前世记忆' }
    ]
  };
  const issues = detectConceptViolations('不要有转世重生的设定，绝对不要绿帽', plan);
  assert.ok(issues.some((i) => /转世重生/.test(i) && /(万古前|轮回)/.test(i)), '转世重生违规须报出（含命中词）');
  assert.ok(issues.some((i) => /绿帽/.test(i) && /女主/.test(i)), '绿帽毒点违规须报出');
  // 正常女主情感（指向主角）零误伤
  const ok = detectConceptViolations('不要转世重生，不要绿帽', { chapters: [{ summary: '女主苏瑶渐渐喜欢上了主角林凡' }] });
  assert.equal(ok.length, 0, '女主喜欢主角不得误伤');
});

test('v161: 毒点禁令块三层注入（骨架/细纲/正文）', () => {
  // prompts 层：禁令块生成
  const ban = buildPoisonBanBlock('不要有转世重生的设定，绝对不要绿帽');
  assert.ok(ban.includes('转世重生禁令'), '禁令块须含转世重生禁令');
  assert.ok(ban.includes('情感归属铁律'), '禁令块须含情感归属铁律');
  // v1.5.15：主角形态铁律全局注入后无禁令灵感不再返回空串——只断言不含灵感级禁令
  assert.ok(!buildPoisonBanBlock('废柴流逆袭').includes('转世重生禁令'), '无禁令灵感不含灵感级禁令');
  assert.ok(buildPoisonBanBlock('废柴流逆袭').includes('主角形态全局铁律'), '形态铁律全局注入（v1.5.15）');
  // buildConceptFidelityRule 自动带上禁令块
  const rule = buildConceptFidelityRule('不要有转世重生的设定');
  assert.ok(rule.includes('转世重生禁令'), '保真规则须带毒点禁令');
  // 细纲层：在线版+续跑版都有毒点重试
  const routes = serverSrc('routes.js');
  assert.ok(/细纲违反毒点禁令/.test(routes), '细纲在线版须有毒点重试');
  assert.ok(/毒点约束校验（续跑版与在线版同款拦截/.test(routes), '细纲续跑版须有毒点重试');
  // 快照落盘预计算毒点 flags
  assert.ok(/noRebirth: !!\(conceptText && analyzeConceptConstraints\(conceptText\)\.noRebirth\)/.test(routes), '细纲快照须预计算 noRebirth');
  // 正文层：buildChapterSystem 注入 + 生成后机械兜底
  const prompts = serverSrc('prompts.js');
  assert.ok(/opts\.poisonBanBlock/.test(prompts), 'buildChapterSystem 须支持 poisonBanBlock 注入');
  assert.ok(/灵感明令禁止转世重生设定，正文却出现/.test(routes), '正文层须有毒点机械兜底检测');
  assert.ok(/poisonBanBlock: buildPoisonBanBlock\(novel\.concept \|\| '', getEnabledPluginPoisonRules\(\)\)/.test(routes), '正文生成链路须传入毒点禁令块');
});

test('v161: 黑名单补高频动作模板词（AI 味增强）', () => {
  for (const w of ['摇了摇头', '点了点头', '耸了耸肩', '挑了挑眉', '倒吸一口凉气', '握紧了拳头', '咬了咬牙', '定了定神', '按捺住心中的']) {
    assert.ok(AI_BLACKLIST.includes(w), `黑名单须含「${w}」`);
  }
  // scanAiPatterns 对模板动作文段报命中
  const text = '他摇了摇头。她点了点头。那人挑了挑眉。众人倒吸一口凉气。少年握紧了拳头咬了咬牙，定了定神按捺住心中的怒火。'.repeat(3);
  const hits = scanAiPatterns(text);
  assert.ok(hits.some((h) => /摇了摇头|点了点头|挑了挑眉/.test(h.word)), '动作模板词命中须报出');
});

test('v161: REBIRTH/CUCKOLD 词表核心词覆盖', () => {
  for (const w of ['转世', '轮回', '前世的爱人', '万古前', '带着记忆重生', '转世归来']) {
    assert.ok(REBIRTH_TROPE_RE.test(w) || REBIRTH_TROPE_RE.test(`xx${w}xx`), `REBIRTH 词表须含「${w}」`);
  }
  assert.ok(CUCKOLD_TROPE_RE.some((re) => re.test('女主苏瑶心里一直装着万古前剑修的爱人，等他轮回归来')), '用户实报绿帽语序须命中');
  assert.ok(CUCKOLD_TROPE_RE.some((re) => re.test('女主却喜欢上了别人，一直等待他归来')), '等待别人归来须命中');
});

test('v161: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.18', `${p} 版本须为 1.5.0`);
  }
});
