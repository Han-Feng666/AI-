// v1.4.150 万物通灵门与主角行当轴测试。
// 用户实报：①玄幻/灵异生成的金手指都是"能听见物品的声音或读取它的记忆"；
// ②主角身份基本一模一样（市场每本书的主角身份行当都不同）。
// 根因：MYSTICAL_CARRIER_RE 的器物通灵词只拦现实向题材，超凡勾选下空档敞开，
// 且 IDEAS_SUGGESTIONS_SYSTEM 的金手指示例本身就是"听见遗物的最后一句话"——
// 提示词在亲自教模型写听物类金手指。身份同质的根因：档位轴只管社会位置高低，
// 具体身份仍收敛在同一批边缘行当（守夜/守墓/摆摊）。
// 治理：GF_OBJECT_VOICE_RE 机械门（万物通灵型）+ 引导源示例替换 + 行当圈层轴。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GF_OBJECT_VOICE_RE, GF_DEBT_RE } from '../src/prompts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = readFileSync(join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

test('v150: 万物通灵型金手指门命中实报文本、不误伤共生伙伴与市场金手指', () => {
  // 用户实报核心形态 + 泛物品通灵变体
  for (const t of [
    '金手指是能听见物品的声音，任何器物都会向他诉说',
    '他能听见遗物诉说自己的往事',
    '触碰古董就能读取它的记忆，看见它经历的百年',
    '能听见死物的心声',
    '万物有灵，皆可与之对话',
    '拥有沟通万物的能力',
    '能听见器物的低语'
  ]) {
    assert.ok(GF_OBJECT_VOICE_RE.test(t), `万物通灵应命中：${t.slice(0, 20)}`);
  }
  // 合法形态：特定共生伙伴（共生增幅型）/ 白得+滚雪球型 / 御兽
  for (const t of [
    '与剑灵结契，剑灵替他挡下致命一击，磨合越深剑意越强',
    '契约妖兽可心意相通，随境界解锁新技能',
    '签到获得至尊骨，骨内传承自会升级',
    '面板数值每日结算，行为可结算为熟练度直接加点',
    '摸清对手的习惯破绽，用信息差在局里占先'
  ]) {
    assert.ok(!GF_OBJECT_VOICE_RE.test(t), `不应误伤合法金手指：${t.slice(0, 20)}`);
  }
});

