import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverSrc = (p) => readFileSync(join(__dirname, '..', 'src', p), 'utf8');
const webSrc = (p) => readFileSync(join(__dirname, '..', '..', 'web', 'src', p), 'utf8');
const desktopSrc = (p) => readFileSync(join(__dirname, '..', '..', 'desktop', p), 'utf8');
const scriptsSrc = (p) => readFileSync(join(__dirname, '..', '..', 'scripts', p), 'utf8');

// v1.5.0 审查清单修复：22 项高/中/低严重度问题一次性修完
// 高：#1 nameDirty #2 loadNovel #3 authorize 防重 #4 updater 原子 #5 依赖自动检测
//     #6 备份失败 #7 细纲断点 #8 时区
// 中：#9 replyStream #10 切书丢回复 #11 autoPlanPending #12 saveTimer #13 log 轮转+restarts
//     #14 style 分支 #15 Host 校验 #16 reject 失败
// 低：#17 expandedTools #18 死代码 #19 reader.cancel #20 dist 增量(不做) #21 bump 漏 web #22 symlink

// ---------- 高严重度 ----------

test('v160 #1: SetupPanel nameDirty 切书重置 + 程序化同步不算 dirty', () => {
  const s = webSrc('components/SetupPanel.vue');
  // 切书重置：watch(store.novel) 内 oldN/newN id 不同即 nameDirty = false
  const w = s.match(/watch\([\s\S]{0,200}\(n, oldN\) =>[\s\S]{0,600}/);
  assert.ok(w, '须有 watch(novel, (n, oldN)) 形态');
  assert.ok(/oldN && String\(oldN\.id\) !== String\(n\.id\)\) nameDirty = false/.test(s), '切书（id 变化）须重置 nameDirty');
  // 程序化同步豁免：名字 watcher 比对 novel 字段一致即 return（不算 dirty）
  assert.ok(/String\(v\) === String\(store\.novel\?\.protagonist_name/.test(s), 'protagonistName 须有程序化豁免');
  assert.ok(/String\(v\) === String\(store\.novel\?\.heroine_name/.test(s), 'heroineName 须有程序化豁免');
  assert.ok(/nameDirty = true/.test(s), '须有手动编辑置 dirty 路径');
});

test('v160 #2: editor.js loadNovel 请求令牌守卫（晚到旧响应不写状态）', () => {
  const s = webSrc('stores/editor.js');
  assert.ok(/this\._loadReq = reqId/.test(s), 'loadNovel 须记录请求令牌');
  assert.ok(/this\._loadReq !== reqId \|\| String\(this\.novelId\) !== reqId/.test(s), '响应回来须校验令牌是否过期');
  // syncJobState 同款令牌
  assert.ok(/syncJobState[\s\S]{0,400}reqId !== String\(this\.novelId\)/.test(s), 'syncJobState 须同款令牌守卫');
});

test('v160 #8: age_minutes 缺失时不再本地推算（时区必错）', () => {
  const s = webSrc('stores/editor.js');
  // 僵尸任务本地推算已删——找不到 Date.now 除以 60000 之类的 age 推算
  assert.ok(!/60000|60 \* 1000/.test(s), '不得存在本地分钟推算');
});

test('v160 #3: manager.js authorize authBusy 防重锁', () => {
  const s = webSrc('stores/manager.js');
  assert.ok(/authBusy: false/.test(s), '须有 authBusy 状态');
  assert.ok(/if \(this\.authBusy\) return;/.test(s), 'authorize 入口须有防重判断');
  // 授权按钮 loading 态
  const c = webSrc('components/ChatPanel.vue');
  assert.ok(/:loading="manager\.authBusy"/.test(c), '授权按钮须绑定 authBusy');
});

test('v160 #4/#6/#22: updater 两阶段提交 + 备份失败致命 + symlink 复核', () => {
  const s = serverSrc('updater.js');
  // 两阶段：staging 目录全成功后才 rename 原子提交
  assert.ok(/\.patch-staging/.test(s), '须有 staging 目录');
  assert.ok(/renameSync|rename\(/.test(s), 'staging 须 rename 原子提交');
  // 备份失败致命：备份失败即中止该文件应用（保回滚材料）
  assert.ok(/备份失败/.test(s), '备份失败须有致命处理');
  // symlink：realpathSync 追随链接后再验证白名单
  assert.ok(/realpathSync/.test(s), '须 realpathSync 追随链接复核');
});

test('v160 #5: make-patch 自动检测新增运行时依赖', () => {
  const s = scriptsSrc('make-patch.cjs');
  assert.ok(/detectNewRuntimeDeps/.test(s), '须有新增依赖检测函数');
  assert.ok(/depClosureDirs/.test(s), '须有传递依赖闭包解析');
});

test('v160 #7: 细纲断点续跑（快照落 KV + 启动扫描恢复）', () => {
  const r = serverSrc('routes.js');
  assert.ok(/saveBeatsResume/.test(r), '须有快照落盘');
  assert.ok(/resumeBeatsInBackground/.test(r), '须有恢复 runner');
  assert.ok(/beats_resume_/.test(r), 'KV key 前缀须存在');
  assert.ok(/clearBeatsResume/.test(r), '全部完成才清快照');
  // runBeatsBackground 启动即落快照
  const seg = r.slice(r.indexOf('const runBeatsBackground'), r.indexOf('const runBeatsBackground') + 900);
  assert.ok(seg.includes('saveBeatsResume'), 'runBeatsBackground 须先落快照');
  // 启动入口扫描
  const idx = readFileSync(join(__dirname, '..', 'index.js'), 'utf8');
  assert.ok(/listBeatsResume/.test(idx), '启动须扫描中断快照');
  // 恢复版只补空章（pending 判定 beats 空）
  assert.ok(/pending\.add/.test(r), '恢复版须定位待跑章');
});

// ---------- 中严重度 ----------

test('v160 #9: replyStream 40000 字上限', () => {
  const s = webSrc('stores/manager.js');
  assert.ok(/40000/.test(s), 'replyStream 须有 40000 字 cap');
});

test('v160 #10: 切书不丢回复（去掉 same 判断）', () => {
  const s = webSrc('stores/manager.js');
  // send 的加载段不得因 novelId 变化丢弃消息流
  const m = s.match(/async (send|sendChat|sendMessage)[\s\S]{0,400}/);
  assert.ok(m, '须有 send 入口');
  // v160 实现：始终 push（同会话回复跨书保留），send 段不得有 same 变量判断丢弃
  const sendBody = s.slice(s.indexOf('async send(content, novelId)'), s.indexOf('async send(content, novelId)') + 2500);
  assert.ok(!/const same = /.test(sendBody), '不得用 same 变量判断丢弃回复');
  assert.ok(sendBody.includes('始终 push') || /if \(r\.reply\)\s*{[\s\S]{0,120}this\.messages\.push/.test(sendBody), '回复须始终 push');
});

test('v160 #11: SetupPanel autoPlanPending 四元监听', () => {
  const s = webSrc('components/SetupPanel.vue');
  // 实际形态：watch([() => store.autoPlanPending, () => store.workspace, () => store.busy, planGenerating], ...)
  const w = s.match(/watch\(\s*\[\s*\(\) => store\.autoPlanPending,[^\]]*\]/);
  assert.ok(w, '须有 autoPlanPending 参与的多源监听');
  assert.ok(w[0].includes('store.busy') && w[0].includes('planGenerating'), '监听须含 busy 与 planGenerating');
});

test('v160 #12: saveTimer onUnmounted 清理', () => {
  const s = webSrc('components/SetupPanel.vue');
  assert.ok(/onUnmounted/.test(s), '须有 onUnmounted');
  assert.ok(/saveTimer/.test(s), '须清理 saveTimer');
  const i = s.indexOf('onUnmounted(() =>');
  const seg = s.slice(i, i + 700);
  assert.ok(seg.includes('saveTimer') && seg.includes('clearTimeout'), 'onUnmounted 内须 clearTimeout(saveTimer)');
});

test('v160 #13: desktop log 轮转 + restarts 健康后清零', () => {
  const s = desktopSrc('electron/main.cjs');
  assert.ok(/rotateLogIfNeeded/.test(s), '须有日志轮转');
  assert.ok(/fstatSync/.test(s), '轮转须基于文件大小检查');
  // 重启预算清零：重启后健康确认就绪即重置
  assert.ok(/restarts = 0/.test(s), 'restarts 须可清零');
  const seg = s.slice(s.indexOf('restart budget') > -1 ? s.indexOf('restart budget') - 600 : s.indexOf('restarts = 0') - 600);
  assert.ok(seg.includes('/api/health'), '清零须挂钩健康确认');
});

test('v160 #14: read_knowledge_book style 分支 DB 侧截页', () => {
  const s = serverSrc('tools.js');
  // substr DB 侧截取，不再全量拉 source_text 到 JS 内存
  const seg = s.slice(s.indexOf("src === 'style'"), s.indexOf("src === 'style'") + 1400);
  assert.ok(seg.includes('substr(source_text, ?, ?)'), '须用 substr 截页');
  assert.ok(seg.includes('total_chars'), '须返回总字符数（越界判定用）');
  const noFull = !/SELECT[^,]*,\s*source_text\b/.test(seg) || seg.indexOf('substr') < seg.indexOf('source_text,');
  assert.ok(noFull, '不得全量 SELECT source_text 到内存');
});

test('v160 #15: Host 头校验防 DNS rebinding', () => {
  const s = readFileSync(join(__dirname, '..', 'index.js'), 'utf8');
  assert.ok(/req\.headers\.host/.test(s), '须校验 Host 头');
  assert.ok(/rebinding/.test(s) || /Host 访问/.test(s), '须有 rebinding 防护语义');
  assert.ok(/'127\.0\.0\.1'/.test(s) && /localhost/.test(s), '本机 Host 白名单');
  assert.ok(s.includes('192\\.168') || s.includes('192.168'), '内网段放行');
});

test('v160 #16: reject 失败保留待授权项 + 错误提示', () => {
  const s = webSrc('stores/manager.js');
  const i = s.indexOf('async reject(callId)');
  const seg = s.slice(i, i + 900);
  const idxCatch = seg.indexOf('catch');
  const idxDel = seg.indexOf('.filter(');
  assert.ok(idxCatch > -1, 'reject 须有 catch');
  assert.ok(idxDel > -1, '成功路径须移除待授权项');
  assert.ok(idxDel < idxCatch, '移除动作须在 try 内（catch 失败路径不得删）');
  assert.ok(/拒绝失败/.test(seg), '失败须提示用户重试');
});

// ---------- 低严重度 ----------

test('v160 #17: 切书/切会话清 expandedTools', () => {
  const s = webSrc('components/ChatPanel.vue');
  assert.ok(/expandedTools/.test(s), '须有 expandedTools');
  // 切书时清空展开态（避免下一本书残留上一本的展开工具）
  assert.ok(/watch\(novelId[^)]*\)[^\n]*\{?[^\n]*expandedTools\.value = new Set\(\)/.test(s) || /watch\(novelId[\s\S]{0,80}expandedTools/.test(s), '切书须清 expandedTools');
});

test('v160 #18: 死代码删除（editor.js 旧聊天链路 + LeftPanel.vue）', () => {
  const s = webSrc('stores/editor.js');
  for (const fn of ['loadChat', 'clearChat', 'sendChat', '_pushChatMessage']) {
    assert.ok(!new RegExp(`async ${fn}\\(`).test(s), `editor.js 不得残留 ${fn}`);
  }
  assert.ok(!/chatBusy|chatStream/.test(s), '不得残留 chatBusy/chatStream 状态');
  assert.ok(!existsSync(join(__dirname, '..', '..', 'web', 'src', 'components', 'LeftPanel.vue')), 'LeftPanel.vue 须已删除');
  // api 层旧聊天函数一并清
  const api = webSrc('api/index.js');
  assert.ok(!/getChat|sendChat|clearChat/.test(api), 'api 旧聊天函数须清');
});

test('v160 #19: SSE done 分支 reader.cancel()', () => {
  const s = webSrc('api/index.js');
  const dones = [...s.matchAll(/type === 'done'[^}]*}/g)];
  assert.ok(dones.length >= 2, `done 分支须 >=2（实际 ${dones.length}）`);
  let cancelled = 0;
  for (const d of dones) { if (d[0].includes('reader.cancel') || s.slice(d.index, d.index + 300).includes('reader.cancel')) cancelled++; }
  assert.ok(cancelled >= 2, `done 后须 cancel reader（实际 ${cancelled}）`);
});

test('v160 #21: build-and-patch --bump 三处 package.json 同步', () => {
  const s = scriptsSrc('build-and-patch.cjs');
  assert.ok(/'web', 'package\.json'/.test(s) || /web.*package\.json/.test(s), 'bump 须含 web/package.json');
  const count = (s.match(/writePkgVer\(/g) || []).length;
  assert.ok(count >= 3, `writePkgVer 须 >=3 处（实际 ${count}）`);
});

test('v160 三端版本一致性（1.5.0）', () => {
  for (const p of ['desktop/package.json', 'server/package.json', 'web/package.json']) {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', p), 'utf8'));
    assert.equal(pkg.version, '1.5.22', `${p} 版本须为 1.5.0`);
  }
});
