// v1.4.124 回归测试
// 覆盖：灵感生成器"定制主角与剧情"建议质量——①提示词重写（空壳词不合格 + 逐字段
// 具体度标准 + 姓名反模板 + 金手指成长线风向）②路由分字段最小长度质量兜底
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v124';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let routesSrc, promptsSrc;

before(async () => {
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  promptsSrc = fs.readFileSync(path.join(__dirname, '../src/prompts.js'), 'utf8');
});

// ===== 1. 提示词重写 =====

test('v124: 建议提示词有空壳词不合格总标准', () => {
  const body = promptsSrc.match(/export const IDEAS_SUGGESTIONS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('空壳概括词'), '应有空壳词不合格总标准');
  assert.ok(body.includes('放映出画面'), '应有画面感要求');
});

test('v124: 冲突与开局候选要求展开句，枚举词只作方向轴', () => {
  const body = promptsSrc.match(/export const IDEAS_SUGGESTIONS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('方向词只能当轴，交付必须是展开句'), '冲突字段枚举词只能当轴');
  assert.ok(body.includes('不要写"身份冒充"'), '应有正反对照示例');
  assert.ok(body.includes('不要写"意外卷入"'), '开局字段应有反例对照');
});

test('v124: 逐字段具体度硬标准', () => {
  const body = promptsSrc.match(/export const IDEAS_SUGGESTIONS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('10-25 字的"处境化身份"'), '身份字段应要求处境化');
  assert.ok(body.includes('15-40 字的具体矛盾句'), '冲突字段应有字数与句式标准');
  assert.ok(body.includes('20-50 字的一句话主线'), '剧情走向应有主线三要素');
  assert.ok(body.includes('对抗双方 + 升级路径 + 终局指向'), '主线应含三要素');
});

test('v124: 金手指候选走成长线风向（v1.4.120 对齐）', () => {
  const body = promptsSrc.match(/export const IDEAS_SUGGESTIONS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('能力 + 成长线限制'), '金手指应写成长线限制');
  assert.ok(body.includes('等级/次数/冷却/解锁条件/可再生资源消耗'), '限制应走成长线');
  assert.ok(body.includes('严禁牺牲型代价（燃烧寿命/失去记忆/献祭情感）'), '应禁牺牲型代价');
  assert.ok(!/体系内超凡能力并带代价/.test(body), '旧版"并带代价"表述应移除');
});

test('v124: 姓名候选反模板', () => {
  const body = promptsSrc.match(/export const IDEAS_SUGGESTIONS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(body.includes('林风、叶尘、陈默'), '应禁公共模板名');
  assert.ok(body.includes('藏着性格或命运的钩子'), '名字应有记忆点要求');
});

// ===== 2. 路由质量兜底 =====

test('v124: 分字段最小长度过滤定义完整', () => {
  const m = routesSrc.match(/const MIN_LEN = \{([^}]+)\}/);
  assert.ok(m, '应定义 MIN_LEN 质量兜底');
  const obj = new Function(`return {${m[1]}}`)();
  assert.equal(obj.protagonistName, 2, '姓名下限 2 字');
  assert.equal(obj.protagonistIdentity, 6, '身份下限 6 字');
  assert.equal(obj.goldenFinger, 10, '金手指下限 10 字');
  assert.equal(obj.plotDirection, 12, '剧情下限 12 字');
  assert.equal(obj.coreConflict, 12, '冲突下限 12 字');
  assert.equal(obj.openingForm, 10, '开局下限 10 字');
  assert.ok(routesSrc.includes('.length >= minLen && x.length <= 80'), '数组候选应过滤过短项');
});