// v1.4.150 补丁期实报回归（1.4.149/150 后生成）：负债型用当铺隐喻规避词表
// （金手指字段写"债运/还本付息"，"逐期翻倍"藏 hook）；弱点透视用无前缀动词
// 形态规避（"规则漏洞无所遁形"/"弱点统计"）——两门扩词 + 负债/自损门扩扫 hook。
test('v150: 负债型当铺隐喻与弱点透视无前缀形态回归被拦', () => {
  const idea1GF = '通宝血脉：可对自身开当票透支修为、灵识、商机直觉；每张当票会引一笔债运上门，按期完成套利交易还本付息才消账，账期三日、返息一倍';
  const idea1Hook = '血脉里藏着一张活当铺：可向天地透支修为与商机，利息逐期翻倍';
  assert.ok(GF_DEBT_RE.test(idea1GF), '当票/债运/还本付息/账期形态必须命中负债门');
  assert.ok(GF_DEBT_RE.test(idea1Hook), '利息逐期翻倍必须命中负债门（hook 字段）');
  for (const t of ['开当票透支灵运', '返息一倍', '那笔他付不起的账找上门']) {
    assert.ok(GF_DEBT_RE.test(t), `负债变体应命中：${t}`);
  }
  for (const t of ['每日结算面板，行为结算为熟练度', '账房先生管账，账目分明', '签到获得至尊骨']) {
    assert.ok(!GF_DEBT_RE.test(t), `不应误伤：${t}`);
  }
  // 弱点透视无前缀形态（创意三"弱点统计"/创意二"规则漏洞无所遁形"）
  const weaknessSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
  const wm = weaknessSrc.match(/const WEAKNESS_RE = new RegExp\(\[([\s\S]*?)\]\.join/);
  assert.ok(wm, 'WEAKNESS_RE 必须存在');
  const WEAKNESS_RE = eval(`new RegExp([${wm[1]}].join('|'))`);
  for (const t of ['规则漏洞在他面前无所遁形', '面板解锁弱点统计模块', '对手要害尽收眼底']) {
    assert.ok(WEAKNESS_RE.test(t), `无前缀透视形态应命中：${t}`);
  }
  assert.ok(!WEAKNESS_RE.test('靠观察摸清对手的习惯破绽'), '观察渐进获取不应误伤');
  // 负债/自损门扩扫 hook+logline（gfFullBlobOf）
  assert.ok(routesSrc.includes('const gfFullBlobOf = (it) => [gfBlobOf(it), it?.hook, it?.logline].join(\' \');'),
    '负债/自损门必须扩扫 hook 与 logline（措辞藏在钩子字段）');
  assert.ok(routesSrc.includes('GF_DEBT_RE.test(gfFullBlobOf(it))'), '负债门须用 gfFullBlobOf');
  assert.ok(routesSrc.includes('scanGfSelfMaim(gfFullBlobOf(it))'), '自损门须用 gfFullBlobOf');
});

// 评审提示词补死法预告棋盘流与被动躺平人设判据（创意三碑文死法/创意二只想躺平）
test('v150: 评审可判死法预告棋盘流与被动躺平人设', () => {
  const review = promptsSrc.match(/export const IDEAS_QUALITY_REVIEW_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(review.includes('碑文写死法'), '评审须能判死法预告棋盘流');
  assert.ok(review.includes('只想躺平'), '评审须能判被动躺平人设');
});

// v1.4.150 用户实报：仿写《穷鬼的上下两千年》（长生流）勾"穿越/架空/历史"，
// 想法框明确写长生不死，却被穿越分支硬锁"现代知识/复式记账"池导致跑题。
// 修复：① 勾架空或想法框要超凡时穿越分支放行；② 长生流专用金手指轴注入池首；
// ③ 想法框点名元素优先于槽位分配；④ 灵感页勾选的知识库直通注入（点名优先于题材自动匹配）
test('v150: 长生流仿写不被穿越分支锁进现代知识池且知识库勾选直通', () => {
  assert.ok(routesSrc.includes('const seedWantsSuperpower = /长生|不死|不老|永生|见证'), '须有想法框超凡意图检测');
  assert.ok(routesSrc.includes("!seedWantsSuperpower && !isVillainTrans && !genreList.some((g) => g.includes('架空'))"),
    '勾架空或想法框要超凡或穿书反派时穿越分支必须放行（架空世界允许超凡）');
  assert.ok(routesSrc.includes("seedWantsSuperpower && !isSystem && /长生|不死|不老|永生|见证/.test(seed)"),
    '想法框点名长生流时须注入长生专用金手指轴');
  assert.ok(routesSrc.includes('长生不死（时间尺度优势'), '长生轴必须含时间尺度优势措辞');
  assert.ok(routesSrc.includes('用户点名元素优先于槽位分配'), '槽位分配必须为想法框点名元素让路');
  // 知识库直通：/ideas 接收勾选参数 + getKnowledgeByIds 精确取回 + 勾选优先题材自动匹配
  assert.ok(routesSrc.includes('const knowledgeIdsParam = (req.body || {}).knowledgeCorpusIds'),
    '/ideas 必须接收 knowledgeCorpusIds 参数');
  assert.ok(routesSrc.includes('getKnowledgeByIds(knowledgeIdsArr)'), '勾选知识库须按 id 直通取回');
  assert.ok(routesSrc.includes('!checkedKnowledge.some((c) => c.id === r.id)'), '自动匹配须去重勾选项');
  const ks = readFileSync(join(__dirname, '..', 'src', 'knowledge_store.js'), 'utf8');
  assert.ok(ks.includes('export function getKnowledgeByIds'), 'knowledge_store 须导出 getKnowledgeByIds');
  assert.ok(ks.includes("WHERE id IN (${placeholders}) AND status = 'learned'"), '直通取回须过滤未学完的库');
  // 前端灵感页须有知识库勾选 UI 并传参
  const ig = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'InspirationGenerator.vue'), 'utf8');
  assert.ok(ig.includes('toggleKnowledgeLib'), '灵感页须有知识库勾选交互');
  assert.ok(ig.includes('knowledgeCorpusIds: knowledgeIds.value'), '灵感页生成时须传知识库勾选');
});

