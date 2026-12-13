import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  detectConceptViolations, FEMALE_INTIMATE_TROPE_RE, PROTAG_EXEMPT_SRC,
  buildEmotionPoisonBlock, buildConceptFidelityRule
} from '../src/prompts.js';
import { toolRegistry, verifyRemoval, removalError } from '../src/tools.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');

// v1.5.0（用户实报+明令全局禁止）：
// 1. 总管修改设定换说法绕过（"万古前剑修"改成"念念不忘/故交"）——删除验证机制
// 2. 授权五次设定没真正修改——remove_keywords 机械验证零残留
// 3. 用户明令全局禁止：女主不得有并肩而行/并肩作战/故交/挚友/念念不忘等亲密异性关系

test('v162: verifyRemoval 删除验证（换说法残留即拒）', () => {
  // 关键词残留
  const residue = verifyRemoval('女主心中对万古前的剑修念念不忘，那是她多年的故交', ['万古前', '剑修']);
  assert.deepEqual(residue, ['万古前', '剑修'], '残留词须全部报出');
  // 彻底删除通过
  assert.deepEqual(verifyRemoval('女主与主角相识于微末，一路相知相守', ['万古前', '剑修']), [], '零残留须通过');
  // 单字关键词跳过（误伤率高）
  assert.deepEqual(verifyRemoval('书中写到了剑', ['剑']), [], '单字关键词须跳过');
  // 错误信息带修正指引
  const err = removalError(residue, '灵感想法');
  assert.ok(err.error.includes('删除不彻底'), '错误信息须含失败原因');
  assert.ok(err.error.includes('万古前'), '错误信息须含残留词');
  assert.ok(err.error.includes('禁止换一种说法保留'), '错误信息须含换说法禁令');
});

test('v162: 三个写类工具接入 remove_keywords 验证', () => {
  const t = serverSrc('tools.js');
  for (const name of ['update_concept', 'update_outline', 'update_character']) {
    const seg = t.slice(t.indexOf(`${name}: {`), t.indexOf(`${name}: {`) + 2600);
    assert.ok(seg.includes('remove_keywords'), `${name} schema 须含 remove_keywords`);
    assert.ok(seg.includes('verifyRemoval'), `${name} executor 须接入删除验证`);
  }
  // 工具注册表可执行验证函数
  assert.equal(typeof toolRegistry.update_concept.executor, 'function', 'update_concept 须注册');
});

test('v162: 全局亲密异性关系检测（不依赖灵感否定语境）', () => {
  // 用户实报词全命中：并肩而行/并肩作战/故交/挚友/念念不忘
  const cases = [
    '女主苏瑶与少年剑客并肩作战多年，是她多年的挚友',
    '女主心里对那位故交念念不忘',
    '女主与青梅竹马一同长大',
    '女主与男性挚友并肩而行闯荡江湖'
  ];
  for (const text of cases) {
    const hits = FEMALE_INTIMATE_TROPE_RE.some((re) => re.test(text));
    assert.ok(hits, `须命中：「${text.slice(0, 20)}…」`);
  }
  // 方案层全局检测（灵感无否定语境也拦截）
  const issues = detectConceptViolations('废柴逆袭文', { chapters: [{ summary: '女主对故人念念不忘，那是她多年故交' }] });
  assert.ok(issues.some((i) => /亲密异性关系/.test(i)), '全局检测须报出（无否定语境灵感）');
  // 主角同句放行（并肩对象是主角不违规）
  const ok = detectConceptViolations('废柴文', { chapters: [{ summary: '女主与主角并肩作战，心里只有主角' }] });
  assert.equal(ok.length, 0, '主角同句须放行');
});

test('v162: 情感铁律全局注入（骨架/细纲/正文/总管四层）', () => {
  const prompts = serverSrc('prompts.js');
  assert.ok(buildEmotionPoisonBlock().includes('并肩而行的男伴'), '铁律块须含并肩男伴禁令');
  assert.ok(buildEmotionPoisonBlock().includes('故交'), '铁律块须含故交禁令');
  assert.ok(buildConceptFidelityRule('轻松种田文').includes('情感毒点全局铁律'), '骨架层（保真规则）须无条件注入铁律');
  // 正文层：buildChapterSystem 无条件追加
  assert.ok(/sys \+= buildEmotionPoisonBlock\(.*\);/.test(prompts), '正文层须无条件注入铁律');
  // 细纲层：在线版+续跑版
  const routes = serverSrc('routes.js');
  const beatInjections = (routes.match(/PLAN_BEATS_SYSTEM [^+]*\+ [^\n]*buildEmotionPoisonBlock\(.*\)/g) || []).length;
  assert.ok(beatInjections >= 4, `细纲层（在线主调/重试/续跑两版）须注入铁律（实际 ${beatInjections} 处）`);
  // 正文兜底扫描
  assert.ok(/作者明令禁止女主亲密异性关系，正文却出现/.test(routes), '正文层须有全局兜底扫描');
  // 细纲重试后复扫
  assert.ok(/复扫：重试版仍含毒点\/亲密异性关系则不采纳/.test(routes), '细纲重试后须复扫');
  // 总管系统提示
  assert.ok(/情感毒点全局立场/.test(routes), '总管系统提示须含全局情感立场');
  assert.ok(/并肩而行、并肩作战、故交、挚友、念念不忘/.test(routes), '总管提示须含用户原话词表');
});

test('v162: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.22', `${p} 版本须为 1.5.0`);
  }
});
