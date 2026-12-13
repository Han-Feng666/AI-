import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 独立数据目录：quality 系列惯例，避免污染真实 NOVEL_DATA_DIR
process.env.NOVEL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genre-drift-test-'));

const {
  bannedDefiningKeywords,
  buildFantasyGenreAnchor,
  buildPlanGenreConformity,
  conformPlanGenre,
  detectPlanGenreDrift,
  scanHorrorDrift,
  HORROR_FAMILY_RE,
  PLAN_SKELETON_SYSTEM
} = await import('../src/prompts.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const routesSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const promptsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'prompts.js'), 'utf8');

// 用户实报："生成的创作方案有误，我生成的是玄幻题材，就勾选了一个玄幻，
// 结果它生成了灵异题材的内容"——题材控制链路此前有五个缺口：
// ①灵感禁词表不含灵异（只禁克苏鲁）②灵感门禁只校验 genre 标签不扫正文
// ③方案层超凡题材零题材约束（buildPlanGenreConformity 对玄幻返回空串）
// ④方案骨架校验链无题材漂移检测 ⑤applyPlan 里 plan.genre 无条件覆写小说题材。
// v1.4.148 按五层防御补齐，本文件逐层回归。

test('v1.4.148 L1 灵感禁词表：未勾灵异时灵异/恐怖/惊悚/怪谈进入动态禁令', () => {
  const banned = bannedDefiningKeywords(['玄幻']);
  for (const kw of ['灵异', '恐怖', '惊悚', '怪谈']) {
    assert.ok(banned.includes(kw), `只勾玄幻时「${kw}」必须在禁词表（当前：${banned.join(',')}）`);
  }
  // 勾选的玄幻自身与其同族词不得被禁
  for (const kw of ['玄幻', '灵气', '修炼', '仙']) {
    assert.ok(!banned.includes(kw), `玄幻族词「${kw}」不得被禁`);
  }
});

test('v1.4.148 L1 题材家族：勾任一恐怖系题材解锁整族，一个不勾全族被禁', () => {
  // 勾"恐怖"→灵异族词全部放行（族内互认，允许恐怖故事写灵异元素）
  const checked = bannedDefiningKeywords(['恐怖']);
  for (const kw of ['灵异', '恐怖', '惊悚', '怪谈']) {
    assert.ok(!checked.includes(kw), `勾恐怖后「${kw}」不得被禁`);
  }
  // 勾"灵异"同理
  const checked2 = bannedDefiningKeywords(['灵异']);
  for (const kw of ['灵异', '恐怖', '惊悚', '怪谈']) {
    assert.ok(!checked2.includes(kw), `勾灵异后「${kw}」不得被禁`);
  }
});

test('v1.4.148 L2 灵感门禁：灵异内容扫描函数与路由接线', () => {
  // 强特征词命中：题材身份级词汇（阴差/通灵/城隍类）——按集合比对（表序无关）
  assert.deepEqual([...scanHorrorDrift('主角是地府阴差，能通灵问案')].sort(), ['地府', '阴差', '通灵'].sort());
  // 纯玄幻生态文本零命中：斩怨灵/厉鬼是玄幻正统生态，弱词不收防误伤
  assert.deepEqual(scanHorrorDrift('散修少年在宗门大比中斩杀怨灵与厉鬼，夺得灵脉'), []);
  // 纯现实文本零命中
  assert.deepEqual(scanHorrorDrift('高三学生备战艺考，与转学生互生好感'), []);

  // 路由接线断言：灵感门禁（gateIdeas 内）必须包含灵异漂移扫描
  assert.ok(routesSrc.includes('v1.4.148 灵异内容漂移门禁'), '灵感门禁须有灵异漂移过滤块');
  assert.ok(routesSrc.includes('HORROR_FAMILY_RE.test(genreList.join(\' \'))'), '门禁须按勾选题材家族放行');
  assert.ok(routesSrc.includes('已剔除灵异跑题的创意'), '剔除须有用户可读提示');
  // 门禁必须在 gateIdeas 内（补救轮/补齐轮/修复轮产物同样过门禁）
  const gateFnStart = routesSrc.indexOf('const gateIdeas = (raw) =>');
  const gateFnEnd = routesSrc.indexOf('// 历史/穿越批内崛起路径查重', gateFnStart);
  const gateFnBody = routesSrc.slice(gateFnStart, gateFnEnd);
  assert.ok(gateFnStart >= 0 && gateFnBody.includes('scanHorrorDrift'), '灵异扫描必须位于 gateIdeas 函数体内');
  // 灵感提示词：未勾灵异时必须有硬性禁令
  assert.ok(routesSrc.includes('严禁任何创意把阴司、阴差、鬼差、城隍、地府'), '灵感提示词须含灵异元素禁令');
});

test('v1.4.148 L3 方案提示词：玄幻书必须有正面题材锚与灵异禁令', () => {
  const anchor = buildFantasyGenreAnchor('玄幻');
  assert.ok(anchor.includes('【超凡题材贴合硬约束】'), '锚块须有标题');
  assert.ok(anchor.includes('修炼生态'), '玄幻锚须给出修炼生态的正向定义');
  assert.ok(anchor.includes('通灵'), '锚须点名通灵类禁令');
  assert.ok(anchor.includes('恐怖惊悚氛围'), '锚须禁止恐怖氛围基调');

  // 超凡题材判定边界：现实题材不注入锚（现实向由 buildPlanGenreConformity 管）
  assert.equal(buildFantasyGenreAnchor('都市'), '');
  assert.equal(buildFantasyGenreAnchor(''), '');
  assert.equal(buildFantasyGenreAnchor('校园青春'), '');

  // 勾了灵异家族：锚保留正面定义但不再禁止灵异元素
  const horrorAnchor = buildFantasyGenreAnchor('玄幻+灵异');
  assert.ok(horrorAnchor.includes('修炼生态'), '玄幻+灵异仍须修炼生态锚');
  assert.ok(!horrorAnchor.includes('用户未勾选灵异'), '勾了灵异不得再禁灵异');

  // 路由接线：方案生成 userPrompt 与修订路由都要注入锚
  assert.ok(routesSrc.includes('const fantasyAnchorBlock = buildFantasyGenreAnchor(mainGenre);'), '方案路由须注入超凡锚');
  assert.ok(routesSrc.includes('${fantasyAnchorBlock}'), '方案 userPrompt 须包含锚块');
  const reviseIdx = routesSrc.indexOf('请输出修订后的完整创作方案 JSON');
  const revisePrompt = routesSrc.slice(Math.max(0, reviseIdx - 2000), reviseIdx);
  assert.ok(revisePrompt.includes('buildFantasyGenreAnchor(novel.genre)'), '修订路由须注入超凡锚');

  // 单题材勾选边界块：只勾玄幻时此前 checkedGenresBlock 为空，现在必须有边界文案
  assert.ok(routesSrc.includes('【题材边界】用户为本书勾选的题材只有'), '单题材勾选须有题材边界块');

  // buildPlanGenreConformity 行为回归：现实向约束保持不变（都市仍返回现实禁令）
  const urban = buildPlanGenreConformity('都市');
  assert.ok(urban.includes('本书类型为「都市」'), '现实向题材约束不得回归破坏');
  assert.equal(buildPlanGenreConformity('玄幻'), '', '超凡题材仍由锚块接管（保持原早退）');

  // PLAN_SKELETON_SYSTEM 题材身份铁律
  assert.ok(PLAN_SKELETON_SYSTEM.includes('题材身份同属边界铁律'), '骨架系统提示词须含题材身份铁律');
  assert.ok(PLAN_SKELETON_SYSTEM.includes('勾选清单里没有的题材，就是这本书不该有的题材'), '须有总结性禁令');
});

test('v1.4.148 L4 方案校验：骨架灵异漂移检测进重试链', () => {
  // 主角能力带灵异强特征 → 检出漂移
  const driftPlan = {
    title: '阴阳笔录',
    characters: [{ name: '陈某', role_type: '主角', ability: '白天是普通文书，夜里代行城隍判官职', background: '殡仪馆整理遗物时开了阴阳眼' }],
    world_view: '都市夜行卷宗',
    chapters: []
  };
  const issues = detectPlanGenreDrift(driftPlan, '玄幻');
  assert.equal(issues.length, 1, '主角设定含灵异强特征须判漂移');
  assert.ok(issues[0].includes('通灵') || issues[0].includes('城隍') || issues[0].includes('阴阳眼') || issues[0].includes('判官'), '漂移提示须点名具体灵异元素');
  assert.ok(issues[0].includes('玄幻'), '提示须回显用户勾选题材');

  // 勾了灵异 → 同样的方案合法（家族放行）
  assert.deepEqual(detectPlanGenreDrift(driftPlan, '灵异'), []);
  assert.deepEqual(detectPlanGenreDrift(driftPlan, ['恐怖', '都市']), []);

  // 纯玄幻方案 → 零误伤
  const purePlan = {
    title: '问鼎长青',
    characters: [{ name: '林渡', role_type: '主角', ability: '残缺功法补全，可吞噬无主剑意', background: '外门杂役出身的散修少年' }],
    world_view: '九大宗门争夺灵脉与丹方',
    chapters: [{ title: '第一章', summary: '大比夺魁' }]
  };
  assert.deepEqual(detectPlanGenreDrift(purePlan, '玄幻'), [], '纯玄幻方案不得误伤');

  // 整体 >=2 强特征（主角干净但世界观/章节带灵异机构）→ 判漂移
  const blobPlan = {
    title: '夜巡司',
    world_view: '市井传闻城隍庙下有地府入口',
    outline: '主角层层追查阴司',
    characters: [{ name: '王某', role_type: '主角', ability: '过目不忘' }],
    chapters: []
  };
  assert.equal(detectPlanGenreDrift(blobPlan, '玄幻').length, 1, '整体多个强特征须判漂移');

  // 路由接线：漂移检测须进骨架校验重试链
  assert.ok(routesSrc.includes('const genreIssues = detectPlanGenreDrift(skeleton,'), '骨架校验须调 detectPlanGenreDrift');
  assert.ok(routesSrc.includes('const retryGenre = detectPlanGenreDrift(retry,'), '重试产物须复检');
  assert.ok(routesSrc.includes('骨架已修正题材漂移'), '漂移修正采纳须有提示');
});

test('v1.4.148 L5 方案应用：plan.genre 题材回写守卫', () => {
  // 勾玄幻的书，方案自称灵异 → 保留玄幻标签（用户实报的直接防线）
  assert.equal(conformPlanGenre('灵异', '玄幻', '玄幻'), '玄幻');
  assert.equal(conformPlanGenre('灵异+悬疑', '玄幻', '玄幻'), '玄幻');
  // 融合词也拦得住
  assert.equal(conformPlanGenre('灵异玄幻', '玄幻', '玄幻'), '玄幻');
  assert.equal(conformPlanGenre('都市灵异', '都市', '都市'), '都市');
  // 合法组合（可追溯到勾选题材）放行
  assert.equal(conformPlanGenre('玄幻', '玄幻', '玄幻'), '玄幻');
  assert.equal(conformPlanGenre('玄幻+系统流', '玄幻+系统流', '玄幻,系统流'), '玄幻+系统流');
  // 方案未给题材 → 保留原标签（与旧版行为一致）
  assert.equal(conformPlanGenre('', '玄幻', '玄幻'), '玄幻');
  assert.equal(conformPlanGenre('', '', ''), '');
  // 旧库小说无任何题材信息 → 方案题材透传（向后兼容，无据可拒）
  assert.equal(conformPlanGenre('仙侠', '', ''), '仙侠');
  // 勾了灵异 → 灵异标签允许回写
  assert.equal(conformPlanGenre('灵异', '灵异', '灵异,恐怖'), '灵异');
  assert.equal(conformPlanGenre('灵异+恐怖', '玄幻+灵异', '玄幻,灵异'), '灵异+恐怖');

  // 路由接线：applyPlan 必须走守卫而非裸覆写
  assert.ok(routesSrc.includes('conformPlanGenre('), 'applyPlan 须调用题材回写守卫');
  const applyIdx = routesSrc.indexOf('async function applyPlan(');
  const applyBody = routesSrc.slice(applyIdx, applyIdx + 3000);
  assert.ok(applyBody.includes('conformPlanGenre'), '守卫须位于 applyPlan 函数体内');
  assert.ok(!applyBody.includes("String(plan.genre || novel.genre || '').trim()"), '不得保留旧的裸覆写');
});

test('v1.4.148 勾选题材落库链路回归：建书勾选题材仍随 POST /novels 落库', () => {
  // InspirationGenerator.vue 建书传 checkedGenres（数组），路由拼接落库 checked_genres
  assert.ok(routesSrc.includes("checkedGenres = Array.isArray((req.body || {}).checkedGenres)"), '建书路由须保留 checkedGenres 解析');
  assert.ok(routesSrc.includes('INSERT INTO novels (title, genre, concept, chapter_word_count, target_chapters, style_presets, style_ids, knowledge_corpus_ids, skill_ids, meme_elements, protagonist_name, checked_genres)'), 'checked_genres 列须在建书 INSERT 中');
  // 方案路由读 checked_genres 全集
  assert.ok(routesSrc.includes("String(novel.checked_genres || '').split(',')"), '方案路由须读取勾选题材全集');
});

test('v1.4.148 HORROR_FAMILY_RE 家族正则覆盖主流恐怖系勾选项', () => {
  for (const g of ['灵异', '恐怖', '惊悚', '克苏鲁', '规则怪谈', '民俗恐怖', '诡秘', '志怪', '怪谈', 'SCP', '精神恐怖']) {
    assert.ok(HORROR_FAMILY_RE.test(g), `恐怖系勾选项「${g}」须命中家族正则`);
  }
  // 非恐怖题材不得误命中
  for (const g of ['玄幻', '都市', '悬疑', '推理', '历史', '校园', '言情', '科幻']) {
    assert.ok(!HORROR_FAMILY_RE.test(g), `非恐怖题材「${g}」不得误命中`);
  }
});

test('v1.4.148 强特征词表不含弱词（玄幻生态防误伤）', () => {
  // 怨灵/厉鬼/煞气/亡魂/鬼物是玄幻世界可斩杀的普通敌对物种，不进强特征表
  assert.deepEqual(scanHorrorDrift('主角在秘境斩怨灵、诛厉鬼，煞气逼人也无所畏惧，收服一头鬼物'), []);
  // prompts.js 中强特征表与弱词隔离的注释意图
  assert.ok(promptsSrc.includes('不收怨灵/厉鬼/煞气等弱词汇'), '强特征词表须有弱词隔离说明');
});
