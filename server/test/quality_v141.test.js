import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

test('v1.4.141 轴池措辞去引导化', () => {
  const idM = routesSrc.match(/const ID_TIERS = \[([\s\S]*?)\];/);
  assert.ok(idM, 'ID_TIERS 必须存在');
  assert.ok(idM[1].includes('严禁写成杂役/奴仆/奴隶/婢女/下人这类已写滥的方向'), '底层蛰伏档判例须去杂役化');
  const gfM = routesSrc.match(/const GF_PATTERNS = \[([\s\S]*?)\];/);
  assert.ok(gfM, 'GF_PATTERNS 必须存在');
  assert.ok(gfM[1].includes('严禁写成预知未来/预见/预言/窥探因果'), '推演复盘轴须去预知化');
  assert.ok(!gfM[1].includes('预演/回溯/窥探因果片段'), '旧预演措辞必须移除');
});

test('v1.4.141 axisBlock：写滥身份禁令 + 预知流禁令', () => {
  assert.ok(routesSrc.includes('【写滥身份禁令】'), 'axisBlock 必须有写滥身份禁令');
  assert.ok(routesSrc.includes('【预知流禁令】'), 'axisBlock 必须有预知流禁令');
  assert.ok(routesSrc.includes('知道未来就没有博弈'), '预知流禁令须说明悬念理由');
});

test('v1.4.141 预扫一：PRECOG_RE 与 SERVILE_ID_RE 检测', () => {
  const pM = routesSrc.match(/const PRECOG_RE = (\/[\s\S]+?\/);/);
  assert.ok(pM, 'PRECOG_RE 必须存在');
  // eslint-disable-next-line no-eval
  const PRECOG_RE = eval(pM[1]);
  for (const s of ['能预知明天发生的事', '预见未来的片段', '获得预言能力', '未卜先知', '梦见未来的画面', '窥探天机', '占卜吉凶', '掐指一算便知祸福']) {
    assert.ok(PRECOG_RE.test(s), `应命中：${s}`);
  }
  for (const s of ['复盘对手三年来的出招习惯，找出破绽', '从账册的墨迹深浅看出篡改痕迹', '推演对手下一步的走位——依据是他惯用的起手式']) {
    assert.ok(!PRECOG_RE.test(s), `不应误伤（复盘已知信息）：${s}`);
  }
  const sM = routesSrc.match(/const SERVILE_ID_RE = (\/[^/]+\/);/);
  assert.ok(sM, 'SERVILE_ID_RE 必须存在');
  // eslint-disable-next-line no-eval
  const SERVILE_ID_RE = eval(sM[1]);
  for (const s of ['宗门杂役', '府中奴仆', '矿场奴隶', '侯府婢女']) {
    assert.ok(SERVILE_ID_RE.test(s), `应命中：${s}`);
  }
  for (const s of ['当铺朝奉', '镖局趟子手', '暗桩线人']) {
    assert.ok(!SERVILE_ID_RE.test(s), `不应误伤：${s}`);
  }
  assert.ok(routesSrc.includes('seedAllowsPrecog'), '用户 seed 要求预知类设定时须放行');
  assert.ok(routesSrc.includes('seedAllowsServile'), '用户 seed 要求杂役类设定时须放行');
  assert.ok(/PRECOG_RE\.test\((?:isVillainTrans[^:]*:\s*)?gfBlobOf\(it\)\)/.test(routesSrc), '预知检测须作用于金手指字段');
  assert.ok(routesSrc.includes('SERVILE_ID_RE.test(idBlobOf(it))'), '杂役检测须作用于身份字段');
  assert.ok(routesSrc.includes('当铺朝奉的鉴宝眼力'), '杂役 reason 须给出替代判例');
});

test('v1.4.141 评审系统提示词 logic 维：预知流与写滥身份判定', () => {
  const logicM = promptsSrc.match(/- logic 常理逻辑：[^\n]+/);
  assert.ok(logicM, 'logic 维度定义存在');
  assert.ok(logicM[0].includes('预知未来/预见/预言/未卜先知/占卜/窥探天机"类预知流设定'), 'logic 须含预知流判定');
  assert.ok(logicM[0].includes('杂役/奴仆/奴隶/婢女/下人类写滥底层身份'), 'logic 须含写滥身份判定');
});

test('v1.4.141 rewritePrompt：预知流与写滥身份禁令', () => {
  const m = routesSrc.match(/const rewritePrompt = `[\s\S]{0,2400}?\`;/);
  assert.ok(m, 'rewritePrompt 存在');
  const src = m[0];
  assert.ok(src.includes('严禁预知流金手指'), '重写任务须含预知流禁令');
  assert.ok(src.includes('主角身份严禁写成杂役/奴仆/奴隶/婢女/下人类写滥底层身份'), '重写任务须含写滥身份禁令');
});
