import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const rootFile = (p) => readFileSync(join(__dirname, '..', '..', p), 'utf8');

// v1.4.157（用户实报"更新 1.4.154 补丁后软件打不开"）：
// 补丁只打包 server/src 变更不带 node_modules，1.4.154 新引入的 opencc-js
// 在用户机器上缺失——t2s.js 顶层 ESM import 启动即崩（ERR_MODULE_NOT_FOUND，
// 内置服务 code=1，日志实锤）。双修复：①t2s.js 改 createRequire 惰性加载，
// 缺包时静默降级返回原文（软件永远可启动）；②补丁器把运行时依赖打进补丁。
test('v157: t2s.js 不得顶层 import opencc-js（缺包即崩）', () => {
  const t2s = serverSrc('t2s.js');
  assert.ok(!/^import\s+OpenCC\s+from\s+'opencc-js'/m.test(t2s),
    '严禁顶层 import opencc-js——用户机器缺包时 ESM 启动即崩（ERR_MODULE_NOT_FOUND）');
  assert.ok(/createRequire\(import\.meta\.url\)/.test(t2s), '须用 createRequire 惰性加载');
  assert.ok(/req\('opencc-js'\)/.test(t2s), '首次转换时才 require');
  assert.ok(/loadFailed/.test(t2s), '缺包须标记降级（不再重试，转换退化为原文透传）');
  // 惰性求值验证：模块加载在缺包环境也必须成功（行为级）
  assert.ok(/if \(!cvt\) return text;/.test(t2s), '转换器不可用时须返回原文');
});

test('v157: t2s 模块在缺包环境下可正常加载且降级（行为级）', async () => {
  // 临时目录模拟用户机器：src 拷贝到无 node_modules 环境
  const { mkdtempSync, cpSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'bootfix-'));
  try {
    cpSync(join(__dirname, '..', 'src'), join(dir, 'src'), { recursive: true });
    // 在无 opencc-js 的目录里加载 t2s.js：不得抛错
    const m = await import(join(dir, 'src', 't2s.js'));
    assert.strictEqual(m.toSimplified('蕭炎林動鬥破蒼穹'), '蕭炎林動鬥破蒼穹',
      '缺包时须静默返回原文（软件可启动）');
    assert.strictEqual(m.toSimplified('普通简体文本'), '普通简体文本', '非繁体文本原样透传');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('v157: 补丁器须把运行时依赖打进补丁（node_modules 补洞）', () => {
  const patcher = rootFile('scripts/make-patch.cjs');
  assert.ok(/const RUNTIME_DEPS = \['opencc-js'\];/.test(patcher),
    '须声明运行时依赖清单（opencc-js）');
  assert.ok(/collectRuntimeDeps\(rels/.test(patcher), '收集流程须调用依赖打包');
  // v1.5.0（审查 #5）：自动检测新增运行时依赖（git diff package.json）
  assert.ok(/detectNewRuntimeDeps/.test(patcher), 'v160 须自动检测新增运行时依赖');
  assert.ok(/readme|changelog/.test(patcher), '须过滤 README/CHANGELOG 等非运行物');
});

test('v157: 版本号 bump 到 1.5.0', () => {
  for (const p of ['../package.json', '../../web/package.json', '../../desktop/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, p), 'utf8'));
    assert.strictEqual(pkg.version, '1.5.19', `${p} 版本须为 1.5.0`);
  }
});