// v1.4.150 用户实报：白起 16 岁没读过书没学过却对带兵打仗/操练阵型无师自通、
// 一眼看穿所有阵型破绽——违反常识因果；超凡题材金手指"更是变态"（无师自通/全知/开局碾压）。
// 修复：无师自通机械门 + 弱点透视门扩扫 hook/logline + 历史题材优势池分轨 + 弱起步铁律
test('v150: 无师自通门与历史题材分轨拦"能力无来源"式金手指', () => {
  assert.ok(routesSrc.includes('const UNTAUGHT_RE = /无师自通'), '须有无师自通门正则');
  assert.ok(routesSrc.includes('seedAllowsUntaught'), '无师自通门须有用户放行开关');
  assert.ok(routesSrc.includes('UNTAUGHT_RE.test(gfFullBlobOf(it))'), '无师自通门须扫金手指+hook+logline');
  // 弱点透视门与负债门同步扩扫 hook/logline（"一眼看穿阵型破绽"写在钩子字段绕过了 v149 门）
  assert.ok(routesSrc.includes('WEAKNESS_RE.test(gfFullBlobOf(it))'), '弱点透视门须用 gfFullBlobOf');
  // 历史题材分轨：兵法天赋+实战磨砺型优势池，杜绝现代现实池逼出"无师自通"
  assert.ok(routesSrc.includes('isHistory && !isTransmigration'), '历史题材须有分轨判定');
  assert.ok(routesSrc.includes('兵法天赋与实战磨砺'), '历史优势池须是天赋+苦练型');
  assert.ok(routesSrc.includes('庙算先机'), '历史优势池须覆盖庙算/识人/纵横等历史生态');
  // 正则行为校准：实报文本命中、合法能力来源放行
  const um = routesSrc.match(/const UNTAUGHT_RE = (\/.*\/);/);
  assert.ok(um, 'UNTAUGHT_RE 须可提取');
  const UNTAUGHT_RE = eval(um[1]);
  for (const t of [
    '没读过书也没有学习过，却对带兵打仗、操练阵型无师自通',
    '无师自通，天生就会排兵布阵',
    '从未学过兵法却能一眼看穿所有阵型的破绽',
    '未经传授自然通晓兵法'
  ]) {
    assert.ok(UNTAUGHT_RE.test(t), `无师自通应命中：${t}`);
  }
  for (const t of [
    '读过兵书，行伍实战磨出来的打法',
    '天赋异禀但苦练十年',
    '金手指赋予的推演能力',
    '家传兵法，自幼苦学'
  ]) {
    assert.ok(!UNTAUGHT_RE.test(t), `合法能力来源不应误伤：${t}`);
  }
  // 弱起步铁律 + 自检⑫ + 评审判据
  assert.ok(routesSrc.includes('【金手指合理性与弱起步铁律】'), '差异化轴须含合理性与弱起步铁律');
  assert.ok(routesSrc.includes('严禁"无师自通/天生就会"'), '铁律须禁无师自通');
  assert.ok(promptsSrc.includes('⑫ 金手指合理性与弱起步'), '自检清单须有⑫');
  assert.ok(promptsSrc.includes('变态强度') || promptsSrc.includes('碾压大敌'), '评审须判开局碾压强度');
  assert.ok(promptsSrc.includes('没学过却精通'), '评审须判无来源全能');
});

