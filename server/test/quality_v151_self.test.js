import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  listSourceFiles, resolveSrcSafe, getPendingPatch, applySelfPatch, runSelfModify
} from '../src/self_upgrade.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const toolsSrc = readFileSync(join(__dirname, '..', 'src', 'tools.js'), 'utf8');
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const suSrc = readFileSync(join(__dirname, '..', 'src', 'self_upgrade.js'), 'utf8');

// v1.4.151 总管自我升级（用户需求：聊需求 → 总管改代码生成补丁 → 自己应用更新重启）。
// 治理：改（self_modify）与装（apply_self_upgrade）两次授权分离 + 机械护栏
test('v151: 总管自我升级工具注册与授权分离', () => {
  for (const name of ['self_modify', 'apply_self_upgrade']) {
    assert.ok(toolsSrc.includes(`${name}: {`), `${name} 工具须注册`);
    const seg = toolsSrc.slice(toolsSrc.indexOf(`${name}: {`), toolsSrc.indexOf('web_search: {'));
    assert.ok(/needsAuth: true/.test(seg), `${name} 须为写类需授权`);
  }
  assert.ok(toolsSrc.includes('runSelfModify(instructions, target_files)'), 'self_modify executor 须接改码入口');
  assert.ok(toolsSrc.includes('await applySelfPatch()'), 'apply_self_upgrade executor 须接应用入口');
  // 应用成功后 exit 43 重启（与 /update/restart 同款退出码，Electron 检测后 relaunch）
  assert.ok(/apply_self_upgrade[\s\S]{0,500}process\.exit\(43\)/.test(toolsSrc), '应用成功须触发重启退出码');
  // 提示词：工具清单 14/15 + 行为准则 8（改与装两次授权 + 范围限制告知）
  assert.ok(routesSrc.includes('14. self_modify（写类·需授权）'), '工具清单须含 self_modify');
  assert.ok(routesSrc.includes('15. apply_self_upgrade（写类·需授权）'), '工具清单须含 apply_self_upgrade');
  assert.ok(routesSrc.includes('你拥有软件自我升级能力'), '行为准则须声明升级能力');
  assert.ok(routesSrc.includes('改与装是两次独立授权'), '须声明两次授权分离');
  assert.ok(routesSrc.includes('只支持后端小文件（≤500 行）改动'), '须主动告知范围限制');
});

test('v151: 自我升级安全护栏（路径/行数上限/语法校验/暂存不应用）', () => {
  // 路径安全：只放 server/src 内的 .js，禁穿越/非 js
  assert.ok(resolveSrcSafe('updater.js'), 'src 内 js 须放行');
  assert.equal(resolveSrcSafe('../../etc/passwd'), null, '路径穿越须拒绝');
  assert.equal(resolveSrcSafe('../db.sqlite'), null, '非 js 须拒绝');
  assert.equal(resolveSrcSafe(''), null, '空路径须拒绝');
  // 行数上限：routes.js 超限会被拒（runSelfModify 内 MAX_FILE_LINES=500）
  assert.ok(/const MAX_FILE_LINES = 500/.test(suSrc), '行数上限须为 500');
  const files = listSourceFiles();
  const routes = files.find((f) => f.rel === 'routes.js');
  assert.ok(routes && routes.lines > 500, 'routes.js 须超限（护栏有对象）');
  // 逐文件 node --check 语法校验存在
  assert.ok(/syntaxCheck/.test(suSrc) && /'--check'/.test(suSrc), '产出文件须过 node --check');
  // 补丁只暂存（settings 表），应用是另一个入口
  assert.ok(/setSetting\(pendingKey\(\), JSON\.stringify\(patch\)\)/.test(suSrc), '补丁须暂存而非直接应用');
  // 空态：无暂存补丁时应用须明确报错
  assert.equal(getPendingPatch(), null, '默认无暂存补丁');
});

test('v151: runSelfModify 输入校验（空需求/无 LLM 配置）', async () => {
  const r1 = await runSelfModify('   ', []);
  assert.ok(r1.ok === false && /需求描述不能为空/.test(r1.error), '空需求须拒绝');
  const r2 = await runSelfModify('把 updater.js 的备份逻辑改成原子写', []);
  // 无 LLM 配置时须拒绝；有配置时 target_files 点名超限文件（routes.js）也须被行数护栏拦下
  if (r2.ok === false) {
    assert.ok(/尚未配置大模型|超过 500 行上限/.test(r2.error), '须给出明确拒绝原因');
  } else {
    assert.ok(r2.pending === true, '成功时补丁仅暂存');
  }
});