// v1.4.150 用户实报：200+ 章方案生成到 80% 中断——按钮恢复可点无报错（错误提示 3 秒
// 消失），且中断后不能续跑、重点击从第一章重头生成（20-50 分钟长任务整体白跑）。
// 修复：plan_progress 表每批落盘骨架+已规划章节；resume 从断点批次继续；完成清草稿；
// 前端检测未完成进度弹"继续/重新生成"选择；失败提示改 8 秒通知框
test('v150: 方案生成断点续跑——进度落盘/断点恢复/完成清理/前端选择', () => {
  assert.ok(routesSrc.includes('savePlanProgress(novel.id, skeleton, allChapters, target)'), '每批规划成功后须落盘进度');
  assert.ok(routesSrc.includes('const resume = !!(req.body || {}).resume'), '/plan 须接收 resume 参数');
  // v1.4.152 段化并发后改为稀疏数组按编号恢复（兼容旧稠密存档）
  assert.ok(/\(resumedChapters \|\| \[\]\)\.forEach\(\(c, i\) => \{ if \(i < target && c && c\.title\) allChapters\[i\] = normPlanCh\(c\); \}\);/.test(routesSrc),
    '已规划章节须按编号从进度草稿恢复（稀疏存档兼容）');
  assert.ok(routesSrc.includes('跳过骨架生成与校验重试') || routesSrc.includes('跳过骨架，从中断处继续'), 'resume 须跳过骨架阶段');
  assert.ok(routesSrc.includes("router.get('/novels/:id/plan/progress'"), '须有进度查询端点');
  assert.ok(routesSrc.includes('deletePlanProgress(novel.id)'), '方案应用完成须清进度草稿');
  assert.ok(routesSrc.includes('prog.target === target'), '断点恢复须校验目标章数一致');
  // planVersions 存取函数与表结构
  const pv = readFileSync(join(__dirname, '..', 'src', 'planVersions.js'), 'utf8');
  assert.ok(pv.includes('export function savePlanProgress'), '须有 savePlanProgress');
  assert.ok(pv.includes('export function getPlanProgress'), '须有 getPlanProgress');
  assert.ok(pv.includes('export function deletePlanProgress'), '须有 deletePlanProgress');
  const dbjs = readFileSync(join(__dirname, '..', 'src', 'db.js'), 'utf8');
  assert.ok(dbjs.includes('CREATE TABLE IF NOT EXISTS plan_progress'), '须有 plan_progress 表');
  // 前端：进入生成前查进度并弹"继续/重新生成"选择；失败提示持续 8 秒
  const sp = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'components', 'SetupPanel.vue'), 'utf8');
  assert.ok(sp.includes('getPlanProgress'), '生成前须查询上次进度');
  assert.ok(sp.includes('从中断处继续'), '须提供断点继续选项');
  assert.ok(sp.includes('resume: resumeFlag'), '生成请求须带 resume 标志');
  assert.ok(sp.includes('ElNotification'), '失败提示须用持续通知框');
});

// v1.4.150 用户实报：生成的创作方案中间会漏掉几章没生成。
// 根因一：批次尾部缺号（模型少给 1-4 章）直接填"（自动生成占位）"章，全书散布占位洞；
// 根因二：拆分重试 a 段失败 b 段成功时只返回 b 段，前半整段丢失、后续编号错位。
// 修复：非最后一批不占位返回实际产出数，批次起点按实际数推进，缺号并入下一批；
// 拆分任一段成功即返回，失败段占位补齐保持编号对齐
test('v150: 章节规划批次缺号不再产生中间占位洞与漏段', () => {
  // v1.4.152 段化并发后尾部占位限定段末批（段边界=卷边界，卷末少量占位可接受）
  assert.ok(routesSrc.includes('if (e >= segEnd) {'), '尾部占位须限定段末批（e >= segEnd）');
  assert.ok(routesSrc.includes('非最后批返回实际产出数，调用方按实际数推进起点'), '须有按实际产出推进的说明');
  assert.ok(/s = \(got && got\.length\) \? s \+ got\.length : batchEnd \+ 1;/.test(routesSrc),
    '批次起点须按实际产出数推进');
  assert.ok(routesSrc.includes('const aOut = (a && a.length) ? a : generateFallbackChapters(s, mid, brief)'), '拆分重试失败段须占位补齐（a 段）');
  assert.ok(routesSrc.includes('const bOut = (b && b.length) ? b : generateFallbackChapters(mid + 1, e, brief)'), '拆分重试失败段须占位补齐（b 段）');
  assert.ok(!/const merged = \[\.\.\.\(a \|\| \[\]\), \.\.\.\(b \|\| \[\]\)\];/.test(routesSrc), '旧的漏段合并逻辑须已移除');
});

// v1.4.150 用户点名新增题材：穿书反派流（现代人穿进看过的小说成为反派）。
// 前端题材清单 + 后端专属引擎块 + 剧情记忆轴/反派身份池 + PRECOG 门豁免
// （"剧情先知"是"读过原书"的记忆型元信息，与超自然预知是两回事）
test('v150: 穿书反派流题材与剧情先知豁免', () => {
  // 前端题材清单
  const fmt = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'utils', 'format.js'), 'utf8');
  assert.ok(fmt.includes("'穿书反派'"), '题材清单须含穿书反派');
  assert.ok(/HOT_GENRES = \[[\s\S]*?'穿书反派'/.test(fmt), '热门题材区须含穿书反派');
  // 后端判定：勾选或想法框提及
  assert.ok(/const isVillainTrans = genreList\.some\(\(g\) => \/穿书\|穿成反派\|反派穿越\//.test(routesSrc), '须有穿书反派题材判定');
  assert.ok(routesSrc.includes('|书中(反派|恶毒女配)/.test(seed)'), '想法框提及穿成反派须触发');
  // 专属引擎块
  assert.ok(routesSrc.includes('穿书反派流专属引擎'), '须有穿书反派专属引擎块');
  assert.ok(routesSrc.includes('${transmigrationBlock}${villainBlock}'), '引擎块须注入 userPrompt');
  assert.ok(routesSrc.includes('气运之子硬底线'), '须有气运之子不可杀底线');
  assert.ok(routesSrc.includes('剧情偏离是引擎不是漏洞'), '须有先知失效悬念引擎');
  // 池变换：系统×剧情记忆双核池（v1.4.151 定型：此类反派文标配系统）+ 反派身份池
  assert.ok(routesSrc.includes('反派系统+全本剧情记忆'), '系统反派池须置首（穿书反派文标配系统）');
  assert.ok(routesSrc.includes("'书里的炮灰反派'"), '身份池须换反派生态池');
  // PRECOG 门豁免：元信息剔除后测门
  assert.ok(routesSrc.includes('const VILLAIN_META_RE'), '须有穿书元信息剔除正则');
  assert.ok(routesSrc.includes("isVillainTrans ? String(gfBlobOf(it)).replace(VILLAIN_META_RE"), '穿书反派题材下 PRECOG 门须先剔除元信息');
  // 穿越底线块让路（严禁魂穿与穿书反派的魂穿形态冲突）
  assert.ok(routesSrc.includes(") && !isVillainTrans\n    ? `\\n\\n【穿越形态与开局处境锁定】"), '穿越底线块须对穿书反派让路');
  // 预知流禁令豁免声明（防模型自我审查掉剧情先知）
  assert.ok(routesSrc.includes('穿书反派豁免'), '预知流禁令须带豁免声明');
  // 正则行为校准
  const vm = routesSrc.match(/const VILLAIN_META_RE = (\/.*\/);/);
  assert.ok(vm, 'VILLAIN_META_RE 须可提取');
  const VILLAIN_META_RE = eval(vm[1]);
  const precogSrc = routesSrc.match(/const PRECOG_RE = (\/.*\/);/)[1];
  const PRECOG_RE = eval(precogSrc);
  for (const [t, shouldPass] of [
    ['金手指是剧情先知：看过原书全本，知道主角崛起路线和自己的死亡结局', true],
    ['他记得原书全部剧情，提前截胡机缘', true],
    ['熟读原著，知晓全部章节走向', true],
    ['他能预知未来三天的危险', false],
    ['窥探天机，占卜凶吉', false]
  ]) {
    const cleaned = t.replace(VILLAIN_META_RE, '【元】');
    assert.ok(PRECOG_RE.test(cleaned) === !shouldPass, `豁免校准失败：${t}`);
  }
});

test('v150: deterministicWeakScan 挂万物通灵门且带用户放行开关', () => {
  const chain = routesSrc.match(/const deterministicWeakScan = \(list\) => \{[\s\S]*?return \{ weakIdx, reasons \};/);
  assert.ok(chain[0].includes('GF_OBJECT_VOICE_RE.test(gfBlobOf(it))'), '预扫一必须含万物通灵判定');
  assert.ok(routesSrc.includes('const seedAllowsObjectVoice = seedAllowsByMention'), '万物通灵门须有用户想法放行开关');
  assert.ok(routesSrc.includes('严禁万物通灵型金手指'), 'rewritePrompt 须含万物通灵禁令');
});

test('v150: 引导源清理——建议提示词的听物示例已替换为白得+滚雪球示例', () => {
  const sug = promptsSrc.match(/export const IDEAS_SUGGESTIONS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(!sug.includes('能听见遗物的最后一句话'), '旧示例"听见遗物的最后一句话"是万物通灵的直接引导源，必须移除');
  assert.ok(sug.includes('严禁"听见物品说话/读取物品记忆"式万物通灵型'), '建议提示词须自带万物通灵禁令');
  assert.ok(sug.includes('白得+滚雪球'), '新示例须是白得+滚雪球方向');
});

test('v150: IDEAS_SYSTEM 金手指风向段列三类淘汰方向（含万物通灵型）', () => {
  const sys = promptsSrc.match(/export const IDEAS_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(sys.includes('三类 2020 年代市场已淘汰'), '风向段须列三类淘汰方向');
  assert.ok(sys.includes('三是万物通灵型'), '风向段须含万物通灵型禁令');
  assert.ok(!sys.includes('断案通感'), '风向段不得再列"断案通感"（引导听物/通感方向）');
  assert.ok(!sys.includes('情报先知'), '风向段不得再列"情报先知"（先知一词与预知流门禁冲突）');
});

test('v150: 主角行当圈层轴按序硬分配并注入 axisBlock', () => {
  const voc = routesSrc.match(/const ID_VOCATIONS = \[([\s\S]*?)\];/);
  assert.ok(voc, 'ID_VOCATIONS 行当池必须存在');
  assert.ok(voc[1].includes('军旅边关') && voc[1].includes('庙堂官署') && voc[1].includes('商路市井'), '行当池须覆盖军政商等主流圈层');
  assert.ok(voc[1].includes('医道药行') && voc[1].includes('工造百艺') && voc[1].includes('学府文脉'), '行当池须覆盖医工学等圈层');
  const count = (voc[1].match(/^\s{4}'/gm) || []).length;
  assert.ok(count >= 10, `行当池须至少 10 项（ideaCount 上限 6 + 余量），实际 ${count}`);
  assert.ok(routesSrc.includes('const vocationSlots = shuffle(ID_VOCATIONS).slice(0, ideaCount);'), '行当槽位必须 shuffle 后按序分配');
  assert.ok(routesSrc.includes('主角行当圈层按序分配'), 'axisBlock 须声明行当按序分配');
  assert.ok(routesSrc.includes('候选主角行当圈层（按序分配，圈层不得替换）'), '行当清单须注入 axisBlock');
  assert.ok(routesSrc.includes('严禁整批挤在"守夜/守墓/摆摊"这类边缘行当'), '行当轴须点明边缘行当收敛的实报问题');
});

test('v150: 评审提示词能判万物通灵型', () => {
  const review = promptsSrc.match(/export const IDEAS_QUALITY_REVIEW_SYSTEM = `([\s\S]*?)`;/)[1];
  assert.ok(review.includes('听见物品声音/读取物品记忆/万物通灵'), '评审 logic 须能判万物通灵型');
});
