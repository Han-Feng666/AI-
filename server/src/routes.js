import express from 'express';
import { db, touchNovel, setSetting, getSetting, dataDir, saveQualityMetric, getQualityMetrics, getQualityStats } from './db.js';
import {
  countWords, getLLMConfig, getNovel, getCharacters, getFactions, getRelationships,
  getChapters, getChapter, getMaxChapterIndex, buildHistorySummaries, shouldAutoCompress,
  getRecentChapters, getNovelProgressText, getStyles, getStyle, parseStyleIds,
  parseStylePresets,
  sampleText, getForeshadowings, getOpenForeshadowings, formatForeshadowList,
  getWorldSettings, formatWorldSettings, getChapterBackups,
  getKeyMoments, formatKeyMoments, addKeyMomentUnique,
  getStageMemories, formatStageMemories, upsertStageMemory,
  getCharacterProfiles, upsertCharacterProfile, formatCharacterProfiles,
  scanAiPatterns, blacklistPenalty, blacklistFlagWords, cleanAiText, scanTopicDrift, scanIdeaAdjHeavy,
  scanBorrowedNames, getStylesBorrowedNames, scrubNames,
  scanStructureBalance, scanCrossChapterRepeats, longestDuplicateLength, findDuplicateDialogues,
  scanDialogueRatio, scanParagraphUniformity, scanChapterEndHook,
  scanTimelineContradiction, scanKinshipTitleConflict, scanSceneElementMismatch,
  scanRankDrift, scanRuleDrift, scanBeatEcho, scanActionLoop, scanDenyReframe,
  scanRhetoricPileup, scanToldEmotion, scanOverBut, scanOminousForeshadow, scanClicheGesture,
  scanNameGuard, scanOpeningCliche, scanPremiseDrift, scanStiffTransition,
  scanAdjectivePileup, scanRhythmMonotony, scanVagueAbstraction,
  scanEndingHookCliche, scanBodyReactionCliche, scanDoubleSimile, scanFakePrecision,
  scanPersonaDrift,
  scanDialogueOnTheNose, scanVagueDescription, scanDialogueTagOverload,
  scanPreachyDialogue, scanObservationPipeline,
  scanCinematicNarration, scanExplainAside, scanResumeIntro,
  scanProgressiveCouple, scanForcedAntithesis, scanInsightAside,
  scanHedgeFiller, scanClockPrecision, scanPredictConfirm,
  scanParagraphWordRepeat, scanIdiomStack, scanNaiveNarration, scanMicroActionRepeat,
  scanSimileEcho, scanLaboredSimile, scanClicheSimile, scanStockDialogueLine,
  scanBodySensoryTemplate, scanSuddenAdverb, scanNegationParallel, scanDeParticleMisuse,
  normalizeLLMConfig, estimateTokens,
  parseTxtChapters,
  detectGarbledText,
  estimateBriefHealth, validateBriefContinuity, buildContinuityBlock, summarizeContextParts,
  buildHistorySummariesAnchored
} from './lib.js';
import {
  getNovelsRoot, ensureRoot, setNovelsRoot, ensureNovelFolder, novelFolderPath,
  writeChapterTxt, deleteChapterTxt, renameNovelFolder, deleteNovelFolder,
  recoverChaptersFromFiles,
  readMemoryFile, writeMemoryFile, writeStoryLogFile
} from './storage.js';
import { chat, contextBudget } from './llm.js';
import { acquire as rateLimitAcquire, onRateLimited, getLimiterState, resetLimiter } from './rate_limit.js';
import {
  getModels, saveModels, getTaskConfig, getActiveModels, genModelId, TASK_TYPES,
  getModelForDisplay
} from './model_router.js';
import {
  NOVEL_PLAN_SYSTEM, PLAN_SKELETON_SYSTEM, PLAN_CHAPTERS_SYSTEM, PLAN_REVISE_SYSTEM,
  buildConceptFidelityRule, detectConceptViolations, analyzeConceptConstraints, formatIdeaAsConcept,
  REBIRTH_TROPE_RE, CUCKOLD_TROPE_RE, buildPoisonBanBlock,
  FEMALE_INTIMATE_TROPE_RE, PROTAG_EXEMPT_SRC, buildEmotionPoisonBlock, PROTAG_FORM_TROPE_RE,
  CONCEPT_FAMILY_CHECK_SYSTEM, ADVANCE_CHECK_SYSTEM, CHARACTER_STATE_SYSTEM, OPENING_JUDGE_SYSTEM, KIN_RE, detectKinMentions,
  PLAN_COHERENCE_CHECK_SYSTEM,
  CHAPTER_SYSTEM, CHAPTER_TITLE_SYSTEM,
  CHAPTER_SUMMARY_SYSTEM, POLISH_SYSTEM, STYLE_ANALYZE_SYSTEM,
  CHAT_SYSTEM, COMPRESS_SYSTEM, COMPRESS_UPDATE_SYSTEM,
  FORESHADOW_ANALYZE_SYSTEM, AI_DETECT_SYSTEM, KEY_MOMENTS_SYSTEM, PLAN_ADVANCE_SYSTEM, STAGE_SUMMARY_SYSTEM, CHARACTER_CONSISTENCY_SYSTEM,
  FACT_EXTRACT_SYSTEM, CHAR_CHANGE_EXTRACT_SYSTEM, FORESHADOW_RECALL_PREDICT_SYSTEM, TIMELINE_EXTRACT_SYSTEM, HIERARCHICAL_SUMMARY_SYSTEM,
  PERSONA_DRIFT_CHECK_SYSTEM,
  NEXT_SUMMARY_CALIBRATE_SYSTEM,
  CHARACTER_VOICE_EXTRACT_SYSTEM, PLOT_CONSISTENCY_CHECK_SYSTEM, NOVEL_CONSTITUTION_BUILD_SYSTEM,
  CHAPTER_BEAT_SYSTEM, PLAN_BEATS_SYSTEM, WRITING_QUALITY_SYSTEM, WRITING_ELEVATE_SYSTEM, AUTO_SUMMARY_SYSTEM, STORY_READABILITY_SYSTEM, STYLE_LEARN_APPLY_SYSTEM, NAMEGEN_SYSTEM,
  ARC_PLAN_SYSTEM, WORLD_EXPAND_SYSTEM, EMOTION_CURVE_SYSTEM,
  ADAPTATION_PLAN_SYSTEM, ADAPTATION_CHAPTER_SYSTEM, LYRICS_TO_NOVEL_SYSTEM,
  IDEAS_SYSTEM, IDEAS_SUGGESTIONS_SYSTEM, IDEAS_QUALITY_REVIEW_SYSTEM,
  buildNovelContext, buildChapterSystem, buildPolishSystem,
  buildBorrowedNamesBlock, buildPlanScaleBlock,
  buildChapterTypeBlock, JUNCTION_CHECK_SYSTEM, JUNCTION_REWRITE_SYSTEM, TAIL_REWRITE_SYSTEM, OPENING_REWRITE_SYSTEM, WORLD_CONFLICT_CHECK_SYSTEM,
  buildPolishWithIssues, buildPlotFixSystem, buildElevateSystem, extractJson, extractArray, buildReviseSystem,
getGenreGuide, getGenreGuides, buildPlanGenreConformity,
  detectIdeaCarrierDrift, hasTrueFantasyTag, buildIdeasEngineBlock,
  IDEAS_SUPERPOWER_RE, IDEAS_SYSTEM_LEAK_RE, IDEAS_TRANS_LEAK_RE,
  XUAN_MODERN_LEAK_RE, XUAN_NON_CULTIVATION_RE,
  XUAN_SPINE_GROWTH_RE, XUAN_SPINE_TASK_RE,
  YOUTH_CONTEST_RE, ROMANCE_SPINE_RE,
  IDEAS_INVESTIGATION_RE, IDEAS_REALISTIC_TOKENS,
  bannedDefiningKeywords, buildXuanhuanCanonBlock, isXuanhuanGenre, XUAN_CANON_RE, buildGenreCoverageBlock,
  HORROR_FAMILY_RE, scanHorrorDrift, detectPlanGenreDrift, buildFantasyGenreAnchor, conformPlanGenre,
  GF_DEBT_RE, scanGfSelfMaim, GF_OBJECT_VOICE_RE,
  buildHorrorEraBlock, HORROR_ANCIENT_ERA_RE, HORROR_BODY_COUNTER_RE,
  buildYouthEngineBlock, YOUTH_ADULT_RE, YOUTH_OK_RE, YOUTH_CREEP_RE,
  YOUTH_STUDENT_RE, YOUTH_OFFICE_RE,
  buildGenreSpineBlock,
  buildMarketHotBlock,
  GENRE_CONTENT_TAGS,
  HIST_PATH_CATS,
  buildIdeaExamplesBlock,
  buildFunEngineBlock
} from './prompts.js';
import {
  createJob, updateJob, getJob, listJobsByNovel, getActiveJobByNovel,
  listActiveJobs, tryCreateJob, subscribeJobEvents, abortJob,
  registerJobCtrl, unregisterJobCtrl, abortCtrlsByPrefix, heartbeatJob
} from './jobs.js';
import { thinkingStreamHandler, registerTranslator } from './thinkingBus.js';
import {
  saveVersion, listVersions, getVersion, getLatestPending,
  acceptVersion as acceptVersionRow, appendChangeLog,
  saveDraft, getDraft, buildSnapshot, savePlanProgress, getPlanProgress, deletePlanProgress, backupPlanProgress, restorePlanProgressFromBackup, deletePlanProgressBackup
} from './planVersions.js';
import { startIdeaRun, finishIdeaRun, getIdeaRun, pruneIdeaRuns, touchIdeaRun, expireStaleIdeaRuns } from './ideaRuns.js';
import { toolRegistry, getToolSchemas, schemasFor } from './tools.js';
import { applyPatch, getCurrentVersion } from './updater.js';
import { randomUUID } from 'node:crypto';
import { relationshipRouter, sharedCharactersRouter } from './routes/relationshipAndShared.js';
import { managerMemoryRouter } from './routes/managerMemory.js';
import {
  buildEnhancedMemoryBlock, saveChapterSummary, compressSummariesIfNeeded,
  getActiveFacts, saveFact, checkFactConflicts, formatFactsBlock,
  saveCharacterChange, formatTimelineBlock,
  getOverdueForeshadowings, setExpectedRecall,
  detectStyleDrift, saveTimelineEvent, formatTimelineSummary,
  saveCharacterVoice, getCharacterVoices, formatCharacterVoices,
  getConstitution, buildConstitution, checkPlotConsistency, checkMemoryConsistency,
  upsertStoryLogEntry, removeStoryLogEntry, buildStoryLogBlock,
  buildHierarchicalContext, getOverdueForeshadowStats,
  pruneMemoryTables
} from './memory.js';
import { storeChunks, retrieveRelevantCached, formatRagBlock } from './rag.js';
import {
  createCorpus, getCorpus, listCorpora, deleteCorpus,
  updateCorpusStatus, saveSamples, clearSamples, getSamples, getCorpusAnalysis,
  updateSampleTags, setCorpusTagStatus, getCorpusTagStats,
  getKnowledgeByGenres, getKnowledgeByIds, formatKnowledgeBlock, getSampleSnippets, getUnlearnedCorporaTitles,
  saveChunkCraftRows, getChunkCraftBlock,
  getNovelKnowledgeIds, getCorpusBorrowedNames, getPlotArcSamples
} from './knowledge_store.js';
import { getNovelSkillIds, getSkills, formatSkillsBlock, parseSkillFile, recommendSkillsForGenre, getGlobalSkillIds, setGlobalSkillIds, mergeSkillIds } from './skill_store.js';
import { KNOWLEDGE_LEARN_SYSTEM, KNOWLEDGE_SAMPLE_INTRO, PER_CHUNK_ANALYSIS_SYSTEM, FINAL_SYNTHESIS_SYSTEM, SCENE_TAG_SYSTEM, DNA_POLISH_HINT } from './prompts.js';
import { computeStyleDNA, mergeDNA, compareDNA, formatDNABlock, buildDNAPolishInstructions } from './style_dna.js';
import {
  sliceText, saveStyleSlices, getStyleSlices, retrieveFromSlices, preClassify, extractKeywords,
  getNovelStyleSnippets, getNovelKnowledgeSnippets, SCENE_TAGS
} from './slice_store.js';
import {
  parseBookInputs, fetchBookMeta, FanqieError
} from './fanqie.js';
import {
  enqueue as enqueueFanqieJob, getJob as getFanqieJob, listJobs as listFanqieJobs,
  cancelAll as cancelFanqieAll, retryJob as retryFanqieJob, deleteJob as deleteFanqieJob,
  resumeOnBoot as resumeFanqieQueue, setImportRunner
} from './import_queue.js';
import { parseSourceBatch, searchBook, parseExploreCategories, exploreList, BookSourceError } from './booksource.js';
import { seedBuiltinSources } from './booksource_seed.js';
import {
  detectOllama, ollamaListModels, getLocalModelStatus,
  localChat, shouldUseLocal, autoLearnInBackground
} from './local_llm.js';
import { offlineAnalyzeStyle, offlineLearnNovelStyle } from './offline_learn.js';
import {
  startAutoLearn, stopAutoLearn, getAutoLearnStatus,
  triggerPendingTasks, enqueueAutoLearnTask
} from './auto_learn.js';
import { detectWriteIntent, detectTopicSwitch, detectCurrentBookRefocus } from './writeIntent.js';
import {
  buildNovelKnowledgeGraph, buildKnowledgeGraph, formatKnowledgeGraphBlock
} from './knowledge_graph.js';
import { getRagCacheStatus, clearAllRagCache } from './rag.js';
import { installOllama, isOllamaInstalled, getInstallStatus, pullModel, getRecommendedModels, startOllamaService } from './ollama_installer.js';
import { localGenerateChapterSmart, installTransformersModel, getTransformersStatus, getBuiltinModels } from './local_llm.js';
import { generateName, generatePlaceName, generateTechniqueName, generateForceName, generateNames, normalizeGenre, getGenreTemplates, generatePersonalityDialog } from './genre_engine.js';
import { webSearch, formatSearchResults, SEARCH_SYSTEM_PROMPT } from './web_search.js';
import { toSimplified } from './t2s.js';
// v1.5.0 插件市场 + 毒点规则数据化
import {
  listSources, addSource, updateSource, removeSource, refreshIndex,
  aggregatePlugins, pluginDetail, installPlugin, updatePlugin, uninstallPlugin, listInstalled
} from './plugin_store.js';
import { getEnabledPluginPoisonRules, listPoisonRules, validatePoisonRule } from './poison_store.js';

const router = express.Router();

// Phase 增强 5：把可独立分组路由挂到子文件，主 routes.js 保留业务核心
router.use(sharedCharactersRouter);
router.use(relationshipRouter);
router.use(managerMemoryRouter);

// ---------- SSE helper ----------
function startSSE(req, res, opts = {}) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  const ctrl = new AbortController();
  let finished = false;
  let keepaliveTimer = null;
  const stopKeepalive = () => {
    if (keepaliveTimer) { clearInterval(keepaliveTimer); keepaliveTimer = null; }
  };
  // delta 合帧：模型逐 token 触发 onDelta，若逐 token 写一次 SSE，前端会收到
  // 每秒数十次事件并触发全量重渲染。这里把 40ms 窗口内的 delta 合并成一条发送，
  // 既保留流式观感（约 25 帧/秒），又把事件频率降低一个数量级；其余事件类型
  // 原样立即发送（发送前先冲掉 delta 缓冲，保证事件顺序）。
  let deltaBuf = '';
  let deltaTimer = null;
  const stopDelta = () => {
    if (deltaTimer) { clearTimeout(deltaTimer); deltaTimer = null; }
    deltaBuf = '';
  };
  const flushDelta = () => {
    if (deltaTimer) { clearTimeout(deltaTimer); deltaTimer = null; }
    if (deltaBuf && !res.writableEnded && !res.destroyed) {
      // socket 半关闭瞬间 write 可能同步抛异常：吞掉并中止任务侧，不让它炸进 LLM 回调
      try { res.write(`data: ${JSON.stringify({ type: 'delta', content: deltaBuf })}\n\n`); } catch { ctrl.abort(); }
    }
    deltaBuf = '';
  };
  res.on('close', () => {
    stopKeepalive(); // 必须清理心跳定时器，否则流挂起会无限泄漏定时器
    stopDelta();
    // detachOnClose（长任务解耦模式）：SSE 连接断开（网络抖动/页面刷新/系统休眠）
    // 不再中止任务——任务继续后台跑完，结果写入 job（jobId 轮询或刷新可见）。
    // 用户显式停止走 POST /job/abort → jobs.abortJob → 触发注册的 ctrl.abort()。
    if (!opts.detachOnClose && !finished && !res.writableEnded) ctrl.abort();
  });
  const send = (obj) => {
    if (res.writableEnded || res.destroyed) return;
    if (obj && obj.type === 'delta') {
      deltaBuf += obj.content || '';
      if (!deltaTimer) deltaTimer = setTimeout(flushDelta, 40);
      return;
    }
    flushDelta();
    try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { /* 连接已断：吞掉同步写异常 */ }
  };
  const end = (obj) => {
    finished = true;
    stopKeepalive();
    flushDelta();
    if (obj && !res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(obj)}\n\n`);
    if (!res.writableEnded && !res.destroyed) res.end();
  };
  // keepalive：每 15 秒发心跳注释，防止前端 idle 超时误杀长耗时任务
  keepaliveTimer = setInterval(() => {
    if (!finished && !res.writableEnded && !res.destroyed) {
      try { res.write(`:keepalive\n\n`); } catch { 
        // 写入失败说明连接已断开，清理定时器并 abort
        stopKeepalive();
        ctrl.abort();
      }
    }
  }, 15000);
  return { ctrl, send, end };
}

// ---------- AI 味检测与质量门（铁律模式） ----------
const AI_SCORE_PASS_DEFAULT = 10; // 达标阈值：该分以下视为合格的人类文风。过低（如 5）会让检测噪声
                                  // 触发无谓的整章重生成/多轮润色，反而把文风洗成模型默认腔（AI 味更重）
const AI_MAX_ROUNDS = 6;  // 质量门最多迭代轮数（增加）
const MAX_AUTO_REGENERATE = 3; // 整章重生成最多额外重试次数（共生成 1+3=4 版）

// 逻辑类问题特征（v1.4.118）：剧情一致性/记忆矛盾/行为逻辑/因果时间线等——
// 这类问题整章重生成是掷硬币（新版本可能换一批逻辑洞），定向修复（iteratePlotFix）
// 才是正解；两处分流（重试循环提前转定向、重试耗尽后分流）必须共用同一判定。
const LOGIC_PROBLEM_RE = /剧情逻辑|记忆库|行为逻辑|因果|时间线|空间|动机|称呼与身份|设定漂移/;

// 内存监控：在内存接近上限时触发 GC（如果可用）
function checkMemoryPressure() {
  if (global.gc) {
    try {
      const usage = process.memoryUsage();
      // 如果堆内存超过 1.5GB，触发 GC
      if (usage.heapUsed > 1500 * 1024 * 1024) {
        global.gc();
      }
    } catch { /* ignore */ }
  }
}

// 质量门评分阈值（可配置，设置页 ai_score_pass 覆盖默认值）
function aiScorePass() {
  const v = Number(getSetting('ai_score_pass', String(AI_SCORE_PASS_DEFAULT)));
  return Number.isFinite(v) && v > 0 ? v : AI_SCORE_PASS_DEFAULT;
}

// 铁律模式开关（设置项 strict_ai_mode，默认开启）
function strictMode() {
  const v = getSetting('strict_ai_mode', '1');
  return v === '' ? true : v !== '0';
}

function saveDetection(novelId, idx, score, issues, blacklist, source) {
  const scoreInt = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  db.prepare(
    'INSERT INTO ai_detections (novel_id, chapter_index, score, issues, blacklist, source) VALUES (?,?,?,?,?,?)'
  ).run(novelId, idx, scoreInt, JSON.stringify(issues || []), JSON.stringify(blacklist || []), source);
  db.prepare('UPDATE chapters SET ai_score = ? WHERE novel_id = ? AND chapter_index = ?')
    .run(scoreInt, novelId, idx);
}

// 正文层"无家人"违规 LLM 复核：灵感设定无家人且正文命中亲属称谓时调用。
// 模型判定亲属是否真是主角的家人（排除配角自呼其亲/已故背景/比喻等误伤），避免正则直报导致无辜重生成。
async function runFamilyViolationCheck(config, concept, full, kinMatches) {
  const excerpts = kinMatches.map((m) => {
    const idx = full.indexOf(m);
    const start = Math.max(0, idx - 60);
    return full.slice(start, idx + m.length + 60).replace(/\s+/g, ' ');
  }).slice(0, 8);
  const userContent = `【用户灵感（节选）】\n${String(concept).slice(0, 500)}\n\n【正文命中亲属称谓的上下文片段】\n${excerpts.map((s, i) => `${i + 1}. …${s}…`).join('\n')}\n\n请判定这些亲属是否以"主角的在世家人"身份出现。`;
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: CONCEPT_FAMILY_CHECK_SYSTEM },
      { role: 'user', content: userContent }
    ],
    maxTokens: 400
  });
  const j = extractJson(r.content) || {};
  return { violating: !!j.violating, evidence: String(j.evidence || ''), reason: String(j.reason || '') };
}

// 方案逻辑自洽复核：设定与行为硬矛盾检测（高学历却不懂学问/工程师不会本行）。
// 输入截取主角+主要角色设定与前 8 章概要（~4000 字符），失败静默放行（宁放行不误伤）
async function checkPlanCoherence(skeleton, send, config) {
  try {
    const chars = Array.isArray(skeleton?.characters) ? skeleton.characters : [];
    const charBlock = chars.slice(0, 6).map((c) =>
      `- ${c.name || '?'}（${c.role_type || '角色'}）：${[c.background, c.description, c.ability, c.personality].filter(Boolean).join('；')}`
    ).join('\n').slice(0, 2200);
    const chapters = Array.isArray(skeleton?.chapters) ? skeleton.chapters : [];
    const chapBlock = chapters.slice(0, 8).map((c) =>
      `第${c.chapter_index || '?'}章 ${c.title || ''}：${c.summary || ''}`
    ).join('\n').slice(0, 2600);
    if (!charBlock || !chapBlock) return [];
    const r = await chat({
      config,
      task: 'analysis',
      wantsJson: true,
      messages: [
        { role: 'system', content: PLAN_COHERENCE_CHECK_SYSTEM },
        { role: 'user', content: `【角色设定】\n${charBlock}\n\n【前几章剧情概要】\n${chapBlock}\n\n请检查设定与行为是否存在硬矛盾。` }
      ],
      maxTokens: 600
    });
    const j = extractJson(r.content) || {};
    const issues = Array.isArray(j.issues) ? j.issues : [];
    return issues
      .map((it) => `设定与剧情矛盾（${String(it.reason || '').slice(0, 60)}：${String(it.evidence || '').slice(0, 120)}）`)
      .filter((s) => s.length > 12)
      .slice(0, 3);
  } catch {
    return [];
  }
}

// 开局章节快进检测：前3章正文若已把后续章节的剧情写完（把三章的量塞进一章），判定为节奏事故
// 对照"本章概要 + 后续章节概要"与"正文全文抽样"判断，reason 须指出撞了后面哪章的什么剧情
// 角色状态快照：读取某小说最近一次状态（chapter_index < idx 的最大章）
function getLatestCharacterStates(novelId, beforeIdx) {
  const row = db.prepare(
    'SELECT chapter_index, states FROM character_states WHERE novel_id = ? AND chapter_index < ? ORDER BY chapter_index DESC LIMIT 1'
  ).get(novelId, beforeIdx);
  if (!row) return { chapterIndex: 0, list: [] };
  try {
    const parsed = JSON.parse(row.states);
    return { chapterIndex: row.chapter_index, list: Array.isArray(parsed) ? parsed : [] };
  } catch { return { chapterIndex: row.chapter_index, list: [] }; }
}

// 角色状态快照：从本章正文提取状态变化并合并上一章快照，写入 character_states（失败不阻塞）
async function updateCharacterStates(config, novel, idx, full) {
  const prev = getLatestCharacterStates(novel.id, idx);
  const prevBlock = prev.list.length
    ? `【上一章（第${prev.chapterIndex}章）末角色状态】\n${prev.list.map((s) => `- ${s.name}：${s.changes || ''}`).join('\n')}`
    : '（无历史状态记录）';
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: CHARACTER_STATE_SYSTEM },
      { role: 'user', content: `${prevBlock}\n\n【第${idx}章正文】\n${String(full).slice(0, 6000)}` }
    ],
    maxTokens: 600
  });
  const j = extractJson(r.content);
  const changes = Array.isArray(j?.states) ? j.states.filter((s) => s && s.name && s.changes) : [];
  if (!changes.length) {
    // 本章无变化：沿用上一章快照（保持时间线连续）
    if (prev.list.length) {
      db.prepare('INSERT OR REPLACE INTO character_states (novel_id, chapter_index, states) VALUES (?,?,?)')
        .run(novel.id, idx, JSON.stringify(prev.list));
    }
    return;
  }
  // 合并：上一章状态为底，本章变化覆盖同名角色
  const merged = [...prev.list.filter((p) => !changes.some((c) => c.name === p.name))];
  for (const c of changes) merged.push({ name: c.name, changes: String(c.changes) });
  // 全书角色状态链不设数量上限：slice(0,20) 曾使第 21 个角色起的状态永久断裂
  // （上一章快照被截断，后续章节只见前 20 人——配角状态丢失是角色性格漂移的隐性来源）。
  // 合并已按角色名去重，全量保留即可；体积由 prompt 注入端（charStateBlock 截断）控制。
  db.prepare('INSERT OR REPLACE INTO character_states (novel_id, chapter_index, states) VALUES (?,?,?)')
    .run(novel.id, idx, JSON.stringify(merged));
  return merged;
}

// 记忆链补建：手动粘贴/外部编辑的章节不经过生成管线的记忆后处理（摘要/角色状态），
// 直接续写下一章时前情摘要、脉络时间线、角色状态全部缺失，模型只能看到上一章末尾几百字
// → 续不上、剧情重演。生成正文前为缺记忆的近期章节（beforeIdx 之前最多 3 章）补建，失败不阻塞。
async function backfillChapterMemory(novel, config, send, beforeIdx) {
  const rows = db.prepare(
    "SELECT id, chapter_index, title, content FROM chapters WHERE novel_id = ? AND chapter_index < ? AND content != '' AND (summary IS NULL OR summary = '') ORDER BY chapter_index DESC LIMIT 3"
  ).all(novel.id, beforeIdx);
  for (const ch of rows.reverse()) {
    try {
      const r = await chat({
        config,
        task: 'summary',
        messages: [
          { role: 'system', content: AUTO_SUMMARY_SYSTEM },
          { role: 'user', content: `第${ch.chapter_index}章 标题：${ch.title || ''}\n\n${String(ch.content).slice(0, 4000)}` }
        ],
        maxTokens: 500
      });
      const summary = (r.content || '').trim();
      if (summary) {
        db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(summary, ch.id);
        if (send) send({ type: 'status', message: `第 ${ch.chapter_index} 章缺少记忆摘要，已自动补建` });
      }
    } catch { /* 单章摘要失败继续 */ }
    try {
      await updateCharacterStates(config, novel, ch.chapter_index, ch.content);
    } catch { /* 状态提取失败继续 */ }
    try {
      const kRes = await chat({
        config,
        task: 'analysis',
        messages: [
          { role: 'system', content: KEY_MOMENTS_SYSTEM },
          { role: 'user', content: `第${ch.chapter_index}章 标题：${ch.title || ''}\n\n${String(ch.content).slice(0, 4000)}` }
        ],
        maxTokens: 1000
      });
      const km = extractJson(kRes.content);
      if (Array.isArray(km)) {
        for (const m of km.filter(Boolean).map(String).slice(0, 8)) {
          addKeyMomentUnique(novel.id, m, ch.chapter_index);
        }
      }
    } catch { /* 关键事实提取失败继续 */ }
    try {
      const fRes = await chat({
        config,
        task: 'analysis',
        messages: [
          { role: 'system', content: FORESHADOW_ANALYZE_SYSTEM },
          { role: 'user', content: `第${ch.chapter_index}章 标题：${ch.title || ''}\n\n${String(ch.content).slice(0, 4000)}` }
        ],
        maxTokens: 1000
      });
      const fo = extractJson(fRes.content);
      if (fo) {
        const newList = Array.isArray(fo.new) ? fo.new.filter(Boolean).map(String).slice(0, 10) : [];
        for (const c of newList) {
          insertForeshadowUnique(novel.id, c, ch.chapter_index);
        }
      }
    } catch { /* 伏笔提取失败继续 */ }
  }
  if (rows.length) {
    try { refreshMemoryFile(novel.id); } catch { /* 记忆文件重建失败不阻塞 */ }
  }
  return rows.length;
}

// 下一章概要衔接校准：上一章实际正文可能已偏离原规划（作者手动改写/粘贴了自己的正文），
// 本章概要若按规划链走会把"规划里的上一章"当成既定前情 → 与实际正文脱节。
// 生成前判定衔接性，脱节时改写本章概要（保留核心推进方向，桥接到上一章实际结尾）并落库，
// 让后续生成都基于校准后的概要。返回改写后的概要（未改写返回 null）。
async function calibrateNextSummary(novel, config, send, idx, prevContent) {
  if (!prevContent || String(prevContent).length < 300) return null;
  const cur = getChapter(novel.id, idx);
  if (!cur || !cur.summary || String(cur.summary).includes('自动生成占位')) return null;
  try {
    const r = await chat({
      config,
      task: 'analysis',
      wantsJson: true,
      messages: [
        { role: 'system', content: NEXT_SUMMARY_CALIBRATE_SYSTEM },
        { role: 'user', content: `【上一章实际结尾】\n…${String(prevContent).slice(-1200)}\n\n【本章（第${idx}章）现有规划概要】\n${String(cur.summary).slice(0, 300)}\n${cur.hook ? `【本章结尾钩子】${cur.hook}` : ''}\n\n请判定本章概要能否从上一章实际结尾自然衔接。` }
      ],
      maxTokens: 400
    });
    const j = extractJson(r.content) || {};
    if (j.connected) return null;
    const fixed = String(j.rewritten_summary || '').trim();
    if (fixed.length < 20) return null;
    db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(fixed, cur.id);
    if (send) send({ type: 'status', message: `上一章实际正文与本章规划脱节，已自动校准第 ${idx} 章概要` });
    return fixed;
  } catch { /* 校准失败不阻塞 */ }
  return null;
}

async function runAdvanceCheck(config, idx, targetChapters, summary, full, nextSummaries = []) {
  const nextText = (nextSummaries || []).filter(Boolean).map((s, i) => `第${idx + i + 1}章概要：${String(s).slice(0, 120)}`).join('\n');
  const text = String(full || '');
  const midStart = Math.floor(text.length * 0.4);
  const sample = `${text.slice(0, 400)}\n……（中段）……\n${text.slice(midStart, midStart + 600)}\n……（结尾）……\n${text.slice(-800)}`;
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: ADVANCE_CHECK_SYSTEM },
      { role: 'user', content: `【本章序号】第${idx}章（全书规划 ${targetChapters || '?'} 章）\n【本章剧情概要（本章只允许写这些内容）】\n${String(summary || '（未提供）')}\n\n【后续章节概要（这些内容严禁在本章提前出现）】\n${nextText || '（后续章节概要未提供，请按本章概要范围判断）'}\n\n【正文抽样（开头/中段/结尾）】\n${sample}\n\n请判定正文是否把后续章节概要中的核心事件提前写完了。判定要点：正文里出现的事件若能在"后续章节概要"中找到对应（如境界突破/拜师/击败某敌/进入某地图），即为快进。仅在本章概要范围内推进到收尾钩子不算快进。` }
    ],
    maxTokens: 300
  });
  const j = extractJson(r.content) || {};
  return { advanced: !!j.advanced, reason: String(j.reason || '') };
}

async function runDetection(config, text) {
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: AI_DETECT_SYSTEM },
      { role: 'user', content: `请检测以下章节的 AI 痕迹。\n\n${String(text).slice(0, 6000)}` }
    ],
    maxTokens: 2500
  });
  const det = extractJson(r.content) || {};
  return {
    score: Math.max(0, Math.min(100, Number(det.score) || 0)),
    issues: Array.isArray(det.issues)
      ? det.issues.filter((i) => i && i.quote)
      : []
  };
}

// 故事可读性检测：文笔干净不等于看得下去。评分 6 个维度，平均≤5 或任一维度≤4 判为 rewrite，
// 其 issues 小句进入整章重生成反馈，让模型知道自己差在哪、往哪引爆
async function runReadability(config, text) {
  const r = await chat({
    config,
    task: 'analysis',
    wantsJson: true,
    messages: [
      { role: 'system', content: STORY_READABILITY_SYSTEM },
      { role: 'user', content: `请评估以下章节的故事可读性。\n\n${sampleText(String(text), 6000)}` }
    ],
    maxTokens: 2200
  });
  const rv = extractJson(r.content) || {};
  const pd = rv.per_dimension && typeof rv.per_dimension === 'object' ? rv.per_dimension : {};
  const dims = ['curiosity', 'desire', 'tension', 'emotion', 'hook', 'momentum'];
  const scores = dims.map((k) => {
    const v = Number(pd[k]);
    return Number.isFinite(v) ? Math.max(0, Math.min(10, v)) : null;
  });
  // 解析失败（各维度都取不到有效分数）时不误判为 rewrite，视为 pass（宁放行不误伤）
  const hasValidScore = scores.some((v) => v !== null);
  const validScores = scores.filter((v) => v !== null);
  const average = validScores.length ? validScores.reduce((a, b) => a + b, 0) / validScores.length : 0;
  const anyLow = dims.some((k, i) => scores[i] !== null && scores[i] <= 4);
  const verdict = !hasValidScore
    ? 'pass'
    : (rv.verdict === 'rewrite' || rv.verdict === 'fail' || average <= 5 || anyLow ? 'rewrite' : 'pass');
  return {
    average: Math.round(average * 10) / 10,
    verdict,
    issues: Array.isArray(rv.issues)
      ? rv.issues.filter((i) => i && i.quote)
      : []
  };
}

// 质量门核心：润色 → 检测 → 未达标再润色（带上轮 issues + 黑名单），直到达标或达轮次上限。
// 收敛保护：本轮评分没有比上一轮更好时立即停止并回退到上一轮版本——
// 反复整章改写会让文字向模型默认文风收敛，越改 AI 味越重（过度润色是文风同质化的主因）
async function iteratePolish(config, novel, text, { onStatus, maxRounds = AI_MAX_ROUNDS, opts = {} } = {}) {
  let current = String(text || '').trim();
  let lastDetect = { score: 0, issues: [] };
  let blacklist = [];
  const rounds = [];
  let prevScore = null;
  let prevText = null;
  let prevDet = null;
  let prevBlacklist = [];
  // v1.4.110：专项问题清单（形容词/逻辑），随轮次向后传递。
  // 注意 rounds[].adjIssues 存的是计数（供调用方统计），列表在这里单独传递
  let carryIssues = [];

  for (let round = 0; round < maxRounds; round++) {
    const hitsBefore = scanAiPatterns(current);
    const flagWords = blacklistFlagWords(hitsBefore, current.length);

    if (onStatus) {
      onStatus(round === 0 ? '正在去除 AI 味…' : `检测到 AI 味，正在再润色（第 ${round + 1} 轮）…`);
      if (flagWords.length) onStatus(`高频复用 AI 腔词：${flagWords.join('、')}，将改写冗余复用处…`);
    }

    const pRes = await chat({
      config,
      task: 'polishing',
      messages: [
        { role: 'system', content: buildPolishWithIssues(
          getStyles(parseStyleIds(novel)),
          novel.style_baseline,
          novel.style_samples,
          round === 0
            ? (opts.extraIssues || [])
            : [...carryIssues, ...(lastDetect.issues || [])],
          flagWords,
          parseStylePresets(novel),
          opts
        ) },
        { role: 'user', content: `以下是一章小说原稿。请只修改存在 AI 痕迹的句子（按系统提示逐条处理），其余内容逐字保留原样，保持剧情、人设与本书语感不变。没有问题的段落一个字都不要动。\n\n原稿：\n${current}` }
      ],
      maxTokens: Math.max(4000, Math.min(32000, (current.length + 2000) * 2))
    });
    const polished = (pRes.content || '').trim();
    if (!polished) break;
    current = polished;

    // 检测 + 黑名单硬过滤，合并评分
    let det = { score: 0, issues: [] };
    try { det = await runDetection(config, current); } catch { /* 检测失败不阻塞 */ }
    lastDetect = det;
    const hitsAfter = scanAiPatterns(current);
    blacklist = blacklistFlagWords(hitsAfter, current.length);
    const total = Math.min(100, det.score + blacklistPenalty(hitsAfter, current.length));
    // 形容词专项：把修饰过载类命中转成定向问题清单，下一轮润色逐条处理
    const adjIssues = hitsAfter
      .filter((h) => /形容词密度|定语链|套版修饰|"是……的"|"地"字状语|"X而Y"|"又X又Y"|"感到\+修饰"|"地"字状语|三连"而"/.test(String(h.word)))
      .slice(0, 3)
      .map((h) => ({ category: '形容词过载', quote: '', problem: String(h.word), suggestion: '按提示删减修饰词，改用动作/细节/后果' }));
    // v1.4.110 剧情/场景/对话逻辑专项：逻辑类命中转定向修复清单（与形容词同机制），
    // 让"纯对话长跑/信息倾倒/场景瞬移/时刻倒流"等问题进入下一轮逐条处理
    const logicIssues = hitsAfter
      .filter((h) => /^(纯对话长跑|对话信息倾倒|对话长度均匀|场景瞬移链|时刻倒流|裸对话开场|指代连跑|情绪名词直报)/.test(String(h.word)))
      .slice(0, 3)
      .map((h) => {
        const w = String(h.word);
        const cat = w.startsWith('纯对话') || w.startsWith('对话') || w.startsWith('指代') ? '对话逻辑'
          : w.startsWith('场景') || w.startsWith('裸对话') ? '场景逻辑' : '剧情逻辑';
        return { category: cat, quote: '', problem: w, suggestion: cat === '对话逻辑' ? '按军规 8-9 条修复：插动作/拆独白，信息与剧情不变' : '按军规 10-11 条修复：补位移过渡/锚定场景/修正时刻' };
      });
    // v1.5.4（用户实报"继续去 AI 味"）：句式/节奏/明喻类命中此前从不进重写清单——
    // 形容词与逻辑类有专属白名单正则，其余 50+ 个检测器（句式模板/段落节奏/明喻/
    // 黑名单词密度）的命中只参与罚分，模型重写时不知道具体问题在哪。全部转入
    // 下一轮逐条处理清单（buildPolishWithIssues 上限 8 条：形容词 3+逻辑 3+句式 4
    // 由 detect.issues 让位——机械检测定位比 AI 判分更精准，优先传机械命中）
    const consumed = new Set([...adjIssues, ...logicIssues]);
    const seenStyle = new Set();
    const styleIssues = hitsAfter
      .filter((h) => h && h.template && String(h.word || '').length > 12 && !consumed.has(h))
      .filter((h) => {
        const w = String(h.word).slice(0, 20);
        if (seenStyle.has(w)) return false;
        seenStyle.add(w);
        return true;
      })
      .slice(0, 4)
      .map((h) => ({ category: '句式与节奏', quote: '', problem: String(h.word), suggestion: '按问题描述改写对应句子，改后不得与原文同构' }));
    rounds.push({ round: round + 1, detectScore: det.score, blacklistPenalty: blacklistPenalty(hitsAfter, current.length), score: total, blacklist, adjIssues: adjIssues.length, logicIssues: logicIssues.length, styleIssues: styleIssues.length });
    carryIssues = [...adjIssues, ...logicIssues, ...styleIssues];

    // 收敛保护：与上一轮比较，无改善即停（保留更好的上一版）
    if (prevScore != null && total >= prevScore) {
      if (prevText) {
        current = prevText;
        lastDetect = prevDet || lastDetect;
        blacklist = prevBlacklist;
        rounds[rounds.length - 1].reverted = true;
        if (onStatus) onStatus(`本轮润色未带来改善（${total} 分 ≥ 上一轮 ${prevScore} 分），已保留上一版`);
      }
      break;
    }
    prevScore = total;
    prevText = current;
    prevDet = det;
    prevBlacklist = blacklist;

    if (onStatus && blacklist.length) onStatus(`仍高频复用 AI 腔词：${blacklist.join('、')}…`);

    if (total <= aiScorePass() && blacklist.length === 0) break;
  }
  return { text: current, lastDetect, blacklist, rounds };
}

// 剧情逻辑修复循环：根据 checkPlotConsistency 检测出的问题逐条修复，保持文风/人设不变
async function iteratePlotFix(config, novel, text, issues, { onStatus } = {}) {
  if (!issues || !issues.length) return { text: String(text || '').trim(), fixed: false };
  const highIssues = issues.filter((i) => i.severity === 'high' || i.severity === 'medium');
  if (!highIssues.length) return { text: String(text || '').trim(), fixed: false };
  if (onStatus) onStatus(`检测到 ${highIssues.length} 处剧情逻辑问题，正在修复…`);

  // v1.4.110：场景/对话类问题优先修——它们是读者第一眼能看到的硬伤
  // （space/scene_anchor/dialogue_monologue/info_dump/dialogue_style/pov_stability）
  const SCENE_DIALOGUE_TYPES = new Set(['space', 'scene_anchor', 'dialogue_monologue', 'info_dump', 'dialogue_style', 'pov_stability', 'common_sense']);
  highIssues.sort((a, b) => {
    const aS = SCENE_DIALOGUE_TYPES.has(String(a.type)) ? 0 : 1;
    const bS = SCENE_DIALOGUE_TYPES.has(String(b.type)) ? 0 : 1;
    if (aS !== bS) return aS - bS;
    const aH = a.severity === 'high' ? 0 : 1;
    const bH = b.severity === 'high' ? 0 : 1;
    return aH - bH;
  });

  let current = String(text || '').trim();
  for (let round = 0; round < 3; round++) {
    const issueList = highIssues
      .slice(0, 6)
      .map((it, i) => `${i + 1}. 【${it.type}】${it.description}${it.quote ? `（原文："${it.quote}"）` : ''}`)
      .join('\n');

    const r = await chat({
      config,
      task: 'polishing',
      messages: [
        { role: 'system', content: buildPlotFixSystem(
          getStyles(parseStyleIds(novel)),
          novel.style_baseline,
          novel.style_samples,
          parseStylePresets(novel)
        ) },
        { role: 'user', content: `以下是一章小说正文，存在剧情逻辑问题。请按上面列出的问题逐条修复，保持文风与人设不变。

【需要修复的逻辑问题】
${issueList}

【原文】
${current}` }
      ],
      maxTokens: Math.max(4000, Math.min(32000, (current.length + 2000) * 2))
    });

    const fixed = (r.content || '').trim();
    if (!fixed || fixed.length < current.length * 0.3) break;
    current = fixed;

    // 复检：如果修复后问题消失就不再迭代
    if (round === 0) {
      const recheck = await checkPlotConsistency(novel.id, -1, current, config).catch(() => null);
      if (recheck && recheck.overall_consistency === 'consistent') {
        if (onStatus) onStatus('逻辑问题已全部修复');
        break;
      }
      if (recheck && recheck.overall_consistency === 'minor_issues') {
        if (onStatus) onStatus('主要逻辑问题已修复，剩余轻微问题不影响阅读');
        break;
      }
    }

    if (onStatus) onStatus(`正在做第 ${round + 2} 轮逻辑修复…`);
  }
  return { text: current, fixed: true };
}

function requireLLM() {
  const config = getLLMConfig();
  // ollama 本地模型无需 API Key
  if (!config || !config.model || (!config.apiKey && config.provider !== 'ollama')) {
    const e = new Error('尚未配置大模型 API（请先在「设置」中配置 API Key 与模型）');
    e.code = 'NO_LLM';
    return { config: null, error: e };
  }
  return { config, error: null };
}

// 思考过程翻译：reasoning 含英文时异步翻译成中文，通过 snapshot 推送更新前端显示
registerTranslator(async (text) => {
  try {
    const { config } = requireLLM();
    if (!config || !config.apiKey) return null;
    const r = await chat({
      skipThinking: true,
      config,
      messages: [
        { role: 'system', content: '你是专业翻译。将以下 AI 推理思考过程翻译成自然流畅的简体中文，保持原意、逻辑结构和语气。只输出翻译结果，不添加解释或注释。原文中已有的中文保留。' },
        { role: 'user', content: text }
      ],
      maxTokens: Math.min(8192, Math.max(2048, Math.ceil(text.length * 0.6))),
      temperature: 0.3,
      onDelta: () => {}
    });
    const zh = (r.content || '').trim();
    return zh.length > 20 ? zh : null;
  } catch { return null; }
});

// 多模型交叉评审：从已启用的多模型配置里挑一个与当前写作模型不同的可用模型，
// 作为"第二读者"做终审。单模型环境返回 null（调用方跳过，不增加成本）。
function pickReviewerConfig(currentConfig) {
  try {
    const cur = normalizeLLMConfig(currentConfig || {});
    for (const m of getModels()) {
      if (!m || !m.enabled) continue;
      const raw = m.config || {};
      if (!raw.model) continue;
      const usable = raw.provider === 'ollama' || raw.provider === 'transformers' ? true : !!raw.apiKey;
      if (!usable) continue;
      if ((raw.baseUrl || '') === (cur.baseUrl || '') && raw.model === cur.model) continue;
      return normalizeLLMConfig(raw);
    }
  } catch { /* 交叉评审选择失败则跳过 */ }
  return null;
}

async function runLLMStream(config, messages, { onDelta, ctrl, maxTokens, task, timeout, streamIdleTimeout, wantsJson, temperature } = {}) {
  // 流式调用默认给更长空闲阈值（10 分钟）：思考型模型开头可能长时间无流式输出，300s 会被误杀
  const idleTimeout = Number(streamIdleTimeout) > 0 ? streamIdleTimeout : 600000;
  const callChat = () => chat({
    config,
    task,
    messages,
    maxTokens,
    temperature,
    signal: ctrl?.signal,
    timeout: timeout || 600000,
    wantsJson
  });
  if (config?.forceNonStreaming) {
    return callChat().then((r) => {
      if (r?.content && onDelta) onDelta(r.content);
      return r;
    });
  }
  const r = await chat({
    config,
    task,
    messages,
    maxTokens,
    temperature,
    signal: ctrl?.signal,
    onDelta,
    streamIdleTimeout: idleTimeout,
    wantsJson
  });
  // 空输出兜底：流式正常结束但 content 为空（思考型模型把输出全耗在思考上/网关空响应），
  // 自动用非流式重试一次，maxTokens 翻倍防思考再吞输出。调用方不再需要各自处理"AI 未返回内容"
  const content = String(r?.content || '');
  if (!content.trim() && !ctrl?.signal?.aborted) {
    const retry = await chat({
      config,
      task,
      messages,
      maxTokens: Math.min(65536, (Number(maxTokens) || 4096) * 2),
      temperature,
      signal: ctrl?.signal,
      timeout: timeout || 600000
    }).catch(() => null);
    const retryText = String(retry?.content || '');
    if (retryText.trim()) {
      if (onDelta) onDelta(retryText);
      return retry;
    }
    return retry || r;
  }
  return r;
}

// 通用：流式生成 + JSON 解析，失败带格式强化提示自动重试（最多 3 次，重试时递增 max_tokens）。
// 返回解析后的对象，3 次全败返回 null（由调用方决定降级/报错），并留存坏样本供离线诊断
// v1.5.25（用户实报"云端模型显示格式返回错误后自动停止"）：传输类异常（网关超时/过载/
// 网络瞬断/429）此前不经重试直接上抛终止整条生成链——只有 JSON 解析失败才重试。
// 现与正文/方案生成路径对齐：瞬时错误同等重试；断流时先尝试解析已收到的残卷（尾部断流
// 时 JSON 往往已完整，直接救回免重发）；确定性 4xx（认证/参数/模型不存在）仍快速失败。
// 全部尝试耗尽时：从未收到过任何正文 → 抛真实传输原因（用户看到的不再是误导性的
// "无法解析"，而是超时/过载的可操作提示）。
async function streamJsonWithRetry(config, { ctrl, send, baseMsgs, maxTokens, task = 'planning', attemptStart = 1, onDeltaExtra }) {
  const REMINDER = '\n\n【重要提醒】你上一次的输出无法被解析为 JSON。输出前先在脑内构造完整、合法、可解析的 JSON，再一次性输出。只输出一个 JSON 对象或数组，不要输出任何说明文字、markdown 代码块标记（```）、注释或多余字符。确保所有字符串值中的双引号用 \\" 转义，换行用 \\n 转义。不要输出 think/thinking 内容。';
  // 总预算：3 次全量重试在慢模型/病态网关下最坏可叠到 2 小时，20 分钟后不再重试
  const startTs = Date.now();
  const RETRY_BUDGET_MS = 20 * 60 * 1000;
  let lastFull = '';
  let lastErr = null; // 最近一次传输类异常（格式失败时为 null）
  let gotAnyText = false; // 是否曾有尝试收到过正文（区分"传输全断"与"格式全坏"）
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (ctrl?.signal?.aborted) return null; // 用户已停止/任务已被中止，立即退出
    if (attempt > 1) {
      if (Date.now() - startTs > RETRY_BUDGET_MS) break; // 预算耗尽，交由调用方按解析失败降级
      send?.(lastErr
        ? { type: 'status', message: `模型连接异常（${String(lastErr.message || lastErr).slice(0, 60)}），正在重试（第 ${attempt} 次）…` }
        : { type: 'status', message: `AI 返回格式异常，正在重试（第 ${attempt} 次）…` });
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
    const msgs = attempt === 1 ? baseMsgs : [...baseMsgs, { role: 'user', content: REMINDER }];
    const mt = attempt > 1 ? Math.min(65536, Math.round(maxTokens * (1 + attempt * 0.5))) : maxTokens;
    let full = '';
    try {
      await runLLMStream(config, msgs, {
        ctrl,
        task,
        maxTokens: mt,
        wantsJson: true,
        onDelta: (d) => { full += d; send?.({ type: 'delta', content: d }); onDeltaExtra?.(d, full); }
      });
      lastErr = null;
    } catch (e) {
      // 用户主动停止：沿用 null 约定交由调用方按中止/降级处理
      if (e?.name === 'AbortError' && ctrl?.signal?.aborted) return null;
      const msg = String(e?.message || e);
      // 4xx 确定性错误（认证/参数/模型不存在；429 限流除外）重试不会成功，立即终止
      if (/HTTP\s+4\d\d/.test(msg) && !/429/.test(msg)) throw e;
      lastErr = e;
      if (full && full.trim()) {
        gotAnyText = true;
        lastFull = full;
        // 断流残卷先尝试解析：尾部断流时 JSON 往往已完整，直接救回免重发
        const salvaged = extractJson(full);
        if (salvaged) return salvaged;
      }
      continue; // 瞬时错误计入重试（下一轮自带退避）
    }
    lastFull = full;
    if (full && full.trim()) gotAnyText = true;
    const obj = extractJson(full);
    if (obj) return obj;
  }
  // 传输全断（从未收到任何正文）：抛真实原因，别让用户看误导性的"无法解析"
  if (lastErr && !gotAnyText) throw lastErr;
  // 坏输出样本留存（最近 20 条，带 err= 字段分辨传输失败与格式失败）
  try {
    const fs = await import('node:fs');
    const pathMod = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dataDir = process.env.NOVEL_DATA_DIR || pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), 'data');
    const sampleFile = pathMod.join(dataDir, 'bad_json_samples.log');
    const entry = `[${new Date().toISOString()}] len=${String(lastFull || '').length}${lastErr ? ` err=${String(lastErr.message || lastErr).slice(0, 120).replace(/\s+/g, ' ')}` : ''} head=${String(lastFull || '').slice(0, 300).replace(/\s+/g, ' ')}\n`;
    fs.appendFileSync(sampleFile, entry);
    try {
      const lines = fs.readFileSync(sampleFile, 'utf8').trim().split('\n');
      if (lines.length > 20) fs.writeFileSync(sampleFile, lines.slice(-20).join('\n') + '\n');
    } catch { /* 截断失败不阻塞 */ }
  } catch { /* 样本留存失败不阻塞 */ }
  return null;
}

// 429（限流/配额）识别：兼容 "HTTP 429"、"rpm exhausted"、"rate limit"、"too many requests"、"quota"
function isRateLimitError(e) {
  return /429|quota|too many|rate limit|rpm/i.test(e?.message || '');
}

function isTimeoutError(e) {
  return /超时|timeout|请求超时|网络请求失败|连接中断/i.test(e?.message || '');
}

/**
 * 批量分块分析（风格库 / 学习知识库共用）。
 * 通过全局限速器控制请求速率，避免打满模型服务商 RPM 触发 429 后整体失败：
 * - 每个 LLM 请求前 await rateLimit.acquire()
 * - 429 时进入冷却并降低速率，最多重试 4 次（含退避），仍失败才放弃该块
 * - 超时按指数退避重试 3 次
 * @param {object} opts
 * @param {object} opts.config LLM 配置
 * @param {object} opts.ctrl SSE AbortController
 * @param {string[]} opts.chunks 分块文本数组
 * @param {(chunk:string, chunkIndex:number) => string} opts.buildUserMessage 构造第 chunkIndex 块的 user prompt
 * @param {object} opts.sse { send }
 * @returns {Promise<Array>} 各块成功解析的分析结果
 */
async function analyzeChunksRateLimited({ config, ctrl, chunks, buildUserMessage, sse, onChunkDone }) {
  const signal = ctrl?.signal;
  const sleepWithSignal = (ms) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('AbortError'), { name: 'AbortError' }));
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => { clearTimeout(timer); reject(Object.assign(new Error('AbortError'), { name: 'AbortError' })); };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
  // v1.4.54：动态 worker pool 替代批次屏障——完成一块立即取下一块，
  // 不再因 1 块退避拖累整批。结果按原始 chunkIndex 保序。
  // v1.4.110：并发 5→8——配合限速器自适应（429 时 onRateLimited 自动降速），
  // 高并发把逐块分析墙钟时间压缩近一半；限速保护仍由 rateLimitAcquire 兜底
  const concurrency = 8;
  const results = new Array(chunks.length).fill(null);
  let totalDone = 0;
  let nextIdx = 0;
  let aborted = false;
  const report = () => sse.send({
    type: 'progress',
    progress: 5 + Math.round((totalDone / chunks.length) * 70),
    message: `正在分析（${totalDone}/${chunks.length} 块）…`
  });

  async function processChunk(chunkIndex) {
    const chunk = chunks[chunkIndex];
    // v1.4.110：重试 4→3；v1.4.131：maxTokens 1200→3000——块分析从 8 维 1-2 句
    // 扩到 11 维 2-4 句（新增过渡/伏笔/节奏三维度），1200 token 装不下会被截断成
    // 非法 JSON 反而触发重试；失败块重试仍 3 次不变
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (aborted) return;
      try {
        await rateLimitAcquire(signal);
        const r = await runLLMStream(config, [
          { role: 'system', content: PER_CHUNK_ANALYSIS_SYSTEM },
          { role: 'user', content: buildUserMessage(chunk, chunkIndex) }
        ], {
          ctrl,
          maxTokens: 3000,
          streamIdleTimeout: 600000
        });
        if (r?.content) {
          const parsed = extractJson(r.content);
          if (parsed) {
            results[chunkIndex] = parsed;
            totalDone++;
            report();
            // v1.4.54：每块分析完成即回调，供管线增量落盘
            if (typeof onChunkDone === 'function') {
              try { onChunkDone(chunkIndex, parsed); } catch { /* 回调失败不影响分析 */ }
            }
            return;
          }
          if (attempt < 3) {
            sse.send({ type: 'status', message: `分析返回格式异常，正在重试（第 ${attempt} 次）…` });
            continue;
          }
        }
        return;
      } catch (e) {
        if (ctrl?.signal?.aborted) { aborted = true; return; }
        if (isRateLimitError(e) && attempt < 3) {
          onRateLimited(e.retryAfter);
          sse.send({ type: 'status', message: `分析请求触发限流，已降低速率并在冷却后自动重试（第 ${attempt} 次）…` });
          continue;
        }
        if (isTimeoutError(e) && attempt < 3) {
          await sleepWithSignal(Math.pow(2, attempt) * 3000);
          continue;
        }
        return;
      }
    }
  }

  async function worker() {
    while (nextIdx < chunks.length && !aborted) {
      const idx = nextIdx++;
      await processChunk(idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker());
  await Promise.allSettled(workers);
  if (aborted) throw new Error('AbortError');
  // 过滤掉失败的块（null），只保留成功的
  return results.filter(Boolean);
}

/**
 * 综合合成请求（风格库 / 知识库共用的最后一步），带限速与 429 自适应重试。
 * @param {object} opts
 * @param {object} opts.config LLM 配置
 * @param {object} opts.ctrl SSE AbortController
 * @param {string} opts.system 综合阶段的 system prompt
 * @param {string} opts.user 综合阶段的 user prompt
 * @param {object} opts.sse { send }
 * @returns {Promise<{content:string}>} 综合请求结果
 */
async function synthesizeWithRateLimit({ config, ctrl, system, user, sse }) {
  const signal = ctrl?.signal;
  const sleepWithSignal = (ms) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('AbortError'), { name: 'AbortError' }));
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => { clearTimeout(timer); reject(Object.assign(new Error('AbortError'), { name: 'AbortError' })); };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      await rateLimitAcquire(signal);
      return await runLLMStream(config, [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ], {
        ctrl,
        task: 'research',
        maxTokens: 4000,
        streamIdleTimeout: 600000,
        onDelta: (d) => sse.send({ type: 'delta', content: d })
      });
    } catch (e) {
      if (ctrl?.signal?.aborted) throw new Error('AbortError');
      if (isRateLimitError(e) && attempt < 4) {
        onRateLimited(e.retryAfter);
        const waitSec = Math.max(5, Math.round(getLimiterState().cooldownSeconds));
        sse.send({ type: 'status', message: `综合合成请求限流，已降低速率并在 ${waitSec} 秒冷却后重试（第 ${attempt} 次）…` });
        continue;
      }
      if (isTimeoutError(e) && attempt < 3) {
        await sleepWithSignal(Math.pow(2, attempt) * 3000);
        continue;
      }
      throw e;
    }
  }
  throw new Error('综合合成请求多次失败，请稍后重试或检查模型状态。');
}

/** 全文分块：最多 60 块，每块至少 20K 字，超大文本自动增大块大小。
 * v1.4.110 速度优化：块大小 15K→20K、上限 80→60——LLM 调用次数减少 25%，
 * 单块 token 增大仍在安全范围；超过 60 块时均匀抽样 48 块（保首尾与中段），
 * 风格/知识分析是统计任务，代表性抽样即可覆盖全书特征 */
function chunkWholeText(text) {
  const maxChunks = 60;
  const minChunkSize = 20000;
  const chunkSize = Math.max(minChunkSize, Math.ceil(text.length / maxChunks));
  const chunks = [];
  for (let i = 0; i < text.length; i += chunkSize) {
    chunks.push(text.slice(i, i + chunkSize));
  }
  if (chunks.length > 48) {
    const sampled = [chunks[0]];
    const step = (chunks.length - 2) / 46;
    for (let i = 1; i <= 46; i++) {
      sampled.push(chunks[Math.min(chunks.length - 2, Math.round(i * step))]);
    }
    sampled.push(chunks[chunks.length - 1]);
    return [...new Set(sampled)];
  }
  return chunks;
}

// v1.4.110：综合阶段输入压缩——逐块结果 JSON 紧凑化 + 超长字段截断。
// 原来直接 JSON.stringify(results, null, 2) 把每块全部字段带缩进塞给综合请求，
// 60 块时 user prompt 可达数万 token，综合阶段既慢又贵还容易截断。
// 这里整体封顶，综合质量基本无损（综合要的是特征不是全文）。
// v1.4.131：单字段截断 500→800——块分析已扩到 11 维 2-4 句，800 字保留住
// 结构维度（过渡引用/伏笔原句）的关键信息，60K 总封顶不变仍兜底
function compactPartialResults(results, maxFieldLen = 800, maxTotal = 60000) {
  const compact = (results || []).map((r) => {
    if (!r || typeof r !== 'object') return r;
    const out = {};
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === 'string' && v.length > maxFieldLen) out[k] = v.slice(0, maxFieldLen) + '…';
      else if (Array.isArray(v) && v.length > 8) out[k] = v.slice(0, 8);
      else out[k] = v;
    }
    return out;
  });
  let text = JSON.stringify(compact);
  if (text.length > maxTotal) {
    // 仍然超限：减半字段截断长度重试一次（递归调用自身返回的就是 JSON 字符串）
    return compactPartialResults(compact, Math.floor(maxFieldLen / 2), maxTotal);
  }
  return text;
}

// 用户提示词整体预算封顶（最后一道防线）：上下文各记忆块虽各有独立上限，
// 但块数多时叠加起来仍可能整体超窗——尤其超长连载把压缩简报、阶段记忆、角色状态、
// 脉络时间线全部拉满时。这里按 token 预算整体裁剪：优先剥离记忆/参考类大块，
// 保留创作铁律与本章信息（裁剪只发生在真正超限时，正常书不受影响）。
// v1.4.112 两级裁剪 + 简报保护修复：
// 旧版把【故事状态简报】列入 DROP——压缩模式下简报是唯一前情记忆，超预算时被整块裁掉
// 会直接剧情断裂。现分两级：第一级裁"参考类"（范文/知识库/RAG），第二级才裁"记忆类"；
// 【故事状态简报】【当前状态卡】永远 KEEP。返回 { text, dropped } 供状态告警。
const TRIM_KEEP_RE = /^【(角色隔离铁律|角色记忆铁律|本章信息|开篇铁律|关键衔接要求|开篇范围硬约束|开局出场限制|上一章结尾|下一章预告|大纲时序纪律|灵感设定|故事状态简报|当前状态卡|简报滞后章节摘要)/;
const TRIM_DROP_TIER1_RE = /^【(参考范文|已导入同类小说|参考片段|RAG 检索|相关片段|文风范文|风格范文|剧情结构参考|黄金三章范例)/;
const TRIM_DROP_TIER2_RE = /^【(前情阶段摘要|本书已确立的关键剧情事实|待回收伏笔|全书脉络时间线|分层摘要树|全书分层摘要树|全书剧情日志|最近章节摘要|硬事实库|角色成长轨迹|故事时间线|逾期伏笔警告|文风漂移警告)/;

function trimUserPromptToBudget(userPrompt, budget) {
  if (!budget || budget <= 0) return { text: userPrompt, dropped: [] };
  if (estimateTokens(userPrompt) <= budget) return { text: userPrompt, dropped: [] };
  const classify = (line) => {
    if (TRIM_KEEP_RE.test(line)) return 'keep';
    if (TRIM_DROP_TIER1_RE.test(line)) return 'drop1';
    if (TRIM_DROP_TIER2_RE.test(line)) return 'drop2';
    return 'keep';
  };
  const splitBlocks = (text) => {
    // 把 prompt 切成块序列：每块 = 块头行 + 后续非块头行；块外散行视为独立碎片
    const units = [];
    let cur = null;
    for (const line of text.split('\n')) {
      if (/^【[^】]+】/.test(line)) {
        cur = { head: line, lines: [line] };
        units.push(cur);
      } else if (cur) {
        cur.lines.push(line);
      } else {
        units.push({ head: '', lines: [line] });
      }
    }
    return units;
  };
  const dropped = [];
  const assemble = (units, allowDropTier) => {
    const out = [];
    for (const u of units) {
      if (!u.head) { out.push(...u.lines); continue; }
      const cls = classify(u.head);
      const name = (u.head.match(/^【([^】]+)/) || [])[1] || u.head.slice(0, 12);
      if (cls === 'keep' || (allowDropTier === 1 && cls === 'drop2')) out.push(...u.lines);
      else if (allowDropTier >= 1 && cls === 'drop1') { if (!dropped.includes(name)) dropped.push(name); continue; }
      else if (allowDropTier >= 2 && cls === 'drop2') { if (!dropped.includes(name)) dropped.push(name); continue; }
      else out.push(...u.lines);
    }
    return out.join('\n');
  };
  const units = splitBlocks(userPrompt);
  // 第一级：只裁参考类
  let out = assemble(units, 1);
  if (estimateTokens(out) <= budget) return { text: out, dropped };
  // 第二级：再裁记忆类（简报/状态卡已受 KEEP 保护不在此列）
  out = assemble(units, 2);
  if (estimateTokens(out) <= budget) return { text: out, dropped };
  // 仍超限（铁律与本章信息本身过大）：按字符硬切兜底
  const maxChars = Math.max(6000, Math.floor(budget * 4));
  if (out.length > maxChars) out = out.slice(0, maxChars);
  return { text: out, dropped };
}

/** 安全截断文本，避免截断 UTF-8 多字节字符 */
function safeTruncateUtf8(text, maxBytes) {
  if (!text) return '';
  const buf = Buffer.from(text, 'utf-8');
  if (buf.length <= maxBytes) return text;
  let end = maxBytes;
  // 避免截断在多字节 UTF-8 字符中间：回退到字符边界
  while (end > 0 && (buf[end] & 0xC0) === 0x80) end--;
  return buf.slice(0, end).toString('utf-8');
}

/** 管线事件适配器：把内部 sse.send 事件分发给 onProgress/onStatus/onDelta 回调 */
function makePipelineSse({ onProgress, onStatus, onDelta }) {
  return {
    send: (ev) => {
      if (ev.type === 'progress') onProgress?.(ev.progress, ev.message ?? '');
      else if (ev.type === 'status') onStatus?.(ev.message ?? '');
      else if (ev.type === 'delta') onDelta?.(ev.content ?? '');
    }
  };
}

/**
 * 风格分析管线（POST /styles 与番茄批量导入共用）
 * 分块 LLM 分析 → 综合 → 提取样本 → 风格 DNA → 切片打标 → 入库
 */
async function runStyleAnalysisPipeline({ config, ctrl, name, notes = '', text, onProgress, onStatus, onDelta }) {
  const sse = makePipelineSse({ onProgress, onStatus, onDelta });
  const { send } = sse;
  const trimmedName = String(name).trim();

  // 重置限速器：避免上次残留的低速率（429 后退到 3 RPM）拖慢新任务
  resetLimiter();

  send({ type: 'progress', progress: 2, message: '正在分块处理全文…' });
  const chunks = chunkWholeText(text);
  send({ type: 'progress', progress: 5, message: `正在用 AI 逐块分析写作风格（全文 ${text.length} 字，${chunks.length} 块，每块约 ${Math.ceil(text.length / chunks.length)} 字，已开启限速保护避免触发 API 限流）…` });

  const partialResults = await analyzeChunksRateLimited({
    config,
    ctrl,
    chunks,
    sse,
    buildUserMessage: (chunk, chunkIndex) => `以下是小说《${trimmedName}》的第 ${chunkIndex + 1} 段文本：\n\n${chunk}`
  });

  if (!partialResults.length) {
    throw new Error('所有块分析均失败，请稍后重试或更换模型。');
  }

  send({ type: 'progress', progress: 78, message: `分块分析完成（${partialResults.length}/${chunks.length} 块成功），正在综合结果…` });

  const r = await synthesizeWithRateLimit({
    config,
    ctrl,
    system: STYLE_ANALYZE_SYSTEM,
    user: `以下是对同一部小说《${trimmedName}》不同段落的分析结果，请综合为一份统一的风格分析 JSON：\n\n${compactPartialResults(partialResults)}`,
    sse
  });

  const rawAnalysis = extractJson(r?.content || '');
  if (!rawAnalysis) {
    throw new Error('风格分析综合失败：AI 返回内容无法解析，请重试或更换模型。');
  }

  send({ type: 'progress', progress: 100, message: '分析完成！' });

  // 从分析结果中提取 example 句段作为 style_samples 独立存储
  const examples = Array.isArray(rawAnalysis.example) ? rawAnalysis.example.join('\n') : '';
  const analysis = { ...rawAnalysis };
  delete analysis.example;

  // 原文样本：放宽到 20 万字，供后续切片库/重新打标使用（SQLite TEXT 可承载）
  const sampleText = text.slice(0, 200000);

  // 风格 DNA：纯统计计算（抽样开头/中间/结尾控制耗时）
  send({ type: 'status', message: '正在计算风格 DNA（量化文风画像）…' });
  let styleDNA = null;
  try {
    const dnaSample = text.length > 120000
      ? text.slice(0, 50000) + '\n' + text.slice(Math.floor(text.length * 0.35), Math.floor(text.length * 0.35) + 40000) + '\n' + text.slice(-30000)
      : text;
    styleDNA = computeStyleDNA(dnaSample);
  } catch { /* DNA 计算失败不影响风格入库 */ }

  // 样本切片入库 + LLM 打标
  send({ type: 'status', message: '正在建立样本切片库…' });
  const slices = sliceText(text, { minLen: 500, maxLen: 2000, limit: 2000 });
  for (const s of slices) s.scene_tags = preClassify(s.text);
  if (slices.length) {
    send({ type: 'status', message: `已切片 ${slices.length} 片，正在 AI 打场景标签…` });
    await tagSlicesRateLimited({ config, ctrl, slices, sse });
  }

  const info = db.prepare('INSERT INTO styles (name, notes, analysis, source_text, style_samples, style_dna) VALUES (?,?,?,?,?,?)')
    .run(trimmedName, notes || '', JSON.stringify(analysis), toSimplified(sampleText), examples, styleDNA ? JSON.stringify(styleDNA) : '');
  const styleId = info.lastInsertRowid;
  if (slices.length) {
    try { saveStyleSlices(styleId, slices); } catch { /* 切片入库失败不影响风格保存 */ }
  }

  return { styleId, sliceCount: slices.length, style: normalizeStyle(getStyle(styleId)) };
}

/**
 * 知识库学习管线（POST /knowledge/import 与番茄批量导入共用）
 * 切片入库 → 分块 LLM 分析（或离线统计）→ 综合 → AI 打标 → 入库
 * 失败时内部已将 corpus 置为 failed，再向上抛出错误。
 */
async function runKnowledgePipeline({ config, useOffline, ctrl, title, genre, author = '', text, onProgress, onStatus, onDelta }) {
  const sse = makePipelineSse({ onProgress, onStatus, onDelta });
  const { send } = sse;
  const corpusId = createCorpus({ title: title || '未命名作品', genre, author });
  // 重置限速器：避免上次残留的低速率（429 后退到 3 RPM）拖慢新任务
  resetLimiter();
  send({ type: 'status', message: '正在解析文本并分块…' });

  try {
    // 样本切片入库（500-2000 字/片，覆盖全书，供动态检索与回退注入）
    const slices = sliceText(text, { minLen: 500, maxLen: 2000, limit: 2000 });
    for (const s of slices) s.scene_tags = preClassify(s.text);
    clearSamples(corpusId);
    saveSamples(corpusId, slices.map((s) => ({ ...s, keywords: extractKeywords(s.text) })));
    setCorpusTagStatus(corpusId, slices.length ? 'rule-tagged' : 'empty');

    const chunks = chunkWholeText(text);
    updateCorpusStatus(corpusId, 'learning', { totalWords: text.length });
    send({ type: 'status', message: `已切片 ${slices.length} 片，全文 ${text.length} 字，分成 ${chunks.length} 块（每块约 ${Math.ceil(text.length / chunks.length)} 字），自动限速分析，避免触发 API 限流。` });

    // 无云端 LLM 时用离线统计分析
    if (useOffline) {
      send({ type: 'status', message: '离线模式：正在用统计分析引擎学习文笔特征…' });
      const report = offlineAnalyzeStyle(text.slice(0, 100000));
      const analysisText = JSON.stringify(report, null, 2);
      updateCorpusStatus(corpusId, 'learned', { analysis: analysisText, learnedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') });
      send({ type: 'status', message: '离线学习完成（统计分析模式）。连接大模型后可重新深入学习获得更精细的分析。' });
      return { corpusId, analysis: report, offline: true };
    }

    send({ type: 'progress', progress: 5, message: `正在用 AI 逐块分析（全文 ${text.length} 字，${chunks.length} 块，已开启限速保护避免触发 API 限流）…` });

    // v1.4.132 逐块章法入库：块分析的 11 维结构数据（含过渡/伏笔/节奏原句引用）
    // 此前用完即弃——综合报告只是全书平均概括，一手章法示范全部丢失。
    // 零新增 LLM 调用：复用本块分析的解析结果，经 onChunkDone 钩子收集入库
    const craftRows = [];
    const partialResults = await analyzeChunksRateLimited({
      config,
      ctrl,
      chunks,
      sse,
      buildUserMessage: (chunk, chunkIndex) => `以下是${genre}题材小说《${title || '未命名'}》的第 ${chunkIndex + 1} 段文本：\n\n${chunk}`,
      onChunkDone: (chunkIndex, parsed) => { craftRows.push({ chunk_index: chunkIndex, ...parsed }); }
    });

    if (!partialResults.length) {
      updateCorpusStatus(corpusId, 'failed');
      throw new Error('所有段落分析均失败，请稍后重试或检查模型状态。');
    }
    if (craftRows.length) {
      saveChunkCraftRows(corpusId, craftRows);
      send({ type: 'status', message: `已保存 ${craftRows.length} 段一手章法示范（生成时按场景检索注入）` });
    }

    send({ type: 'progress', progress: 75, message: '正在综合各段分析结果…' });

    const r = await synthesizeWithRateLimit({
      config,
      ctrl,
      system: FINAL_SYNTHESIS_SYSTEM,
      user: `以下是对同一部${genre}题材小说《${title || '未命名'}》不同段落的分析结果，请综合为一份完整报告：\n\n${compactPartialResults(partialResults)}`,
      sse
    });

    const analysis = r?.content || '';
    const parsed = extractJson(analysis);
    if (!parsed) {
      updateCorpusStatus(corpusId, 'failed');
      throw new Error('合成分析结果无法解析，请重试或更换模型。');
    }

    // LLM 批量打标样本切片（规则标签已兜底，此处升级为 AI 标签）
    if (slices.length && !ctrl.signal.aborted) {
      send({ type: 'progress', progress: 88, message: `正在为 ${slices.length} 片样本打场景标签…` });
      const { tagged, failed } = await tagSlicesRateLimited({ config, ctrl, slices, sse });
      for (const s of slices) updateSampleTags(corpusId, s.slice_index, s.scene_tags);
      setCorpusTagStatus(corpusId, failed > 0 ? 'partial' : 'tagged');
      send({ type: 'status', message: `打标完成（成功 ${tagged} 片${failed ? `，失败 ${failed} 片已用规则分类兜底` : ''}）` });
    }

    send({ type: 'progress', progress: 100, message: '学习完成！' });
    // v1.4.130 学习产物体检（用户实报"并没有真正学习"）：块分析输出曾被压在 1200
    // token 内，弱模型容易产出"文笔流畅/节奏明快"式空话——核心维度大多缺失或
    // 不足 40 字时，注入生成链路等于没注入。静默标 learned 是假成功，必须警告用户。
    // v1.4.131：维度 8→11（新增过渡/伏笔/节奏），阈值改为按维度数自适应过半
    const SE_QUALITY_FIELDS = ['writing_style', 'plot_patterns', 'logic_rules', 'worldview', 'character_craft', 'scene_patterns', 'transition_craft', 'foreshadowing', 'pacing_rhythm', 'replicable_techniques', 'concrete_examples'];
    const filledCount = SE_QUALITY_FIELDS.filter((k) => parsed[k] && String(parsed[k]).trim().length >= 40).length;
    const halfMark = Math.ceil(SE_QUALITY_FIELDS.length / 2);
    if (filledCount < halfMark) {
      send({ type: 'status', message: `警告：学习完成但产物质量低——${SE_QUALITY_FIELDS.length} 个核心维度仅 ${filledCount} 个有实质内容（需要具体的技法/结构描述而非"文笔流畅"式空话），生成时能参考的信息很少。建议检查模型配置后删除本库重新学习。` });
    }
    updateCorpusStatus(corpusId, 'learned', { analysis: JSON.stringify(parsed, null, 2), learnedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    send({ type: 'status', message: '学习完成！该知识库已可在新建小说时勾选使用。' });

    // v1.4.137 导入即双学：知识库学习完成后自动衍生风格库（复用全部块分析，
    // 仅新增 1 次综合调用约 30 秒），用户无需再手动"转为文风库"。
    // 失败不回滚 learned——知识库照常可用，可稍后在列表里手动点"转为文风库"补齐。
    if (!ctrl.signal.aborted) {
      try {
        const styleResult = await deriveStyleFromCorpus(corpusId, config, (msg) => send({ type: 'status', message: `文风库同步中：${msg}` }));
        send({ type: 'status', message: `文风库已同步生成《${styleResult.styleName}》（复用 ${styleResult.reusedChunks} 段块分析），新建小说时风格库与知识库可同时勾选。` });
      } catch (e) {
        send({ type: 'status', message: `文风库自动生成失败（知识库学习成果不受影响，可稍后在知识库列表点"转为文风库"补齐）：${e.message}` });
      }
    }

    return { corpusId, analysis: parsed };
  } catch (e) {
    try { updateCorpusStatus(corpusId, 'failed'); } catch { /* 状态更新失败忽略 */ }
    throw e;
  }
}

/**
 * 章节文风偏差校验：对启用风格含 DNA 的小说自动计算成章与目标 DNA 的偏差分并写入 style_deviation。
 * 返回 { score, details } 或 null（无 DNA / 无正文 / 计算失败）。
 */
function checkStyleDeviation(novel, idx, content) {
  try {
    const text = String(content || '');
    if (text.length < 300) return null;
    const styleIdList = parseStyleIds(novel);
    if (!styleIdList.length) return null;
    const dnas = getStyles(styleIdList)
      .map((s) => { try { return s.style_dna ? JSON.parse(s.style_dna) : null; } catch { return null; } })
      .filter(Boolean);
    if (!dnas.length) return null;
    const target = mergeDNA(dnas);
    const actual = computeStyleDNA(text);
    if (!target || !actual) return null;
    const cmp = compareDNA(target, actual);
    if (!cmp) return null;
    db.prepare('UPDATE chapters SET style_deviation = ? WHERE novel_id = ? AND chapter_index = ?')
      .run(cmp.score, novel.id, idx);
    return cmp;
  } catch { return null; }
}

/**
 * 为润色/改写等单章任务构建风格注入（动态范文 + DNA），失败静默回退到固定样本。
 */
function buildStyleInjection(novel, query) {
  const out = {};
  try {
    const styleIdList = parseStyleIds(novel);
    if (styleIdList.length) {
      const sr = getNovelStyleSnippets(styleIdList, query || novel.title || '', { topK: 4, maxChars: 3000 });
      // v1.4.111 风格范文中的原作人名清洗（润色/改写链路统一走这里）
      if (sr.snippets) out.styleSnippets = scrubNames(sr.snippets, getStylesBorrowedNames(styleIdList));
      const dnas = getStyles(styleIdList)
        .map((s) => { try { return s.style_dna ? JSON.parse(s.style_dna) : null; } catch { return null; } })
        .filter(Boolean);
      if (dnas.length) {
        try { out.styleDNA = formatDNABlock(mergeDNA(dnas)); } catch { /* 忽略 */ }
      }
    }
  } catch { /* 回退固定样本注入 */ }
  return out;
}

// 本书语感锚点：取本书最近已写章节的正文片段，让润色/改写后的文字与前文语感一致。
// 解决"修订方案重新生成后前后文风断裂"的问题——外部风格库样本再好，也不如本书自己的语感重要
function buildNovelVoiceAnchor(novel, excludeIdx, maxChars = 1200) {
  try {
    const rows = db.prepare(
      "SELECT chapter_index, content FROM chapters WHERE novel_id = ? AND chapter_index != ? AND content != '' ORDER BY chapter_index DESC LIMIT 2"
    ).all(novel.id, Number(excludeIdx) || -1);
    if (!rows.length) return '';
    const per = Math.max(300, Math.floor(maxChars / rows.length));
    const parts = rows.map((r) => {
      const c = String(r.content).replace(/\s+/g, ' ').trim();
      const start = Math.min(Math.floor(c.length * 0.2), Math.max(0, c.length - per));
      return `（第${r.chapter_index}章节选）${c.slice(start, start + per)}`;
    });
    return `【本书已有章节的语感基准——本书前文的真实语感，优先级高于外部风格样本】\n润色/改写后的文字必须与前文像同一个人写的：叙述口吻、人物说话方式、段落节奏、用词习惯保持一致。前文中的口语、自嘲、俏皮话等个性表达是本书的一部分，禁止把它们"规范化"。${parts.length ? '\n' + parts.join('\n\n') : ''}`;
  } catch { return ''; }
}

/**
 * 样本切片批量打标（风格库 / 知识库共用），限速 + 失败容错。
 * 每批 5 片请求 LLM 输出场景标签；失败的片保留规则预分类结果。
 * v1.4.54：串行 for 改为动态 worker pool（concurrency=5），预计 5x 提速
 * @returns {Promise<{tagged:number, failed:number}>}
 */
async function tagSlicesRateLimited({ config, ctrl, slices, sse }) {
  resetLimiter();
  // v1.4.130 提速（用户实报"导入学习很慢"的主源）：BATCH 5→12、并发 5→8、maxTokens
  // 800→1600。200 万字书切片达 2000 片时，旧参数需要 400 次串行批调用（80 波，
  // 墙钟 20-50 分钟），远超逐块分析本身。配套精标上限：只有前 600 片进 LLM 精标，
  // 其余沿用切片入库时已打好的规则标签（preClassify）——检索按 keywords 命中排序，
  // 600 片精标密度足够覆盖 topK 检索场景，规则标签是合法兜底而非缺失。
  const LLM_TAG_LIMIT = 600;
  const llmSlices = slices.slice(0, LLM_TAG_LIMIT);
  const skipped = slices.length - llmSlices.length;
  if (skipped > 0) {
    sse?.send?.({ type: 'status', message: `切片共 ${slices.length} 片：前 ${llmSlices.length} 片 AI 精标，其余 ${skipped} 片沿用规则标签（全书覆盖，速度优先）` });
  }
  const BATCH = 12;
  const concurrency = 8;
  const batches = [];
  for (let i = 0; i < llmSlices.length; i += BATCH) {
    batches.push(llmSlices.slice(i, i + BATCH));
  }
  let tagged = 0;
  let failed = 0;
  let done = 0;

  async function processBatch(batch) {
    const user = batch.map((s, j) => `[片段${j}]（${s.text.length} 字）\n${s.text.slice(0, 1200)}`).join('\n\n');
    let batchTagged = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (ctrl?.signal?.aborted) break;
      try {
        await rateLimitAcquire(ctrl?.signal);
        const r = await runLLMStream(config, [
          { role: 'system', content: SCENE_TAG_SYSTEM },
          { role: 'user', content: user }
        ], { ctrl, maxTokens: 1600, streamIdleTimeout: 600000 });
        const arr = extractArray(r?.content || '');
        if (Array.isArray(arr)) {
          for (const item of arr) {
            const idx = Number(item?.index);
            if (!Number.isInteger(idx) || idx < 0 || idx >= batch.length) continue;
            const tags = Array.isArray(item.scene_tags)
              ? item.scene_tags.map((t) => String(t).trim()).filter((t) => SCENE_TAGS.includes(t)).slice(0, 3)
              : [];
            batch[idx].scene_tags = tags.length ? tags : preClassify(batch[idx].text);
          }
          batchTagged = true;
        }
        break;
      } catch (e) {
        if (ctrl?.signal?.aborted) break;
        if (isRateLimitError(e) && attempt < 3) {
          onRateLimited(e.retryAfter);
          sse?.send?.({ type: 'status', message: `打标触发限流，降低速率后重试（第 ${attempt} 次）…` });
          continue;
        }
        break;
      }
    }
    // 统计本批结果
    for (const s of batch) {
      if (s.scene_tags && s.scene_tags.length) {
        tagged++;
      } else {
        s.scene_tags = preClassify(s.text);
        failed++;
      }
    }
    done += batch.length;
    if (slices.length > BATCH) {
      sse?.send?.({ type: 'status', message: `样本打标中（${done}/${slices.length} 片）…` });
    }
  }

  // 动态 worker pool：完成一批立即取下一批，无批次屏障
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < batches.length) {
      if (ctrl?.signal?.aborted) break;
      const idx = nextIdx++;
      await processBatch(batches[idx]);
    }
  }
  await Promise.allSettled(Array.from({ length: concurrency }, () => worker()));
  return { tagged, failed };
}

// 续写提示：截取已写末尾，要求紧接续写至自然收尾，不重复内容
// 注入本书角色身份锚点，防止续写时张冠李戴（谁死谁活、谁受伤、谁在场必须与已写正文严格一致）
function buildCharacterAnchor(chars) {
  const list = (chars || []).filter((c) => c && c.name).slice(0, 12);
  if (!list.length) return '';
  const lines = list.map((c) => `- ${c.name}（${c.role_type || '角色'}）${c.personality ? '：' + c.personality : ''}`);
  const protagonists = list.filter((c) => String(c.role_type || '').includes('主角')).map((c) => c.name);
  return `【本书关键角色（续写时严格保持身份，不得张冠李戴）】
${lines.join('\n')}
${
  protagonists.length
    ? `\n本书主角：${protagonists.join('、')}。正文中角色的生死、伤势、在场状态一律以已写正文为准——谁死谁活、谁受伤、谁做了什么，必须严格对应该角色，严禁把 A 的遭遇写到 B 头上，尤其不得把 NPC 的死亡错写成主角死亡。`
    : '\n正文中角色的生死、伤势、在场状态一律以已写正文为准，严禁张冠李戴。'
}`;
}

function buildContinuePrompt(full, targetWordsN, characters) {
  const tail = String(full).slice(-800);
  const anchor = buildCharacterAnchor(characters);
  return `你是本章小说的作者。下面是本章已经写好的正文末尾，你正在一贯地继续往下写，绝无其他人会插入或提供内容——请直接从最后一句话的最后一个字往后接，用同样的人称、视角和文风继续铺陈剧情。

要求：
- 只写正文，不要写"请提供""【末尾节选】""已写部分未完"之类的说明、不要输出标题、不要总结、不要空行占位、不要回复用户。
- 承接上一句的语感和情境，自然往下推进，不要重复已经写过的句子。
- 严格保持角色身份与生死一致性：谁死谁活、谁受伤、谁在场，一律沿用已写正文，不得张冠李戴、不得让已死角色复活、不得把死亡安错到角色头上。
- 禁止编造不存在的对话回忆：角色"回想起""想起""记得"的对话或事件，必须是本章前面已经明确写过的内容，不得编造本章未出现的对话或事件。如果记不清前面写了什么，就不要写回忆。
- 角色之间的基本关系（师徒、住所、相识与否等）必须以角色设定为准，不要自行猜测或编造。角色不知道的信息，不要写"他不知道"——而是直接避免涉及该信息。
- 写到接近目标字数（本章目标约 ${targetWordsN} 字，目前正文已有 ${countWords(full)} 字）后，给本章一个自然的收尾。

${anchor}
本章当前正文末尾：
${tail}`;
}

// ---------- 长效记忆文件：小说文件夹下的「记忆.txt」 ----------
// 组装全书记忆文本（设定 + 角色 + 每章摘要链），供写入记忆文件
function buildMemoryText(novel) {
  const chars = getCharacters(novel.id);
  const rows = db.prepare("SELECT chapter_index, title, summary FROM chapters WHERE novel_id = ? AND summary != '' ORDER BY chapter_index").all(novel.id);
  const lines = [];
  lines.push(`【作品记忆】《${novel.title || '未命名'}》`);
  lines.push(`类型：${novel.genre || ''}`);
  if (novel.world_view) lines.push(`世界观设定：${novel.world_view}`);
  if (novel.outline) lines.push(`剧情大纲：${novel.outline}`);
  lines.push('主要角色：');
  for (const c of chars) lines.push(`- ${c.name}（${c.role_type}）：${c.personality || c.description || ''}`);
  lines.push('【章节记忆】');
  for (const c of rows) lines.push(`第${c.chapter_index}章 ${c.title}：${c.summary}`);
  return lines.join('\n');
}

// 从 DB 重建记忆文件（方案生成后 / 每章摘要生成后调用）
function refreshMemoryFile(novelId) {
  try {
    const novel = getNovel(novelId);
    if (!novel) return;
    writeMemoryFile(novel, buildMemoryText(novel));
  } catch { /* 记忆文件写入失败不阻塞 */ }
}

// 按上下文预算截断记忆文本：优先保留设定/角色，章节记忆从最老开始丢弃（最近优先）
// 改进：早期章节摘要压缩为单行关键情节，而非完全丢弃，防止长篇小说失忆
function trimMemoryToBudget(text, budgetTokens) {
  if (!text || estimateTokens(text) <= budgetTokens) return text;
  const marker = '【章节记忆】';
  const idx = text.indexOf(marker);
  if (idx === -1) {
    return text.slice(0, Math.floor(budgetTokens * 1.3)) + '\n…（记忆过长，已按上下文上限截断）';
  }
  const head = text.slice(0, idx + marker.length);
  const lines = text.slice(idx + marker.length).split('\n').filter(Boolean);
  // 策略：最近 15 章完整保留，更早的压缩为关键情节单行
  const RECENT_FULL = 15;
  const kept = [];
  let used = estimateTokens(head);
  // 先加最近 RECENT_FULL 章（从末尾）
  const recentLines = lines.slice(-RECENT_FULL);
  const olderLines = lines.slice(0, -RECENT_FULL);
  for (let i = recentLines.length - 1; i >= 0; i--) {
    const t = estimateTokens(recentLines[i]);
    if (used + t > budgetTokens) break;
    kept.unshift(recentLines[i]);
    used += t;
  }
  // 更早的章节：压缩为"第N章：关键情节"单行
  for (let i = olderLines.length - 1; i >= 0; i--) {
    const line = olderLines[i];
    // 提取关键情节：取摘要的前 30 字
    const compressed = line.replace(/^第(\d+)章\s*/, '第$1章：').slice(0, 40);
    const t = estimateTokens(compressed + '\n');
    if (used + t > budgetTokens) break;
    kept.unshift(compressed);
    used += t;
  }
  return head + '\n' + kept.join('\n');
}

// 过滤记忆文本中的【章节记忆】块：仅保留 chapter_index < beforeIndex 的章节行。
// 重新生成某章时，其后的章节摘要尚未发生，不得作为前情注入，否则后续剧情会提前泄漏进本章。
function trimMemoryToIndex(text, beforeIndex) {
  if (!text || !beforeIndex || beforeIndex <= 1) {
    // beforeIndex<=1 时无任何前情章节，直接去掉章节记忆块
    const m1 = text.indexOf('【章节记忆】');
    if (m1 !== -1) return text.slice(0, m1).replace(/\n*$/, '');
    return text;
  }
  const marker = '【章节记忆】';
  const idx = text.indexOf(marker);
  if (idx === -1) return text;
  const head = text.slice(0, idx + marker.length);
  const kept = [];
  for (const line of text.slice(idx + marker.length).split('\n')) {
    const m = line.match(/第(\d+)章/);
    if (m && Number(m[1]) >= beforeIndex) continue;
    kept.push(line);
  }
  return head + '\n' + kept.filter(Boolean).join('\n');
}

// 两条文本的最长公共子串长度（用于伏笔回收的模糊匹配）
function sharedSubstring(a, b) {
  const aa = String(a || '').slice(0, 24);
  const bb = String(b || '').slice(0, 24);
  let best = 0;
  for (let i = 0; i < aa.length; i++) {
    for (let j = 0; j < bb.length; j++) {
      let k = 0;
      while (i + k < aa.length && j + k < bb.length && aa[i + k] === bb[j + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

function longestCommonSubstring(a, b) {
  const aa = String(a || '');
  const bb = String(b || '');
  const n = aa.length, m = bb.length;
  if (!n || !m) return '';
  // 滚动数组 DP，内存 O(min(n,m))，避免大文本时 OOM
  if (m > n) return longestCommonSubstring(b, a);
  let prev = new Uint32Array(m + 1);
  let cur = new Uint32Array(m + 1);
  let bestLen = 0, bestEnd = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(0);
    const ai = aa[i - 1];
    for (let j = 1; j <= m; j++) {
      if (ai === bb[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > bestLen) {
          bestLen = cur[j];
          bestEnd = i;
        }
      }
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return aa.slice(bestEnd - bestLen, bestEnd);
}

// v1.4.128 换皮查重助手：字符三元组 Jaccard。长公共子串对"中途换词"的同骨架文本
// 不敏感（换皮只改名字与名词，公共子串被切碎），三元组集合重合度能稳定抓到换皮：
// 同剧情改名后三元组大量重合，不同剧情重合度极低。
function trigramSet(s) {
  const t = String(s || '');
  const set = new Set();
  for (let i = 0; i + 3 <= t.length; i++) set.add(t.slice(i, i + 3));
  return set;
}

function trigramJaccard(a, b) {
  const A = trigramSet(a);
  const B = trigramSet(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

// 创意查重文本：标题+反差核+钩子+梗概+金手指。槽位原文先剔除——
// 槽位措辞被多条创意同时采用是机制设计的合法结果，计入会把"用了同一槽位"误判成换皮
function ideaDedupBlobOf(it, slots) {
  let s = [it?.title, it?.core_contrast, it?.hook, it?.logline, it?.protagonist?.golden_finger].filter(Boolean).join('｜');
  for (const slot of slots || []) s = s.split(slot).join('');
  return s;
}

// 标题是否为"第一章/第2章"式占位（未真正生成标题）
function isPlaceholderTitle(t) {
  const s = String(t || '').trim();
  if (!s) return true;
  if (/^第[一二三四五六七八九十百千\d零]+章$/.test(s)) return true;
  if (/^第[一二三四五六七八九十百千\d零]+回$/.test(s)) return true;
  if (/^(prologue|chapter)\s*\d+$/i.test(s)) return true;
  return false;
}

// 正文与知识库/风格库样本原文的重复检测：防止模型把参考作品原文照抄进本书正文
// 返回：抽样 5 段样本，统计与正文的公共子串长度，任一 ≥ copyThreshold 判定照抄
function detectSampleCopy(full, samplesText, copyThreshold = 25) {
  const text = String(full || '');
  const samples = String(samplesText || '');
  if (!text || !samples || text.length < 40) return { copied: false, quote: '' };
  const cleanText = (t) => t.replace(/\s+/g, '');
  const ct = cleanText(text);
  const cs = cleanText(samples);
  // 分块取样，避免整段比对超时
  const chunks = [];
  const step = Math.max(200, Math.floor(cs.length / 5));
  for (let i = 0; i < cs.length; i += step) {
    chunks.push(cs.slice(i, i + step));
    if (chunks.length >= 5) break;
  }
  let bestLen = 0;
  let bestQuote = '';
  for (const chunk of chunks) {
    if (chunk.length < copyThreshold) continue;
    const common = longestCommonSubstring(ct, chunk);
    if (common.length > bestLen) {
      bestLen = common.length;
      bestQuote = common;
    }
  }
  if (bestLen >= copyThreshold) return { copied: true, quote: bestQuote.slice(0, 60), len: bestLen };
  return { copied: false, quote: '' };
}

// 英文指令/系统提示泄漏检测：模型把"内部话术"当成正文输出
const LEAK_PATTERNS = [
  /\bThe user wants me to[\s\S]{0,24}/i,
  /\bAs an AI[\s\S]{0,40}/i,
  /\bI (?:am|will|should|need to|cannot|can't|must|am going to|would like to)[\u4e00-\u9fff\s]{0,24}/i,
  /\b(?:system|user|assistant)\s*[:：]/i,
  /(?:以下是|以下为|下面是|下面为)[\s\S]{0,10}(?:正文|内容|本章|章节|小说|故事|片段)/,
  /(?:让我来|我来为你|我为您|为您|为你)[\s\S]{0,10}(?:生成|创作|写一|写作|完成|输出|提供|展开|续写)/,
  /(?:好的|没问题)[，,：:\s]{0,5}(?:下面|接下来|现在|那么|我|让)[\s\S]{0,24}(?:生成|创作|写|完成|输出|提供|正文)/,
  /^(?:我将|我要|我来)(?:继续|开始|接着)(?:为你|为您)?(?:生成|创作|写|完成)/,
  /(?:本章|本段|以下|上面|上述)(?:正文|内容|文字)(?:如下|为：|为:|如下所示)/
];
function detectEnglishLeak(full) {
  const text = String(full || '').trim();
  if (!text) return { leaked: false, quote: '' };
  for (const re of LEAK_PATTERNS) {
    const m = text.match(re);
    if (m) return { leaked: true, quote: m[0].slice(0, 60) };
  }
  return { leaked: false, quote: '' };
}

// 思考残留/任务复述检测：推理型模型（deepseek-v4-flash 等）会把内部"规划/复述任务要求"
// 当成正文开头输出（如"我们需要回答用户：重写《X》第一章正文，约2000字，直接正文…"），
// 这是上一版"重新生成输出思考过程"问题的根因。逐句识别开头是否在复述任务而非写故事。
const THINK_RESIDUE_SENTENCE = [
  /(?:我们|我|本模型|AI)(?:需要|要|必须|将|会|正在)?(?:回答|服务|满足|为)?用户[：:]?/,
  /(?:我们需要回答|我要回答|请回答)/,
  /重写《[^》]{1,20}》第[一二三四五六七八九十百千\d零]+章正文/,
  /(?:本章|本段)?(?:正文)?约\s*\d{2,6}\s*字[，,]?(?:中文|左右|的正文)?/,
  /不输出(?:标题|markdown|标题\/markdown)[，,]?直接(?:正文|输出正文)/,
  /需要修正(?:上一版|上版|前版)(?:问题|反馈|内容)/,
  /请(?:直接)?(?:开始)?创作本章正文/,
  /(?:以下|上面|上文)(?:为|是)?(?:本章|重新|修改后|生成)?(?:正文|内容)[：:]/,
  /(?:好的|好|收到|明白|没问题|了解)[，,。\s]{0,4}(?:我|我们)?(?:来|会|将)?(?:重新)?(?:生成|重写|创作|继续|修改)/,
  /^(?:根据|按照|遵循)(?:以上|上述|你的)?(?:要求|指示|指令|反馈)[，,]?(?:我)?(?:来|将|会)?(?:重新|整体)?(?:生成|重写|创作|修改)/
];
function isThinkingResidueSentence(sent) {
  const s = String(sent || '').trim();
  if (!s) return false;
  if (s.length < 4 || s.length > 80) return false;
  return THINK_RESIDUE_SENTENCE.some((re) => re.test(s));
}
// 检测正文开头是否混入思考/任务复述残留（只看开头 600 字，避免误伤正文中段）
function detectThinkingResidue(full) {
  const text = String(full || '').trim();
  if (!text) return { leaked: false, quote: '' };
  const head = text.slice(0, 600);
  const parts = head.split(/(?<=[。！？!?；\n])/).filter((p) => p.trim());
  let leaked = false;
  let quote = '';
  let metaRun = 0;
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    if (isThinkingResidueSentence(t)) {
      metaRun++;
      if (!leaked) { leaked = true; quote = t.slice(0, 80); }
      if (metaRun >= 2) break;
    } else {
      break;
    }
  }
  return { leaked, quote };
}
// 剥离正文开头的思考/任务复述残留：从开头逐句删除"复述任务"的句子，直到碰到正常叙事句。
// 兜底：剥离后剩余过短（整段都是思考）则原样返回，交由质检判重生成。
function stripThinkingResidue(text) {
  const s = String(text || '').trim();
  if (!s) return s;
  const head = s.slice(0, 600);
  const parts = head.split(/(?<=[。！？!?；\n])/).filter((p) => p.trim());
  let metaCount = 0;
  for (const p of parts) {
    if (isThinkingResidueSentence(p.trim())) metaCount++;
    else break;
  }
  if (metaCount === 0) return s;
  // 重建：保留 head 中被剥离的句段之后的内容
  let cutLen = 0;
  let count = 0;
  for (const p of parts) {
    if (count >= metaCount) break;
    cutLen += p.length;
    count++;
  }
  const rest = (s.slice(cutLen) || '').trim();
  if (!rest) return s; // 剥离后什么都没有 → 整段都是思考，交给质检判重生成
  return rest;
}

// ===== 剧情衔接硬校验（模型无关）=====
// 目标：无论用哪个模型，都能在落库前识别"本章与上一章结尾脱节"的形态。
// 现有 0a 检测只抓"时间过了很久/另一边"等表面话术；这里补两类正则硬检测：
//  A) 时空跳转：本章开头出现的时间/地点与上一章结尾明显冲突
//  B) 角色状态断裂：上一章结尾主角处于某激烈状态（重伤/昏迷/对峙/逃亡），本章开头若无其事
// 返回 problems 描述数组（每项含可读反馈），质检循环据此判整章重生成。

// 上一章结尾通常以"结束状态"收束：离开某地/受伤/昏迷/对峙/发现某物等。若本章开头直接
// 跳到"第二天/几天后/另一个地方/完全平静的日常"，而上一章结尾是悬念/冲突/重伤，则为脱节。
const SEAM_JUMP_OPENERS = [
  /^(?:时间(?:过了|过去|流逝|一晃|来到)|过了(?:很久|许久|几天|数年|一段|些日子)|(?:第二天|次日|翌日|隔天|几天后|数日后|第二天早晨|第二天一早|第二天早上)(?:，|,|\s)?(?:清晨|早晨|早上)?)/,
  /^(?:另一边|与此同时|与此同时\s*[，,]\s*(?:镜头|画面)|镜头一转|画面一转|镜头切到|画面切到|让我们把视线|视角转到|另一方面|而与此同时|再看)/,
  /^(?:多年后|数年后|一年后|几月后|很久以后|多年以后|不久之后|良久|许久)/,
  /^(?:他|她|我|他们|她们)(?:在)?(?:一个新的|陌生的|别的|另一处)(?:地方|地点|房间|屋子)/
];

// 场景/地点断裂：上一章结尾明确在 A 地，本章开头直接无交代地出现在 B 地（且 A、B 差异明显）
function seamLocationGap(prevTail, head) {
  // 提取上一章结尾出现的地点名词（常见地点）
  const locRe = /(?:在|来到|走进|回到|赶到|离开|走出|冲进|躲进|进了|到了|就在)([一-龥]{2,4}(?:店|院|楼|房|屋|室|厅|场|站|街|巷|口|边|里|外|上|下|旁|角|门|窗|车|山|林|河|桥|路|库|馆|厅|室|房))(?![一-龥])/g;
  const prevLocs = new Set();
  let m;
  while ((m = locRe.exec(prevTail))) prevLocs.add(m[1]);
  if (prevLocs.size === 0) return null;
  // 本章开头 300 字内出现的地点
  const headLocs = new Set();
  let m2;
  const headRe = /(?:在|来到|走进|回到|赶到|离开|走出|冲进|躲进|进了|到了|就在)([一-龥]{2,4}(?:店|院|楼|房|屋|室|厅|场|站|街|巷|口|边|里|外|上|下|旁|角|门|窗|车|山|林|河|桥|路|库|馆|厅|室|房))(?![一-龥])/g;
  while ((m2 = headRe.exec(head))) headLocs.add(m2[1]);
  if (headLocs.size === 0) return null;
  // 若本章开头出现的地点，与上一章结尾的地点完全无交集，且上一章是明确的单一封闭场景 → 判脱节
  let overlap = false;
  for (const l of headLocs) {
    if ([...prevLocs].some((p) => p === l || p.includes(l) || l.includes(p))) { overlap = true; break; }
  }
  if (!overlap && prevLocs.size >= 1) {
    return `地点跳变：上一章结尾角色在「${[...prevLocs].join('/')}」，本章开头却无交代地出现在「${[...headLocs].join('/')}」，时间地点断裂，须从上一章结尾所在场景直接续写`;
  }
  return null;
}

// 状态断裂：上一章结尾主角处于激烈/特殊状态，本章开头却若无其事地平静开始
const SEAM_STATE_TAIL = [
  { re: /(?:昏迷|昏了过去|失去意识|倒在地上|晕了过去|重伤|奄奄一息|血流如注|命悬一线|气若游丝|昏死过去|人事不省)/, label: '上一章结尾主角重伤/昏迷' },
  { re: /(?:对峙|剑拔弩张|针锋相对|怒目而视|剑指|枪口|掐住|扼住|压在地上|扭打|搏斗|殊死)/, label: '上一章结尾正处激烈对峙' },
  { re: /(?:逃|跑|狂奔|疾驰|夺路|冲出|窜出|没命|踉跄|跌跌撞撞|慌不择路)/, label: '上一章结尾正在逃亡' },
  { re: /(?:哭|啜泣|抽泣|嚎啕|崩溃|失魂落魄|呆立|愣在原地|失神)/, label: '上一章结尾情绪崩溃' }
];
const SEAM_STATE_HEAD_CALM = /^(?:他|她|我|他们|她们)?(?:醒(?:了|来)?后?|一觉醒来|第二天(?:早晨|一早|早上|清晨)?|起床|起?床|睁开眼|睁开双眼|梳洗|洗漱|换好衣服|穿好衣服|坐在|端起|吃着|喝着|悠闲|若无其事|气定神闲|平静地|慢条斯理)/;

// 开局中后期里程碑黑名单（规则级，模型无关）：前3章正文出现即判快进。
// 高阶境界/大比夺冠/大婚/复仇完成/飞升/掌权/统一——都是数十章后才该发生的里程碑，
// 开篇出现说明模型把后面章节的戏提前演了（LLM 检测漏报时的稳定兜底）
const LATE_MILESTONE_RULES = [
  { re: /(?:突破|凝聚|结成|晋入|晋升|踏入|结出).{0,10}(?:金丹|元婴|化神|炼虚|合体|大乘|渡劫|洞虚|问鼎|涅盘|帝境|圣境)/, label: '高阶境界突破' },
  { re: /(?:结丹期|金丹期|元婴期|化神期|元婴老祖|化神老怪|元婴修士|金丹修士)/, label: '高阶境界' },
  { re: /(?:大比|比武大会|大比武|论剑).{0,16}(?:夺冠|夺得第一|魁首|头名|摘得头筹)/, label: '宗门大比夺冠' },
  { re: /(?:大仇得报|血仇已报|灭门之仇.{0,10}报|杀父仇人.{0,10}(?:已死|授首|伏诛|死在))/, label: '复仇完成' },
  { re: /(?:大婚|拜堂成亲|婚礼顺利举行|与.{2,8}成婚)/, label: '大婚成亲' },
  { re: /(?:飞升|渡劫成功|羽化登仙|白日飞升)/, label: '飞升结局' },
  { re: /(?:成为|坐上|登上了?|接任).{0,8}(?:宗主|掌门|家主|族长|皇帝|女帝|帝君|国师)/, label: '执掌高位' },
  { re: /(?:一统|统一|吞并|覆灭|横扫).{0,10}(?:宗门|家族|王朝|大陆|天下|九州)/, label: '统一大业' },
  // 都市/现实向中后期里程碑（公司上市/执掌集团/收购等）——开篇不该出现
  { re: /(?:公司|企业|集团).{0,6}(?:上市|挂牌|敲钟)/, label: '公司上市' },
  { re: /(?:收购|并购|吞并).{0,10}(?:公司|集团|企业)/, label: '收购集团' },
  { re: /(?:当上|成为|出任|接任|升任).{0,6}(?:总裁|董事长|CEO|首席执行官|总经理|掌门人)/, label: '执掌公司' },
  { re: /(?:公司|集团|企业).{0,8}(?:破产|倒闭|清算)/, label: '商业帝国覆灭' },
  { re: /(?:夺回|拿回|收回).{0,10}(?:公司|股权|家产|遗产|集团)/, label: '夺回家业' },
  // 末世向
  { re: /(?:建立|建成|组建).{0,8}(?:基地|安全区|避难所|避难城|聚居地)/, label: '建立基地' },
  { re: /(?:成为|当上|被推举为|被选为).{0,8}(?:基地首领|指挥官|幸存者领袖|区长大人|首领)/, label: '末世首领' },
  { re: /(?:尸潮|兽潮).{0,8}(?:被消灭|被击退|被荡平|终于退去)/, label: '尸潮终结' },
  { re: /(?:解药|疫苗|血清).{0,8}(?:研制成功|研发成功|终于问世|批量生产)/, label: '解药问世' },
  // 悬疑/刑侦向
  { re: /(?:真凶|凶手|凶手终于).{0,6}(?:落网|伏法|被抓获|归案|绳之以法)/, label: '真凶落网' },
  { re: /(?:连环杀人|悬案|大案|灭门案).{0,8}(?:告破|侦破|成功告破|终于告破)/, label: '大案告破' },
  { re: /(?:升任|当上|成为).{0,6}(?:队长|支队长|局长|刑侦队长|督察长)/, label: '警队晋升' },
  // 游戏/电竞向
  { re: /(?:夺得|获得|拿下|斩获|赢得).{0,10}(?:世界冠军|全球总冠军|全国大赛冠军|联赛冠军|总决赛冠军|总冠军)|夺冠/, label: '电竞夺冠' },
  { re: /(?:成为|当上).{0,8}(?:公会会长|战队队长|国家队队长)/, label: '执掌战队' },
  { re: /(?:升到|练到|满级|达到).{0,4}(?:满级|100级|一百级)/, label: '满级大号' },
  // 娱乐圈向
  { re: /(?:拿下|获得|捧起|摘得).{0,8}(?:影帝|影后|金像奖|金鸡奖|百花奖|最佳男主角|最佳女主角|格莱美|奥斯卡)/, label: '影帝影后' },
  { re: /(?:成为|成为名副其实的).{0,6}(?:顶流|一线巨星|天王|天后|国际巨星)/, label: '登顶顶流' },
  // 通用强信号：长跨度时间跳跃总结（开篇正文中出现"多年以后"是概要中后期化的典型症状）
  { re: /(?:多年以后|数年之后|多年后|几年后|十年后|十年之后|数十年后)/, label: '多年后时间跳跃' },
];
function scanLateMilestones(text) {
  const hits = [];
  for (const rule of LATE_MILESTONE_RULES) {
    const m = String(text || '').match(rule.re);
    if (m) hits.push({ hit: m[0], label: rule.label });
  }
  return hits;
}

// v1.4.111 汇总一本书的参考作品人物黑名单：知识学习库 + 风格库的人名/称谓。
// knowledgeIds 传入时直接用（避免重复查询），否则按 novel 关联取
function getNovelBorrowedNames(novel, knowledgeIds) {
  const ids = (Array.isArray(knowledgeIds) && knowledgeIds.length)
    ? knowledgeIds
    : getNovelKnowledgeIds(novel);
  const styleIds = parseStyleIds(novel);
  const names = [...getCorpusBorrowedNames(ids), ...getStylesBorrowedNames(styleIds)];
  return [...new Set(names.map((n) => String(n || '').trim()).filter((n) => n.length >= 2))];
}

function checkSeamlessConnection(prevTail, head) {
  const problems = [];
  if (!prevTail || !head) return problems;
  const prev = String(prevTail).slice(-800); // 上一章结尾末尾 800 字
  const h = String(head).slice(0, 400);      // 本章开头 400 字
  if (!prev || !h) return problems;

  // A) 跳转话术开头
  for (const re of SEAM_JUMP_OPENERS) {
    if (re.test(h)) {
      problems.push({ desc: `本章开头以跳转话术「${h.slice(0, 16)}…」开启，未紧接上一章结尾的场面续写。须从上一章结尾的最后一个动作/对话/悬念直接往下写` });
      break;
    }
  }
  // B) 地点跳变
  const loc = seamLocationGap(prev, h);
  if (loc) problems.push({ desc: loc });
  // C) 状态断裂
  for (const st of SEAM_STATE_TAIL) {
    if (st.re.test(prev)) {
      // 上一章结尾是激烈状态，本章开头若无其事 → 断裂
      if (SEAM_STATE_HEAD_CALM.test(h)) {
        problems.push({ desc: `${st.label}，本章开头却平静无事地开始（「${h.slice(0, 16)}…」），情绪/状态断裂。须从上一章结尾的状态直接延续，先写角色如何处理该状态` });
      }
      break;
    }
  }
  // 去重
  const seen = new Set();
  return problems.filter((p) => { if (seen.has(p.desc)) return false; seen.add(p.desc); return true; });
}

// 新增伏笔去重：与已存在的 open 伏笔高度相似则不重复插入，返回是否插入
function insertForeshadowUnique(novelId, content, idx) {
  const dup = getOpenForeshadowings(novelId, 200).find(
    (f) => f.content.includes(content) || content.includes(f.content) || sharedSubstring(content, f.content) >= 4
  );
  if (dup) return null;
  const info = db.prepare('INSERT INTO foreshadowings (novel_id, content, chapter_index) VALUES (?,?,?)').run(novelId, content, idx);
  return db.prepare('SELECT * FROM foreshadowings WHERE id = ?').get(info.lastInsertRowid);
}

// 章节覆盖前备份旧内容，防止误覆盖丢失（生成/润色/重新生成时调用）
function backupChapter(novelId, chapterIndex, reason) {
  const ch = db.prepare("SELECT title, content FROM chapters WHERE novel_id = ? AND chapter_index = ?").get(novelId, chapterIndex);
  if (!ch || !ch.content) return;
  db.prepare(
    'INSERT INTO chapter_backups (novel_id, chapter_index, title, content, reason) VALUES (?,?,?,?,?)'
  ).run(novelId, chapterIndex, ch.title || '', ch.content, reason || '');
  // 每章最多保留 20 个历史版本
  db.prepare(
    `DELETE FROM chapter_backups WHERE novel_id = ? AND chapter_index = ? AND id NOT IN (
      SELECT id FROM chapter_backups WHERE novel_id = ? AND chapter_index = ? ORDER BY id DESC LIMIT 20
    )`
  ).run(novelId, chapterIndex, novelId, chapterIndex);
}

// ---------- 小说 CRUD ----------
router.get('/novels', (req, res) => {
  const rows = db.prepare(`
    SELECT n.*, 
      (SELECT COUNT(*) FROM chapters c WHERE c.novel_id = n.id) AS chapter_count,
      (SELECT COALESCE(SUM(c.word_count),0) FROM chapters c WHERE c.novel_id = n.id) AS total_words,
      (SELECT COUNT(*) FROM characters ch WHERE ch.novel_id = n.id) AS character_count
    FROM novels n ORDER BY n.updated_at DESC
  `).all();
  for (const r of rows) {
    try { r.style_ids = JSON.parse(r.style_ids || '[]'); } catch { r.style_ids = []; }
    try { r.style_presets = parseStylePresets(r); } catch { r.style_presets = []; }
    try { r.skill_ids = JSON.parse(r.skill_ids || '[]'); } catch { r.skill_ids = []; }
  }
  res.json(rows);
});

router.post('/novels', async (req, res) => {
  const { title = '', genre = '', concept = '', chapterWordCount = 2000, targetChapters = 20, stylePresets = [], styleIds = [], knowledgeCorpusIds = [], skillIds = [] } = req.body || {};
  const genreStr = Array.isArray(genre) ? genre.filter(Boolean).join(',') : String(genre || '');
  const stylePresetsStr = Array.isArray(stylePresets)
    ? stylePresets.map((s) => String(s).trim()).filter(Boolean).join(',')
    : '';
  const styleIdsStr = Array.isArray(styleIds)
    ? JSON.stringify(styleIds.map(Number).filter(Boolean))
    : '[]';
  const knowledgeIdsStr = Array.isArray(knowledgeCorpusIds)
    ? knowledgeCorpusIds.map((id) => Number(id)).filter(Boolean).join(',')
    : '';
  const skillIdsStr = Array.isArray(skillIds)
    ? JSON.stringify(skillIds.map(Number).filter(Boolean))
    : '[]';
  const memeElements = String((req.body || {}).memeElements || '').trim();
  // 勾选题材全集：灵感生成器勾选的全部题材随建书落库，方案生成时用于题材边界校验
  const checkedGenres = Array.isArray((req.body || {}).checkedGenres)
    ? (req.body || {}).checkedGenres.map((s) => String(s).trim()).filter(Boolean).join(',')
    : String((req.body || {}).checkedGenres || '').trim();
  const ideaObj = (req.body || {}).idea;
  const conceptFromIdea = ideaObj && typeof ideaObj === 'object' ? formatIdeaAsConcept(ideaObj) : '';
  const conceptText = String(concept || conceptFromIdea || '').trim();
  const protagonistName = String((req.body || {}).protagonistName || (req.body || {}).protagonist_name || ideaObj?.protagonist?.name || '').trim();
  const info = db.prepare(
    'INSERT INTO novels (title, genre, concept, chapter_word_count, target_chapters, style_presets, style_ids, knowledge_corpus_ids, skill_ids, meme_elements, protagonist_name, checked_genres) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(title, genreStr, conceptText, chapterWordCount, targetChapters, stylePresetsStr, styleIdsStr, knowledgeIdsStr, skillIdsStr, memeElements, protagonistName, checkedGenres);
  const novel = getNovel(info.lastInsertRowid);
  // v1.4.123 灵感方案结构化分发：建书即填充侧边栏面板，不再全空
  // （此前只有 concept 文本进 novels 表，角色/章节/设定/关系网面板要等创作方案生成才有内容）
  if (ideaObj && typeof ideaObj === 'object') {
    try {
      const it = ideaObj;
      const p = it.protagonist && typeof it.protagonist === 'object' ? it.protagonist : {};
      const p2 = it.protagonist2 && typeof it.protagonist2 === 'object' ? it.protagonist2 : {};
      const insChar = db.prepare('INSERT INTO characters (novel_id, name, role_type, personality, background, description, goal, ability) VALUES (?,?,?,?,?,?,?,?)');
      let mainId = null, secondId = null, relationType = '';
      if (p.name) {
        const pDesc = [p.identity && `身份：${p.identity}`, p.golden_finger && `优势：${p.golden_finger}`].filter(Boolean).join('；');
        const r = insChar.run(novel.id, String(p.name), '主角', String(p.personality || ''), String(p.identity || ''), pDesc, String(it.story_engine?.inner_need || ''), String(p.golden_finger || ''));
        mainId = r.lastInsertRowid;
      }
      if (p2.name) {
        const p2Desc = [p2.identity && `身份：${p2.identity}`, p2.golden_finger && `能力：${p2.golden_finger}`, p2.relation && `与主角：${p2.relation}`].filter(Boolean).join('；');
        const r = insChar.run(novel.id, String(p2.name), '主角团', String(p2.personality || ''), String(p2.identity || ''), p2Desc, '', String(p2.golden_finger || ''));
        secondId = r.lastInsertRowid;
        const rel = String(p2.relation || '');
        const relMap = [['爱情', '恋人'], ['姐妹', '姐妹'], ['知己', '知己'], ['搭档', '搭档'], ['亦敌亦友', '亦敌亦友']];
        relationType = (relMap.find(([k]) => rel.includes(k)) || [])[1] || '搭档';
      }
      if (mainId && secondId) {
        db.prepare('INSERT INTO relationships (novel_id, source_id, target_id, relation_type, description) VALUES (?,?,?,?,?)')
          .run(novel.id, mainId, secondId, relationType, String(p2.relation || '').trim());
      }
      const h5 = Array.isArray(it.outline_H5) ? it.outline_H5.map((s) => String(s || '').trim()).filter(Boolean) : [];
      const insCh = db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, content, status, source) VALUES (?,?,?,?,?,?,?,?,?,'','planned','')");
      h5.slice(0, 5).forEach((s, i) => {
        insCh.run(novel.id, i + 1, `第${i + 1}章`, s, '', '', '', '', 0);
      });
      const insSetting = db.prepare("INSERT INTO world_settings (novel_id, category, name, content, source) VALUES (?,?,?,?, 'auto')");
      if (String(it.world_stage || '').trim()) insSetting.run(novel.id, '世界观', '舞台与势力', String(it.world_stage).trim());
      const sps = Array.isArray(it.selling_point) ? it.selling_point.map((s) => String(s || '').trim()).filter(Boolean) : [];
      if (sps.length) insSetting.run(novel.id, '其他', '核心卖点', sps.map((s, i) => `${i + 1}.${s}`).join(' '));
    } catch { /* 灵感分发失败不阻塞建书 */ }
  }
  // 创建独立作品文件夹（以小说名命名）
  try {
    await ensureNovelFolder(novel);
  } catch { /* 目录创建失败不阻塞 */ }
  res.json(novel);
});

// TXT 导入：把一本已有小说解析为章节，作为全新小说落库（改编底稿）
router.post('/novels/import-txt', async (req, res) => {
  const { title = '', content = '', genre = '' } = req.body || {};
  const rawTitle = String(title).trim();
  const rawContent = String(content || '');
  if (!rawTitle) return res.status(400).json({ error: '缺少书名' });
  if (!rawContent.trim()) return res.status(400).json({ error: '导入内容为空' });

  const { chapters, splitted } = parseTxtChapters(rawContent);
  if (!chapters.length) return res.status(400).json({ error: '未能从 TXT 中解析出任何章节内容' });

  try {
    // 事务：建 novel + 章节；任何一步失败整体回滚，不残留半成品。
    // 注意 BEGIN 必须在 novels INSERT 之前：原实现的 BEGIN 在 novel 插入之后，
    // novel 行已被自动提交在事务外，章节写入失败回滚时会残留一本空书（注释与行为不符）。
    const insertAll = db.prepare('BEGIN');
    insertAll.run();
    let novelId = 0;
    try {
      const info = db.prepare(
        'INSERT INTO novels (title, genre, concept, chapter_word_count, target_chapters) VALUES (?,?,?,?,?)'
      ).run(rawTitle, genre || '', `从 TXT 导入：${chapters.length} 章`, 2000, chapters.length);
      novelId = Number(info.lastInsertRowid);
      const insertChapter = db.prepare(
        'INSERT INTO chapters (novel_id, chapter_index, title, content, summary, word_count) VALUES (?,?,?,?,?,?)'
      );
      chapters.forEach((ch, i) => {
        insertChapter.run(novelId, i + 1, ch.title, ch.content, '', countWords(ch.content));
      });
      db.prepare('COMMIT').run();
    } catch (e) {
      db.prepare('ROLLBACK').run();
      throw e;
    }
    const novel = getNovel(novelId);
    try { await ensureNovelFolder(novel); } catch { /* 目录失败不阻塞 */ }
    const chs = getChapters(novelId);
    for (const ch of chs) {
      try {
        const full = getChapter(novelId, ch.chapter_index);
        if (full && full.content) await writeChapterTxt(novel, full);
      } catch { /* TXT 副本失败不阻塞 */ }
    }
    return res.json({ novel, splitted, imported: chs.length });
  } catch (e) {
    return res.status(500).json({ error: `TXT 导入失败：${e.message}` });
  }
});

// TXT 解析预览：仅解析不落库，返回章节清单（供前端拆分预览/校对）
router.post('/novels/import-txt/preview', (req, res) => {
  const rawContent = String((req.body || {}).content || '');
  if (!rawContent.trim()) return res.status(400).json({ error: '导入内容为空' });
  const { chapters, splitted } = parseTxtChapters(rawContent);
  if (!chapters.length) return res.status(400).json({ error: '未能从 TXT 中解析出任何章节内容' });
  const preview = chapters.map((c, i) => ({
    index: i + 1,
    title: c.title,
    word_count: countWords(c.content),
    content_head: String(c.content).slice(0, 60)
  }));
  return res.json({ total: preview.length, splitted, chapters: preview, total_words: countWords(rawContent) });
});

// 灵感生成器：无灵感时按「题材 + 风格」批量产出多个小说创意大纲供浏览挑选
// 灵感生成停止通道：requestId → AbortController（进程内注册表，与 idea_runs 落库配合）
const ideaCtrls = new Map();
// 压缩简报连续失败计数（进程内，按小说 id；成功更新后清零）
const compressFailCounts = new Map();
// 用户主动停止登记：停止端点 abort 后，主循环 catch 据此区分"用户停止"与"其他取消"
const ideaUserAborted = new Set();

router.post('/ideas', async (req, res) => {
  const { genres = [], stylePresets = [], styleIds = [], count = 3, excludeIdeas = [] } = req.body || {};
  const seed = String((req.body || {}).seed || '').trim().slice(0, 500);
  // v1.4.150 用户实报：知识库导入并勾选后灵感质量依旧低——灵感链路从未接收勾选参数，
  // 知识库注入只按题材 LIKE 自动匹配，用户点名导入的仿写对象匹配不上就静默丢弃。
  // 修复：勾选的知识库直通注入（点名优先），题材自动匹配仅作补充。
  const knowledgeIdsParam = (req.body || {}).knowledgeCorpusIds;
  const knowledgeIdsArr = (Array.isArray(knowledgeIdsParam) ? knowledgeIdsParam : [])
    .map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0).slice(0, 5);
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const genreList = (Array.isArray(genres) ? genres : []).map((g) => String(g).trim()).filter(Boolean);
  if (!genreList.length) return res.status(400).json({ error: '请至少选择一个小说题材' });
  const ideaCount = Math.min(6, Math.max(2, Number(count) || 3));

  // 断线续跑：requestId 由前端生成并提交。长任务与 SSE 连接解耦——连接中断（断网/刷新/休眠）
  // 不再中止生成，产物写回 idea_runs，前端凭 requestId 轮询取回，避免正在生成的整批创意丢失。
  const requestId = String((req.body || {}).requestId || '').trim().slice(0, 80);
  if (requestId) {
    try { pruneIdeaRuns(); expireStaleIdeaRuns(300); } catch { /* 清理失败不阻塞 */ }
    startIdeaRun(requestId, { genres: genreList, count: ideaCount, seed });
  }

  // 主角与剧情定制硬约束（v1.4.100）：用户在前置面板锁定/填写的值。
  // 只保留非空字段；全空时与旧版完全一致（零回归）。
  const locked = (req.body && typeof req.body.lockedFields === 'object' && req.body.lockedFields)
    ? req.body.lockedFields
    : {};
  const LOCKED_FIELD_DEFS = [
    ['protagonistName', '主角姓名'],
    ['protagonistIdentity', '主角身份'],
    ['protagonistPersonality', '主角性格'],
    ['goldenFinger', '金手指/最大优势'],
    ['plotDirection', '主线剧情走向'],
    ['coreConflict', '核心冲突'],
    ['openingForm', '开局形态']
  ];
  const lockedEntries = LOCKED_FIELD_DEFS
    .map(([key, label]) => ({ key, label, val: String(locked[key] || '').trim().slice(0, 120) }))
    .filter((e) => e.val);
  // 硬约束块：置于题材贴合块之后、差异化轴之前，锁定字段优先级最高。
  // 同时让差异化执行块知道哪些维度被锁定，避免模型在锁定维度硬凑差异
  const lockedBlock = lockedEntries.length
    ? `\n\n【主角与剧情硬约束（用户已锁定，优先级最高，必须严格采用）】
${lockedEntries.map((e) => `- ${e.label}必须为：${e.val}（严禁自行替换或改名，只可在此基础上展开细节）`).join('\n')}
- 未被锁定的维度仍须满足批内差异化下限（见下方差异化执行）；已锁定维度不再参与差异化比对。`
    : '';

  const { ctrl, send, end } = startSSE(req, res, { detachOnClose: !!requestId });
  if (requestId) ideaCtrls.set(requestId, ctrl);
  // v1.4.104 防僵尸：① 心跳——生成期间每 60s 刷新 idea_runs.updated_at，读取方据此
  // 判断任务死活；② 硬上限看门狗——25 分钟强制终止（流式慢速滴流曾实测挂 1-2 小时）；
  // ③ 预算——超 10 分钟后跳过补救/评审轮，快速收尾。
  const genStartTs = Date.now();
  const elapsedMs = () => Date.now() - genStartTs;
  const IDEAS_TIME_BUDGET_MS = 10 * 60 * 1000;
  const IDEAS_HARD_LIMIT_MS = 25 * 60 * 1000;
  let runHeartbeat = null;
  let watchdogTimer = null;
  let hardTimedOut = false;
  if (requestId) {
    runHeartbeat = setInterval(() => { try { touchIdeaRun(requestId); } catch { /* 心跳失败不阻塞 */ } }, 60000);
  }
  // 所有终态都先落盘再结束流：断线后前端才能从 /ideas/result/:requestId 取回结果
  const finishIdea = (obj) => {
    if (runHeartbeat) { clearInterval(runHeartbeat); runHeartbeat = null; }
    if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
    if (requestId) ideaCtrls.delete(requestId);
    if (requestId) {
      try { finishIdeaRun(requestId, obj); } catch { /* 落盘失败不阻塞 */ }
    }
    return end(obj);
  };
  watchdogTimer = setTimeout(() => {
    hardTimedOut = true;
    try { ctrl.abort(); } catch { /* 忽略 */ }
    finishIdea({ type: 'error', message: `灵感生成超时（${Math.round(IDEAS_HARD_LIMIT_MS / 60000)} 分钟）已自动终止：模型服务响应过慢或连接挂起。请重试，或在设置中更换更快的模型。` });
  }, IDEAS_HARD_LIMIT_MS);
  send({ type: 'status', message: `正在根据题材与风格构思 ${ideaCount} 个创意…` });

  const styles = getStyles(styleIds);
  let styleBlock = '';
  if (styles.length) {
    const parts = styles.map((s, i) => `风格${i + 1}《${s.name}》：\n${s.analysis || ''}`);
    // v1.4.53：注入风格 DNA 量化指标，让创意贴合用户期望的文风（句长/对话密度/感官密度等）
    const dnas = styles
      .map((s) => { try { return s.style_dna ? JSON.parse(s.style_dna) : null; } catch { return null; } })
      .filter(Boolean);
    const dnaBlock = dnas.length ? formatDNABlock(mergeDNA(dnas)) : '';
    styleBlock = `\n\n【写作风格参考】
已选 ${styles.length} 位作者的写作风格：
${parts.join('\n\n')}${dnaBlock ? '\n\n' + dnaBlock : ''}

要求：构思的故事方向、主角气质与叙述基调向这些风格靠拢。`;
  }

  // v1.4.53：按题材自动匹配知识学习库——注入已学作品的写作经验摘要
  // （剧情套路/场景模式/人物手法等），让创意参考同类优秀作品的经验
  // v1.4.150：用户勾选的知识库直通优先（点名优先于自动匹配——仿写对象必须进来）
  const checkedKnowledge = knowledgeIdsArr.length ? getKnowledgeByIds(knowledgeIdsArr) : [];
  const autoKnowledge = getKnowledgeByGenres(genreList, 3)
    .filter((r) => !checkedKnowledge.some((c) => c.id === r.id));
  const knowledgeCorpora = [...checkedKnowledge, ...autoKnowledge].slice(0, 5);
  let knowledgeBlock = '';
  if (knowledgeCorpora.length) {
    const blocks = knowledgeCorpora.map((r, i) => {
      let analysis = r.analysis || '';
      try {
        const parsed = JSON.parse(analysis);
        if (parsed && typeof parsed === 'object') {
          const parts = [];
          if (parsed.plot_patterns) parts.push(`剧情套路：${parsed.plot_patterns}`);
          if (parsed.scene_patterns) parts.push(`场景模式：${parsed.scene_patterns}`);
          if (parsed.character_craft) parts.push(`人物手法：${parsed.character_craft}`);
          if (parsed.replicable_techniques) parts.push(`可学技法：${parsed.replicable_techniques}`);
          analysis = parts.join('\n');
        }
      } catch { /* analysis 本身就是纯文本 */ }
      return `参考${i + 1}《${r.title}》（${r.genre}，${r.total_words}字）\n${analysis}`;
    });
    knowledgeBlock = `\n\n【同类优秀作品写作经验参考（借鉴其套路与技法；剧情可借鉴但须改编融合，人名严禁照搬，地名/势力名可沿用）】
题材失配警示：下列参考若与用户所选题材主线类型不符，只借技法（节奏/人物手法/场景密度），严禁借其剧情结构（尤其悬疑调查、灵异超凡、系统打卡）。
${blocks.join('\n\n')}`;
  }

  const presets = (Array.isArray(stylePresets) ? stylePresets : [])
    .map((s) => String(s).trim()).filter(Boolean);
  const presetBlock = presets.length
    ? `\n\n【创作风格硬约束】用户勾选的风格：${presets.join('、')}。每个创意的基调、冲突形态、结局气质必须贴合这些风格，不得自行改写成别的风格。未勾选的风格不要往创意里塞。常见基调硬落点：快节奏爽文=开篇钩子内主角必须完成一次当众扬眉吐气或反杀（爽点前置，钩子里就能看见）；热血燃向=硬碰硬对抗强敌、燃点场面写具体动作；轻松日常=生活质感与错位，不要强行高潮；伤感/虐恋/悲剧=错过与撕裂，不要翻盘爽文；悬疑紧张=未兑现的利害步步紧逼。每个创意的 hook 必须一眼能看出勾选的基调。`
    : '';

  // 市场风向参考（v1.4.85）：用户从小说平台热门榜粘贴的书单。第三方平台数据
  // 由用户自行复制粘贴，服务端不做任何抓取；提示词只借题材方向与看点形态，
  // 严禁复用书名/人名/情节，防"同类型"滑向"抄袭"
  const marketList = String((req.body || {}).marketList || '').trim().slice(0, 2000);
  const trendBlock = marketList
    ? `\n\n【市场风向参考（用户从平台热门榜粘贴）】\n${marketList}\n提炼这些热门作品的受众喜好、题材方向与看点形态，构思同类型中有竞争力的创意；严禁复用其中任何书名、人名、设定与情节——借风向，不借内容。`
    : '';

  // 随机差异化轴：为每个创意槽位分配不同的金手指类型 + 主角初始身份，
  // 从源头打破模型对同一题材反复输出套路化创意（只换名字）的倾向
  // 按题材类型分轨：幻想类（玄幻/修仙/科幻等）用超自然金手指池，
  // 现实类（都市/言情/校园/职场等）用现实优势池，避免给青春校园文塞"系统面板/契约召唤"
  // 现实类内部再按子题材细分：青春/校园用学生身份池，杜绝"中年失业男人写进青春文"
  // 注意：此表与方案层 PLAN_FANTASY_KEYWORDS 语义不同——这里是"超凡金手指池"开关
  // （'穿越/重生/系统'有专门分支或走现实池，故意排除），只是普通超凡标签的并集
  const FANTASY_KEYWORDS = ['玄幻', '仙侠', '奇幻', '修真', '修仙', '科幻', '系统流', '无限流',
    '末世', '废土', '克苏鲁', '克系', '赛博', '蒸汽', '星际', '机甲', '灵气', '灵气复苏', '御兽', '召唤',
    '炼金', '高武', '异能', '异人', '超凡', '魔幻', '神话', '西幻', '巫师', '洪荒', '诸天', '无敌流',
    '数据流', '规则怪谈', '怪谈', 'SCP', '第四天灾', 'DND', '神魔', '万族', '盗墓', '探险',
    '诡秘', '志怪', '民俗', '灵异', '精灵', '骑士', '勇者', '赛博修仙', '掌门流', '幕后流',
    '末日', '位面', '诡异', '丧尸', '辐射', '异变', '龙族', '兽人'];
  const SYSTEM_KEYWORDS = ['系统流', '系统', '数据流', '无敌流', '诸天', '签到'];
  const YOUTH_KEYWORDS = ['青春', '校园', '纯爱', '甜宠', '暗恋', '虐恋', '破镜重圆', '学霸', '初恋'];
  const isFantasy = genreList.some((g) => FANTASY_KEYWORDS.some((k) => g.includes(k)));
  const isSystem = genreList.some((g) => SYSTEM_KEYWORDS.some((k) => g.includes(k)));
  const isYouth = !isFantasy && genreList.some((g) => YOUTH_KEYWORDS.some((k) => g.includes(k)));
  const isRomance = genreList.some((g) => /言情|恋爱|甜宠|初恋|暗恋|爱情/.test(g));
  // 穿越分支：勾穿越/重生但无系统无玄幻——金手指=现代知识/心智（现实型），
  // 身份必须是"穿越后自己谋生的处境"。曾因走现实池（现代身份槽位）把穿越挤掉，
  // 生成"跑十年腿的都市人回县城"这种根本没穿越的创意
  const hasTrans = genreList.some((g) => /穿越|重生|穿书/.test(g));
  // v1.4.150 用户实报：仿写《穷鬼的上下两千年》（长生流）勾"穿越/架空/历史"——
  // 想法框明确写长生不死，却被本分支硬锁"现代知识信息差/复式记账/卫生常识"池，
  // 模型夹在用户要求与池子之间必然跑题。两类放行：
  // ① 勾了"架空"——架空世界本就允许超凡设定，不该硬锁现实型池；
  // ② 想法框明确要超凡金手指（长生/不死/修炼/见证历史等）——用户点名的元素优先于池子
  const seedWantsSuperpower = /长生|不死|不老|永生|见证|活上?(百年|千年|万年)|时间(流速|尺度|回溯|循环)|修仙|修炼|灵气|异能|超凡|神明|仙人|妖魔/.test(seed);
  // v1.4.150 穿书反派流（用户点名新增题材）：现代人穿进看过的小说成为反派。
  // 金手指=全本剧情记忆（元信息，与超自然"预知未来"是两回事）；
  // 勾选"穿书反派"或想法框提及"穿成反派/穿书"即触发专属引擎块
  const isVillainTrans = genreList.some((g) => /穿书|穿成反派|反派穿越/.test(g))
    || /穿书|穿(成|越成|进).{0,10}(反派|恶毒|炮灰|恶人|大魔头)|书中(反派|恶毒女配)/.test(seed);
  const isTransmigration = !isSystem && !isFantasy && hasTrans && !seedWantsSuperpower && !isVillainTrans && !genreList.some((g) => g.includes('架空'));
  // v1.4.150 历史文分轨（白起实报）：历史/架空历史/权谋题材非穿越非系统时走历史优势池
  // ——天赋+苦练+实战磨砺，能力皆有出处，杜绝现代现实池逼出的"无师自通"式全能
  const isHistory = !isSystem && !isFantasy && !hasTrans && genreList.some((g) => /历史|架空|王朝|权谋|军师|帝王|庙堂|种田|穿越历史/.test(g));
  let GF_POOL, ID_POOL, gfLabel;
  if (isSystem) {
    // 用户明确勾了"系统"：金手指必须是系统化的，严禁血脉/传承/法宝等玄幻绑定型设定。
    // 槽位=正统系统文循环（用户定义）：面板+系统发布任务+完成得奖励+完不成受惩罚+系统能交流
    GF_POOL = ['任务发布系统（面板发布任务，完成得奖励、失败受惩罚，系统可对话交流）', '全能辅助系统（属性/任务/兑换面板+积分奖惩，系统有性格会主动搭话）', '签到打卡系统（每日面板签到领奖、漏签惩罚，系统语音催促交流）', '剧情推演/模拟器系统（面板内推演剧情走向，成功结算奖励、失败扣积分）', '位面商城系统（做任务赚积分兑换商品，系统客服式讨价还价）', '文抄/知识兑换系统（系统派创作/学习任务，兑换知识库，烂尾扣分惩罚）', '情报汇编系统（面板汇总公开信息与人情账，达标积分结算，系统提示音播报）', '后勤保障系统（物资调度任务面板，达标解锁物资、延误扣分惩罚）'];
    // 勾了穿越/重生时身份槽位用"穿越者来历"措辞（古代身份措辞会被模型结合成
    // "穿越成基层小吏"的魂穿语法）；落地处境由 transmigrationBlock 管硬底线
    ID_POOL = hasTrans
      ? ['现代上班族穿越者', '现代工程师/工匠穿越者', '现代历史教师穿越者', '现代医学生穿越者', '现代商人穿越者', '现代刑侦从业者穿越者', '现代厨师穿越者', '现代大学生穿越者']
      : ['现代上班族穿越者', '现代军官/工程师穿越者', '基层小吏', '落魄贵族子弟', '市井游民', '商贾学徒', '边军小卒', '隐姓埋名的读书人'];
    gfLabel = '金手指类型';
  } else if (isTransmigration) {
    // 穿越无系统：金手指=现代知识/心智（现实型优势池保留差异化轴）；
    // 身份完全放开不设槽位（用户指令：身份地位随故事发展获得，开局不打工即可），
    // 只用 transmigrationBlock 管硬底线（身穿/孤家寡人/禁打工/禁职业直译）
    GF_POOL = ['现代知识信息差（历史走向/商业雏形/制度漏洞）', '成年人心智与执行力（对古代同龄人的降维冷静）', '基础数理化与卫生常识的落地应用', '现代管理/组织/营销经验', '现代手艺（复式记账/烹饪/酿造/医卫常识）', '对人性与制度的现代洞察（看穿局中局）', '心理素质与谈判能力（见过大世面不怯场）', '跨时代的审美与创意（做别人没见过的东西）'];
    ID_POOL = [];
    gfLabel = '核心优势类型';
  } else if (isFantasy) {
    GF_POOL = isXuanhuanGenre(genreList.join(' '))
      ? // 规则化金手指池（秘境机缘已撤：一次性机缘正是反模板开局要拦的形态）
        ['灵根异变/双灵根', '残缺功法补全', '本命法宝宝物', '丹道天赋', '灵兽契约', '剑意顿悟', '阵法入门', '血脉神通觉醒', '体修肉身', '炼器改良', '灵植培育', '符箓手绘', '灵虫培育', '傀儡机关术', '音律攻伐', '梦中修行', '灵厨药膳', '驭兽驯养']
      : ['血脉体质觉醒', '古老传承记忆', '器物法宝', '特殊技能天赋', '预知信息优势', '契约召唤', '规则因果操控', '战斗本能武学', '灵兽伙伴', '阵法符箓造诣'];
    ID_POOL = isXuanhuanGenre(genreList.join(' '))
      ? // 修仙生态身份池（v1.5.18 用户明令：主角不要小商贩/下人/奴隶/仆役类低微身份——
        // 移除杂役/药童/农户/学徒/伙计/守夜等低微槽位，换成有独立手艺或身份牌面的位置；
        // 生成后另有确定性低微身份门禁兜底）
        ['名门真传弟子', '丹道世家子弟', '秘境独行者', '剑冢守剑人', '阵道世家传人', '散修盟客卿', '宗门藏经阁执事', '驭兽园传人', '炼器世家传人', '边荒游侠修士', '符道世家传人', '丹阁执药师', '傀儡机关师', '灵兽契约师', '巡天剑修', '古族后裔']
      : ['底层草根', '落魄贵族后人', '隐世传人', '市井游民', '少年天才', '军方武力背景', '商贾之后', '工匠手艺人', '戴罪之身', '边军小卒'];
    gfLabel = '金手指类型';
  } else if (isYouth) {
    GF_POOL = isRomance
      ? ['被埋没的学业/艺术天赋', '读人细节的观察习惯（非超感）', '天生的社交感染力', '逆境反弹韧性', '出众的表达与创作才华', '把场面圆回来的嘴', '会照顾人的动手能力', '关键人脉（师长/发小）']
      : ['被埋没的学业/艺术天赋', '读人细节的观察习惯（非超感）', '天生的社交感染力', '逆境反弹韧性', '可训练的细节观察力', '出众的表达与创作才华', '突出体能/竞技特长（训练所得）', '关键人脉（师长/发小）'];
    // 同时勾了都市：身份池混入校门外的年轻身份——纯学生池会把所有创意摁在校内
    // （实锤 v1.4.70：校园+青春+都市+言情 → 三条全是校内行政争议，都市归零）
    const urbanYouth = genreList.some((g) => /都市|职场/.test(g));
    ID_POOL = urbanYouth
      ? ['高三学生', '大学新生', '转学生', '才艺特长生', '刚毕业的打工人', '合租青年/毕业生', '夜市摆摊的年轻店主', '实习生', '裸辞后搞副业的青年', '小工作室主理人']
      : ['高三学生', '大学新生', '转学生', '社恐学生', '才艺特长生', '学霸/尖子生', '问题少年', '留学生', '复读生', '校园风云人物'];
    gfLabel = '核心优势类型';
  } else if (isHistory && !isTransmigration) {
    // v1.4.150 用户实报：白起案例勾历史题材——历史文走了现代现实池
    // （信息差/内幕/人脉/商业直觉），模型不服池子自由发挥成"无师自通全知全能"。
    // 历史文的优势池必须长在历史生态上：天赋+苦练+实战磨砺，能力皆有出处
    GF_POOL = ['兵法天赋与实战磨砺（读过的兵书+见过的大小战阵，推演成自己的打法）', '过人武勇与杀伐决断（阵前武艺+一军军功积累）', '识人之明与用人之能（看人准，聚拢豪杰效死力）', '庙算先机（粮道/地形/敌情的算度，算无遗策靠情报与推演）', '纵横捭阖之才（伐谋伐交，一张嘴抵十万兵）', '工造改良之能（军械/筑城/农桑的手艺改良落地）', '治军之才与坚韧心性（军纪严明，练出强军）', '民望与聚人心（施恩于民，民心所向成大势）'];
    ID_POOL = ['行伍小卒', '没落士子', '将门旁支', '门客/舍人', '边地农家子', '商贾之子', '游侠儿', '落魄贵族子弟', '军中司马/幕僚', '边郡小吏'];
    gfLabel = '核心优势类型';
  } else {
    GF_POOL = ['信息差/内幕优势', '被埋没但可训练的手艺', '关键人脉关系网', '读人细节的观察习惯（非超感）', '商业直觉/创业经验', '突出体能/竞技特长（训练所得）', '家传手艺/特殊技艺', '人格魅力/社交天赋', '逆境反弹韧性', '细节记忆习惯/观察力'];
    ID_POOL = ['刚毕业的大学生', '职场新人', '转行新人', '校园学生', '退役运动员', '回乡的都市人', '社恐青年', '才艺特长生', '自由职业者', '打工攒钱者'];
    gfLabel = '核心优势类型';
  }
  // v1.4.150 穿书反派流池变换（用户点名新增题材）：不论搭配什么背景池，
  // 身份池换反派生态（穿成谁是这类题材的第一差异化轴——炮灰/大反派/恶毒女配命运剧本完全不同）。
  // v1.4.151 用户定型：此类反派文标配系统——金手指池换系统×剧情记忆双核池
  // （系统任务线与改命目标的拧巴是核心看点：按剧本作死得奖励 vs 自己想活命）
  if (isVillainTrans) {
    GF_POOL = [
      '反派系统+全本剧情记忆（系统任务按原书剧本发布：扮演反派作死得奖励、偏离剧本遭惩罚——与改命目标天然拧巴，惩罚线就是压迫感；看过原书全本，知道主角崛起路线、机缘点位与自己的死亡章节，提前布局）',
      '气运掠夺系统+全本剧情记忆（系统任务=截胡主角机缘、掠夺气运值兑换实力——知道剧情=知道全部机缘点位，剧情先知与系统目标完全同向，掠夺名单就是剧情地图）',
      '反派签到系统+全本剧情记忆（每日签到领保命资源，剧情节点触发特殊签到点——知道剧情的人才知道该去哪签到，签到点位本身就在改剧本）',
      '投资主角系统+全本剧情记忆（系统强制任务：投资气运之子、入股主角崛起线拿分成回报，背叛任务线遭反噬——从对手变股东，反派名声与股东身份的反差就是看点）',
      ...GF_POOL
    ];
    ID_POOL = ['书里的炮灰反派', '中期大反派', '宗门叛徒长老', '恶毒女配', '被原主角踩翻的世家子', '反派师尊', '反派他爹', '反派的替身傀儡'];
    gfLabel = '金手指类型';
  }
  const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  // v1.4.150 用户仿写《穷鬼的上下两千年》实报：想法框点名的长生流金手指不在任何池子里
  // （fantasy 池没有"时间尺度"型轴）——想法框明确要长生/见证历史时，长生轴注入池首，
  // 保证至少一条创意走用户点名的方向，其余槽位仍走池子保差异化
  if (seedWantsSuperpower && !isSystem && /长生|不死|不老|永生|见证/.test(seed)) {
    GF_POOL = ['长生不死（时间尺度优势：不死不老，见证朝代更替，用千年阅历与辈分碾压眼前局，对手谋划一生他等得起）', '时间流速差（自身时间与外界流速错位，一步千年，成长按自己的时间轴走）', ...GF_POOL];
  }
  const gfSlots = shuffle(GF_POOL).slice(0, ideaCount);
  const idSlots = shuffle(ID_POOL).slice(0, ideaCount);
  // isSystem 时槽位行内联载体锁定：功能名在槽位里，模型最易在"怎么实现"上偷换载体——
  // 把"推演系统"写成"算盘梦里推演"、"信息溯源系统"写成"警哨听真话"。
  // 锁载体结构（非词汇）：系统是无形界面化存在，物理器物只能作触发媒介不能自带超自然功能。
  const gfSlotNote = isSystem && !isFantasy
    ? '（载体锁定：系统是无形的界面化存在——面板/光幕/提示音/任务列表/兑换商城，功能必须落在系统界面上。严禁依附于物理器物：算盘/警哨/罗盘/铜镜/玉佩/铜钱/签筒等随身物件不能"自带"推演/预知/听真话/通感等超自然功能；器物最多作为触发系统面板的媒介，功能本身必须在系统界面里呈现。写成"器物本身能推演/听真话/预知"即废稿。正统系统文四要素缺一即废稿：①可视面板——主角能看见并操作的界面；②任务闭环——开局第一个任务带明确奖惩，完成当场得奖励、失败当场受罚；③系统可交流——系统有性格，以提示音/对话框与主角一来一回对话（催促/吐槽/讨价还价）；④金手指描述必须写出这套"发布任务→完成→结算"循环）'
    : '';
  // 穿越分支身份不设槽位（用户指令：身份不要固定，随故事发展获得地位；开局不打工），
  // 只保留金手指差异化轴；其余分支沿用身份槽位（防同质化核心机制）
  // 穿越（含系统+穿越组合）身份不设职业槽位：用户硬底线——身份不固定、
  // 禁现代职业直译成古代同类营生。预设"现代商人/刑侦从业者穿越者"等
  // 职业槽位会直接引导模型生成"商人管军饷/刑警翻案"的职业直译套路，
  // 与 transmigrationBlock"禁职业直译"自相矛盾。身份靠硬底线管，差异化靠金手指轴。
  const needsFreeIdentity = isTransmigration || (isSystem && hasTrans);
  // 第三差异化轴：核心冲突机制（v1.4.81）。前两轴（金手指×身份）池子有限，
  // 跨批次仍会撞车；冲突轴让同一 GF×ID 组合也能长出不同故事，是雷同的结构性补丁。
  // v1.4.125 重构：原池 10 条里 4 条是"旧事/真相/秘密"向（旧案重启/被公开的秘密/身份冒充/错认错过），
  // 模型拿到这些轴 + 自由发挥的收敛惯性，产出大面积"追查旧事/把话说出口"同质骨架（用户实报）。
  // 现实池砍掉直接引导追查旧事的轴，扩容到 18 条生活/事业/成长类机制，措辞带具体场景暗示，
  // 把模型的自由发挥引向"正在进行的利害"，而非"过去的事的回响"。
  // 言情向用关系型冲突池（避免主冲突漂到外部事件）；其余用通用冲突池
  const CONFLICT_GENERAL = [
    '守约与背约（一个必须兑现的承诺或契约，违约的代价随进度越来越大）',
    '身份错位（顶着别人的身份生活，揭穿的风险步步逼近，脱身路一条条断掉）',
    '期限逼迫（限期内完成或阻止一件事，时间越拖越糟）',
    '同伴或师长的背叛（信任的人站在了对面，主角要边应对边搞清对方图什么）',
    '规则漏洞（用体系允许的方式钻空子翻盘，规矩的主人开始反击）',
    '守护与牺牲（为保某人某物必须付出代价，代价随进度越要越大）',
    '稀缺资源的定价权争夺（小人物攥着大人物想要的东西）',
    '手艺与传承之争（一门手艺的正统之争，老师傅的规矩与新做法对撞）',
    '一次失误的连锁追责（小错滚成大雷，主角要在爆雷前一层层拆掉）',
    '一场错付的信任（把关键筹码交给错的人，往回收的过程步步惊心）',
    '名额与资格之争（挤独木桥的明规则与潜规则，主角两头受挤）',
    '口碑与流言战（舆论逆转带来的生存危机，反转再反转）',
    '代际观念对撞（新旧两代的做法水火不容，主角夹在中间两头挨打）',
    '地盘与客源之争（同行的明抢暗夺，抢到主角头上）',
    '被当作棋子（有人布局借主角的手办事，主角察觉后将计就计反用布局者）',
    '替人背锅后的翻身（顶下不该顶的责任，用一连串行动撕掉标签）',
    '一场赌局或比赛绑定的命运（输了失去立身之地，赢对面子与里子）',
    '资源断供危机（赖以生存的渠道突然被掐断，主角找新路或夺回旧路）'
  ];
  const CONFLICT_RELATIONAL = ['暗恋被当众拆穿', '重逢却认不出彼此', '身份或处境的悬殊隐瞒', '错过的时机制造遗憾', '双向心动但时机总错开', '旧情与现任的拉扯', '一场关于关系的公开对决', '替对方背下黑锅', '误会到和解的关口', '距离或异地的抉择'];
  // v1.4.142 校园青春专用冲突池（用户再次实报"校园言情生成的全是比赛"——v1.4.87
  // 已实报过一次，提示词禁令挡不住）。参考番茄/七猫青春言情骨架：关系拉扯/家庭阻力/
  // 梦想撕扯/成长同盟/小团体风波，一个比赛条目都没有。
  const CONFLICT_YOUTH = [
    '双向心动但谁都不点破（试探-误会-再靠近的拉扯，时机总错开）',
    '欢喜冤家（见面就斗嘴较劲，偏偏被安排成同桌/搭档/合租室友，斗着斗着动了心）',
    '身份或处境的悬殊隐瞒（学霸与差生、富家与普通家的差距，一方藏着不说）',
    '家庭的阻力（家长以"影响学习"或门第之见反对，两人要在大人眼皮底下找路）',
    '一个差点毁掉关系的秘密（替人保守/被人隐瞒/无意撞破，说与不说都在撕扯）',
    '误会到和解的关口（一次错怪/一条流言/一件错认的事，越描越黑，和解要凭真凭实据）',
    '错过的倒计时（毕业/转学/搬家的日期在逼近，再不表露就真没了）',
    '旧情与现状的拉扯（前任/发小回归，现在的关系被搅动）',
    '梦想与家庭的撕扯（艺考/写作/留在小城，家里要的是另一条路，两条路只能选一条）',
    '一起变深的成长同盟（两个各自有坑的人搭伙补习/打工/赶梦，彼此成为对方的转机）',
    '闺蜜/兄弟反目与流言风波（小团体的站队与谣言，关系网里的生存战）',
    '替对方背下黑锅（顶下不该顶的责任，对方和周围人都信了，翻身靠行动不靠辩解）'
  ];
  // v1.4.142 题材骨架池推广（用户主诉：AI 自由发挥质量太低，所有题材都要参考
  // 番茄/七猫/起点的真实在售题材结构——校园池的模式推广到全题材）。
  // 每池 8-10 项展开句骨架，覆盖该题材平台在售的主线结构；未命中题材走 CONFLICT_GENERAL。
  const CONFLICT_URBAN = [
    '隐藏身份的暴露危机（扮猪吃虎的真实身份被熟人看错，每次暴露危机都是一次当众翻盘的机会）',
    '离家多年的回归者的先机争夺（在关键时点带着积累回归，抢先一步布局，被旧势力当成威胁围剿；v1.5.15 作者禁令：回归指离家多年后回来，严禁写成死亡后重生/回到过去重来）',
    '职业巅峰之路（医生/律师/厨师/技师从小人物凭真手艺一层层打穿行业鄙视链，每层都有把门的）',
    '家族企业的夺权与保卫（内部人夺权或外部资本收购，主角是关键位置上的守门人）',
    '一纸拆迁令引发的邻里博弈（老街/城中村的补偿款与去留，人情与利益的算计摆在明面）',
    '婚恋市场的错位与翻盘（相亲局/催婚局/彩礼局里的双向选择与反转）',
    '网络舆论战（一夜爆红或一夜被黑，流量时代的口碑攻防与反转）',
    '一次投资或赌局的双向陷阱（赢面背后有人做局，主角边拆局边反做局）'
  ];
  const CONFLICT_HISTORY = [
    '佐命辅臣线（辅佐一位主公从弱到强，君臣信任与猜忌的平衡木越走越窄）',
    '枭雄崛起线（乱世里从流民/小兵起步，一路收拢人心、兵源与地盘）',
    '朝堂党争线（新贵与旧党的倾轧，靠信息差与站队步步高升，站错一次就万劫不复）',
    '知识降维线（用超前的知识办工坊/改农事/练新军，每一步都在触动旧利益集团的命根）',
    '边事战功线（边关立功与朝中掣肘的双线博弈，粮草与援军永远慢半拍）',
    '家族经营线（接手一个濒临破产的小家业，一步步做到一方巨擘，仇家随规模升级）'
  ];
  const CONFLICT_SCIFI = [
    '末世庇护所经营线（物资囤积/人员分配/防线巩固的生存战，每收一人多一份风险）',
    '星舰旅程博弈（长途飞船上的资源/信任/派系撕裂，目的地遥不可及）',
    '机甲/战力晋升通道（从驾驶员到王牌，军功被派系截留，只能用战绩说话）',
    'AI 伙伴的信任危机（助手是敌是友的猜疑链，每次求助都在赌）',
    '废土重建线（聚居地从零到城邦，规则由主角起草，觊觎者随规模而来）',
    '无限流轮回（每个副本是独立舞台，积分兑换成长，队友会背叛也会舍命）'
  ];
  const CONFLICT_MYSTERY = [
    '规则怪谈生存战（隐性规则被一点点发现与利用，违规即死，规则本身在变化）',
    '民俗禁忌的代价（山村/老宅/庙会的规矩，破了规矩要还债，债主步步逼近）',
    '职业探案串珠线（法医/刑警/记者的一串案件，每案独立成章又推进主线索）',
    '探险夺宝线（古墓/深洞/沉船里的机关与分配，队伍里的猜疑比机关更致命）',
    '灵异曝光线（直播/探访把不该曝光的东西引到台前，流量与反噬同步升级）'
  ];
  const CONFLICT_GAME = [
    '电竞职业之路（青训到主力到冠军，首发竞争与版本更迭两头挤压）',
    '网游公会争霸（资源点/首杀/行会战的攻防，盟友与内鬼并存）',
    '隐藏职业/流派开发线（发现无人走过的玩法流派，从被嘲笑到被抄到被围剿）',
    '游戏异界生存（游戏规则成为现实法则，死亡即出局，通关是唯一的回家路）'
  ];
  const CONFLICT_ANCIENT_ROMANCE = [
    '宅斗/嫡庶之争（继母/妾室/兄弟的算计，靠谋略与嫁妆自保反击，每一步都要留证据）',
    '宫廷晋升线（女官/妃嫔的位份晋升与站队，帝心难测下的生存与抱负）',
    '种田经商致富线（一手好手艺从村做到城，把小日子过成大产业，眼红的人随之而来）',
    '婚姻自主权的争夺（和离/再嫁/抗婚，先立业后立心，家族与夫家两头施压）',
    '棋子翻身线（被家族当棋子嫁出去，反向拿捏棋局，棋手与棋子身份互换）'
  ];
  // v1.4.144 武侠专用池（参考起点武侠/番茄武侠在售主线：复仇/门派/武学/江湖大势）
  const CONFLICT_WUXIA = [
    '江湖仇杀复仇线（灭门之仇步步追凶，仇家层层揭开，终局指向真凶授首与公道昭雪）',
    '门派兴衰存亡线（接手没落门派，内忧外患中练武修典，终局指向重立江湖之列）',
    '武学至境争锋线（残缺神功补全之路，各方觊觎截杀，终局指向武道登顶）',
    '江湖大势漩涡线（正邪决战前夜被卷入，恩义与立场两难，终局指向大势中的抉择）',
    '秘宝引祸线（身怀秘籍神兵引来连环追夺，终局指向秘宝真相与人心的贪婪）'
  ];
  // v1.4.144 军事/战争/谍战专用池（参考起点军事/番茄谍战在售主线）
  const CONFLICT_MILITARY = [
    '战场崛起线（小卒凭战功与谋略步步晋升，终局指向封侯拜将）',
    '谍战暗涌线（潜伏敌营的信仰考验，身份随时暴露，终局指向关键情报传出与全身而退）',
    '家国危局线（外敌压境，从个人恩怨走向守土抗争，终局指向决战定乾坤）',
    '特工任务线（高危任务连环，队友与内鬼真假难辨，终局指向挖出幕后组织）',
    '袍泽生死线（从新兵到战场，袍泽情与战场背叛交织，终局指向活着带兄弟回家）'
  ];
  // v1.4.144 年代文专用池（参考番茄年代文在售主线：年代文是女频金矿大类）
  const CONFLICT_ERA = [
    '重活先机线（重回关键节点，避开前世大坑带全家翻身，终局指向家业亲情双收）',
    '家庭翻身线（被轻视的媳妇女婿凭本事立住脚，终局指向争回一家之位与话语权）',
    '时代风口线（个体户/返城/高考的浪潮里抢先机，终局指向第一桶金与新生活）',
    '婚姻自主线（包办换亲压力下争自主，终局指向把日子过给所有人看）',
    '城乡落差线（进城/返城的身份落差与打拼，终局指向在新天地立足扬眉吐气）'
  ];
  // v1.4.144 体育竞技与挑战专用池（参考起点体育/番茄竞技文在售主线）
  const CONFLICT_SPORTS = [
    '天赋兑现线（被埋没的天赋靠科学训练步步兑现，终局指向职业赛场登顶）',
    '伤病归来线（重伤退役边缘靠新方法归来，终局指向证明自己仍是巅峰）',
    '草根逆袭线（从业余赛打起一路掀翻名将，终局指向与顶级选手的正面对决）',
    '宿命对决线（一生之敌互相成就，终局指向宿命之战与惺惺相惜）',
    '团队重建线（接手散沙队伍或没落俱乐部，终局指向带队重返巅峰）'
  ];
  // v1.4.121 玄幻/修仙专用冲突池：冲突来自修炼世界的资源/排位/势力博弈，
  // 严禁"灭门惨案→查案追凶"骨架套进超凡题材（用户实报：玄幻查案没看点）
  // v1.4.149 补爽文主轴三轴：用户实报"灵感没看点、剧情路线一点看点都没有"——
  // 原池 10 条全是宗门体制内权谋向（资源/道统/倾轧），番茄/七猫/起点玄幻大盘的
  // 除名翻盘/天骄对决/夺宝机缘三大爽点主轴一条没有。补入后按序硬分配自然轮转。
  const CONFLICT_FANTASY = ['宗门资源争夺（灵脉/丹药/名额的归属之争）', '大比与排位之争（名次背后是资源与话语权）', '除名翻盘（被退婚/被除名/被夺天赋当众受辱开局，携至宝重修碾压，回到羞辱现场当众撕碎旧判词）', '天骄对决（大比/天骄榜/生死斗的排位战场，主角以低阶碾压高阶、用"不可能"打脸预言者扬名）', '夺宝机缘（异宝/神物/上古传承现世，各方哄抢，主角凭金手指截胡独吞）', '同代天骄压顶（强敌挡在前进路上，绕不开）', '师门/道统之争（新旧路线水火不容）', '势力扩张与卫戍（宗门/家族的地盘攻防）', '功法丹方失传与争夺（残页/配方引各方抢夺）', '宗门倾轧与站队（内斗漩涡把主角卷进去）', '异族/妖兽压境（外患倒逼内合，主角在防线上崛起）', '身世与传承之秘（有人不想让它公开，博弈而非查案）', '规则漏洞（用修炼体系允许的方式钻空子翻盘）'];
  // v1.4.143/144 全题材骨架池路由：按主题材关键词路由到平台在售骨架池（番茄/七猫/起点
  // 参照），未命中走通用池。顺序敏感：古言先于言情（宫廷/宅斗优先），青春先于历史，
  // 年代先于历史（年代文是现代背景），"争霸"不进历史正则（星际争霸/玄幻争霸须走各自池）。
  const pickSpinePool = (genres) => {
    const joined = genres.join(' ');
    // 星战强词先于泛超凡判断：星际争霸/太空歌剧若被"星际"超凡标签截胡会错进玄幻池
    if (/星际争霸|太空歌剧/.test(joined)) return CONFLICT_SCIFI;
    if (hasTrueFantasyTag(joined) || /剑与魔法|矮人|哥布林|漫威|DC|哈利波特/.test(joined)) return CONFLICT_FANTASY;
    if (isYouth) return CONFLICT_YOUTH;
    if (/宫廷|宅斗|侯府|王妃|古言|闺阁|妃嫔|古代言情/.test(joined)) return CONFLICT_ANCIENT_ROMANCE;
    if (isRomance) return CONFLICT_RELATIONAL;
    if (/年代|七零|八零|乡村|赶海|渔猎|垂钓|知青|大院|返城|基建/.test(joined)) return CONFLICT_ERA;
    if (/历史|架空|王朝|官场|历史穿越|种田|权谋|谋士|军师|帝王|皇后/.test(joined)) return CONFLICT_HISTORY;
    if (/武侠|江湖|门派|宗门|帮派|仙魔|正邪/.test(joined)) return CONFLICT_WUXIA;
    if (/军事|战争|军旅|谍战|特工|佣兵/.test(joined)) return CONFLICT_MILITARY;
    if (/科幻|星际|机甲|末世|废土|赛博朋克|无限流|时间旅行|太空|宇宙|舰队|殖民|平行宇宙|机师/.test(joined)) return CONFLICT_SCIFI;
    if (/悬疑|推理|侦探|刑侦|灵异|惊悚|恐怖|怪谈|盗墓|探险|克苏鲁|诡秘|志怪|民俗|法医|社会派|烧脑|高智商|心理战|博弈|密室|神秘|超自然|古墓|考古|寻宝|禁区/.test(joined)) return CONFLICT_MYSTERY;
    if (/游戏|电竞|网游|全息|副本|地下城|塔防|全服第一|竞技场|排位|团战|迷宫/.test(joined)) return CONFLICT_GAME;
    if (/都市|职场|商战|商界|神医|兵王|战神|赘婿|都市异能|娱乐圈|娱乐|直播|网红|美食|黑科技|明星|偶像|选秀|综艺|歌舞|主播|短视频|奶爸|萌宝|团宠|萌宠|驯兽|灵宠|打工人|社畜|餐饮|酒馆|后厨|餐厅|非遗|手艺人|匠人|国风|豪门|办公室|单亲|旅店/.test(joined)) return CONFLICT_URBAN;
    if (/体育|竞技|篮球|足球|格斗|赛车|拳击|赛道|极速|漂移|求生|孤岛|海岛|天灾|自然灾害/.test(joined)) return CONFLICT_SPORTS;
    return CONFLICT_GENERAL;
  };
  const conflictPool = pickSpinePool(genreList);
  const conflictSlots = shuffle(conflictPool).slice(0, ideaCount);
  // v1.4.136 金手指成长模式轴（按序硬分配）。用户实报三条创意金手指全是
  // "积累蓄势型"（吞兵上限随境界翻倍/剑意日日自蓄/晨昏余音可再生）——具体能力
  // 不同但成长模式同构，批内换皮的又一形态。模式层按序钉死，能力具体化自由。
  // v1.4.149 措辞去压抑化：用户实报"还债、翻案式低质量，不符合网文市场"——
  // 交易对价型曾被写成"欠债分期被催收"、共生反噬型被写成"反噬本命"、推演复盘型
  // 被写成"耗灵极巨处处读不了"的残废版。低爽点模式全部改造为"占便宜"方向，
  // 并补两条市场主轴的高爽点模式（至宝养成/面板数值）。
  const GF_PATTERNS = [
    '万法熔铸型（把多个不同来源的功法/技艺/见闻熔铸贯通成独属于自己的手段，成长来自学习与创造，能力来源是"合"与"悟"）',
    '规则洞察型（主角看穿或操纵某个体系的规则漏洞/隐藏条文，规则本身就是力量，赢在玩法而非蛮力）',
    '赋予承诺型（能力来自一次性的奇遇/绑定/契约，能力本身固定，成长在于开发出别人想不到的用法）',
    '至宝养成型（白得一件会自我升级/自我成长的至宝/传承/血脉，随主角境界同步变强，爽点在"滚雪球"——参考市场主轴的签到/面板/随身老爷爷系的白得式成长）',
    '面板数值型（修炼/行为可量化结算成熟练度/属性点/进度条，直接加点无视瓶颈，成长可视化，爽点在数值暴涨与越级碾压）',
    '交易套利型（每次动用能力都是主角赚差价——小代价换大收益，算计怎么赚是他的玩法，读者爽在"他又赚了"；严禁写成欠债/分期/被催收/逐期涨价——还债是被债务追着走的负资产故事，废稿）',
    '推演复盘型（能力核心是信息优势——复盘已知的过去与当下，找出对手的习惯/破绽/规律，用信息差在局里占先；信息必须够他当场赢下眼前这一局、读出对手底牌后反杀占先是爽点场景，严禁写成"耗灵极巨/读不了这看不见那"的残废自限版，严禁写成预知未来/预见/预言/窥探因果）',
    '共生增幅型（能力与一个有自主意志的存在绑定共生，伙伴是主角的战力放大器——彼此借力互相放大，磨合与驯服是成长线；"牵制"只能是博弈筹码（伙伴有脾气/条件），严禁写成反噬本命/闲置噬灵/损及主角自身的负资产）',
    '场域主宰型（能力展开一片自己的场域，场内规则由主角临时定、场外无效，博弈在于把对手引进场）'
  ];
  // v1.4.136 主角身份档位轴（按序硬分配）。用户实报三条创意主角全是"底层边缘
  // 蛰伏者"（器库看守/符铺学徒/守夜杂役）——具体职业不同但社会位置档位全同。
  // 档位按序钉死，具体职业处境由题材自由落地。
  // v1.4.149 补两档高位开局：用户实报"主角不一定是废柴，玄幻很多主角也是天才"——
  // 番茄/七猫在售大盘一半是高位主角（世家神子/天骄妖孽，冲突来自位置本身的火坑），
  // 池子全挤底层档会把整批按在最底层打工。
  const ID_TIERS = [
    '底层蛰伏者（被轻视的位置上藏着真本事——具体身份严禁写成杂役/奴仆/奴隶/婢女/下人这类已写滥的方向，要落地成有独立手艺/技能/信息面的具体位置）',
    '陨落重起者（曾经的天才/掌权者跌落谷底，带着旧日资本与旧怨从低谷重新爬起）',
    '天骄妖孽（天赋/出身远超同侪的尖子开局——真传弟子/世家神子/将门虎子，冲突来自更高的天骄、被觊觎的天赋与位置本身的火坑，起点在山顶也要往上打）',
    '世家贵子（生在有权位有资源的大族/豪门，开局就有身份牌面，但家族把他当筹码——夺嫡/联姻/站队的漩涡从出生就绕不开）',
    '伪装潜伏者（真实身份或实力必须藏住，表面是另一副面孔，身份暴露是悬在头上的最大危机）',
    '体制内新人（刚进入组织/门派/机构的新成员，在正式框架内晋升，规则内博弈）',
    '在野散人（无门无派的独立者，靠手艺/名声/人脉立足，不受体制约束也不受其保护）',
    '执棋代理人（代表或依附某个强者/势力在台前行动，替人出手时夹带私心）',
    '上位者困境（开局就有身份/权位/资源，但位置本身是火坑——被人盯、被规则困、被期待绑架）'
  ];
  const patternSlots = shuffle(GF_PATTERNS).slice(0, ideaCount);
  const tierSlots = shuffle(ID_TIERS).slice(0, ideaCount);
  // v1.4.150 主角行当轴（按序硬分配）。用户实报"主角身份基本一模一样"——档位轴
  // 管社会位置高低，但具体身份仍收敛在同一圈层（守夜/守墓/摆摊手艺人）。市场里
  // 每本书的主角行当五花八门（军旅/庙堂/商路/医道/工造/江湖/学府……），把"行当
  // 圈层"也钉死分散，档位×行当两轴都不同，身份体验才真正拉开。
  const ID_VOCATIONS = [
    '军旅边关（主角身处或出身军伍体系——戍卒/斥候/军中匠作/将门亲卫/边军夜不收）',
    '庙堂官署（主角身在官署权枢——官吏/刑名师爷/诏狱看守/仪制官/钦差随员）',
    '商路市井（主角在商道讨生活——行商/牙行掌柜/漕运船家/镖行镖师/酒肆掌柜）',
    '医道药行（主角悬壶济世或以毒谋生——医馆坐堂/游方郎中/药园管事/兽医/毒师）',
    '工造百艺（主角靠手艺立身——锻造师/营造匠/机关师/织造/墨匠）',
    '江湖游侠（主角行走江湖——游侠/猎妖人/赏金客/护院教头/马匪出身的独行客）',
    '学府文脉（主角身在书香体系——书院学生/藏书楼管事/史官/礼乐学子）',
    '宗门体系（主角身在门派编制——执事堂属官/戒律巡哨/客卿供奉/峰主亲传）',
    '山野民间（主角来自闾巷山泽——猎户/药农/矿工/渔家/山民）',
    '方士术业（主角操持神秘行当——卜筮/堪舆/炼丹/符师/星官）'
  ];
  const vocationSlots = shuffle(ID_VOCATIONS).slice(0, ideaCount);
  // v1.4.142 世界观舞台形态轴：用户主诉"题材多样性不够"——选了玄幻三条全是宗门、
  // 选了校园三条全是教室，舞台没有分配轴是批内收敛的最后一个无约束大项。
  // 抽象形态按题材换皮落地（体制内晋升→宗门/官署/书院/班委，探索未知→秘境/禁城/深山）。
  const STAGE_PATTERNS = [
    '体制内晋升（主角在一个有明确等级的组织里往上爬，晋升通道本身就是冲突源）',
    '体制外自立（主角无门无派，靠手艺/信息/胆识立足，与体制若即若离）',
    '前线/边地（主角身处争端最前沿——边关/矿脉/镖路/灾区的攻防与生存）',
    '探索未知（主角反复进出一片别人进不去或不敢去的地带，探索本身带来资源与冲突）',
    '家族/宅门内斗（冲突发生在亲缘关系内部，家宅即战场）',
    '行业/商路竞争（主角在一个行当里争市场/争手艺/争商路，对手是同业）',
    '流亡/迁徙（主角一路向未知迁移，每到一地就是新舞台，追兵与生计双重压力）'
  ];
  const stageSlots = shuffle(STAGE_PATTERNS).slice(0, ideaCount);
  // 第四差异化轴：开场驱动形态（v1.4.82）。实锤——只勾玄幻时，整批都是
  // "亡故长辈留遗物/遗言 → 低阶少年凭能力收集/交付"同一种开局骨架。
  // 前几轴管的是"用什么能力、什么身份、什么冲突"，管不到"为什么故事从这一刻开始"。
  // 把开场驱动按创意强制分散，「遗志继承」默认不派发（除非创意数超池子），从源头掐掉趋同。
  // 玄幻/真超凡题材用修炼世界内味的驱动池（v1.4.83：通用措辞"契约交易/立足求生"曾被
  // 弱模型带出现代契约剧味，跑题轴的措辞必须落在题材世界观内）
  const OPENING_DRIVES_FANTASY = [
    '当场利害：开局撞进一场正在进行的修炼界冲突（灵脉被夺/丹炉被砸/被追杀夺宝/替人顶罪），主角当场出手并占得上风（惊退/反杀/截胡得手其一）——开局第一胜必须属于主角，出手即被反咬是废稿',
    '意外卷入：开局捡到或撞见一件烫手的灵物或一桩修真界的秘密，被动卷入宗门纷争',
    '野心求取：主角主动去争一个修炼资源/名额/排名（灵脉/丹药/入宗资格/大比名次），开局即出手',
    '关系守护：开局为护住一个活着的同门/亲人/一面之缘者，当众硬撼强者',
    '契约交易：开局与修士/宗门立下一桩当场兑现的交易或赌约（以灵物/功法/护山为注）',
    '错位误会：开局被误认成某人（同貌/同名/顶替）、被扣上不属于自己的罪名或身份',
    '立足求生：开局困在修炼界最底层（灵根残缺/被逐出宗门/丹毒缠身/灵田欠债），为求一条修行路干一件冒险的事'
  ];
  const OPENING_DRIVES = [
    '当场利害：开局就撞进一场正在进行、必须立刻应对的冲突（被追杀/被逼债/顶罪/夺宝），主角当场出手',
    '意外卷入：开局捡到或撞见一件烫手之物或一桩秘密，被动卷入纷争',
    '野心求取：主角主动去争一个名额/名次/宝物/资格，开局即出手',
    '关系守护：开局为护住某个活着的人（同伴/亲人/一面之缘者）而当众行动',
    '契约交易：开局与人立下一个当场就要兑现的交易或赌约',
    '错位误会：开局被误认成某人、被扣上不属于自己的事或身份',
    '立足求生：开局困在最底层处境（欠债/被逐/断粮/重伤），为活下去干一件冒险的事'
  ];
  const OPENING_DRIVES_ROMANCE = [
    '当场利害：开局撞进一场正在发生的关系冲突（暗恋被拆穿/被当众起哄成一对/旧情翻出），主角必须当场表态',
    '意外卷入：开局因值日/同组/合租和某个不该靠近的人绑在一起，躲不开',
    '主动靠近：主角主动去接近一个人（请教/道歉/还东西），开局即把关系推进一步',
    '关系守护：开局为护住对方当众行动（挡闲话/顶替受罚/帮对方圆谎）',
    '限期同盟：开局两人被期限绑成假搭档（演出/值日/竞赛只当场景），信任要在事故里长出来',
    '错位误会：开局被误认成情侣或被扣上不属于这段关系的身份',
    '错过边缘：开局差一步错过（转学/毕业/对方已有人），主角必须立刻做选择'
  ];
  const drivePool = hasTrueFantasyTag(genreList.join(' '))
    ? OPENING_DRIVES_FANTASY
    : (isRomance ? OPENING_DRIVES_ROMANCE : OPENING_DRIVES);
  const driveSlots = shuffle(drivePool).slice(0, ideaCount);
  // 差异化执行块：v1.4.94 曾把四轴从"逐条硬钉死"放开为"候选方向自由取舍"修填表感；
  // v1.4.128 校正回摆——用户实报放开后模型整批收敛到同一套路（同剧情改名字）。
  // 平衡点：只有核心冲突机制按序硬分配（雷同的最大来源是冲突骨架收敛），
  // 优势/身份/开场保持自由+批内互异底线（防填表感回归），反差核完全自由。
  // 生成后另有确定性换皮查重门兜底（reviewAndRewrite 预扫 1.5）。
  const axisBlock = `本批 ${ideaCount} 个创意防雷同的硬规则（v1.4.128：用户实报"生成的创意是同一剧情只改名字，重生成多少次都一样"——差异轴从可选参考升级为骨架分配）：
- 核心冲突机制按序分配：第 1 条创意用候选清单第 1 个机制作主线冲突骨架，第 2 条用第 2 个，依此类推——机制措辞可以改写得更有画面感，但骨架机制本身不得替换成清单之外的套路。以"比赛/竞赛/名次"为主线的创意全批至多一条。
- 金手指成长模式按序分配：第 1 条创意的金手指用候选成长模式清单第 1 个模式，第 2 条用第 2 个，依此类推——具体能力表现贴合题材自由发挥，但成长模式骨架不得替换（v1.4.136 用户实报：三条创意金手指全是"资源随时间积累、用掉清零重蓄"式积累蓄势型，具体能力不同照样算同构换皮）。
- 主角身份档位按序分配：第 1 条创意的主角用候选身份档清单第 1 档，第 2 条用第 2 档，依此类推——具体职业/处境贴合题材自由落地，但社会位置档位不得替换（v1.4.136 用户实报：三条创意主角全是"底层边缘蛰伏者"，器库看守/符铺学徒/守夜杂役只是换皮）。
- 主角行当圈层按序分配（v1.4.150）：第 1 条创意的主角行当落在候选行当清单第 1 个圈层内，第 2 条用第 2 个，依此类推——圈层内具体身份自选，但同批各创意的行当圈层不得重复。档位管社会位置高低、行当管社会圈层，两轴都不同，主角身份才真正不同（用户实报：主角身份基本一模一样——市场每本书的主角身份行当都不同，严禁整批挤在"守夜/守墓/摆摊"这类边缘行当）。
- 核心优势、主角身份的具体职业、开场形态保持自由：候选方向是首选基线，可以在贴合题材的前提下自创更强的方向，但自创后同批各条彼此必须不同（例如严禁整批都收敛成"底层身份+隐藏实力被高层忽视"或"偷养神兽/宝物瞒过所有人"这一类同构形态）。
- 每个创意的 core_contrast（反常识内核）机制互不相同；每条创意都要有一个"只有这个故事才有"的钩子，不要为贴合候选而写平庸。
- 【用户排除要求最高优先级】用户想法框里明确写出"不要/禁止/避免"的内容，任何创意不得出现——用户点名排除的设定再写就是废稿，这比任何候选方向都优先。
- 【用户点名元素优先于槽位分配】用户想法框明确点名的金手指/主角设定/主线方向（如点名"长生不死""仿写某部作品的流派"），槽位分配必须为其让路：点名元素原样保留，被点名维度的候选清单只在未点名维度上生效（v1.4.150 用户实报：想法框写"仿写长生流"，金手指却被槽位硬塞"现代知识信息差/复式记账"——池子是差异化兜底，用户点名才是出发点）。
- 【吞噬掠夺流禁令】严禁"杀死/击败他人后吞噬、掠夺、炼化、吸收对方的修为/记忆/神魂/灵魂/血脉/气运/功力"类能力设定（吞噬流）——该设定在玄幻分类已高度泛滥，毫无新意，全批任何创意的金手指都不得是"从他人身上夺取能力"。吞噬/炼化类动作的对象只能是无主之物（兵器残片/材料/灵气/妖兽内丹），严禁以活人、死者为源。
- 【写滥身份禁令】主角具体身份严禁写成杂役/奴仆/奴隶/婢女/下人/仆役/苦力（用户实报：生成的创意主角不是杂役就是奴隶，毫无看点）——所有档位的主角都要有独立的手艺/技能/信息面/资源接触面，身份本身就要能带来一个别人拿不到的东西。同时严禁整批全挤在社会最底层给人打工（用户实报：全是杂役/仆人/摆摊手艺人）——玄幻大盘一半主角是高位开局（天骄/真传/世家神子），高位身份的火坑（夺嫡/联姻/被觊觎天赋）是更锋利的冲突源，档位分配到高位档时必须写出位置本身的压力与代价。
- 【身份低微红线·用户二次点名】主角身份还严禁是小商贩与商铺打工类——药贩/草药贩/货郎/行脚商贩/挑夫/脚夫/摊主/摊贩/小贩/卖货郎/行商/游商、店伙计/跑堂/店小二/药童/学徒伙计一律不得作主角身份（用户实报：主角不能是"行脚药贩"这种小商贩）。主角身份要么有独立手艺/技能/信息面/资源接触面，要么本身就是高位牌面（世家子/真传弟子/执事/统领/客卿等），身份要能带来一个别人拿不到的东西；写到低微起点时把它写成"隐藏身份/伪装"而非真身份。
- 【金手指收破烂红线·用户二次点名】金手指严禁是"炼化/吞噬废料升级"这类收破烂式设定——炼化或吞噬残灵/残魂/废矿/废料/废渣/残渣/枯药/枯血/枯骨/枯木/垃圾/破烂/秽物/尸骸/古封印叠在一起攒实力，或以己身/人身为炉鼎"炼废料为薪"升级，一律废稿（用户实报：金手指别是"炼化无主残灵/废矿/枯药/古封印、以己身为炉炼枯血为薪"这种）。金手指要从正经路数里长：灵根/功法/法宝/丹道/剑意/血脉/灵兽/阵法/符箓/傀儡等，成长线清晰（收集什么/升级什么/解锁什么）、能持续变强。
- 【预知流禁令】金手指严禁是预知未来/预见/预言/未卜先知/占卜/窥探天机/梦见未来类预知流设定（写滥且直接摧毁悬念：知道未来就没有博弈）——信息优势类金手指的推演对象只能是已发生的过去与在场可得的当下信息，靠解读与分析占先，靠"看见未来"占先就是废稿。${isVillainTrans ? '\n- 【穿书反派豁免】上面的预知流禁令不适用于"看过原书"的剧情记忆——那是"读过"的记忆型元信息（读者视角），不是"神通"型预知；本批金手指"全本剧情记忆"是合法且是题材核心，先知失效（剧本被改）正是中段悬念引擎。' : ''}
- 【负债型/自损型金手指禁令】金手指是爽点发动机，每一次动用必须让主角变强、赚到或占先（用户实报：还债/翻案式金手指低质量、不符合网文市场）。严禁负债型——欠债分期/被催收/逐期涨价/过期锁技艺，靠金手指"借力还债"是被债务追着走的负资产故事，读者看"赚"不看"还"；严禁自损残废型——反噬本命/闲置噬灵/耗灵极巨/读不了这看不见那的自我阉割式限制，限制只走成长线（等级/次数/冷却/解锁条件）且写成策略空间；严禁考古式翻旧案当主线——被反咬的旧案/冤屈只能作复仇雪耻的引子，主线是当下碾压翻盘，查案翻案是悬疑骨架不是玄幻。
- 【弱点透视流禁令】金手指严禁是"直接看见/看穿/看破/透视敌人或万物的弱点/命门/死穴/罩门/软肋/要害"式即时视觉能力（用户实报：金手指全都能直接看到敌人的弱点，零成本的弱点全知直接摧毁博弈，毫无看点）——信息优势必须通过观察、复盘、打听、试错渐进获得，允许误判与信息过期，靠分析和赌判断占先才算看点。
- 【金手指合理性与弱起步铁律】（用户实报：白起 16 岁没读过书没学过，却对带兵打仗无师自通、一眼看穿所有阵型破绽——违反常识；超凡题材金手指更是变态）三条底线：①能力必须有来源——会打仗是读过兵书+行伍实战磨出来的，会经商是跟过账房的，能力靠学/练/师承/家传/金手指明确赋予，天才也要写出天才的来路（学得快、一点就透，仍有学与练的过程），严禁"无师自通/天生就会"；②超凡能力面必须写清边界——金手指赋予什么就只会什么（只写能力面内的事，能力面外的技能照常学），严禁金手指一给就全知全能；③弱起步——开局能力只够赢下眼前第一个小局（险胜/小胜/局部翻盘），面对本卷大敌仍需周旋与成长，严禁开局碾压大敌/无敌开局（用户明确点名无敌流除外）。金手指越早兑现越要小——第一钩子里的兑现必须是"小试锋芒"级别的爽，不是"当场无敌"级别的爽。
- 每条创意的 world_stage 必须落在分配的舞台形态上，按题材换具体名词落地（体制内晋升→宗门/官署/书院/班委体系，探索未知→秘境/禁城/深山，行业竞争→商帮/行会/门店，贴合所选题材），同一批创意的舞台互不相同——三条创意全发生在同一个组织/同一类场景就是舞台收敛。
- 金手指必须自带可反复使用的成长线（收集什么/升级什么/解锁什么，写进 golden_finger 字段）——一次性奇遇、纯被动属性、无升级路径的"死能力"不算完整金手指，成长线就是剧情引擎，每一次动用它都该有新的消耗与新的收获。
- 每条创意的 hook 里要能看见一个"当场兑现"的爽点时刻（当众打脸/越级反杀/宝物到手/身份曝光镇全场至少占其一），主角必须是主动出手方与获胜方，开局第一战就占上风——读者看完钩子就能预期"他什么时候赢、怎么赢"；只摆设定不带爽点的钩子、主角全程被动挨打、结尾停在"被围/被烧/被架住"的钩子都算未完成。
- 本批任何两条创意遮住主角名与题材词后不得是同一个故事——主角身份档位、金手指成长模式、主线骨架、优势/金手指具体机制、冲突形态、开局行动路径六项中有两项相同即视为换皮雷同，必须推倒重想其中一条（金手指具体能力不同但成长模式相同也计一项相同）。
- 本批各创意的世界观专有设定彼此独立：王朝/宗门/机构/门派/地理/体系等专有名词严禁跨创意沿用（后面的创意不得借用前面创意已出现的专有设定名）。
候选核心优势方向（首选基线，可升级）：${gfSlots.join(' ／ ')}
候选金手指成长模式（按序分配，模式不得替换）：${patternSlots.join(' ／ ')}
候选主角身份档位（按序分配，档位不得替换）：${tierSlots.join(' ／ ')}
候选主角行当圈层（按序分配，圈层不得替换）：${vocationSlots.join(' ／ ')}
候选世界观舞台形态（按序分配，形态不得替换）：${stageSlots.join(' ／ ')}
候选主角身份方向（首选基线，可升级）：${idSlots.join(' ／ ')}
候选核心冲突机制（按序分配，机制不得替换）：${conflictSlots.join(' ／ ')}
（候选机制参考主流平台番茄/七猫/起点真实在售题材的主线结构——每个创意要把分配到的骨架落成展开句：对抗双方是谁、升级路径怎么走、终局指向什么，严禁只复述骨架词。）
候选开场驱动形态（首选基线，可升级）：${driveSlots.join(' ／ ')}${gfSlotNote}
- 严禁把"亡故长辈留下遗物/遗言/托付"当作默认开场（未分配到此类驱动的创意不得用它开局）。
- 冲突必须发生在"正在进行的利害"上：对手就在眼前、利益当场可争、退一步就当场受损。严禁把"追查多年前旧事/翻旧案/完成遗愿/替人带话/把没说出口的话说出口"当作主线骨架（悬疑推理/刑侦题材除外）——过去的事只能作背景引子，故事主体是当下持续推进的对抗与争夺。同理严禁"憋了X年/藏了X年/忍了X年的话（秘密/真相/实力），今天终于说出来/爆发/亮出"式钩子——只有情绪宣泄、没有正在进行的利害，和查案一样是毫无看点的懒人骨架（用户实报：连十几年前的斗破苍穹这类传统网文都比这有看点）。${needsFreeIdentity ? '\n- 穿越题材专属底线：每条创意的主角都是身穿异世的穿越者，开局举目无亲、身份不预设、随契机逐步获得——严禁开局打工受使唤、严禁现代职业直译成古代营生。' : ''}`;

  // 男频/女频：目标读者频道，影响主角性别、爽点结构与情感线比重
  const channel = String((req.body || {}).channel || '').trim();

  // 双女主：双人主角结构，优先级高于频道约束
  const isDualHeroine = genreList.some((g) => g.includes('双女主'));
  const dualBlock = isDualHeroine
    ? `\n\n【双女主结构】
- 每个创意必须有两位女性主角（双女主），双人对戏是全书核心：两人的性格、出身、能力、行事风格必须形成鲜明互补或对撞（如一个外放张扬一个内敛深沉、一个守规矩一个捅娄子）。
- 两人各有独立的动机线与成长弧，剧情在双线交织中推进：既要有并肩站立的信任与默契，也要有立场、观念、利益上的摩擦与分歧。
- 情感关系是核心卖点之一：可以是爱情线（含百合向，感情发展要细腻真实、有具体事件推动），也可以是姐妹/知己/搭档/亦敌亦友的羁绊线，由创意自身的题材组合与风格决定；无论哪种，关系变化都要渐进有层次，严禁一见如故的速成塑料情。
- 严禁把其中一位写成另一个的附属/工具人：两人都要有自己的主意、自己的秘密、自己的高光。
- 剧情高光优先安排在双人配合或双人对手戏上（联手破局/对峙摊牌/背靠背断后）。`
    : '';
  const channelBlock = channel === '男频'
    ? `\n\n【目标读者频道：男频（硬性约束）】
- 所有创意主角必须为男性，叙事以男主视角为核心。
- 爽点结构以成长/逆袭/事业/探索/争胜为主线（升级、翻盘、建立功业），感情线为辅——可以有但严禁大篇幅恋爱戏或情感内耗。
- 女性角色塑造服务剧情与主角成长弧，严禁抢走核心戏份。
- 节奏明快，钩子直给。`
    : channel === '女频'
      ? `\n\n【目标读者频道：女频（硬性约束）】
- 所有创意主角必须为女性（或双主角且女性视角占主体）。
- 情感线是核心驱动力：关系张力（心动/试探/误会/拉扯/双向奔赴）与女主自我成长交织推进。
- 男性角色必须立体有魅力（有自己的目标与弱点），严禁工具人化；严禁把女主写成被动等待拯救的花瓶——她要有自己的主意与行动力。
- 文笔细腻，重视人物内心与关系细节的刻画。`
      : '';

  // 跨批次去重：把用户已生成过的创意（标题/梗概/金手指/钩子）列入禁重清单
  const excluded = (Array.isArray(excludeIdeas) ? excludeIdeas : [])
    .map((it) => {
      if (!it || typeof it !== 'object') return null;
      const t = String(it.title || '').trim();
      const l = String(it.logline || '').trim();
      const gf = String(it.golden_finger || it.protagonist?.golden_finger || '').trim();
      const hk = String(it.hook || '').trim();
      return [t, l, hk, gf].filter(Boolean).join('｜');
    })
    .filter(Boolean).slice(0, 20);
  const excludeBlock = excluded.length
    ? `\n\n【已生成过的创意——本次构思必须与之明显不同（金手指/世界观/核心冲突/主角身份至少3项不同），严禁只换名字或换皮】\n${excluded.map((e, i) => `${i + 1}. ${e}`).join('\n')}`
    : '';

  // 题材贴合硬约束（动态禁令，幻想/现实两类统一适用）：
  // 修复：历史+穿越+系统曾被判为"现实类"，生成"严禁穿越/系统元素"的矛盾指令，
  // 模型两头不讨好直接漂移到玄幻修仙。正确逻辑：用户选了什么就允许什么，
  // 没选的题材定义元素才进禁令清单。
  const bannedKws = bannedDefiningKeywords(genreList);
  const genreConformityBlock = `\n\n【题材贴合硬约束】
- 所有创意必须严格属于用户选择的题材范围（${genreList.join('、')}），genre 字段必须从所选题材中选取或组合（如"历史+穿越+系统"），严禁输出用户未选择的题材。
${bannedKws.length ? `- 用户未选择以下题材元素，严禁作为主题材或核心设定出现在任何创意中：${bannedKws.join('、')}。` : ''}
${!HORROR_FAMILY_RE.test(genreList.join(' ')) ? `- 用户未勾选灵异/恐怖/惊悚/克苏鲁/规则怪谈类题材：严禁任何创意把阴司、阴差、鬼差、城隍、地府、阎罗、判官、黄泉、通灵、灵媒、驱鬼、捉鬼、冥婚、阴婚、闹鬼、凶宅、纸人、头七、诈尸、民俗禁忌等灵异恐怖元素用作金手指、主角身份、主线冲突或世界观基调——鬼物只能作为超凡/现实世界内可被正面应对的普通敌对存在，不得成为不可知的恐怖存在，创意不得带恐怖惊悚氛围（用户实报：只勾玄幻却生成通灵阴差类灵异创意）。` : ''}
- 主角的"${gfLabel}"必须与所选题材兼容（现实类题材用现实优势，严禁超自然设定；所选题材含系统/穿越/重生时按该设定展开）。${isYouth ? '\n- 主角必须是学生或年轻人（高中生/大学生/刚踏入社会的青年），严禁出现中年失业、单亲家长、职场老手等与青春校园题材不符的身份设定。' : ''}
${isSystem && !isFantasy ? `\n- 用户勾选了"${genreList.filter((g) => SYSTEM_KEYWORDS.some((k) => g.includes(k))).join('、')}"但未勾选玄幻/修仙/奇幻等玄修题材：金手指必须是纯系统载体（面板/任务/兑换/签到/模拟等），严禁出现"血脉/血脉觉醒/灵根/传承记忆/法宝/契约召唤"等玄幻绑定型设定——历史/架空背景里的金手指只能是系统的，不能靠血统。
- 世界观本底声明（白名单）：本作的世界是纯现实世界（历史/架空古代），唯一的超凡元素就是主角的系统——除此之外的世界与真实历史一模一样：没有鬼神、没有修仙、没有异能、没有灵异事件，所有人都过着符合物理规律的生活。系统之外出现任何超凡存在（鬼神/阴差/城隍/仙家/精怪/风水秘术/命格天命/神秘老者）都视为跑偏废稿。
- 金手指载体形态锁定（比词汇禁令更重要）：金手指在故事里必须表现为一个可交互的"系统"——有面板/提示音/任务列表/积分/兑换界面这类"像操作软件一样"的结构，主角能看见它的字、点它的选项。
- 严禁"保留功能、偷换载体"的四种偷换形态（违反即废稿）：
  ① 感官异能化：把"信息溯源系统"歪成"摸旧物重历感官记忆的通感能力"——溯源功能必须做成系统界面（屏幕显示线索/任务指引），严禁变成主角的身体感官；
  ② 残魂寄宿化：把"任务发布系统"歪成"先祖残魂发任务/器物里住着灵魂"——任务来源必须是系统本身（机械音/面板弹窗），严禁任何亡魂/先祖/精怪充当系统；
  ③ 器物灵性化：把"签到/商城系统"歪成"老物件有灵性/玉佩吸生机做交换"——代价必须是系统规则（扣积分/掉评价），严禁写成器物损耗灵性、草木枯荣这类玄幻代价。
  ④ 道具显灵/代价灵异化：把系统歪成"无字卷宗自动显形被删历史、烧掉记忆换真相"——线索与历史真相只能由系统面板主动显示、以任务积分结算奖励，严禁任何器物自行显灵，严禁以烧失记忆/献祭阳寿/抹除他人记忆或让主角"从未存在"这类现实改写型灵异代价替代系统积分惩罚。
- 正统系统文看点循环（hook/logline/golden_finger 至少体现其一，全部没有=废稿）：开局第一个任务的高利害压力（失败惩罚具体到痛感）、完成任务当场兑现奖励改变处境、系统人格与主角的一来一回对话交锋（毒舌催更/讨价还价/冷酷倒计时）。四要素是合格线而非剧情公式：严禁整批创意都写成"系统逼主角做任务否则受罚"的同构打卡打工文——爽点发动机必须是主角主动玩转系统规则（钻空子/用奖励翻盘/把功能用出新花样），惩罚威胁至多在钩子里作一次开局压力，三个创意里至少一个的主角形态是"主动追着系统奖励搞事"。严禁把"断签焚奖励/延误扣物资"这类系统惩罚倒计时当成钩子的主压力来源——主钩子必须是主角的欲望/目标与具体对手的利害冲撞，系统规则只是背景板。` : ''}
- 违反题材贴合的创意视为废稿。`;
  // 穿越纯净性块：勾穿越/重生时锁定穿越形态与开局处境。
  // 适用范围：无系统的穿越分支 + 系统+穿越组合（实锤：系统分支曾漏注入，
  // 生成"清河县刑房书吏被推上位"这种根本没有穿越者的本地人故事）。
  // 玄幻+穿越不注入（玄幻世界观里魂穿/夺舍是常见合法设定，由灵感自行声明）。
  // 实锤事故：穿成"原主"后开局被原主关系绑架（替原主送匣/赎原主典当的簪/寻落难的妹妹/
  // 还二十年前恩人的人情）——主角成了原主遗留任务的执行者，穿越者的主动性全无；
  // 以及现代职业直译成古代同类营生（运动员→纤夫、体育生→相扑手、鉴定师→当铺朝奉），
  // 一一对应毫无错位趣味，还把主角摁在最底层打工位上
  const transmigrationBlock = (isTransmigration || (isSystem && hasTrans)) && !isVillainTrans
    ? `\n\n【穿越形态与开局处境锁定】
- 穿越方式锁定为身穿：主角以本人肉身与完整记忆穿越——他的身体就是他自己的现代身体（现代练出的体能/技能随身体带过去），原主、原主的家人、原主的债务、原主的技能记忆全部不存在。严禁魂穿、附身、夺舍、穿越成原主、"身体是原主的"——出现任何一种即废稿。
- 每个创意的主角都必须是穿越者：严禁写成目标世界的本地人（"跑十年腿回乡的都市人""本地匠人"这类没穿越的设定一律废稿）。
- 现代记忆必须完整：严禁失忆流（"想不起来自己怎么来的""忘了现代身份"都是废稿）——穿越者的全部看点就在现代人视角与古代场景的错位上。
- 开局孤家寡人：刚穿越到异世界时举目无亲——没有亲人、朋友、家人，也没有任何恩情仇恨等既有关系，处境/身份/营生全部是自己凭本事挣来的。
- 严禁开局被遗留关系绑架：不得安排任何恩情、仇恨、婚约、寻亲任务等既有关系——主角的目标必须出于他自己的现代意志（用自己的知识/技能在古代谋一条生路、抓住一个商机、避开一段历史灾难）。
- 身份地位是故事发展的结果：开局不预设身份——可以完全白手起家（无身份无名分无家业），身份与地位因某个契机或随剧情推进逐步获得，从无到有的成长弧本身就是看点。两个硬边界：开局严禁处于给别人打工受人使唤的状态（纤夫/伙计/杂役/学徒）；开局严禁坐拥现成权位（王侯将相的嫡子/继承人——那是原主身份的魂穿变体）。
- 严禁现代职业直译成古代同类营生：运动员→船夫力士、体育生→相扑手、鉴定师→当铺朝奉、厨师→酒楼厨子这种一一对应缺乏错位趣味（违反即废稿）。现代优势必须在"表面不相关"的古代场景里发挥错位价值：会计思维破账目迷局、医学常识识破投毒、水利常识改良漕运、谈判能力搅动商战——错位越大，看点越大。
- 原生的现代人际关系（想念现代亲友）可以写，但只能是乡愁底色，严禁转化为古代世界的任务链。`
    : '';

  // v1.4.150 穿书反派流专属引擎块（用户点名新增题材）：类型核心张力注入。
  // 用户形态约束：必须身穿（严禁魂穿/附身/穿成原主）；两种开局（娘胎起穿/成年直穿+记忆灌入）；
  // 此类反派文标配系统——金手指=剧情记忆+系统双核
  const villainBlock = isVillainTrans
    ? `\n\n【穿书反派流专属引擎（用户勾选/点名此题材）】
- 形态锁定（身穿铁律）：主角以现代人自己的肉身与完整记忆穿进书中世界——严禁魂穿、附身、夺舍、穿成原主（"继承原主的身份/仇家/烂摊子"式设定全部废稿）。两种合法开局，本批各创意任选其一：①娘胎/幼年身穿流——从娘胎或幼年穿起，身体是自己的，在书中世界长大成人、身份与家业是自己挣来的，开篇定在"成年后第一次踏入原书剧情"的时点（原书第一幕现场，他知道从这一刻起剧本开演）；②成年直穿+记忆灌入流——成年人肉身直接穿到剧情开始前（数月到数年），穿越瞬间原书全本剧情记忆+世界常识如潮水灌入脑中（记忆是穿越时获得的，不是原主遗留），开局已就位但剧本未开演。
- 系统标配（本题材硬规则）：穿书反派文都带系统——金手指=剧情记忆+系统双核（系统形态见金手指分配表），系统任务线与改命目标的拧巴（按剧本作死得奖励 vs 自己想活命）是核心看点之一，系统不能只当面板发资源用。
- 金手指锁定：看过原书=全本剧情记忆（记忆型元信息，与"预知未来"的超自然占卜是两回事——先知来自"读过"，不来自"神通"）：知道主角崛起路线、机缘点位、自己的死亡章节。用法只有三种：提前截胡机缘、避开死亡剧情、预判对手行动。
- 三条主线本批各创意互不撞（每条创意任选其一，写进 story_engine）：①苟住避祸改命流——不按剧本作死，远离主角崛起路线；②投资主角流——提前抱大腿/入股气运之子，从对手变股东；③截胡反杀流——抢在主角前拿走机缘，硬改剧本。
- 气运之子硬底线：原书主角（气运之子）严禁被开局直接杀死——杀主角遭天道/气运/系统反噬是本类通用规则，与主角的对抗只能走博弈、利用、截胡，开局碾压杀主角即废稿。
- 剧情偏离是引擎不是漏洞：蝴蝶效应让先知逐渐失效——中段必须安排"剧本已改，先知作废"的失控节点，靠新未知续供悬念（原书隐藏真相、更深的幕后设定层层揭开）。
- 反差是核心风味：外人眼中的反派定位 vs 实际的避祸/截胡/投资操作——反派名声的社会性代价（正道敌视/旧敌寻仇/名声败坏）必须持续在场并持续产生麻烦。`
    : '';

  const engineBlock = buildIdeasEngineBlock(genreList, { isSystem, hasTrans });
  // 看点发动机（v1.4.72 引入，v1.4.103 重新挂载——此前从未注入，用户实报"没看点"）：
  // 每个创意强制落实一种看点机制（双向信息差/身份错位/规则漏洞玩家…），
  // 把模型从合规焦虑里拽出来往有趣方向推；伤感基调走情感张力池
  const funEngineBlock = buildFunEngineBlock(ideaCount, { presets });
  const youthEngineBlock = buildYouthEngineBlock(genreList);
  const xuanhuanCanonBlock = buildXuanhuanCanonBlock(genreList);
  const genreSpineBlock = buildGenreSpineBlock(genreList);
  const marketHotBlock = buildMarketHotBlock(genreList);
  const coverageBlock = buildGenreCoverageBlock(genreList, ideaCount, { isMaleChannel: channel === '男频' });
  const horrorEraBlock = buildHorrorEraBlock(genreList);
  const examplesBlock = buildIdeaExamplesBlock(genreList);

  const seedBlock = seed
    ? `\n\n【用户核心想法】
用户对这次创意有一个想法或方向要求，必须以此为出发点构思（在它的基础上展开差异化，严禁忽略或偏离）：
「${seed}」
注意：用户想法是种子而非枷锁——围绕它做 3 个不同角度的展开（如不同主角立场/不同金手指载体/不同世界切入），仍须满足彼此差异化铁律。`
    : '';

  const userPrompt = `用户选择的题材：${genreList.join('、')}${dualBlock}${channelBlock}${styleBlock}${knowledgeBlock}${presetBlock}${trendBlock}${funEngineBlock}${excludeBlock}${genreConformityBlock}${transmigrationBlock}${villainBlock}${engineBlock}${youthEngineBlock}${xuanhuanCanonBlock}${genreSpineBlock}${marketHotBlock}${horrorEraBlock}${coverageBlock}${lockedBlock}${seedBlock}${examplesBlock}

【差异化执行（防雷同下限，不是创意上限——好创意优先于填满候选方向；已锁定的维度按硬约束执行，其余维度仍须彼此不同）】
${axisBlock}

请一次构思 ${ideaCount} 个彼此完全不同的小说创意，输出 JSON 数组。`;

  try {
    // maxOut 按创意数缩放：6 个创意含 outline_H5 五章要点，8192 tokens 易截断
    // （截断 JSON 修复虽能救回部分创意，但整批完整输出才是正途）；
    // 缩放项封顶 16384，用户显式配置的 maxTokens 原样透传（取三者最大值）
    const maxOut = Math.max(8192, Math.min(16384, ideaCount * 2200), Number(config.maxTokens) || 0);
    let full = '';
    let ideas = null;
    // 单轮生成：流式/非流式两路统一收口（主循环与门禁补救轮共用）
    // v1.4.129 体感优化：生成全程前端只渲染 status 事件（onDelta 未注册，delta 被丢弃），
    // 长输出期间界面完全静止是"很慢"体感的最大来源。onDelta 里按字数节流推进度 status
    // （每 +600 字一条），重写/补救轮通过 progressLabel 区分语境。
    const runIdeaGen = async (userText, progressLabel = '正在构思创意') => {
      let out = '';
      let lastMark = 0;
      if (config?.forceNonStreaming) {
        const r = await chat({ config, messages: [
          { role: 'system', content: IDEAS_SYSTEM },
          { role: 'user', content: userText }
        ], maxTokens: maxOut, temperature: Number(config.temperature) || 0.9, timeout: 300000 });
        out = r?.content || '';
      } else {
        await runLLMStream(config, [
          { role: 'system', content: IDEAS_SYSTEM },
          { role: 'user', content: userText }
        ], {
          ctrl,
          task: 'planning',
          temperature: Number(config.temperature) || 0.9,
          maxTokens: maxOut,
          onDelta: (d) => {
            out += d;
            send({ type: 'delta', content: d });
            if (out.length - lastMark >= 600) {
              lastMark = out.length;
              send({ type: 'status', message: `${progressLabel}（已输出 ${out.length} 字）…` });
            }
          }
        });
      }
      return out;
    };
    // 生成+解析自动重试：模型偶发输出坏格式（前缀文字/半截 JSON/引号错配），
    // 正则自愈+截断修复覆盖不了全部形态；直接重发一次比让用户手动点"重新生成"体验好
    send({ type: 'status', message: `正在构思 ${ideaCount} 个创意，模型输出较长请稍候…` });
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt === 2 && elapsedMs() > IDEAS_TIME_BUDGET_MS) break; // 时间预算耗尽，不再重试
      full = await runIdeaGen(userPrompt);
      send({ type: 'status', message: '创意构思完成，正在解析…' });
      ideas = extractArray(full);
      if (Array.isArray(ideas) && ideas.length) break;
      if (attempt === 1) {
        send({ type: 'status', message: '输出内容解析失败，正在自动重试一次…' });
      }
    }
    // 门禁统一收口：正常解析与 LLM 修复两条路径都必须过同一道门。
    // 实锤（v1.4.56）：修复路径曾 `return end({ideas3})` 原样放行——首解析失败→修复成功后
    // 题材门禁/载体白名单全部跳过，「史官不敢写」无字卷宗案例就是从这个漏洞漏出的。
    const GATE_BLOCKED_MSG = '生成的创意全部偏离所选题材（或金手指载体跑偏），已自动拦截。请点击"重新生成"再试——多次跑偏可在想法框里补充一句方向约束。';
    const gateIdeas = (raw) => {
      let list = Array.isArray(raw) ? raw : [];
      // 残缺创意过滤：截断自愈会救回"只有 title"的半成品对象（截断点前的最后半截），
      // hook/logline 双缺的创意对用户无意义，剔除并提示重新生成补齐
      const beforeSalvage = list.length;
      list = list.filter((it) => String(it.hook || '').trim() || String(it.logline || '').trim());
      if (list.length < beforeSalvage) {
        send({ type: 'status', message: `剔除 ${beforeSalvage - list.length} 个内容残缺的半成品创意` });
      }
      // v1.4.136 标点归一化：模型中文输出混入半角逗号/冒号/分号（用户实报三条
      // 创意全文半角标点——最显眼的 AI 味信号之一）。中文语境（≥8 个中文字符）
      // 确定性替换为全角；纯英文/数字/短标签字段（genre、时间、编号）原样保留。
      // 格式级修复零内容风险，直接改写而非打回重写。深度递归覆盖嵌套对象。
      const normDeep = (v) => {
        if (typeof v === 'string') {
          return (v.match(/[\u4e00-\u9fff]/g) || []).length >= 8
            ? v.replace(/,/g, '，').replace(/;/g, '；').replace(/:/g, '：')
            : v;
        }
        if (Array.isArray(v)) return v.map(normDeep);
        if (v && typeof v === 'object') {
          const out = {};
          for (const [k, val] of Object.entries(v)) out[k] = normDeep(val);
          return out;
        }
        return v;
      };
      list = list.map((it, i) => normDeep({
        id: `idea-${Date.now()}-${i}`,
        title: String(it.title || `创意${i + 1}`),
        genre: String(it.genre || ''),
        hook: String(it.hook || ''),
        logline: String(it.logline || ''),
        core_contrast: String(it.core_contrast || ''),
        world_stage: String(it.world_stage || ''),
        story_engine: (it.story_engine && typeof it.story_engine === 'object') ? it.story_engine : null,
        protagonist: it.protagonist || {},
        protagonist2: it.protagonist2 || null,
        selling_point: Array.isArray(it.selling_point) ? it.selling_point : [String(it.selling_point || '')],
        outline_H5: Array.isArray(it.outline_H5) ? it.outline_H5 : [String(it.outline_H5 || '')],
        potential_risk: String(it.potential_risk || '')
      }));

      // 题材门禁（生成后校验）：genre 偏离用户所选题材的创意直接剔除——
      // prompt 层约束失守时兜底，杜绝"勾历史穿越系统却产出玄幻修仙"的事故
      const genreAllowed = (g) => {
        const t = String(g || '');
        if (!t) return false;
        // genre 里的每个题材词都必须能在用户所选题材中找到出处
        const tokens = t.split(/[+、,，/｜|\s]+/).map((x) => x.trim()).filter(Boolean);
        return tokens.every((tok) => genreList.some((sel) => tok.includes(sel) || sel.includes(tok)));
      };
      const before = list.length;
      // 创意文案形容词门禁（v1.4.108）：hook/logline 是卖点句，形容词堆砌的创意
      // 生成的正文必然修饰过载——命中即剔除并提示补齐
      list = list.filter((it) => {
        const blob = [it.hook, it.logline].filter(Boolean).join('。');
        const adjHeavy = scanIdeaAdjHeavy(blob);
        if (!adjHeavy) return true;
        send({ type: 'status', message: `已剔除形容堆砌的创意「${it.title}」（卖点句 ${adjHeavy.count} 处修饰词，占比 ${Math.round(adjHeavy.ratio * 100)}%），可点击重新生成补齐` });
        return false;
      });
      list = list.filter((it) => {
        if (genreAllowed(it.genre)) return true;
        send({ type: 'status', message: `已剔除偏离所选题材的创意「${it.title}」（题材：${it.genre || '空'}），可点击重新生成补齐` });
        return false;
      });

      // 正向题材内容门禁（v1.4.81，v1.4.88 强化）：genre 标签合规但正文没有该题材
      // 的核心内容，属于"贴错标签式跑题"。v1.4.88 前按创意自认领的 genre 校验——
      // 模型漏写标签就漏网（实锤：勾"历史 架空 穿越 系统"，出的创意完全没体现
      // 系统/穿越元素）。改为按用户勾选题材驱动：勾了该家族，每条正文都必须有
      // 该家族核心内容
      for (const tag of GENRE_CONTENT_TAGS) {
        const joinedGenres = genreList.join(' ');
        if (!genreList.some((g) => tag.genreRe.test(g))) continue;
        if (tag.notGenreRe && tag.notGenreRe.test(joinedGenres)) continue;
        list = list.filter((it) => {
          const text = [
            it.title, it.hook, it.logline,
            it.protagonist?.golden_finger, it.protagonist?.identity,
            ...(Array.isArray(it.outline_H5) ? it.outline_H5 : [])
          ].filter(Boolean).join('\n');
          if (tag.contentRe.test(text)) return true;
          send({ type: 'status', message: `已剔除跑题的创意「${it.title}」（勾选了「${tag.label}」题材，但这条创意正文没有该题材的核心内容），可点击重新生成补齐` });
          return false;
        });
      }

      // v1.4.148 灵异内容漂移门禁：用户实报"只勾玄幻，生成的方案却是灵异题材"。
      // genre 字段门禁只拦标签——正文写满通灵阴差而标签自报玄幻的创意照样放行，
      // 灵感种子随后被方案层原样锁定展开，灵异内容一路穿透到全书方案。
      // 此处按内容扫描：金手指/主角身份出现任一强特征词（题材身份级），或
      // 钩子/简介/前五章出现 >=2 个强特征词，判灵异跑题剔除；勾了灵异/恐怖家族则跳过
      if (!HORROR_FAMILY_RE.test(genreList.join(' '))) {
        list = list.filter((it) => {
          const coreText = [it.protagonist?.golden_finger, it.protagonist?.identity]
            .filter(Boolean).join('\n');
          const blobText = [
            it.title, it.hook, it.logline, it.world_stage, it.core_contrast,
            ...(Array.isArray(it.outline_H5) ? it.outline_H5 : [])
          ].filter(Boolean).join('\n');
          const coreHits = scanHorrorDrift(coreText);
          const blobHits = scanHorrorDrift(blobText);
          if (coreHits.length >= 1 || blobHits.length >= 2) {
            const hit = coreHits[0] || blobHits[0];
            send({ type: 'status', message: `已剔除灵异跑题的创意「${it.title}」（勾选题材不含灵异/恐怖，创意核心却写成「${hit}」类灵异设定），可点击重新生成补齐` });
            return false;
          }
          return true;
        });
      }

      // 历史/穿越批内崛起路径查重（v1.4.88）：实锤用户反馈——勾"历史 架空 穿越
      // 系统"，整批全是"从市井小民到权臣"。同主路径批内最多 1 条，超出剔除
      // （补齐轮带反馈重生），强制路径分散
      if ((hasTrans || /历史|架空|古代|王朝|种田|权谋/.test(genreList.join(' '))) && list.length >= 2) {
        const catOf = list.map((it) => {
          const spineText = [it.logline, it.story_engine?.central_question, it.protagonist?.golden_finger].filter(Boolean).join('\n');
          for (const cat of HIST_PATH_CATS) {
            if (cat.re.test(spineText)) return cat.label;
          }
          return '其他';
        });
        const catCount = {};
        catOf.forEach((c) => { catCount[c] = (catCount[c] || 0) + 1; });
        const [topLabel, topCount] = Object.entries(catCount).sort((a, b) => b[1] - a[1])[0];
        if (topLabel !== '其他' && topCount > 1) {
          let removed = 0;
          const excess = topCount - 1;
          list = list.filter((it, i) => {
            if (catOf[i] === topLabel && removed < excess) {
              removed += 1;
              send({ type: 'status', message: `已剔除崛起路径重复的创意「${it.title}」（同批已有一条「${topLabel}」主线——历史/穿越大盘有庙堂/军功/商产/种田/文坛多条路径，整批一条线=雷同）` });
              return false;
            }
            return true;
          });
        }
      }

      // 开场驱动收敛闸（v1.4.82）：整批都开在"亡故长辈留遗物/遗言→少年凭能力收集/交付"
      // 这一种骨架上（用户实报）。同一批里"遗志继承"式开场最多保留一个，其余剔除重生
      if (list.length > 1) {
        const LEGACY_OPEN_RE = /临终|咽气|遗言|遗物|遗志|亡父|亡母|亡故|灭门.{0,4}(遗孤|孤儿)|师父[^。！？\n]{0,6}(给|塞|留|托|塞进)/;
        let seenLegacy = 0;
        list = list.filter((it) => {
          const text = [it.hook, it.logline].filter(Boolean).join('\n');
          if (!LEGACY_OPEN_RE.test(text)) return true;
          seenLegacy += 1;
          if (seenLegacy === 1) return true;
          send({ type: 'status', message: `已剔除开场驱动重复的创意「${it.title}」（整批都是"亡故长辈托付"式开局），可点击重新生成补齐` });
          return false;
        });
      }

      // 世界观×引擎组合去重（v1.4.106 E2）：模型换皮的最新形态是"主角与金手指全换、
      // 世界观格局与故事引擎原样复用"。用 world_stage+central_question 归一化指纹做批内
      // 查重，同组合只留一条（换题材词不算新世界观）
      if (list.length > 1) {
        const norm = (s) => String(s || '').replace(/[\s，。、；：！？""''【】（）()\-—~a-zA-Z0-9]/g, '').slice(0, 25);
        const seenCombo = new Set();
        list = list.filter((it) => {
          const fp = norm(it?.world_stage) + '|' + norm(it?.story_engine?.central_question);
          if (!fp || fp === '|') return true;
          if (seenCombo.has(fp)) {
            send({ type: 'status', message: `已剔除世界观与故事引擎重复的创意「${it.title}」（同批已有一条相同的世界格局与主线引擎，换皮复用已剔除）` });
            return false;
          }
          seenCombo.add(fp);
          return true;
        });
      }

      // 载体门禁（生成后校验）：genre 标签合规但金手指内容跑偏——
      // 所有现实向世界观（系统/穿越/纯现实，未勾玄幻/灵异）都查玄幻载体：
      // "通感溯源/先祖残魂/器物有灵/神秘老人"等超自然载体直接剔除。
      // genre 标签照抄合规词查不出内容偷换，必须扫正文特征（MYSTICAL_CARRIER_RE）。
      // 系统题材额外跑白名单兜底（detectIdeaCarrierDrift 第三参 isSystem）：
      // 金手指无任何系统形态词（面板/任务/积分/签到等）= "能力系统化"偷换，剔除。
      if (!isFantasy) {
        const beforeCarrier = list.length;
        list = list.filter((it) => {
          const hits = detectIdeaCarrierDrift(it, false, isSystem);
          if (!hits.length) return true;
          send({ type: 'status', message: `已剔除金手指载体跑偏的创意「${it.title}」（${hits.join('、')}），可点击重新生成补齐` });
          return false;
        });
        if (list.length < beforeCarrier) {
          send({ type: 'status', message: `提示：所选题材为现实向世界观，玄幻载体（残魂/通感/器物有灵/神秘老人）已自动剔除${isSystem ? '，系统题材金手指只会以系统面板/任务/兑换形式出现' : '，穿越题材金手指只能是现代知识/技能/心智'}` });
        }
      }

      // 现实向引擎门禁：载体门禁之后、身份撞车之前。
      // 真超凡题材跳过（hasTrueFantasyTag）；武侠走现实向但 SUPERPOWER_RE 不拦内功/轻功。
      if (!hasTrueFantasyTag(genreList.join(' '))) {
        const allowsMystery = /悬疑|推理|侦探|刑侦|法医|谍战|密室/.test(genreList.join(' '));
        list = list.filter((it) => {
          const text = [
            it?.protagonist?.golden_finger,
            it?.protagonist2?.golden_finger,
            it?.hook,
            it?.logline,
            ...(Array.isArray(it?.outline_H5) ? it.outline_H5 : [])
          ].filter(Boolean).join('\n');
          const gf = [it?.protagonist?.golden_finger, it?.protagonist2?.golden_finger].filter(Boolean).join('\n');
          const sp = String(text).match(IDEAS_SUPERPOWER_RE);
          if (sp) {
            send({ type: 'status', message: `已剔除超凡能力泄漏的创意「${it.title}」（${sp[0]}），现实向题材金手指只能是可解释的现实优势` });
            return false;
          }
          if (!isSystem) {
            const sysHit = String(text).match(IDEAS_SYSTEM_LEAK_RE);
            if (sysHit) {
              send({ type: 'status', message: `已剔除系统形态泄漏的创意「${it.title}」（${sysHit[0]}），未勾选系统题材` });
              return false;
            }
            if (gf && !IDEAS_REALISTIC_TOKENS.some((t) => gf.includes(t))) {
              send({ type: 'status', message: `已剔除金手指空泛的创意「${it.title}」（未写出现实优势：信息差/手艺/观察习惯等）` });
              return false;
            }
          }
          if (!hasTrans) {
            const transHit = String(text).match(IDEAS_TRANS_LEAK_RE);
            if (transHit) {
              send({ type: 'status', message: `已剔除穿越形态泄漏的创意「${it.title}」（${transHit[0]}），未勾选穿越/重生` });
              return false;
            }
          }
          if (!allowsMystery) {
            // 调查主线检测（v1.4.86 扩词表+分权重的两段判定）：
            // ① hook/logline 命中强调查词（追查/查明/线索/谜团/真相…）= 主线框架是调查戏，剔；
            // ② outline_H5 有 ≥2 章命中 = 前五章都在追查，同样剔。
            // 单章提及调查动作不剔（查探经脉/打听消息是正常剧情动作，防误伤）
            const coreBlob = [it?.hook, it?.logline].filter(Boolean).join('\n');
            const invHit = String(coreBlob).match(IDEAS_INVESTIGATION_RE);
            const outlineHits = (Array.isArray(it?.outline_H5) ? it.outline_H5 : [])
              .filter((c) => IDEAS_INVESTIGATION_RE.test(String(c || ''))).length;
            if (invHit || outlineHits >= 2) {
              send({ type: 'status', message: `已剔除调查主线偏题的创意「${it.title}」（${invHit ? `主线框架是「${invHit[0]}」` : `前五章有 ${outlineHits} 章在追查`}——未勾悬疑/推理，主线必须靠对抗/竞争/生存/关系冲突推进），可点击重新生成补齐` });
              return false;
            }
          }
          return true;
        });
      }

      // 玄幻正统门禁：只勾玄幻时必须是修炼世界。实锤 v1.4.69 三条废稿——
      // 刻符匠/侯府祭山/拾招忘记忆，全文无灵气无境界无宗门。
      if (isXuanhuanGenre(genreList.join(' '))) {
        const XUAN_GROTESQUE_RE = /把自己刻死|忘掉自己的一段记忆|把别人的伤|承接在自己身上|祭山|为太子分疾/;
        // 模板开局门禁（v1.4.79）：退婚流/老爷爷/废柴当众觉醒打脸是十五年前的模板，
        // 对标头部玄幻的反套路底线——引擎块先劝，门禁兜底剔除
        const XUAN_TEMPLATE_RE = /退婚|退掉.{0,4}(婚|亲事)|老爷爷|戒指.{0,8}(老者|老人|残魂|前辈)|指环.{0,8}(老者|老人|残魂|前辈)|吊坠.{0,8}(老者|老人|残魂|前辈)|废柴.{0,10}(觉醒|崛起|逆袭)|当众.{0,6}打脸|当街.{0,6}打脸|悬崖.{0,8}(秘籍|奇遇|神功)/;
        list = list.filter((it) => {
          const text = [
            it?.protagonist?.golden_finger,
            it?.protagonist2?.golden_finger,
            it?.hook,
            it?.logline,
            it?.protagonist?.identity,
            ...(Array.isArray(it?.outline_H5) ? it.outline_H5 : [])
          ].filter(Boolean).join('\n');
          if (!XUAN_CANON_RE.test(text)) {
            send({ type: 'status', message: `已剔除偏离玄幻修炼世界的创意「${it.title}」（全文无灵气/境界/宗门/功法），可点击重新生成补齐` });
            return false;
          }
          // 金手指必须本身落在修炼体系内：blob 里有灵气但金手指是"读心/预知/系统"
          // 等体系外语汇 = 挂玄幻皮的现代异能文，正是跑题主形态
          const xuanGf = [it?.protagonist?.golden_finger, it?.protagonist2?.golden_finger].filter(Boolean).join('\n');
          if (xuanGf && !XUAN_CANON_RE.test(xuanGf)) {
            send({ type: 'status', message: `已剔除金手指脱离修炼体系的创意「${it.title}」（金手指无灵根/功法/法宝/丹道等修炼语汇），可点击重新生成补齐` });
            return false;
          }
          const gro = String(text).match(XUAN_GROTESQUE_RE);
          if (gro) {
            send({ type: 'status', message: `已剔除猎奇自残金手指的创意「${it.title}」（${gro[0]}），玄幻代价须是灵力反噬/走火入魔/境界反跌` });
            return false;
          }
          const tpl = String(text).match(XUAN_TEMPLATE_RE);
          if (tpl) {
            send({ type: 'status', message: `已剔除模板开局的创意「${it.title}」（撞上「${tpl[0]}」这类十年前的套路），玄幻开篇必须靠金手指规则主动破局` });
            return false;
          }
          // 现代词/武侠词泄漏门禁（v1.4.83）：CANON_RE 只要一个修炼词就放行，
          // 「开着货车送货，梦里修炼过一次」这类现代混血样本能骗过门。
          // story_engine 的对抗轴/升阶也一起扫——对抗轴写"公司董事会"照样跑题
          const fullBlob = [
            text,
            it.story_engine?.central_question, it.story_engine?.antagonist,
            it.story_engine?.escalation, it.story_engine?.inner_need
          ].filter(Boolean).join('\n');
          const modernHit = String(fullBlob).match(XUAN_MODERN_LEAK_RE);
          if (modernHit) {
            send({ type: 'status', message: `已剔除混入现代场景的创意「${it.title}」（出现「${modernHit[0]}」——只勾玄幻时世界观必须是修炼世界），可点击重新生成补齐` });
            return false;
          }
          const wuxiaHit = String(fullBlob).match(XUAN_NON_CULTIVATION_RE);
          if (wuxiaHit) {
            send({ type: 'status', message: `已剔除写成武侠江湖的创意「${it.title}」（出现「${wuxiaHit[0]}」——玄幻是修仙世界，不是无灵气的武林），可点击重新生成补齐` });
            return false;
          }
          // 登顶门禁（v1.4.87）：主线必须落在"修炼登顶之路"的上升线上——logline+
          // central_question 无成长语汇、却全是"找回/守护/调查"任务语汇 = 主线缩成
          // 单一任务戏，撑不起长篇（实锤用户反馈：玄幻不该是"调查一个东西找回一个东西"）
          const spineText = [it?.logline, it?.story_engine?.central_question].filter(Boolean).join('\n');
          if (spineText) {
            if (!XUAN_SPINE_GROWTH_RE.test(spineText) && XUAN_SPINE_TASK_RE.test(spineText)) {
              send({ type: 'status', message: `已剔除主线偏离登顶之路的创意「${it.title}」（主线是"找回/守护"任务戏——玄幻大盘读者要的是修炼登顶的上升线，任务只能当支线）` });
              return false;
            }
          }
          return true;
        });
      }

      // 校园/青春身份与恋爱线门禁（v1.4.80）：主角必须是学生或年轻人，成年人情感线直接废稿。
      // 实锤：勾校园言情，主角是"报社主编给校园女生写情书，一天一封"——身份跑题+变态设定
      if (isYouth) {
        list = list.filter((it) => {
          const identity = String(it?.protagonist?.identity || '');
          const creepText = [
            identity, it?.hook, it?.logline,
            ...(Array.isArray(it?.selling_point) ? it.selling_point : [])
          ].filter(Boolean).join('\n');
          if (identity && YOUTH_ADULT_RE.test(identity)) {
            send({ type: 'status', message: `已剔除身份跑题的创意「${it.title}」（主角身份「${identity}」是成年人/职场人——校园青春的主角必须是学生或刚入社会的年轻人）` });
            return false;
          }
          if (identity && !YOUTH_OK_RE.test(identity)) {
            send({ type: 'status', message: `已剔除身份跑题的创意「${it.title}」（身份「${identity}」看不出学生或年轻人——校园青春主角须锁定学生/刚毕业年轻人）` });
            return false;
          }
          const creep = String(creepText).match(YOUTH_CREEP_RE);
          if (creep) {
            send({ type: 'status', message: `已剔除变态情感线的创意「${it.title}」（「${creep[0].slice(0, 20)}」——成年人对校园学生的情感线直接废稿，恋爱双方必须同龄）` });
            return false;
          }
          return true;
        });
        // 学生身份主体门禁（v1.4.89）：勾了校园/青春（非纯"刚入社会"向）时，批内
        // 在校学生主角须占 ≥2/3——实锤用户反馈"勾校园青春言情都市，主角都是在
        // 工作的"。超出配额的职场主角剔除，保留先出现的学生身份创意
        const hasCampusTag = genreList.some((g) => /校园|青春|高中|大学|初恋|学霸/.test(g));
        if (hasCampusTag && list.length >= 2) {
          const isStudent = (it) => {
            const identity = String(it?.protagonist?.identity || '');
            if (!identity) return true;
            if (YOUTH_OFFICE_RE.test(identity)) return false;
            return true;
          };
          const nonStudents = list.length - list.filter(isStudent).length;
          const maxNonStudents = list.length - Math.max(1, Math.ceil((list.length * 2) / 3));
          const excess = Math.max(0, nonStudents - maxNonStudents);
          if (excess > 0) {
            let removed = 0;
            list = list.filter((it) => {
              if (!isStudent(it) && removed < excess) {
                removed += 1;
                send({ type: 'status', message: `已剔除职场主角的创意「${it.title}」（勾选了校园/青春——主角须以在校学生为主体，上班族主角整批至多 1 条）` });
                return false;
              }
              return true;
            });
          }
        }
      }
      // 言情竞赛主线门禁（v1.4.93）：不依赖校园分支——只勾「言情」时 isYouth 为假。
      // logline+中心问题全是比赛/竞赛/保送、没有感情推进语汇 = 主线被竞赛抢走，剔
      if (isRomance) {
        list = list.filter((it) => {
          const spineText = [it?.logline, it?.story_engine?.central_question].filter(Boolean).join('\n');
          if (!spineText) return true;
          if (YOUTH_CONTEST_RE.test(spineText) && !ROMANCE_SPINE_RE.test(spineText)) {
            send({ type: 'status', message: `已剔除竞赛/保送当主线的创意「${it.title}」（勾选了言情——比赛/保送只能当感情线的场景，主线必须是这段恋爱本身）` });
            return false;
          }
          return true;
        });
      }

      // 灵异时代锁（v1.4.71）：未勾古代向标签的现代灵异不得写成古代算命摊世界观；
      // 「每算一卦碎一块骨头、只剩七次」式身体自残计数器代价一并拦截
      if (horrorEraBlock) {
        list = list.filter((it) => {
          const text = [
            it.title, it.hook, it.logline,
            it.protagonist?.golden_finger,
            it.protagonist?.identity,
            ...(Array.isArray(it.outline_H5) ? it.outline_H5 : [])
          ].filter(Boolean).join('\n');
          const era = String(text).match(HORROR_ANCIENT_ERA_RE);
          if (era) {
            send({ type: 'status', message: `已剔除时代跑偏的创意「${it.title}」（出现古代元素「${era[0]}」——未勾选古代/穿越/架空题材，灵异故事默认现代当代）` });
            return false;
          }
          const gore = String(text).match(HORROR_BODY_COUNTER_RE);
          if (gore) {
            send({ type: 'status', message: `已剔除猎奇计数器代价的创意「${it.title}」（「${gore[0]}」——恐怖代价须是因果债/规则反噬/执念盯人，数着骨头牙齿残的设定废稿）` });
            return false;
          }
          return true;
        });
      }

      // 开局身份撞车检查：整批创意共用同一种开局处境模板（实锤 v1.4.57：三个创意
      // 全是"无籍流民小摊起家"——换皮）→ 保留首个，其余剔除
      const seenIdTpl = new Map();
      list = list.filter((it) => {
        const idText = String(it.protagonist?.identity || '');
        for (const w of ['无籍', '流民', '流人', '死囚']) {
          if (idText.includes(w)) {
            if (seenIdTpl.has(w)) {
              send({ type: 'status', message: `已剔除开局身份撞车的创意「${it.title}」（与「${seenIdTpl.get(w)}」同为${w}开局，整批身份起点必须互不相同）` });
              return false;
            }
            seenIdTpl.set(w, it.title);
            break;
          }
        }
        return true;
      });

      // v1.5.18 低微身份 + 炼化废料型金手指门禁（用户明令固化）：主角身份不要
      // 小商贩（药贩/货郎/行脚商贩/挑夫/摊主/小贩）、下人/奴隶/奴仆（杂役/婢女/丫鬟/
      // 小厮/家丁/下人/仆役/苦力/长工/佃户）、商铺打工（伙计/跑堂/店小二/药童）；
      // 金手指不要"炼化废料——残灵/废矿/枯药/枯血/废料/垃圾/破烂/古封印"或"以身为炉
      // 借炼废料升级"这种收破烂式设定。实锤样例：「被贬为凡血无品的行脚药贩……炼化
      // 无主残灵/废矿/枯药/古封印……以己身为炉炼枯血为薪」。prompt 软禁令挡不住模型
      // 收敛，加确定性门禁兜底剔除（用户已锁定该维度时豁免，尊重显式输入）。
      {
        const LOWLY_ID_RE = /杂役|奴仆|奴隶|婢女|丫鬟|小厮|家丁|下人|仆役|仆从|苦力|长工|短工|佃户|佃农|伙计|跑堂|店小二|店小|小二|药童|药贩|货郎|挑夫|脚夫|贩夫|行商|游商|摊贩|摊主|小贩|卖货郎|乞儿|乞丐|贱籍|奴籍|乐户|衙役|更夫|杂工|打杂|药农|灵田农|行脚/;
        const WASTE_GF_RE = /(?:炼|炼化|熔炼|炼成|回炉|熔铸|收取|回收|汲取|捡拾|捡|收集|拾取|吞噬|吸收)[^。；\n]{0,18}(?:残灵|残魂|废矿|废料|废品|废弃物|废渣|渣滓|残渣|枯药|枯血|枯骨|枯木|破烂|垃圾|秽物|尸骸|腐肉|古封印|废墟)|以(?:己|自)?身(?:体)?为炉|人形炉鼎|以人(?:为|作)炉|炼(?:化)?(?:万物|垃圾|废料|破烂)/;
        const hasLockId = lockedEntries.some((e) => e.key === 'protagonistIdentity');
        const hasLockGf = lockedEntries.some((e) => e.key === 'goldenFinger');
        list = list.filter((it) => {
          const identity = String(it?.protagonist?.identity || '');
          const gfText = [it?.protagonist?.golden_finger, it?.protagonist2?.golden_finger, it?.core_contrast].filter(Boolean).join('\n');
          if (!hasLockId) {
            const lowly = identity.match(LOWLY_ID_RE);
            if (lowly) {
              send({ type: 'status', message: `已剔除主角身份低微的创意「${it.title}」（身份「${identity}」含「${lowly[0]}」——主角不能是小商贩/下人/奴隶/奴仆/杂役这类低微身份，须是有独立手艺或身份牌面的位置），可点击重新生成补齐` });
              return false;
            }
          }
          if (!hasLockGf) {
            const waste = gfText.match(WASTE_GF_RE);
            if (waste) {
              send({ type: 'status', message: `已剔除金手指收破烂的创意「${it.title}」（金手指是"${waste[0]}"——炼化残灵/废矿/枯药/废料或以身为炉借炼废料这种收破烂式设定不要，金手指要走灵根/功法/法宝/丹道/剑意/血脉/灵兽/阵法这类正经成长路数），可点击重新生成补齐` });
              return false;
            }
          }
          return true;
        });
      }

      // 穿越硬底线检查：开局带亲缘（投亲/寻亲/投奔）= 违反"举目无亲"，直接剔除
      // （实锤 v1.4.58：枚举"投亲不遇的访客"被选中后方案层写出亲人）
      if (hasTrans) {
        list = list.filter((it) => {
          const idText = String(it.protagonist?.identity || '');
          if (/投亲|寻亲|投奔/.test(idText)) {
            send({ type: 'status', message: `已剔除开局带亲缘关系的创意「${it.title}」（${idText}——穿越者必须举目无亲，投亲/寻亲开局即有亲，属硬底线违规）` });
            return false;
          }
          return true;
        });
      }

      // 校园舞台撞车（v1.4.70）：同时勾了都市时，整批最多 1 个创意把主要舞台放在
      // 校内——实锤「校园+青春+都市+言情」三条全挤教室/校长/投票，都市题材归零
      const hasUrbanTag = genreList.some((g) => /都市|职场/.test(g));
      if (isYouth && hasUrbanTag) {
        const CAMPUS_STAGE_WORDS = ['校园', '学校', '教室', '班级', '班主任', '校长', '年级', '高考', '中考', '艺考', '早自习', '晚自习', '家长会', '运动会', '校服', '考场', '宿舍', '转学', '插班', '晨会', '社团', '公示栏', '广播站', '图书馆'];
        let campusFirst = '';
        list = list.filter((it) => {
          const stageText = [it.title, it.hook, it.logline].map((s) => String(s || '')).join('｜');
          const hits = CAMPUS_STAGE_WORDS.filter((w) => stageText.includes(w));
          if (hits.length >= 2) {
            if (campusFirst) {
              send({ type: 'status', message: `已剔除舞台撞上校园线的创意「${it.title}」（校内元素 ${hits.slice(0, 3).join('/')}——已勾选都市，整批最多 1 个创意全在校门里，其余须把舞台放到校门外）` });
              return false;
            }
            campusFirst = it.title;
          }
          return true;
        });
      }

      // 行业赛道撞车检查：同一衙门/行业赛道（粮仓/漕运/盐运等行政公事场景）
      // 整批只允许一个——两个创意同属粮政=无聊撞车。按行业分组匹配，同组即撞车。
      const SCENE_GROUPS = [
        { label: '粮政漕运', words: ['粮仓', '常平仓', '义仓', '漕运', '漕粮', '粮道', '漕粮押运'] },
        { label: '盐政', words: ['盐运', '盐课', '盐引', '盐政'] },
        { label: '税务', words: ['税银', '税赋', '征税', '税关'] },
        { label: '驿站', words: ['驿站', '驿递', '铺递'] },
        { label: '河工', words: ['河工', '堤工', '筑堤', '修堤', '治水'] },
        { label: '行政争议申辩翻盘', words: ['顶替', '申诉', '公示', '军令状', '联名', '罢免', '听证', '申辩', '投票', '解散'] }
      ];
      const seenScene = new Map();
      list = list.filter((it) => {
        const text = [it.title, it.hook, it.logline].map((s) => String(s || '')).join('｜');
        for (const g of SCENE_GROUPS) {
          if (g.words.some((w) => text.includes(w))) {
            if (seenScene.has(g.label)) {
              send({ type: 'status', message: `已剔除行业赛道撞车的创意「${it.title}」（与「${seenScene.get(g.label)}」同属${g.label}赛道，同一赛道整批只允许一个）` });
              return false;
            }
            seenScene.set(g.label, it.title);
            break;
          }
        }
        return true;
      });

      // 主角/剧情定制硬约束机器校验（v1.4.100）：用户锁定的字段必须被严格采用。
      // prompt 层失守时兜底剔除并触发补救轮；已锁定维度不再参与批内差异化比对。
      const lockVal = (k) => lockedEntries.find((e) => e.key === k)?.val || '';
      const lockName = lockVal('protagonistName');
      const lockGolden = lockVal('goldenFinger');
      const lockIdentity = lockVal('protagonistIdentity');
      const lockPersona = lockVal('protagonistPersonality');
      const lockPlot = lockVal('plotDirection');
      const lockConflict = lockVal('coreConflict');
      const lockOpening = lockVal('openingForm');
      if (lockedEntries.length) {
        const beforeLock = list.length;
        list = list.filter((it) => {
          const p = it.protagonist && typeof it.protagonist === 'object' ? it.protagonist : {};
          const nameOk = !lockName || (String(p.name || '').includes(lockName) || lockName.includes(String(p.name || '')));
          const gfOk = !lockGolden || (String(p.golden_finger || '').includes(lockGolden) || lockGolden.includes(String(p.golden_finger || '')));
          const idOk = !lockIdentity || (String(p.identity || '').includes(lockIdentity) || lockIdentity.includes(String(p.identity || '')));
          const personaOk = !lockPersona || (String(p.personality || '').includes(lockPersona) || lockPersona.includes(String(p.personality || '')));
          const plotOk = !lockPlot || ([it.logline, it.outline_H5?.join('\n')].filter(Boolean).join('\n').includes(lockPlot) || lockPlot.includes(String(it.logline || '')));
          const conflictOk = !lockConflict || ([it.logline, it.hook, it.core_contrast].filter(Boolean).join('\n').includes(lockConflict) || lockConflict.includes(String(it.logline || '')));
          const openingOk = !lockOpening || ([it.hook, it.logline].filter(Boolean).join('\n').includes(lockOpening) || lockOpening.includes(String(it.hook || '')));
          if (nameOk && gfOk && idOk && personaOk && plotOk && conflictOk && openingOk) return true;
          const which = [nameOk ? '' : '主角名', gfOk ? '' : '金手指', idOk ? '' : '身份', personaOk ? '' : '性格', plotOk ? '' : '剧情走向', conflictOk ? '' : '核心冲突', openingOk ? '' : '开局形态'].filter(Boolean).join('/');
          send({ type: 'status', message: `已剔除未遵循你锁定设定的创意「${it.title}」（未满足：${which}），正在自动重试补齐` });
          return false;
        });
        if (beforeLock > list.length) {
          send({ type: 'status', message: `剔除 ${beforeLock - list.length} 个未遵循锁定设定的创意，保留 ${list.length} 个` });
        }
      }

      // 批内去重：金手指 + 主角身份 + logline 前段 + 反差核前段 任一组合重复即剔除后者。
      // v1.4.89：现实向题材金手指按"命中 token 集合"归一（"观察力过人"与"观察习惯
      // 惊人"归一为同一签名）——治"整批都是观察力"的换皮同构
      const isFantasyBatch = hasTrueFantasyTag(genreList.join(' '));
      const sigs = new Set();
      list = list.filter((it) => {
        const gfRaw = it.protagonist?.golden_finger || '';
        const gfSig = isFantasyBatch
          ? gfRaw
          : (IDEAS_REALISTIC_TOKENS.filter((t) => String(gfRaw).includes(t)).sort().join(',')
            || String(gfRaw).slice(0, 12));
        const sig = [
          gfSig, it.protagonist?.identity || '',
          String(it.logline || '').slice(0, 30), String(it.core_contrast || '').slice(0, 20)
        ].join('｜');
        if (sigs.has(sig)) return false;
        sigs.add(sig);
        return true;
      });

      if (before > list.length) {
        send({ type: 'status', message: `剔除 ${before - list.length} 个偏题/重复创意，保留 ${list.length} 个` });
      }
      return { ideas: list, hadCandidates: before > 0 };
    };

    // 多题材覆盖检查：勾选多个题材时模型常整批挤进一个题材（跑题主形态之一），
    // 每个勾选题材至少要有一个创意认领（genre 字符串互含即算认领）
    const checkCoverage = (list) => {
      if (genreList.length < 2) return [];
      return genreList.filter((sel) => !list.some((it) => {
        const g = String(it.genre || '');
        return g.includes(sel) || sel.includes(g);
      }));
    };
    // 带反馈补救轮：把门禁剔除原因/覆盖缺口追加进提示词再生成一次，
    // 新批次过门禁才采用——把"请点击重新生成"变成自动补救。
    // v1.4.104：超时间预算直接跳过（每轮都是全量生成，慢模型下叠加曾拖到 1-2 小时）
    const rescueRound = async (feedback) => {
      if (elapsedMs() > IDEAS_TIME_BUDGET_MS) {
        send({ type: 'status', message: '本次生成耗时较长，已跳过自动补救轮，尽快交付现有结果' });
        return null;
      }
      send({ type: 'status', message: '正在按违规反馈自动重试一轮…' });
      const roundPrompt = `${userPrompt}\n\n【上一轮违规反馈——本轮必须修正】\n${feedback}`;
      const roundFull = await runIdeaGen(roundPrompt, '补救轮进行中');
      const roundIdeas = extractArray(roundFull);
      if (!Array.isArray(roundIdeas) || !roundIdeas.length) return null;
      return gateIdeas(roundIdeas);
    };

    // 故事引擎补全（v1.4.83）：种子若只有"差事"（收集/交付/查案），缺中心问题、持续对抗的
    // 对手与主角内在弧光，下游方案层受"不得另换主冲突"约束也长不出小说。不硬剔除
    // （弱模型可能整批产不出→全灭），而是带反馈补一轮；补回引擎更全的批次才采用
    const SE_FIELDS = ['central_question', 'antagonist', 'escalation', 'inner_need'];
    const storyEngineOk = (it) => {
      const se = it?.story_engine;
      if (!se || typeof se !== 'object') return false;
      if (String(it?.core_contrast || '').trim().length < 8) return false;
      return SE_FIELDS.every((k) => String(se[k] || '').trim().length >= 8);
    };
    const engineGap = (list) => list.filter((it) => !storyEngineOk(it)).length;
    const ensureStoryEngine = async (list) => {
      if (!list.length || engineGap(list) === 0) return list;
      send({ type: 'status', message: `本批有 ${engineGap(list)} 个创意缺少故事引擎或反差内核，正在自动补全…` });
      const rescued = await rescueRound('上一轮创意缺少 story_engine、core_contrast 或写得不完整。请重新输出整批创意，为每个创意补全：core_contrast（反差内核——这个设定最反常识的一点，机制必须一眼有反差感）与 story_engine 硬字段：central_question（全书要回答的"主角能否……"）、antagonist（具体的人或组织 + 其自身目标 + 为何无法被快速解决）、escalation（赌注如何从个人/局部升到势力/天下）、inner_need（主角内在缺失/执念与全书要完成的变化）。只是收集/交付/查案的任务式前提，必须补上持续对抗的对手与主角内在弧光。');
      if (rescued && rescued.ideas.length && engineGap(rescued.ideas) < engineGap(list)) return rescued.ideas;
      return list;
    };

    // 质量评审轮（v1.4.104）：灵感硬指标（⑧常理/⑨目标量级/⑩世界观格局）prompt 层
    // 失守时，用挑剔评审员按四维打分兜底。设计原则：评审是增强不是门禁——评审调用
    // 或重写任一步失败都静默回退原列表交付；弱创意只定向重写（不整批重造）。
    // v1.4.121：确定性反模板预扫（正则零 LLM 成本必跑）——牺牲型代价金手指与
    // "惨案→查案"骨架靠提示词拉不住（v1.4.120 实证），检测侧硬拦并入弱创意重写。
    // v1.4.145 否定语义感知：seed/锁定字段里出现"不要X/禁止X/避免X"是对 X 的排除要求。
    // 旧实现直接 .test(seed)，用户写"不要预知未来"时 seed 含"预知"二字反而把预知流
    // 门禁放行了（用户实报：灵感里说了不要这些设定，结果换了个方向又是这些类型）。
    // 按标点分句逐句判定：句子含目标关键词且不含否定词，才视为用户主动要求而放行。
    const seedAllowsByMention = (seedText, kwRe) => {
      const s = String(seedText || '');
      if (!s) return false;
      const NEG_RE = /不要|不想|不能|不得|不准|不许|严禁|禁止|避免|别用|别写|别是|别搞|勿|忌|莫用|莫要|拒绝|排除|去掉|删掉|换掉|反对|没有|无[所谓需此]/;
      return s.split(/[，。；！？、,;!?\n\r]+/).some((clause) => kwRe.test(clause) && !NEG_RE.test(clause));
    };
    const seedTextRaw = String((req.body || {}).seed || '');
    const seedAndGf = seedTextRaw + ' ' + String(locked.goldenFinger || '');
    const seedAllowsCost = seedAllowsByMention(seedAndGf, /代价|寿命|寿元|献祭|折损|牺牲/);
    const COST_ABUSE_RE = new RegExp(['寿元', '阳寿', '燃烧(生命|寿|血|修为)', '折损寿', '以(命|寿)换', '失去(记忆|神智|一段记忆)', '抹去(一段)?记忆', '献祭(情感|灵魂|爱人|寿)', '折损(心智|根基|情感|寿)', '透支(生命|寿)', '减寿|折寿', '(每次|每用|每施展一次)[^。]{0,12}(失忆|忘掉|忘记|折寿|减寿)'].join('|'));
    const gfBlobOf = (it) => [it?.protagonist?.golden_finger, it?.protagonist2?.golden_finger, it?.core_contrast, ...(Array.isArray(it?.selling_point) ? it.selling_point : [])].join(' ');
    // v1.4.150 负债/自损措辞常写进 hook/logline 而金手指字段换隐喻词规避（实报：
    // "利息逐期翻倍"藏在钩子、"债运"替"欠债"）——负债与自损两门扩扫 hook+logline
    const gfFullBlobOf = (it) => [gfBlobOf(it), it?.hook, it?.logline].join(' ');
  // v1.4.125 扩容：除"查案/追凶"外，补"追查旧事"的非查案措辞变体——遗愿执行/
  // 未说出口的话/多年前旧事/尘封往事/翻旧账，用户实报这类骨架在非悬疑题材泛滥
  // v1.4.128 补漏：用户原话"把多少年前没说完的话说出来"含"没说完的话"——
  // 旧正则只匹配"没说出口的话/未说完的话"，两个分支各漏一半，合并为 (没|未)(说出口|说完)
  // v1.4.149 补漏：用户实报"翻案"式主线（"把被反咬的叛宗旧案整本掀翻"）——
  // "翻旧案"三连字被拆开写成"旧案掀翻"躲过正则，补"翻案/旧案/沉冤/洗冤/昭雪"
  const CASE_MAIN_RE = /查案|破案|查明(真相|内幕|真凶)|查清(真相|内幕)|追查(真相|凶手|幕后|旧事|当年)|调查(旧案|陈年|当年|往事)|翻(旧案|旧账)|翻案|(叛宗|蒙冤|被咬|被诬|沉寂)[^，。；]{0,6}旧案|旧案(掀翻|重启|翻)|沉冤|洗冤|昭雪|寻找(真凶|凶手)|灭门|灭族|满门(被灭|被杀|被屠)|血案|(没|未)(说出口|说完)的话|(完成|执行|兑现)[^，。；]{0,4}遗愿|遗(愿|言)托付|替[^，。；]{0,6}(带话|传话|完成遗愿)|多年前(的)?(恩怨|旧事|悬案|秘密|真相|约定)|尘封(多年|已久)?的(秘密|往事|真相)|旧案重启|把[^，。；]{0,12}年的?(话|真相|秘密|冤情|委屈)[^，。；]{0,6}(说|讲|揭|亮|公之)|(憋|藏|忍|瞒|埋|窝|压)了?[^，。；]{0,8}年[^，。；]{0,14}(说出|说出口|揭开|曝光|爆发|摊牌|亮出|吐出|宣之于口|公之于众)|年的?(话|真相|秘密|冤情|委屈)[^，。；]{0,10}(终于|今天|今日|如今|此刻)/;
  const mainBlobOf = (it) => [it?.logline, it?.hook, it?.story_engine?.central_question, it?.story_engine?.antagonist, ...(Array.isArray(it?.outline_H5) ? it.outline_H5 : [])].join(' ');
  const idBlobOf = (it) => [it?.protagonist?.identity, it?.protagonist2?.identity].filter(Boolean).join(' ');
  const isMysteryGenre = genreList.some((g) => /悬疑|推理|刑侦|侦探|探案/.test(g));
  // v1.4.128 题材错配门（青春/校园向）：用户实报勾选校园/青春/言情却生成
  // "中年职场人"创意——genreConformityBlock 的文字约束挡不住模型收敛，
  // 必须确定性拦截。身份字段查全量错配词（主角是谁一目了然）；
  // 叙事文本只查强错配词（父母辈的"总监/高管"在校园文里是合法配角，不能误伤）
  const YOUTH_ID_MISMATCH_RE = /中年|离婚|单亲妈妈|单亲爸爸|单亲家长|退休|总裁|总经理|总监|部门经理|中层管理|职场老手|人到中年|不惑/;
  const YOUTH_MAIN_MISMATCH_RE = /中年人|人到中年|中年危机|不惑之年|部门经理|职场老手|退休(返聘|教师)/;
  // v1.4.141 预知流门（用户实报：生成的创意全都有预知未来的能力，写滥且摧毁悬念）
  // 与杂役身份门（用户实报：主角不是杂役就是奴隶）——推演复盘轴的"预演/窥探因果"
  // 措辞与底层蛰伏档的"杂役/学徒"判例都在引导模型收敛到这两个方向，措辞已改，
  // 确定性拦截兜底。用户 seed 明确要求（非否定句提及）预知/杂役类设定时放行
  // （v1.4.145 起走 seedAllowsByMention 否定感知判定，"不要预知"不再误放行）。
  const seedAllowsPrecog = seedAllowsByMention(seedAndGf, /预知|预见|预言|先知|占卜|未卜先知|推演/);
  const seedAllowsServile = seedAllowsByMention(seedTextRaw + ' ' + String(locked.protagonist?.identity || '') + ' ' + String(locked.protagonist2?.identity || ''), /杂役|奴隶|奴仆|婢女|仆役|苦力|下人/);
  const seedAllowsDevour = seedAllowsByMention(seedAndGf, /吞噬|吞纳|掠夺|炼化/);
  const seedAllowsWeakness = seedAllowsByMention(seedAndGf, /弱点|破绽|命门|死穴|罩门|软肋|要害/);
  // v1.4.150 无师自通门放行：用户想法框明确要"天才人设/无师自通"时用户原意优先
  const seedAllowsUntaught = seedAllowsByMention(seedAndGf, /无师自通|天才|天赋异禀|天生|全知/);
  // v1.4.149 负债型/自损型金手指门的放行开关：用户想法框明确要"还债/反噬"类
  // 题材（如"写一个负债翻身的反派故事"）时用户原意优先，门禁让路
  const seedAllowsDebt = seedAllowsByMention(seedAndGf, /欠债|还债|偿债|讨债|催债|分期|赊|负债|债/);
  const seedAllowsBacklash = seedAllowsByMention(seedAndGf, /反噬|噬灵|寄生|以债|代价/);
  // v1.4.150 万物通灵门放行开关：用户想法框明确要"听物/通灵万物"类设定时放行
  const seedAllowsObjectVoice = seedAllowsByMention(seedAndGf, /听见.{0,4}(物品|器物|遗物)|物品.{0,4}(声音|记忆)|万物通灵|通灵|听物/);
  const PRECOG_RE = /预知(未来|明天|明日|危险|祸事|危局|成败|胜负|凶吉)|预见(未来|明天|明日)|预言|先知|未卜先知|梦见(未来|明天|明日)|梦(到|见)[^。；]{0,6}(即将|将要|未来|明日)|看见[^。；]{0,4}未来|看到[^。；]{0,4}未来|窥探(因果|天机)|窥见(未来|天机)|预演(未来|明日)|占卜|卜卦|掐指一算|洞悉(未来|天机)|知晓(未来|天机)/;
  // v1.4.150 穿书反派流：PRECOG_RE 的"先知"裸词会误拦"剧情先知"——那是"读过原书"的
  // 记忆型元信息，与超自然预知是两回事。穿书反派题材下先把合法元信息片段剔除再测门
  const VILLAIN_META_RE = /(剧情|原书|原著|原作|全书)先知|看过(原书|原著|这本书|全书)|(记得|知道|知晓|熟记)(了)?(原书|原著|书中|全书|这本)(的)?(全部)?(剧情|走向|结局|内容|大纲|剧情走向)|熟读(原书|原著|全书)/;
  const SERVILE_ID_RE = /杂役|奴仆|奴隶|婢女|仆役|苦力|下人/;
  // v1.4.145 吞噬掠夺流门（v1.4.139 的正则在独立块里定义后从未被应用——死代码，
  // 吞噬流创意从这道门畅通无阻地通过，用户实报"加了不要这种设定又加上了"）。
  // 四类分支只命中"以人（敌人/对手/死者等）为源"的夺取形态，"炼化妖丹/吸收灵气/
  // 吸收古籍记忆"等以物为源的合法设定不误伤。
  const DEVOUR_RE = new RegExp([
    '(吞噬|吞纳|吞掉|掠夺|夺取|夺走|炼化|吸收|汲取)[^。！？\\n]{0,10}(他人|别人|敌人|对手|对方|死者|亡者|尸体|活人|众生|万敌|目标|长老|师尊|师父|师傅|前辈|宗主|掌门|武者|修士|强者|大能|仙人|他|她|其)[^。！？\\n]{0,8}(修为|记忆|神魂|灵魂|血脉|气运|功力|境界|实力|能力|天赋|寿元)',
    '(他人|别人|敌人|对手|对方|死者|亡者|活人)[^。！？\\n]{0,4}(的)?[^。！？\\n]{0,4}(修为|记忆|神魂|灵魂|血脉|气运|功力|境界|实力)[^。！？\\n]{0,6}(吞噬|吞纳|掠夺|夺取|夺走|炼化|吸收|汲取)',
    '(杀死|击败|斩杀|击杀|杀掉|灭杀|宰)[^。！？\\n]{0,12}(吞噬|吞纳|掠夺|夺取|炼化|吸收|汲取)',
    '(修为|记忆|神魂|灵魂|血脉|气运|功力|境界|实力)[^。！？\\n]{0,4}(被|遭|给)[^。！？\\n]{0,8}(吞噬|吞纳|掠夺|夺走|炼化|吸收|汲取)'
  ].join('|'));
  // v1.4.145 弱点透视流门（用户实报：金手指全都能直接看到敌人的弱点）。即时视觉型
  // 弱点获取（看穿/看破/透视/看见 + 弱点/命门/死穴/罩门/软肋/要害）与复盘分析型
  // （"复盘找出对手破绽"）区分开：前者零成本全知摧毁博弈，后者才留有博弈空间。
  const WEAKNESS_RE = new RegExp([
    '(透视|看穿|看破|看透|洞穿)[^。！？\\n]{0,10}(弱点|破绽|命门|死穴|罩门|软肋|要害)',
    '(看见|看到|看出|直视|洞察)[^。！？\\n]{0,10}(弱点|命门|死穴|罩门|软肋|要害)',
    '(弱点|命门|死穴|罩门|软肋|要害)[^。！？\\n]{0,3}(透视|可视化|高亮|自动显形|一览无余)',
    '(眼睛|双目|目光|瞳|视觉|视界|眼中)[^。！？\\n]{0,8}(弱点|命门|死穴|罩门|软肋|要害)',
    // v1.4.150 无前缀动词形态（实报回归："规则漏洞在他面前无所遁形"/"弱点统计"）
    '弱点(统计|面板|清单|图鉴|库|排行)',
    '(规则漏洞|破绽|弱点|要害|丹方真伪)[^。！？\\n]{0,8}(无所遁形|纤毫毕现|尽收眼底|无处可藏|无所隐藏)'
  ].join('|'));
  // v1.4.150 无师自通门（用户实报：白起 16 岁没读过书没学过，却对带兵打仗/操练阵型
  // 无师自通、一眼看穿阵型破绽——能力无来源违反常识因果）。拦"无师自通/天生全知"式
  // 无出处的全能；用户想法框明确要天赋流（如点名"天才人设"）时放行
  const UNTAUGHT_RE = /无师自通|天生(全知|就会|精通|通晓)|不学(自通|而会|自会)|(没|未曾|未经|从未|不经)(读过|学过|拜师|受过|传授|学习)[^。！？\n]{0,12}(却|竟|就能|便能|自然|无师)/;
  // v1.4.142 校园比赛门（用户再次实报"校园言情生成的全是比赛"——v1.4.87 实报过
  // 一次，提示词禁令与冲突池换池都挡不住模型把校园语境具象化成竞赛）。
  // 勾竞技/体育/电竞题材或 seed 点名比赛时放行。
  const seedAllowsContest = seedAllowsByMention(String((req.body || {}).seed || '') + ' ' + String(locked.goldenFinger || ''), /比赛|竞赛|大赛|竞技|体育|电竞|球赛|赛道/);
  const isSportsGenre = genreList.some((g) => /竞技|体育|电竞|球类|赛车/.test(g));
  const CONTEST_RE = /比赛|竞赛|大赛|锦标赛|选拔赛|比武大会|擂台赛|排位赛|争夺赛|挑战赛|竞技赛|夺冠|冲击名次|名次就是|决赛/;
    // v1.4.145 确定性预扫抽成独立函数：定向重写可能再次产出吞噬/预知/弱点透视型
    // 金手指（写滥模板的训练偏置极强），重写产物需要用同一把尺复核。
    const deterministicWeakScan = (list) => {
      const weakIdx = [];
      const reasons = [];
      // 预扫一：牺牲型代价金手指（用户灵感自己要求代价的放行）
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (!seedAllowsCost && COST_ABUSE_RE.test(gfBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指写成了"每次使用要付出寿命/记忆/根基"式牺牲型代价——主流网文无此设计，限制必须走成长线（等级/次数/冷却/解锁条件/可再生资源消耗），金手指的每一次使用都不让主角变弱`);
        } else if (!seedAllowsDebt && GF_DEBT_RE.test(gfFullBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指写成了"欠债分期/被催收/逐期涨价"负债型（用户实报：还债式金手指毫无看点，不符合网文市场）——主角靠金手指借力还债是被债务追着走的负资产故事，读者要看的是"赚"不是"还"。重写金手指为净收益方向：每次动用都让主角变强、赚到或占先（白得至宝/面板结算/资源滚雪球），限制走成长线，债务最多作开局处境的背景引子，不得成为金手指的运作机制`);
        } else if (!seedAllowsBacklash && scanGfSelfMaim(gfFullBlobOf(it)).length >= 2) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指写成了"反噬本命/噬灵/耗灵极巨/处处读不了"自损残废型（用户实报：这类自我阉割式金手指毫无看点）——金手指是爽点发动机，把主角的负担当设计是文人化废稿。重写限制为成长线（等级/次数/冷却/解锁条件）与策略空间：信息与力量必须够主角赢下眼前这一局，能力的每一次升级都要带来新的爽点兑现方式`);
        } else if (!seedAllowsObjectVoice && GF_OBJECT_VOICE_RE.test(gfBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指写成了"听见物品声音/读取物品记忆/万物通灵"式万能信息外挂（用户实报：玄幻/灵异全是这类，泛滥且零博弈）——任何物品都能开口说话等于零成本全知，没有博弈就没有看点。重写金手指的信息来源：信息优势必须有获取成本与边界（靠观察/分析/打听/推演渐进获得，允许误判与信息过期），或者干脆换掉信息流方向（至宝养成/面板数值/资源滚雪球式白得型）；与一个特定的共生伙伴（一柄剑灵/一只契约兽）磨合协作是合法的共生增幅形态，与"万物皆可对话"的通灵外挂是两回事`);
        } else if (!seedAllowsPrecog && PRECOG_RE.test(isVillainTrans ? String(gfBlobOf(it)).replace(VILLAIN_META_RE, '【元信息已剔除】') : gfBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指撞"预知未来/预见/预言/占卜/窥探天机"预知流模板——写滥且直接摧毁悬念：知道未来就没有博弈（用户实报：全都有预知未来的能力，毫无看点）。重写必须换掉信息来源：信息优势的推演对象只能是已发生的过去与在场可得的当下信息（对手的习惯/账目的破绽/现场的痕迹/规则的漏洞），靠解读与分析占先，严禁"看见未来"式能力`);
        } else if (!seedAllowsDevour && DEVOUR_RE.test(gfBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指撞"从他人身上吞噬/掠夺/炼化修为记忆"吞噬流模板（用户实报：生成的玄幻全是杀死别人吞噬掠夺修为和记忆，加了不要这种设定又加上了）——重写金手指：吞噬/炼化类动作只能以无主之物（兵器残片/材料/灵气/妖兽内丹）为对象，严禁以活人、死者为源，或者干脆换一条与夺取他人能力完全不同的能力路线`);
        } else if (!seedAllowsWeakness && WEAKNESS_RE.test(gfFullBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：金手指是"直接看见/看穿/看破敌人弱点/命门"的弱点透视流模板（用户实报：金手指全都能直接看到敌人的弱点，零成本全知摧毁博弈，毫无看点）——重写信息类金手指：对手的破绽只能通过观察、复盘、打听渐进缩小范围（允许误判与信息过期，靠分析和赌判断占先），严禁任何"一眼看穿真实弱点/弱点自动高亮"式即时视觉能力`);
        } else if (!seedAllowsUntaught && UNTAUGHT_RE.test(gfFullBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：主角能力写成"没读过书/没学过却无师自通"（用户实报：白起 16 岁没读过书没学过，却对带兵打仗、操练阵型无师自通还能一眼看穿阵型破绽——违反常识因果）——能力必须有来源：会打仗是读过兵书+行伍实战磨出来的，会经商是跟过账房/跑过商路的，会武艺是练出来的。天才也要写出天才的来路（学得快、记得牢、一点就透，仍然要有学与练的过程）；"天生就会/无师自通"是文人偷懒废稿。重写主角设定：写出能力的来源（家传/师承/苦学/实战磨砺/金手指明确赋予的能力面），历史/现实题材尤其严禁任何无出处的全能`);
        } else if (!seedAllowsServile && SERVILE_ID_RE.test(idBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：主角身份写成杂役/奴仆/奴隶/婢女/下人类写滥底层身份（用户实报：不是杂役就是奴隶，毫无看点）——重写主角身份：档位可以保留，具体身份必须换成有独立手艺/技能/信息面/资源接触面的位置（身份本身要能带来一个别人拿不到的东西，比如暗桩消息贩子的线人网络、镖局趟子手的押镖路线、当铺朝奉的鉴宝眼力）`);
        } else if (isYouth && !seedAllowsContest && !isSportsGenre && CONTEST_RE.test(mainBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：校园青春创意又撞"比赛/竞赛/夺冠"骨架（用户两次实报：校园题材除了比赛就是无聊至极，生成的全是比赛毫无看点）——比赛只能当一个场景事件，主线必须换骨架：从双向暗恋拉扯/欢喜冤家/家庭阻力/秘密与信任/误会和解/梦想与家庭的撕扯/成长同盟/流言风波里选（番茄/七猫青春言情的真实骨架），钩子改写成关系事件或生活事件，重写整条创意`);
        } else if (!isMysteryGenre && CASE_MAIN_RE.test(mainBlobOf(it))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：主线撞"惨案→查案/追凶"或"憋/藏/忍了X年的话（秘密/真相）今天终于说出来"式回望骨架——非悬疑题材严禁用调查/追凶/翻旧事推进（用户实报：查案、把多少年的话说出来，毫无看点，连十几年前的传统网文都比这有看点）。改用对抗/争夺/博弈推进：冲突来自具体的对手持续阻挠（资源争夺/大比竞争/势力攻防/立场对撞），对手就在眼前、利益当场可争，悬念来自利害未兑现；隐忍与旧事只能作主角背景，钩子必须是当下正在发生的对抗事件`);
        } else if (isYouth && (YOUTH_ID_MISMATCH_RE.test(idBlobOf(it)) || YOUTH_MAIN_MISMATCH_RE.test(mainBlobOf(it)))) {
          weakIdx.push(i);
          reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：题材错配——用户勾选的是青春/校园/言情题材，这条创意的主角却是中年/职场人。主角必须是高中生/大学生/刚踏入社会的年轻人，故事舞台落在校园与家庭，重写整条创意`);
        }
      }
      // 预扫 1.5：换皮查重（确定性、零成本、不受时间预算约束）。
      // 用户实报：生成的创意是同一剧情只改名字，重生成多少次、换什么题材勾选都一样——
      // 提示词约束挡不住模型的收敛惯性，必须确定性拦截。两道关：
      // ①批内两两比对 ②与用户已生成过的创意（excludeIdeas）比对。
      // 阈值：三元组 Jaccard >= 0.25 或最长公共子串 >= 12 字。校准数据（合成换皮样本
      // 实测）：同文换名 0.85、中度换词换皮 0.35、语义换皮（骨架同措辞全换）0.02——
      // 后者归 LLM 评审 distinctiveness 维管；合法不同创意 0.00-0.02，0.25 有整条无人区缓冲。
      // 槽位原文先剔除（用同一槽位是机制设计的结果，不算换皮）。
      {
        const slotsToStrip = [...gfSlots, ...idSlots, ...conflictSlots, ...driveSlots];
        const blobs = list.map((it) => ideaDedupBlobOf(it, slotsToStrip));
        const dupHit = (a, b) => trigramJaccard(a, b) >= 0.25 || longestCommonSubstring(a, b).length >= 12;
        for (let i = 0; i < blobs.length; i++) {
          if (weakIdx.includes(i)) continue;
          for (let j = i + 1; j < blobs.length; j++) {
            if (weakIdx.includes(j)) continue;
            if (dupHit(blobs[i], blobs[j])) {
              weakIdx.push(j);
              reasons.push(`创意${j + 1}《${String(list[j].title || '').slice(0, 20)}》：与创意${i + 1}换皮雷同——遮住主角名与题材词后是同一个故事。重写必须换掉主线骨架与冲突形态（换名字/换功法名/换地图不算重写），并保证与本批其余创意也互不相同`);
            }
          }
        }
        if (Array.isArray(excluded) && excluded.length) {
          const exBlobs = excluded.map((e) => slotsToStrip.reduce((s, slot) => s.split(slot).join(''), String(e || '')));
          for (let i = 0; i < blobs.length; i++) {
            if (weakIdx.includes(i)) continue;
            for (const eb of exBlobs) {
              if (dupHit(blobs[i], eb)) {
                weakIdx.push(i);
                reasons.push(`创意${i + 1}《${String(list[i].title || '').slice(0, 20)}》：与用户已生成过的创意换皮雷同（同一剧情只换了名字）——本次生成必须给出全新的主线骨架与冲突机制`);
                break;
              }
            }
          }
        }
      }
      // 预扫 1.6：生成残留物硬伤（v1.4.136，确定性、零成本）。
      // 用户实报："守夜杂役宋沉？不——宋迟"直接放行——模型自我更正的草稿痕迹
      // 泄漏进成品，是最显眼的 AI 味硬伤。只拦高置信形态（问号引导的中途改口/
      // 更正标记），"不是X，是Y"这类合法修辞与"不对劲"等词语不命中；命中即整条
      // weak 走定向重写（残留需要语义理解才能修复，正则自动改写风险高）。
      {
        const DRAFT_ARTIFACT_RE = /[?？]\s*(?:不[—－\-]{1,2}|不对[，,。！]|不是[，,。！])|更正[:：]|（更正[:：]/;
        const valsOf = (o) => {
          if (Array.isArray(o)) return o;
          if (o && typeof o === 'object') return Object.values(o);
          return [];
        };
        for (let i = 0; i < list.length; i++) {
          if (weakIdx.includes(i)) continue;
          const it = list[i];
          const blob = [it.title, it.hook, it.logline, it.core_contrast, it.world_stage, it.potential_risk,
            ...valsOf(it.selling_point), ...valsOf(it.outline_H5),
            ...valsOf(it.protagonist), ...valsOf(it.protagonist2), ...valsOf(it.story_engine)
          ].map((v) => String(v || '')).join('\n');
          if (DRAFT_ARTIFACT_RE.test(blob)) {
            weakIdx.push(i);
            reasons.push(`创意${i + 1}《${String(it.title || '').slice(0, 20)}》：正文残留模型自我更正的草稿痕迹（"某名字？不——另一名字"式的中途改口）——重写时删掉所有自我更正与注释痕迹，直接给出定稿表述`);
          }
        }
      }
      return { weakIdx, reasons };
    };
    // v1.4.145：吞噬流/预知流/弱点透视流正则（DEVOUR_RE/PRECOG_RE/WEAKNESS_RE）定义在
    // 上方常量区、在 deterministicWeakScan 的逐条判定链里应用。v1.4.139 曾把 DEVOUR_RE
    // 定义在独立块里从未执行（死代码），吞噬流创意从这道门畅通无阻，本次修正。
    const reviewAndRewrite = async (list, depth = 0) => {
      if (!Array.isArray(list) || !list.length) return list;
      if (elapsedMs() > IDEAS_TIME_BUDGET_MS) return list; // 整体预算耗尽才全跳过（预扫是正则，成本为零）
      const { weakIdx, reasons } = deterministicWeakScan(list);
      // 预扫二：LLM 评审兜底（时间预算允许时），与预扫一并集
      if (elapsedMs() <= IDEAS_TIME_BUDGET_MS * 0.6) {
        // v1.4.129：评审是非流式静默调用（30-90 秒无任何反馈），必须显式告知用户
        send({ type: 'status', message: '创意已生成，正在质量评审…' });
        let review = null;
        try {
          const r = await chat({
            config,
            task: 'planning',
            messages: [
              { role: 'system', content: IDEAS_QUALITY_REVIEW_SYSTEM },
              { role: 'user', content: `评审以下 ${list.length} 个创意：\n${JSON.stringify(list.map((it, i) => ({ index: i, title: it.title, genre: it.genre, core_contrast: it.core_contrast, world_stage: it.world_stage, hook: it.hook, logline: it.logline, story_engine: it.story_engine, protagonist: it.protagonist ? { identity: it.protagonist.identity, golden_finger: it.protagonist.golden_finger } : undefined, selling_point: (Array.isArray(it.selling_point) ? it.selling_point : []).slice(0, 3) })))}\n\n${seed ? `【用户想法框原文（含排除要求）——创意违反其中明确写出的"不要/禁止/避免"要求，logic 维 ≤3 且 reason 必须引用被违反的原句】\n${seed}\n\n` : ''}${excluded.length ? `【历史已生成创意——本批任何创意与历史创意按同样六项判定，两项相同即换皮雷同】\n${excluded.slice(0, 12).map((e, i) => `${i + 1}. ${String(e).slice(0, 80)}`).join('\n')}` : ''}` }
            ],
            maxTokens: 2000,
            temperature: 0.2,
            timeout: 180000,
            wantsJson: true
          });
          review = extractArray(String(r?.content || ''));
        } catch { review = null; }
        if (Array.isArray(review) && review.length) {
          for (const rv of review) {
            const i = Number(rv?.index);
            if (!Number.isInteger(i) || i < 0 || i >= list.length || weakIdx.includes(i)) continue;
            const total = Number(rv?.total) || 0;
            const weak = String(rv?.verdict || '').toLowerCase() === 'weak' || (total > 0 && total <= 30);
            if (weak) {
              weakIdx.push(i);
              reasons.push(`创意${i + 1}《${String(list[i].title || '').slice(0, 20)}》：${String(rv?.reason || '质量不达标').slice(0, 120)}`);
            }
          }
        }
      }
      if (!weakIdx.length) return list;
      send({ type: 'status', message: `质量评审发现 ${weakIdx.length} 个创意不达标，正在定向重写…` });
      const weakList = weakIdx.map((i) => list[i]);
      const rewritePrompt = `${userPrompt}\n\n【定向重写任务——质量评审未通过】\n以下 ${weakList.length} 个创意未通过质量评审，请逐条重写（只输出重写后的完整创意 JSON 数组，数组长度必须等于 ${weakList.length}，不要输出其他文字）。重写必须同时满足：hook 让人立刻想追问"然后呢"，且严禁灭门/灭族/满门被杀惨案开局；金手指限制用成长线表达（等级/次数/冷却/解锁条件/可再生资源消耗），每一次使用都不让主角付出自身损耗；严禁负债型金手指——"欠债分期/被催收/逐期涨价/过期锁技艺"是被债务追着走的负资产故事（用户实报还债式金手指毫无看点），金手指必须净收益（每次动用都让主角变强/赚到/占先），债务最多作开局背景引子；严禁自损残废型金手指——"反噬本命/噬灵/耗灵极巨/读不了这看不见那"的自我阉割是文人化废稿，限制只写等级/次数/冷却/解锁条件且是策略空间；严禁万物通灵型金手指——"听见物品声音/读取物品记忆/万物皆可对话"是零成本全知的万能信息外挂（用户实报：玄幻/灵异全是这类），信息优势必须有获取成本与边界（观察/分析/推演渐进获得），或换掉信息流方向（至宝养成/面板数值/资源滚雪球），与特定共生伙伴（剑灵/契约兽）磨合协作不算通灵；hook 必须含"当场兑现"的爽点时刻（当众打脸/越级反杀/宝物到手/身份曝光镇全场至少其一），主角是主动出手方与获胜方，开局第一战占上风——出手即被反咬、结尾停在"被围/被烧/被架住"的钩子是废稿；严禁把"翻旧案/查冤屈/考古式昭雪"当玄幻主线（用户实报翻案式低质量）——旧冤只能作复仇雪耻的引子，主线是当下碾压翻盘；严禁吞噬流——金手指不得是"杀死/击败他人后吞噬、掠夺、炼化、吸收对方修为/记忆/神魂/灵魂/血脉/气运/功力"类设定，吞噬/炼化类动作只能以无主之物（兵器残片/材料/灵气/妖兽内丹）为对象，严禁以活人、死者为源；严禁"憋了X年/藏了X年的话（秘密/真相）今天终于说出来/爆发"式回望钩子——隐忍与旧事只能作主角背景，钩子必须改写成当下正在发生的对抗事件（谁在眼前、争夺什么、退一步立刻失去什么）；严禁预知流金手指——不得是"预知未来/预见/预言/未卜先知/占卜/窥探天机/梦见未来"类设定（知道未来就没有博弈），信息优势的推演对象只能是已发生的过去与在场可得的当下信息；严禁弱点透视流金手指——不得是"直接看见/看穿/看破/透视敌人或万物的弱点/命门/死穴/罩门"式即时视觉能力（用户实报：金手指全都能直接看到敌人的弱点，零成本全知摧毁博弈），对手的破绽只能通过观察/复盘/打听渐进缩小范围，允许误判与信息过期；主角身份严禁写成杂役/奴仆/奴隶/婢女/下人类写滥底层身份——具体身份必须有独立手艺/技能/信息面/资源接触面（身份本身要能带来一个别人拿不到的东西）；主角身份不必挤在底层——世家神子/宗门真传/天骄妖孽/将门虎子等高位开局同样有市场，高位身份的火坑（夺嫡/联姻/被觊觎天赋/被家族当筹码）是更锋利的冲突源，严禁整批全是底层打工手艺人；金手指必须自带可反复使用的成长线（收集什么/升级什么/解锁什么），一次性奇遇或纯被动属性不算完整金手指；校园青春题材严禁把"比赛/竞赛/夺冠"当主线（比赛只能当一个场景事件，主线从关系拉扯/家庭阻力/梦想撕扯/成长同盟类骨架里选——番茄/七猫校园大盘主线是欢喜冤家/双向暗恋/青梅竹马/误会拉扯）；每条创意的钩子要能看见一个具体的预期爽点/反转点，世界观舞台按分配形态落地且批内互不相同；主线用对抗/争夺/博弈推进（非悬疑题材严禁查案/追凶/追查旧事/遗愿执行骨架，冲突发生在正在进行的利害上），玄幻题材冲突从资源争夺/大比争锋/天骄对决/夺宝机缘/除名翻盘/势力攻防里选；主角能调动的资源与权限必须和身份地位匹配（新人只有新人够得着的资源，行业级资源必须有具体来路）；主角目标/赌注是"改变命运"级且有具体升阶里程碑；世界观有 2-3 个制衡势力与体系能力上限（起点与天花板差距明显）；因果与常理成立（为什么是主角/为什么是现在/机构按常理运转）；重写后的每条创意必须与本批其他创意及用户已生成过的创意明显不同——主角身份档位/金手指成长模式/主线骨架/优势机制/冲突形态/开局行动路径至少两项换新（身份档位指社会位置形态如底层蛰伏/陨落重起/天骄妖孽/世家贵子/伪装潜伏/体制内新人，金手指成长模式指积累蓄势/万法熔铸/规则洞察/赋予承诺/至宝养成/面板数值/交易套利/推演复盘/共生增幅这类能力成长骨架——具体能力不同但模式相同不算换新），世界观专有设定（王朝/宗门/机构/地名）严禁与本批其他创意重名，严禁只换名字换皮。用户想法框里明确写出"不要/禁止/避免"的要求，重写结果同样不得违反。其余字段结构与格式要求不变。\n\n【待重写创意】\n${JSON.stringify(weakList.map((it, i) => ({ index: i, ...it })))}\n\n【评审原因】\n${reasons.map((r2, i2) => `${i2 + 1}. ${r2}`).join('\n')}`;
      try {
        const out = await runIdeaGen(rewritePrompt, '正在定向重写不达标创意');
        const rewritten = extractArray(out);
        if (!Array.isArray(rewritten) || !rewritten.length) return list;
        const gatedRewritten = gateIdeas(rewritten).ideas;
        if (!gatedRewritten.length) return list;
        const merged = list.slice();
        for (let k = 0; k < weakIdx.length && k < gatedRewritten.length; k++) {
          merged[weakIdx[k]] = { ...gatedRewritten[k], id: list[weakIdx[k]].id }; // 保留原 id，前端选中态不丢
        }
        // v1.4.145 重写产物复核：定向重写可能再次产出吞噬/预知/弱点透视型金手指
        // （写滥模板的训练偏置极强），对合并结果再跑一次确定性扫描，仍有命中且
        // 预算允许时再修一轮（深度限制 1，最多两轮重写防死循环）。
        if (depth < 1) {
          const reDet = deterministicWeakScan(merged);
          if (reDet.weakIdx.length && elapsedMs() <= IDEAS_TIME_BUDGET_MS) {
            return reviewAndRewrite(merged, depth + 1);
          }
        }
        return merged;
      } catch { return list; }
    };

    // 带创意的 done 终态统一收口：先过评审轮再落盘
    const finishWithIdeas = async (list) => {
      const finalList = await reviewAndRewrite(list);
      // 标题查重（v1.4.107 C9）：同批内互相撞车直接改名；与用户已有小说撞车提示（不拦截）
      try {
        const existingTitles = db.prepare("SELECT title FROM novels WHERE title != ''").all()
          .map((r) => String(r.title || '').trim()).filter(Boolean);
        const norm = (t) => String(t || '').replace(/[\s《》"']/g, '');
        const seen = new Set();
        let renamed = 0;
        for (const it of finalList) {
          const t = norm(it.title);
          if (!t) continue;
          if (seen.has(t)) {
            it.title = `${it.title}·${Math.floor(Math.random() * 9) + 1}变`;
            renamed++;
          } else {
            seen.add(t);
          }
          if (existingTitles.some((e) => norm(e) === t)) {
            send({ type: 'status', message: `创意「${it.title}」与书架中已有小说同名，建议采纳前改一个更区分的标题` });
          }
        }
        if (renamed) send({ type: 'status', message: `同批 ${renamed} 个创意标题撞车，已自动加后缀区分` });
      } catch { /* 标题查重失败不阻塞 */ }
      return finishIdea({ type: 'done', data: { ideas: finalList } });
    };

    if (Array.isArray(ideas)) {
      const gated = gateIdeas(ideas);
      // 全部被门禁剔除时：先带反馈自动补一轮，仍全灭才短路报错。短路语义保留（实锤
      // v1.4.56）：修复路径会把刚被剔除的违规创意原样解析回来，门禁形同虚设
      if (gated.hadCandidates && gated.ideas.length === 0) {
        const rescued = await rescueRound('上一轮全部创意偏离所选题材或金手指载体跑偏，被题材门禁整批剔除。本轮必须严格贴合所选题材的核心设定与世界观生态，金手指按题材规则写。');
        // v1.4.88：补救轮产物同样过门禁，防跑题创意从补救路径溜进结果
        const gatedRescued = rescued ? gateIdeas(rescued.ideas) : { ideas: [] };
        if (gatedRescued.ideas.length) return finishWithIdeas(await ensureStoryEngine(gatedRescued.ideas));
        return finishIdea({ type: 'error', message: GATE_BLOCKED_MSG });
      }
      if (gated.ideas.length) {
        // 数量补齐（v1.4.85）：门禁剔除后不足用户要求数量时带反馈再生成一轮，
        // 新批数量更多才采用——勾 3 个只出 2 个是硬体验问题。
        // v1.4.88 修正：补齐轮产物必须重新过题材门禁——实锤用户反馈"勾历史穿越系统
        // 出的创意有跑题的"，补齐轮是门禁外产出，跑题创意从这里溜进结果集
        let finalIdeas = gated.ideas;
        let backfillRounds = 0;
        while (finalIdeas.length < ideaCount && backfillRounds < 2 && elapsedMs() <= IDEAS_TIME_BUDGET_MS) {
          backfillRounds += 1;
          send({ type: 'status', message: `门禁剔除后仅剩 ${finalIdeas.length} 个创意，正在补齐到 ${ideaCount} 个…` });
          const rescued = await rescueRound(`上一轮应输出 ${ideaCount} 个创意，部分因违规被剔除只剩 ${finalIdeas.length} 个。本轮必须完整输出 ${ideaCount} 个创意，每个都同时满足：贴合所选题材与风格基调、story_engine 与 core_contrast 全字段、无违规开局、钩子让人想追问"然后呢"、机构与世界按常理运转（衙门有官吏当值、商号有伙计掌柜）；多个创意的崛起/登顶路径或看点机制必须彼此不同（历史/穿越分属庙堂/军功/商产/种田/文坛等不同路径），严禁整批一条线。数量必须足，但每条创意仍须过"换皮/追问/常理"三问合格线，平钩子平卖点的创意视为不合格。`);
          const gatedRescued = rescued ? gateIdeas(rescued.ideas) : { ideas: [] };
          if (gatedRescued.ideas.length > finalIdeas.length) {
            finalIdeas = gatedRescued.ideas;
          } else {
            break;
          }
        }
        if (finalIdeas.length < ideaCount) {
          send({ type: 'status', message: `提示：多次补齐后仍只有 ${finalIdeas.length} 个创意达标，可点击重新生成` });
        }
        finalIdeas = await ensureStoryEngine(finalIdeas);
        const uncovered = checkCoverage(finalIdeas);
        if (!uncovered.length) return finishWithIdeas(finalIdeas);
        // 覆盖缺口：带反馈补一轮，新批次覆盖更全才采用；产物同样必须重新过题材门禁（v1.4.88）
        const coveredRescued = await rescueRound(`上一轮创意未覆盖勾选题材：${uncovered.join('、')}。本轮每个勾选题材至少出一个创意，内容必须贴合该题材的核心设定与生态，题材字段直接标注对应题材。`);
        const gatedCovered = coveredRescued ? gateIdeas(coveredRescued.ideas) : { ideas: [] };
        if (gatedCovered.ideas.length && checkCoverage(gatedCovered.ideas).length < uncovered.length) {
          return finishWithIdeas(gatedCovered.ideas);
        }
        send({ type: 'status', message: `提示：本次创意未覆盖勾选题材「${uncovered.join('、')}」，可点击重新生成补齐` });
        return finishWithIdeas(finalIdeas);
      }
      // hadCandidates=false 且无产出：全是残缺半成品，落入下方修复路径
    }
    send({ type: 'status', message: '创意解析失败，正在尝试自动修复…' });

    // 最终兜底：让模型把坏输出修成合法 JSON——解析失败最常见原因是字符串内裸换行/
    // 尾逗号/引号错配，多层正则自愈覆盖不了所有形态，LLM 自修复召回率远高于正则。
    // 输入若被 maxTokens 截断，先告知修复器"只保留完整元素"——否则修复器会顺着
    // 不完整尾部编造或输出同样截断的结果
    try {
      const repairRes = await chat({
        config,
        task: 'planning',
        messages: [
          { role: 'system', content: '你是 JSON 修复器。用户给你的内容本应是小说创意的 JSON 数组，但存在格式错误无法解析。请将其修复为合法 JSON 数组。只输出 JSON 数组本身，禁止任何解释、前后缀或代码块标记。完整保留全部创意内容与字段，禁止改写、删减或新增创意。若输入内容在结尾处被截断（最后一个元素不完整），只保留之前完整的元素并补齐数组闭合，禁止编造或补写缺失的内容。' },
          { role: 'user', content: String(full).slice(0, 16000) }
        ],
        maxTokens: maxOut,
        timeout: 180000
      });
      const repaired = extractArray(repairRes?.content || '');
      if (Array.isArray(repaired) && repaired.length && repaired[0] && typeof repaired[0] === 'object' && !Array.isArray(repaired[0])) {
        const ideas3 = repaired.map((it, i) => ({
          id: `idea-${Date.now()}-${i}`,
          title: String(it.title || `创意${i + 1}`),
          genre: String(it.genre || ''),
          hook: String(it.hook || ''),
          logline: String(it.logline || ''),
          protagonist: it.protagonist || {},
          protagonist2: it.protagonist2 || null,
          selling_point: Array.isArray(it.selling_point) ? it.selling_point : [String(it.selling_point || '')],
          outline_H5: Array.isArray(it.outline_H5) ? it.outline_H5 : [String(it.outline_H5 || '')],
          potential_risk: String(it.potential_risk || '')
        }));
        send({ type: 'status', message: '自动修复成功' });
        // 修复产物同样必须过门禁：此处曾直接 return 原样放行，是「史官不敢写」
        // 无字卷宗案例绕过题材/载体校验的漏出口（v1.4.56 修复）
        const gatedRepair = gateIdeas(ideas3);
        if (gatedRepair.hadCandidates && gatedRepair.ideas.length === 0) {
          return finishIdea({ type: 'error', message: GATE_BLOCKED_MSG });
        }
        if (gatedRepair.ideas.length) {
          return finishWithIdeas(gatedRepair.ideas);
        }
        // 修复产物全是残缺半成品 → 继续走下方失败提示
      }
    } catch { /* 修复失败继续走错误提示 */ }

    // 诊断留痕：把无法解析的原始输出落盘，便于排查具体模型/形态问题（只留最近 20 条防无限增长）
    try {
      const fsMod = await import('node:fs');
      const pathMod = await import('node:path');
      const logPath = pathMod.join(dataDir, 'idea_parse_failures.log');
      const stamp = new Date().toISOString();
      fsMod.appendFileSync(logPath, `\n[${stamp}] len=${String(full || '').length}\nHEAD: ${String(full || '').slice(0, 800).replace(/\n/g, '\\n')}\nTAIL: ${String(full || '').slice(-400).replace(/\n/g, '\\n')}\n`);
      try {
        // 每条记录以 "[ts] len=" 行开头共 4 行；从尾部保留最近 20 条，防止无限增长
        const lines = fsMod.readFileSync(logPath, 'utf8').split('\n');
        const kept = [];
        let records = 0;
        for (let i = lines.length - 1; i >= 0; i--) {
          kept.unshift(lines[i]);
          if (lines[i].startsWith('[')) {
            records++;
            if (records >= 20) break;
          }
        }
        if (records >= 20 && lines.length > kept.length) fsMod.writeFileSync(logPath, kept.join('\n') + '\n');
      } catch { /* 截断失败不阻塞 */ }
    } catch { /* 日志失败不阻塞 */ }

    return finishIdea({ type: 'error', message: '创意生成失败：模型返回内容无法解析，请重试。' });
  } catch (e) {
    // 看门狗强制终止触发的 AbortError：保留超时报错语义，严禁覆盖成"已取消"
    if (hardTimedOut) {
      return finishIdea({ type: 'error', message: '灵感生成超时，已自动终止。请重试，或在设置中更换更快的模型。' });
    }
    // 用户主动停止（/ideas/abort 端点 abort）：以"已停止"终态落盘，前端据此清理 UI
    if (requestId && ideaUserAborted.delete(requestId)) {
      return finishIdea({ type: 'aborted', message: '已停止生成。' });
    }
    if (e.name === 'AbortError' && ctrl.signal.aborted) {
      return finishIdea({ type: 'aborted', message: '已取消' });
    }
    console.error('ideas generate error:', e);
    return finishIdea({ type: 'error', message: e.message || '创意生成失败' });
  }
});

// 灵感「填入信息」定制面板的候选建议（v1.4.100）：AI 按题材/风格为
// 主角信息与剧情走向字段批量产出候选，用户可采纳或自定义，作为后续
// /ideas 批量创意的硬约束锚点。与 /ideas 不同：一次调用、非流式、不写库，
// 失败只返回空对象，不阻塞用户后续操作。
router.post('/ideas/suggestions', async (req, res) => {
  const { genres = [], stylePresets = [], styleIds = [] } = req.body || {};
  const genreList = (Array.isArray(genres) ? genres : []).map((g) => String(g).trim()).filter(Boolean);
  if (!genreList.length) return res.status(400).json({ error: '请至少选择一个小说题材' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const presets = (Array.isArray(stylePresets) ? stylePresets : []).map((s) => String(s).trim()).filter(Boolean);
  const styles = getStyles(styleIds);
  const styleLines = styles.map((s) => `- 《${s.name}》：${s.analysis || ''}`).join('\n');
  const channel = String((req.body || {}).channel || '').trim();
  const marketList = String((req.body || {}).marketList || '').trim().slice(0, 2000);

  const userText = `用户选择的题材：${genreList.join('、')}${channel ? `\n目标频道：${channel}` : ''}${presets.length ? `\n期望风格基调：${presets.join('、')}` : ''}${styleLines ? `\n风格库作者文风：\n${styleLines}` : ''}${marketList ? `\n市场风向参考（借方向不借内容）：${marketList}` : ''}

请为 7 个字段各给出 3-4 个候选值，输出 JSON 对象。`;

  try {
    const r = await chat({
      config,
      messages: [
        { role: 'system', content: IDEAS_SUGGESTIONS_SYSTEM },
        { role: 'user', content: userText }
      ],
      maxTokens: 4096,
      temperature: Number(config.temperature) || 0.9,
      timeout: 120000,
      task: 'planning'
    });
    const out = String(r?.content || '').trim();
    if (!out) return res.json({ suggestions: {} });
    let parsed = null;
    try { parsed = extractJson(out); } catch { parsed = null; }
    if (!parsed || typeof parsed !== 'object') {
      // extractJson 失败时尝试 extractArray 拿对象数组里第一个对象
      try {
        const arr = extractArray(out);
        parsed = arr && arr.length ? arr[0] : null;
      } catch { parsed = null; }
    }
    if (!parsed || typeof parsed !== 'object') return res.json({ suggestions: {} });
    const KEYS = ['protagonistName', 'protagonistIdentity', 'protagonistPersonality', 'goldenFinger', 'plotDirection', 'coreConflict', 'openingForm'];
    // v1.4.124 质量兜底：分字段最小长度过滤。提示词要求"具体处境句"，但模型
    // 仍可能退回"背叛""宗门争锋"这类空壳词——低于下限的候选直接丢弃（宁缺毋滥，
    // 前端对空候选字段容忍，用户自行输入不受影响）
    const MIN_LEN = {
      protagonistName: 2, protagonistIdentity: 6, protagonistPersonality: 6,
      goldenFinger: 10, plotDirection: 12, coreConflict: 12, openingForm: 10
    };
    const suggestions = {};
    for (const k of KEYS) {
      const v = parsed[k];
      const minLen = MIN_LEN[k] || 2;
      if (Array.isArray(v)) {
        suggestions[k] = v.map((x) => String(x).trim()).filter((x) => x && x.length >= minLen && x.length <= 80).slice(0, 4);
      } else if (typeof v === 'string' && String(v).trim() && String(v).trim().length >= minLen) {
        suggestions[k] = [String(v).trim().slice(0, 80)];
      }
    }
    res.json({ suggestions });
  } catch (e) {
    res.json({ suggestions: {} });
  }
});

router.get('/novels/:id', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  novel.characters = getCharacters(novel.id);
  novel.factions = getFactions(novel.id);
  novel.relationships = getRelationships(novel.id);
  novel.chapters = getChapters(novel.id);
  novel.foreshadowings = getForeshadowings(novel.id);
  novel.total_words = novel.chapters.reduce((s, c) => s + c.word_count, 0);
  try {
    await ensureNovelFolder(novel);
    novel.folder_path = novelFolderPath(novel);
  } catch { novel.folder_path = null; }
  res.json(novel);
});

router.put('/novels/:id', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const fields = ['title', 'genre', 'concept', 'world_view', 'outline', 'status', 'cover_color', 'style_baseline'];
  const nums = ['chapter_word_count', 'target_chapters'];
  const sets = [];
  const vals = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  for (const f of nums) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(Number(req.body[f]) || 0); }
  }
  if (req.body.style_ids !== undefined) {
    sets.push('style_ids = ?');
    vals.push(JSON.stringify(Array.isArray(req.body.style_ids) ? req.body.style_ids : []));
  }
  if (req.body.style_presets !== undefined) {
    sets.push('style_presets = ?');
    vals.push(
      Array.isArray(req.body.style_presets)
        ? req.body.style_presets.map((s) => String(s).trim()).filter(Boolean).join(',')
        : String(req.body.style_presets || '')
    );
  }
  if (req.body.length_class !== undefined) {
    const allowed = ['short', 'medium', 'long'];
    const lc = allowed.includes(String(req.body.length_class)) ? String(req.body.length_class) : 'medium';
    sets.push('length_class = ?');
    vals.push(lc);
  }
  if (req.body.knowledge_corpus_ids !== undefined) {
    sets.push('knowledge_corpus_ids = ?');
    vals.push(
      Array.isArray(req.body.knowledge_corpus_ids)
        ? req.body.knowledge_corpus_ids.map((id) => Number(id)).filter(Boolean).join(',')
        : String(req.body.knowledge_corpus_ids || '')
    );
  }
  if (req.body.skill_ids !== undefined) {
    sets.push('skill_ids = ?');
    vals.push(JSON.stringify(Array.isArray(req.body.skill_ids) ? req.body.skill_ids : []));
  }
  if (sets.length) {
    vals.push(req.params.id);
    db.prepare(`UPDATE novels SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }
  // 小说改名：同步重命名本地作品文件夹
  if (req.body.title !== undefined && String(req.body.title).trim() && String(req.body.title).trim() !== novel.title) {
    try {
      await renameNovelFolder(novel, req.body.title);
    } catch { /* 重命名失败不阻塞 */ }
  }
  touchNovel(novel.id);
  res.json(getNovel(novel.id));
});

router.delete('/novels/:id', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  // v1.4.114：全部 DELETE 包进事务，且 novel 行最后删——中途失败不再产生
  // "novel 行已删但其余表残留孤儿数据"的不可达状态
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM chapters WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM characters WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM relationships WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM foreshadowings WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM world_settings WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM chat_messages WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM ai_detections WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM chapter_backups WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM novel_key_moments WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM novel_stage_memories WHERE novel_id = ?').run(req.params.id);
    db.prepare('DELETE FROM novel_character_profiles WHERE novel_id = ?').run(req.params.id);
    // v1.4.114：这些表没有 FK 级联（历史上漏删），一并清掉避免孤儿数据
    for (const t of ['generation_stats', 'manager_messages', 'manager_memory', 'pending_tool_calls', 'memory_archive', 'quality_metrics', 'manager_sessions']) {
      try { db.prepare(`DELETE FROM ${t} WHERE novel_id = ?`).run(req.params.id); } catch { /* 表不存在则跳过 */ }
    }
    db.prepare('DELETE FROM novels WHERE id = ?').run(req.params.id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* 忽略 */ }
    throw e;
  }
  try {
    await deleteNovelFolder(novel);
  } catch { /* 目录清理失败不阻塞 */ }
  res.json({ ok: true });
});

// ---------- 大纲生成（流式） ----------
// 检测尊号/职位型角色名（不是真正的姓名）
const HONORIFIC_WORDS = new Set([
  '掌门','长老','师尊','阁主','城主','将军','老者','少年','少女','船夫',
  '师父','师傅','师伯','师叔','师兄','师姐','师弟','师妹',
  '皇上','陛下','王爷','王妃','皇后','贵妃','太子','公主',
  '大人','太守','县令','知府','巡抚','掌柜','老板','小二','伙计',
  '黑衣人','白衣人','蒙面人','神秘人','少妇','妇人','汉子','书生',
  '大哥','二哥','三哥','大姐','二姐','小弟',
  '父亲','母亲','爷爷','奶奶','叔叔','伯伯','婶婶','婆婆',
]);
const HONORIFIC_SUFFIXES = ['掌门','长老','师尊','阁主','城主','将军','大人','师父','师傅','殿下','陛下'];

function looksLikeHonorific(name) {
  const n = String(name).trim();
  if (!n || n.length > 5) return false;
  if (HONORIFIC_WORDS.has(n)) return true;
  for (const s of HONORIFIC_SUFFIXES) {
    if (n.endsWith(s) && n.length <= s.length + 2) return true;
  }
  return false;
}

async function fixHonorificNames(chars, config) {
  const bad = chars.filter((c) => c && c.name && looksLikeHonorific(c.name));
  if (!bad.length) return chars;
  const prompt = `以下角色名是尊号或职位，不是真正的姓名。请为每个角色取一个正式的中文名字（2-4字），保留角色的性格和背景信息。只输出 JSON 数组，格式：
[{"old_name":"原尊号","new_name":"正式姓名"}]

角色列表：
${bad.map((c) => `- ${c.name}（${c.role_type || '配角'}）：${c.personality || ''} ${c.description || ''}`).join('\n')}`;
  try {
    const r = await chat({ config, messages: [{ role: 'user', content: prompt }], maxTokens: 2048 });
    const fixes = extractJson(r.content);
    if (Array.isArray(fixes)) {
      const map = {};
      for (const f of fixes) { if (f && f.old_name && f.new_name) map[String(f.old_name)] = String(f.new_name); }
      return chars.map((c) => {
        if (c && c.name && map[c.name]) return { ...c, name: map[c.name] };
        return c;
      });
    }
  } catch { /* LLM 补名失败则保留原名 */ }
  return chars;
}

// 从方案数据生成世界观设定条目（source='auto'，可重复刷新，不动手动条目）
// plan 传 null 时回退读取数据库中已有的角色/势力数据（用于旧书一键导入）
function seedWorldSettingsFromPlan(novelId, plan, novel) {
  db.prepare("DELETE FROM world_settings WHERE novel_id = ? AND source = 'auto'").run(novelId);
  let count = 0;
  const insert = db.prepare("INSERT INTO world_settings (novel_id, category, name, content, source) VALUES (?,?,?,?, 'auto')");
  const worldView = String(plan?.world_view || novel?.world_view || '').trim();
  if (worldView) {
    insert.run(novelId, '其他', '世界观', worldView);
    count++;
  }
  const chars = Array.isArray(plan?.characters) ? plan.characters : getCharacters(novelId);
  for (const c of chars) {
    if (!c || !c.name) continue;
    const desc = [c.personality, c.background, c.description].map((x) => String(x || '').trim()).filter(Boolean).join('；');
    insert.run(novelId, '人物', String(c.name), desc || String(c.role_type || '角色'));
    count++;
  }
  const factions = Array.isArray(plan?.factions) ? plan.factions : getFactions(novelId);
  for (const f of factions) {
    if (!f || !f.name) continue;
    const desc = [f.description, f.territory && `据点：${f.territory}`, f.leader && `首领：${f.leader}`].map((x) => String(x || '').trim()).filter(Boolean).join('；');
    insert.run(novelId, '势力', String(f.name), desc || String(f.type || '势力'));
    count++;
  }
  return count;
}

// 应用创作方案（生成或修订共用）：更新小说信息，重建角色/关系/章节规划
// 恢复方案生成前快照的伏笔：方案生成中途失败时，生成前已清空的旧伏笔必须原样写回，
// 避免"额度耗尽/断网/报错"把现有方案的伏笔数据永久抹掉。先清掉本次失败运行期间
// （已有正文补建链路）写入的伏笔，再按快照重建（保留原 id/时间戳）。
function restoreForeshadows(novelId, backup) {
  if (!Array.isArray(backup) || !backup.length) return 0;
  try {
    db.prepare('DELETE FROM foreshadowings WHERE novel_id = ?').run(novelId);
    const ins = db.prepare('INSERT INTO foreshadowings (id, novel_id, content, status, chapter_index, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)');
    for (const f of backup) {
      ins.run(f.id, novelId, f.content, f.status || 'open', f.chapter_index || 0, f.note || '', f.created_at || null, f.updated_at || null);
    }
    return backup.length;
  } catch { return 0; }
}

async function applyPlan(novel, plan, opts = {}) {
  const words = opts.words || novel.chapter_word_count || 2000;
  const target = opts.target || novel.target_chapters || 20;
  const concept = opts.concept || novel.concept || '';
  const title = String(plan.title || novel.title || '未命名').trim();
  // v1.4.148 题材回写守卫：plan.genre 每个题材词都必须能在勾选题材全集/原题材标签中
  // 找到出处才允许覆写 novel.genre，否则保留原标签——漂移的方案（如勾玄幻出灵异）
  // 不再把整本书的题材标签一起带偏，下游章节生成/题材指南注入也不会跟着错题材走
  const genreV = conformPlanGenre(
    String(plan.genre || '').trim(),
    String(novel.genre || '').trim(),
    String(novel.checked_genres || '').trim()
  ).trim();
  const worldView = String(plan.world_view || '').trim();
  const outline = String(plan.outline || '').trim();
  // novel.story_arcs 已被 getNovel 解析为数组，直接绑定会抛
  // "Provided value cannot be bound to SQLite parameter 9"，落库前统一序列化为字符串
  const rawArcs = Array.isArray(plan.story_arcs) ? plan.story_arcs : (novel.story_arcs || null);
  const storyArcs = rawArcs == null ? null : (typeof rawArcs === 'string' ? rawArcs : JSON.stringify(rawArcs));

  // 方案扩展数据（v1.4.106）：黄金三章目标/卷结构/伏笔台账落 plan_extras，
  // 供正文分型注入（golden_three）、导出卷分隔页（volumes）、伏笔巡检（foreshadow_ledger）使用
  const planExtras = {};
  if (Array.isArray(plan.golden_three)) {
    const g3 = plan.golden_three.map((s) => String(s || '').trim().slice(0, 200)).filter(Boolean).slice(0, 3);
    if (g3.length) planExtras.golden_three = g3;
  }
  if (Array.isArray(plan.volumes)) {
    const vols = plan.volumes.filter((v) => v && (v.name || v.goal)).map((v) => ({
      name: String(v.name || '').slice(0, 50),
      chapter_range: String(v.chapter_range || '').slice(0, 40),
      goal: String(v.goal || '').slice(0, 200),
      end_hook: String(v.end_hook || '').slice(0, 120)
    })).slice(0, 12);
    if (vols.length) planExtras.volumes = vols;
  }
  if (Array.isArray(plan.foreshadow_ledger)) {
    const ledger = plan.foreshadow_ledger.filter((f) => f && (f.item || f.content)).map((f) => ({
      item: String(f.item || f.content || '').slice(0, 120),
      plant: String(f.plant || '').slice(0, 60),
      payoff: String(f.payoff || '').slice(0, 60),
      payoff_way: String(f.payoff_way || '').slice(0, 120)
    })).slice(0, 20);
    if (ledger.length) planExtras.foreshadow_ledger = ledger;
  }
  // 写作备忘（v1.4.107 C17）：从方案提炼一页速览，写作时一眼抓住"该书最重要的几件事"，
  // 前端概要卡展示，避免写到 50 章后忘了初心
  const memoLines = [];
  if (String(plan.selling_point || '').trim()) memoLines.push(`核心卖点：${String(plan.selling_point).trim().slice(0, 100)}`);
  if (String(plan.title || '').trim()) memoLines.push(`一句话主线：${String(plan.logline || plan.story_engine?.main_line || '').trim().slice(0, 100) || `围绕「${String(plan.title).trim()}」展开的${genreV || ''}故事`}`);
  const eng = plan.story_engine || {};
  if (String(eng.antagonist || '').trim()) memoLines.push(`对抗轴：${String(eng.antagonist).trim().slice(0, 80)}`);
  if (Array.isArray(eng.satisfaction) && eng.satisfaction.length) memoLines.push(`爽点节奏：${eng.satisfaction.slice(0, 3).map((s) => String(s).slice(0, 40)).join(' / ')}`);
  if (Array.isArray(plan.golden_three) && plan.golden_three.length) memoLines.push(`黄金三章：${plan.golden_three.slice(0, 3).map((g) => String(g).slice(0, 30)).join('；')}`);
  memoLines.push(`每章目标 ${words} 字 / 全本 ${target} 章；写作时以方案分章概要为纲，偏离概要的章节须先在设定里登记原因`);
  if (memoLines.length) planExtras.memo = memoLines.slice(0, 7);
  const planExtrasJson = Object.keys(planExtras).length ? JSON.stringify(planExtras) : '';

  db.prepare('UPDATE novels SET title = ?, genre = ?, world_view = ?, outline = ?, concept = ?, chapter_word_count = ?, target_chapters = ?, status = ?, story_arcs = ?, protagonist_name = ?, heroine_name = ?, plan_extras = ? WHERE id = ?')
    .run(title, genreV, worldView, outline, concept, words, target, 'planned', storyArcs, String(plan.protagonist_name || novel.protagonist_name || ''), String(plan.heroine_name || novel.heroine_name || ''), planExtrasJson, novel.id);

  // 采纳方案前快照已写章节：
  // - user 来源章节（作者手写/粘贴）：按章节序号强制恢复正文（正文优先，方案必须适配实际内容），
  //   概要优先用快照中的补建摘要；方案分章数不足时超额章节在计划章节之后追加恢复。
  // - ai 来源章节：仅当新方案对应章节的标题与概要都未变时保留正文，
  //   避免修订方案把 AI 已写内容错误带进新方向（重写会丢失语感且触发重型润色管线）。
  let writtenSnapshot = [];
  try {
    writtenSnapshot = db.prepare(
      "SELECT chapter_index, title, summary, content, word_count, ai_score, source FROM chapters WHERE novel_id = ? AND content != ''"
    ).all(novel.id);
  } catch { /* 快照失败不阻塞 */ }
  // v1.4.126：重建前把有正文的章节全量备份进 chapter_backups——恢复逻辑万一漏网，
  // 用户可在章节备份里找回正文，杜绝"重新生成方案毁掉全书正文"不可逆事故
  if (writtenSnapshot.length) {
    try {
      const insApplyBackup = db.prepare('INSERT INTO chapter_backups (novel_id, chapter_index, title, content, reason) VALUES (?,?,?,?,?)');
      for (const w of writtenSnapshot) {
        insApplyBackup.run(novel.id, w.chapter_index, String(w.title || ''), String(w.content || ''), 'apply_plan_snapshot');
      }
    } catch { /* 备份失败不阻塞重建 */ }
  }
  const writtenByKey = new Map();
  const writtenByUserIndex = new Map();
  for (const w of writtenSnapshot) {
    writtenByKey.set(`${String(w.title || '').trim()}||${String(w.summary || '').trim()}`, w);
    // v1.4.126：AI 章节也按序号强制恢复正文。原设计仅 user 来源按序号恢复，AI 章节靠
    // "标题+概要逐字相同"匹配——重新生成方案必然重写概要，匹配永远失败，已写正文直接
    // 丢失（用户实报"前十几章丢失、第一章变成第十六章"即此链：LLM 从旧剧情续写规划时
    // 新方案第 1 章概要正是原第 16 章剧情）。AI 章节恢复正文但标题/概要跟新方案走，
    // 方向不符由"重新生成该章"兜底；正文丢失不可逆，方向偏差可修复。
    writtenByUserIndex.set(w.chapter_index, w);
  }

  // v1.4.114：尊号补名是异步 LLM 调用，必须放在删除之前——原实现先删光四张表
  // 再等 LLM 返回，期间进程中断/重启会让小说的章节、角色、势力被清空且无法恢复
  let chars = Array.isArray(plan.characters) ? plan.characters : [];
  const llmCfg = getLLMConfig();
  if (llmCfg && llmCfg.apiKey && chars.some((c) => c && c.name && looksLikeHonorific(c.name))) {
    try { chars = await fixHonorificNames(chars, llmCfg); } catch { /* 补名失败保留原名 */ }
    plan = { ...plan, characters: chars };
  }

  // v1.4.114：删除+重建整体包进显式事务（node:sqlite 无 db.transaction API），
  // 任一步失败整体回滚，杜绝"章节清空但角色只插一半"的半完成状态
  // v1.4.126：preservedChapters 声明提到事务块外——原声明在 try 块内、使用在块外，
  // 词法作用域越界导致 applyPlan 在最后一步必然 ReferenceError：方案数据已 COMMIT
  // 落库但 job 报 failed，前端显示"生成方案途中停止失败"（用户实报的现行 bug）
  let preservedChapters = 0;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM relationships WHERE novel_id = ?').run(novel.id);
    db.prepare('DELETE FROM characters WHERE novel_id = ?').run(novel.id);
    db.prepare('DELETE FROM chapters WHERE novel_id = ?').run(novel.id);
    db.prepare('DELETE FROM factions WHERE novel_id = ?').run(novel.id);

    // 保存势力
    let factionMap = {};
    const factions = Array.isArray(plan.factions) ? plan.factions : [];
    for (const f of factions) {
      if (!f || !f.name) continue;
      const info = db.prepare('INSERT INTO factions (novel_id, name, type, description, power_level, territory, leader, stance) VALUES (?,?,?,?,?,?,?,?)')
        .run(novel.id, String(f.name), String(f.type || '帮派'), String(f.description || ''), String(f.power_level || ''), String(f.territory || ''), String(f.leader || ''), String(f.stance || '中立'));
      factionMap[String(f.name)] = info.lastInsertRowid;
    }

    let charMap = {};
    for (const c of chars) {
      if (!c || !c.name) continue;
      const factionName = String(c.faction || '');
      const factionId = factionMap[factionName] || null;
      const info = db.prepare('INSERT INTO characters (novel_id, name, role_type, personality, background, description, faction, age, goal, ability) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(novel.id, String(c.name), String(c.role_type || '配角'), String(c.personality || ''), String(c.background || ''), String(c.description || ''), factionName, String(c.age || ''), String(c.goal || ''), String(c.ability || ''));
      charMap[String(c.name)] = info.lastInsertRowid;
    }

    const rels = Array.isArray(plan.relationships) ? plan.relationships : [];
    for (const r of rels) {
      if (!r || !r.a || !r.b) continue;
      const a = charMap[String(r.a)];
      const b = charMap[String(r.b)];
      if (!a || !b) continue;
      db.prepare('INSERT INTO relationships (novel_id, source_id, target_id, relation_type, description) VALUES (?,?,?,?,?)')
        .run(novel.id, a, b, String(r.relation_type || '朋友'), String(r.description || ''));
    }

    const chapters = Array.isArray(plan.chapters) ? plan.chapters : [];
  const intensityOf = (ch) => {
    const n = Number(ch?.intensity);
    return Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n) : 0;
  };
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const beatsJson = ch?.beats ? (Array.isArray(ch.beats) ? JSON.stringify(ch.beats) : String(ch.beats)) : '';
    // user 来源章节：按章节序号强制恢复正文与补建摘要（方案概要让位实际内容）
    // ai 来源章节：正文强制保留（既成事实），标题/概要跟新方案走（方向偏差用重生成兜底）
    const keptByIndex = writtenByUserIndex.get(i + 1);
    if (keptByIndex) {
      const isUserKept = String(keptByIndex.source || '') === 'user';
      const keptTitle = isUserKept ? (keptByIndex.title || String(ch?.title || `第${i + 1}章`)) : String(ch?.title || `第${i + 1}章`);
      const keptSummary = isUserKept ? String(keptByIndex.summary || ch?.summary || '') : String(ch?.summary || '');
      db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, content, status, word_count, ai_score, source) VALUES (?,?,?,?,?,?,?,?,?,?,'done',?,?,?)")
        .run(novel.id, i + 1, keptTitle, keptSummary, String(ch?.emotion || ''), String(ch?.arc_hint || ''), String(ch?.hook || ''), beatsJson, intensityOf(ch), String(keptByIndex.content), Number(keptByIndex.word_count) || 0, keptByIndex.ai_score ?? null, String(keptByIndex.source || 'user'));
      writtenByUserIndex.delete(i + 1);
      preservedChapters++;
      continue;
    }
    // 标题+概要均未变的已写章节：恢复正文与完成状态（语感延续，避免无谓重写）
    const key = `${String(ch?.title || '').trim()}||${String(ch?.summary || '').trim()}`;
    const kept = writtenByKey.get(key);
    if (kept) {
      db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, content, status, word_count, ai_score, source) VALUES (?,?,?,?,?,?,?,?,?,?,'done',?,?,?)")
        .run(novel.id, i + 1, String(ch?.title || `第${i + 1}章`), String(ch?.summary || ''), String(ch?.emotion || ''), String(ch?.arc_hint || ''), String(ch?.hook || ''), beatsJson, intensityOf(ch), String(kept.content), Number(kept.word_count) || 0, kept.ai_score ?? null, String(kept.source || 'ai'));
      writtenByKey.delete(key);
      preservedChapters++;
      continue;
    }
    db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, emotion, arc_hint, hook, beats, intensity, content, status, source) VALUES (?,?,?,?,?,?,?,?,?,?,'planned','')")
      .run(novel.id, i + 1, String(ch?.title || `第${i + 1}章`), String(ch?.summary || ''), String(ch?.emotion || ''), String(ch?.arc_hint || ''), String(ch?.hook || ''), beatsJson, intensityOf(ch), '');
  }
  // 方案分章数少于已写正文覆盖章节数时：超额章节（user/ai 一视同仁）在计划章节之后按序号追加恢复
  const extraUser = [...writtenByUserIndex.values()].sort((a, b) => a.chapter_index - b.chapter_index);
  let extraIdx = chapters.length;
  for (const w of extraUser) {
    extraIdx++;
    const isUserExtra = String(w.source || '') === 'user';
    db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, summary, content, status, word_count, ai_score, source) VALUES (?,?,?,?,?,'done',?,?,?)")
      .run(novel.id, extraIdx, isUserExtra ? String(w.title || `第${extraIdx}章`) : `第${extraIdx}章`, String(w.summary || ''), String(w.content), Number(w.word_count) || 0, w.ai_score ?? null, String(w.source || 'user'));
    preservedChapters++;
  }

  // 事务提交：全部插入成功才生效；章节日志清空也放到提交之后，避免回滚后日志被误清
  db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* 忽略 */ }
    throw e;
  }
  try { writeStoryLogFile(novel, ''); } catch { /* 日志清理失败不阻塞 */ }

  // v1.4.126：txt 副本回填兜底——快照恢复漏网的空章节从作品文件夹的 txt 找回正文
  let recoveredFromFiles = 0;
  try { recoveredFromFiles = await recoverChaptersFromFiles(novel); } catch { /* 回填失败不阻塞 */ }

  touchNovel(novel.id);
  // 把方案中的世界观/人物/势力同步到「设定」页，保证设定面板非空
  try { seedWorldSettingsFromPlan(novel.id, plan, { world_view: String(plan?.world_view || '').trim() }); } catch { /* 设定同步失败不影响方案应用 */ }
  // v1.4.123 伏笔台账入伏笔面板：此前台账只落 plan_extras JSON，伏笔面板要等正文生成
  // 后 LLM 恰好提取才有数据。台账是全书的欠账清单，方案定了就应可见、可巡检。
  try {
    const ledger = Array.isArray(plan?.foreshadow_ledger) ? plan.foreshadow_ledger : [];
    const openNow = getOpenForeshadowings(novel.id, 200);
    for (const f of ledger) {
      if (!f) continue;
      const item = String(f.item || f.content || '').trim();
      if (!item) continue;
      const plant = String(f.plant || '').trim();
      const payoff = String(f.payoff || '').trim();
      const way = String(f.payoff_way || '').trim();
      const content = plant ? `${item}（埋设：${plant}）` : item;
      const dup = openNow.find((o) => o.content.includes(item) || item.includes(o.content) || sharedSubstring(content, o.content) >= 4);
      if (dup) continue;
      const m = plant.match(/第\s*(\d+)\s*章/);
      const noteBits = [];
      if (payoff) noteBits.push(`计划回收：${payoff}`);
      if (way) noteBits.push(`回收方式：${way}`);
      db.prepare('INSERT INTO foreshadowings (novel_id, content, status, chapter_index, note) VALUES (?,?,?,?,?)')
        .run(novel.id, content, 'open', m ? Number(m[1]) : 0, noteBits.join('；'));
      openNow.push({ content });
    }
  } catch { /* 伏笔台账落库失败不阻塞 */ }
  const updated = getNovel(novel.id);
  updated.characters = getCharacters(novel.id);
  updated.factions = getFactions(novel.id);
  updated.relationships = getRelationships(novel.id);
  updated.chapters = getChapters(novel.id);
  updated.total_words = updated.chapters.reduce((s, c) => s + c.word_count, 0);
  updated.preserved_chapters = preservedChapters;
  updated.recovered_from_files = recoveredFromFiles;
  // 方案已定，初始化小说文件夹下的「记忆.txt」
  refreshMemoryFile(novel.id);
  return updated;
}

// 根据章节序号与全书目标章节数计算章节阶段，指导节奏
function chapterStageLabel(idx, total) {
  const t = Number(total);
  if (!t || t <= 0) return '一段完整剧情中';
  const ratio = idx / t;
  if (ratio <= 0.08) return '开篇引入阶段（建立世界观、抛出核心矛盾与主角处境，节奏应直接、抛出钩子）';
  if (ratio <= 0.35) return '铺展上升阶段（推进主线、铺垫冲突、塑造角色关系，节奏应稳步推进）';
  if (ratio <= 0.55) return '中期发酵阶段（冲突加剧、伏笔陆续浮出、暗线交汇，节奏应渐紧）';
  if (ratio <= 0.75) return '高潮前积累阶段（矛盾全面升级、大转折将至，节奏应逐步收紧）';
  if (ratio <= 0.92) return '高潮收束阶段（核心冲突正面爆发并解决，节奏应高密度、有力度）';
  return '终局收尾阶段（解决遗留、情绪落地、结局气势，节奏应完整收束）';
}

// 把方案骨架组装成文本快照（供章节规划阶段作为上下文）
function buildSkeletonBrief(s) {
  const chars = Array.isArray(s.characters)
    ? s.characters.map((c) => `- ${c.name}（${c.role_type || '配角'}）：${c.personality || c.description || ''}${c.faction ? '【' + c.faction + '】' : ''}`).join('\n')
    : '';
  const factions = Array.isArray(s.factions)
    ? s.factions.map((f) => `- ${f.name}（${f.type || '帮派'}）：${f.description || ''}`).join('\n')
    : '';
  const rels = Array.isArray(s.relationships)
    ? s.relationships.map((r) => `- ${r.a} —${r.relation_type || '关系'}→ ${r.b}`).join('\n')
    : '';
  const arcs = Array.isArray(s.story_arcs)
    ? s.story_arcs.map((a) => `- ${a.name}（${a.type || '主线'}，${a.chapter_range || ''}）：${a.description || ''}`).join('\n')
    : '';
  return `书名：${s.title || '未命名'}
类型：${s.genre || ''}
世界观：
${s.world_view || ''}
剧情大纲：
${s.outline || ''}
剧情弧线：
${arcs || '（无）'}
势力：
${factions || '（无）'}
角色：
${chars}
人物关系：
${rels}`;
}

// v1.5.17 Token 瘦身（用户实报"生成创作方案太耗 Token"）：细纲批的骨架上下文精简版。
// 完整 brief（世界观全文+大纲全文+角色全设定，~2.5K tokens）在每个细纲批全量重发，
// 200 章书 40 个细纲批 ≈ 100K+ tokens 纯重复开销。细纲是场景级展开，需要的上下文
// 是：本批所属卷目标 + 主要人物名册 + 一句话世界观，完整设定留给分章批。
// 瘦身后单批 ~1K tokens，整书细纲阶段省 50-70% 输入。
function buildSkeletonBriefLite(s, fromCh, toCh) {
  const chars = Array.isArray(s.characters)
    ? s.characters.slice(0, 20).map((c) => `- ${c.name}（${c.role_type || '配角'}）`).join('\n')
    : '';
  const rels = Array.isArray(s.relationships)
    ? s.relationships.slice(0, 20).map((r) => `- ${r.a} —${r.relation_type || '关系'}→ ${r.b}`).join('\n')
    : '';
  // 本批覆盖的卷（chapter_range 解析出起止并与批区间求交）
  let volBlock = '';
  const vols = Array.isArray(s.volumes)
    ? s.volumes
      .map((v) => {
        const m = String(v?.chapter_range || '').match(/(\d+)\s*[-—~至到]\s*(\d+)/);
        return m ? { v, start: Number(m[1]), end: Number(m[2]) } : null;
      })
      .filter(Boolean)
    : [];
  const hit = vols.find((x) => x.start <= toCh && x.end >= fromCh);
  if (hit) {
    volBlock = `\n本批所属卷：「${String(hit.v.name || '').slice(0, 30)}」\n本卷目标：${String(hit.v.goal || '').slice(0, 80)}\n本卷卷末钩子：${String(hit.v.end_hook || '').slice(0, 60)}`;
  }
  return `书名：${s.title || '未命名'}（类型：${s.genre || ''}）
世界观要点：${String(s.world_view || '').slice(0, 200)}
主线概要：${String(s.outline || '').slice(0, 300)}${volBlock}
主要角色：
${chars || '（无）'}
人物关系：
${rels || '（无）'}`;
}

// 把当前方案组装成文本快照（供修订时作为上下文）
function buildPlanSnapshot(novel) {
  const chars = getCharacters(novel.id);
  const factions = getFactions(novel.id);
  const rels = getRelationships(novel.id);
  const chapters = getChapters(novel.id).filter((c) => !c.content);
  const nameMap = {};
  for (const c of chars) nameMap[c.id] = c.name;
  const lines = [];
  lines.push(`书名：${novel.title || '未命名'}`);
  lines.push(`类型：${novel.genre || ''}`);
  const presets = parseStylePresets(novel);
  if (presets.length) lines.push(`创作风格：${presets.join('、')}`);
  lines.push(`世界观设定：\n${novel.world_view || ''}`);
  lines.push(`剧情大纲：\n${novel.outline || ''}`);
  if (novel.story_arcs && novel.story_arcs.length) {
    lines.push('剧情弧线：');
    for (const a of novel.story_arcs) lines.push(`- ${a.name}（${a.type || '主线'}，${a.chapter_range || ''}）：${a.description || ''}`);
  }
  if (factions.length) {
    lines.push('势力：');
    for (const f of factions) lines.push(`- ${f.name}（${f.type}）：${f.description || ''}`);
  }
  lines.push('角色：');
  for (const c of chars) lines.push(`- ${c.name}（${c.role_type}）：${c.personality || c.description || ''}${c.faction ? '【' + c.faction + '】' : ''}${c.goal ? ' 目标：' + c.goal : ''}`);
  lines.push('人物关系：');
  for (const r of rels) {
    lines.push(`- ${nameMap[r.source_id] || '?'} —${r.relation_type}→ ${nameMap[r.target_id] || '?'}${r.description ? '：' + r.description : ''}`);
  }
  lines.push(`章节规划（共 ${chapters.length} 章）：`);
  for (const c of chapters) {
    const extra = [c.emotion && `情绪：${c.emotion}`, c.arc_hint && `推进：${c.arc_hint}`, c.hook && `钩子：${c.hook}`].filter(Boolean).join('｜');
    lines.push(`- 第${c.chapter_index}章 ${c.title}：${c.summary || ''}${extra ? `（${extra}）` : ''}`);
  }
  return lines.join('\n');
}

// 生成创作方案（初稿）
router.post('/novels/:id/plan', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { concept, genre, chapterWordCount, targetChapters, stylePresets, lengthClass, protagonistName, heroineName, referenceNotes } = req.body || {};
  // v1.4.150 断点续跑：上次生成中断（断网/超时/余额耗尽）时，前端确认后续传 resume——
  // 骨架与已规划章节从 plan_progress 恢复，从断点批次继续，20-50 分钟长任务不再整体白跑
  const resume = !!(req.body || {}).resume;
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  // 已有正文（content-first-plan）：作者把已写好的章节随方案请求提交，方案以实际正文为既定事实锚点。
  // v1 支持第一章（index 缺省 1），数据结构按多章数组设计。
  const EXISTING_MIN_LEN = 200;
  const existingChapters = [];
  if (Array.isArray(req.body?.existingChapters)) {
    for (const ec of req.body.existingChapters) {
      const content = String(ec?.content || '').trim();
      if (!content) continue;
      if (content.length < EXISTING_MIN_LEN) {
        return res.status(400).json({ error: `已有正文过短（至少 ${EXISTING_MIN_LEN} 字），当前 ${content.length} 字` });
      }
      existingChapters.push({ index: Math.max(1, Number(ec?.index) || 1), title: String(ec?.title || '').trim(), content });
    }
    // 同序号重复提交时保留最后一版
    const byIndex = new Map();
    for (const ec of existingChapters) byIndex.set(ec.index, ec);
    existingChapters.length = 0;
    existingChapters.push(...[...byIndex.values()].sort((a, b) => a.index - b.index));
  }

  // Job 化：拒绝同节段并发新建
  const jobTry = tryCreateJob(novel.id, 'plan', { concept, genre, chapterWordCount, targetChapters, lengthClass });
  if (jobTry.conflict) {
    return res.status(409).json({ error: '该小说已有进行中的方案生成任务', jobId: jobTry.jobId });
  }
  const job = jobTry.job;

  // 长任务与 SSE 连接解耦：连接断开（网络抖动/页面刷新/休眠）任务继续后台跑完，
  // 用户停止走 POST /job/abort → abortJob → 触发注册的 ctrl
  const { ctrl, send, end } = startSSE(req, res, { detachOnClose: true });
  registerJobCtrl(job.id, ctrl);
  send({ type: 'job', jobId: job.id, stage: 'plan' });
  send({ type: 'progress', progress: 5, message: '正在初始化…' });
  updateJob(job.id, { progress: 5 });

  // 重新生成方案会重建全部章节/角色/关系，旧伏笔指向已失效，一并清空。
  // 必须在已有正文补建之前执行：补建会为已有章节写入新伏笔，放在后面会把它清掉。
  // 先快照旧伏笔：生成中途失败（断网/额度耗尽/报错）时方案并未应用，必须把旧伏笔原样恢复，
  // 否则"生成前就删"会把现有方案的伏笔永久抹掉（用户实报的创作方案数据丢失）。
  const foreshadowBackup = db.prepare('SELECT * FROM foreshadowings WHERE novel_id = ?').all(novel.id);
  db.prepare('DELETE FROM foreshadowings WHERE novel_id = ?').run(novel.id);

  // 已有正文先落库（方案生成期间章节表会被 applyPlan 重建，靠 existingIndices 快照恢复）。
  // 覆盖旧正文时清空旧摘要，让补建链路按最新正文重建记忆。
  // v1.4.126：DELETE 前把被覆盖的原章节快照进备份表——用户粘贴的正文是唯一权威版本，
  // 但被覆盖的 AI 正文同样不可再生，丢了无法追溯。
  for (const ec of existingChapters) {
    const prev = db.prepare('SELECT title, content FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novel.id, ec.index);
    if (prev && prev.content) {
      try {
        db.prepare('INSERT INTO chapter_backups (novel_id, chapter_index, title, content, reason) VALUES (?,?,?,?,?)')
          .run(novel.id, ec.index, String(prev.title || ''), String(prev.content), 'existing_submit_overwrite');
      } catch { /* 备份失败不阻塞 */ }
    }
    db.prepare(
      "DELETE FROM chapters WHERE novel_id = ? AND chapter_index = ?"
    ).run(novel.id, ec.index);
    db.prepare(
      "INSERT INTO chapters (novel_id, chapter_index, title, content, word_count, status, source) VALUES (?,?,?,?,?,?,'user')"
    ).run(novel.id, ec.index, ec.title || `第${ec.index}章`, ec.content, ec.content.length, 'done');
  }
  // 已有正文补建记忆链（摘要/角色状态/关键剧情事实/伏笔）：方案提示词与后续生成都依赖它
  let existingBlock = '';
  if (existingChapters.length) {
    send({ type: 'status', message: '正在消化已有正文（生成摘要与关键剧情事实）…' });
    try {
      await backfillChapterMemory(novel, config, send, Math.max(...existingChapters.map((e) => e.index)) + 1);
    } catch { /* 补建失败降级为仅结尾片段 */ }
    const parts = ['【作者已完成章节（既定事实，方案必须与之相容）】'];
    for (const ec of existingChapters) {
      const saved = db.prepare('SELECT title, summary FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novel.id, ec.index);
      const tail = String(ec.content).slice(-600);
      const lines = [`第${ec.index}章已完成，实际内容如下：`, `- 章节标题：${saved?.title || ec.title || `第${ec.index}章`}`];
      if (saved?.summary) {
        lines.push(`- 章节摘要：${saved.summary}`);
        lines.push(`- 正文结尾：…${tail}`);
      } else {
        lines.push(`- 章节摘要：（补建失败，以正文结尾为准）`);
        lines.push(`- 正文结尾：…${tail}`);
      }
      parts.push(lines.join('\n'));
    }
    parts.push('既定事实铁律：已有正文中出场的人物、发生的事件、确立的设定为既定事实。方案中的人物表、世界观、势力、第2章起的分章概要必须从这些事实自然延展，严禁改写、忽略已有正文中已发生的事件，严禁引入与已有正文矛盾的人物或设定。第1章的概要必须直接采用上方"章节摘要"（实际内容概括），严禁另行规划第1章剧情。方案中的主角名必须使用已有正文中实际出现的称呼。');
    existingBlock = parts.join('\n\n');
  }

  const target = Math.max(1, Math.min(2000, Number(targetChapters) || novel.target_chapters || 20));
  const words = Number(chapterWordCount) || novel.chapter_word_count || 2000;
  const presets = Array.isArray(stylePresets)
    ? stylePresets.map((s) => String(s).trim()).filter(Boolean)
    : parseStylePresets(novel);

const conceptText = concept || novel.concept || '';
const conceptRule = buildConceptFidelityRule(conceptText);
// 勾选题材全集（灵感生成器勾选的全部题材）：主题材决定基调，其余勾选题材必须以副线/舞台/关系线融入
const mainGenre = String(genre || novel.genre || '').trim();
const checkedList = String(novel.checked_genres || '').split(',').map((s) => s.trim()).filter(Boolean);
const extraChecked = mainGenre ? checkedList.filter((g) => !mainGenre.includes(g)) : checkedList;
// v1.4.148：单题材勾选此前不注入任何边界块（extraChecked 为空 → 块为空），
// "只勾玄幻"的书在方案层没有任何题材约束兜底——LLM 漂到灵异也无人拦
const checkedGenresBlock = extraChecked.length
  ? `\n【勾选题材全集】用户为本书勾选的题材：${checkedList.join('、')}。本书主题材为：${mainGenre}。主题材决定全书基调与主线，其余勾选题材必须以副线、舞台或关系线的形式自然融入方案（在 world_view/outline/人物中可见），严禁只写主题材而丢掉其余勾选题材，也严禁引入勾选范围之外的题材元素。`
  : checkedList.length
    ? `\n【题材边界】用户为本书勾选的题材只有「${mainGenre || checkedList.join('、')}」。全书全部设定——金手指、力量体系、主角身份、主线冲突、世界观生态——必须落在该题材的类型范围内；勾选范围之外的题材元素（尤其灵异/恐怖/惊悚/克苏鲁/规则怪谈/民俗恐怖）未经勾选严禁作为金手指、主线冲突或全书基调出现。`
    : '';
// v1.4.148 超凡题材正面锚：玄幻书必须有"修炼生态"的正向定义 + 未勾选灵异的负面禁令
const fantasyAnchorBlock = buildFantasyGenreAnchor(mainGenre);
const userPrompt = `${conceptRule}
${existingBlock ? `\n${existingBlock}\n` : ''}
【方案参数】
 类型：${genre || novel.genre || '不限（请根据内容判断）'}
 创作风格：${presets.length ? presets.join('、') : '由你判断，选择适合该题材的风格基调'}
 计划章节数：${target} 章
 每章目标字数：${words} 字
 ${protagonistName || novel.protagonist_name ? `\n男主角名字：${protagonistName || novel.protagonist_name}（方案中男主必须用这个名字）` : ''}
 ${heroineName || novel.heroine_name ? `\n女主角名字：${heroineName || novel.heroine_name}（方案中女主必须用这个名字）` : ''}
 ${referenceNotes ? `\n同类小说参考（借鉴其题材套路与节奏，但不要抄袭情节）：\n${referenceNotes}` : ''}
  ${novel.meme_elements ? `\n【网络梗/元素要求】本书需要融入以下网络梗或趣味元素：${novel.meme_elements}。请在剧情、对话或角色设定中自然融入这些元素，让小说更具网感和趣味性。梗的使用要自然不生硬，可以化用、变体，不要生搬硬套。` : ''}

【题材边界强调】所选类型为：${genre || novel.genre || '未指定'}。若其中不含玄幻/仙侠/修真/修仙/灵异/异能/科幻/西幻等超凡标签，则本书为现实向，力量体系只能是武功谋略，严禁把"学习/修炼"写成玄幻修仙境界（灵气、金丹、元婴、御剑等等一概禁止），严禁掺入血脉觉醒、灵根、传承记忆等玄幻绑定型设定；意外死亡穿越也不是获得超凡能力的理由。${/系统|金手指|数据流/.test(genre || novel.genre || '') ? '用户已勾选系统题材：系统/面板/任务等金手指机制按所选设定展开（纯系统载体，严禁掺血脉/灵根/法宝等玄幻元素）。' : /穿越|重生/.test(genre || novel.genre || '') ? '用户勾选了穿越/重生但未勾选系统与玄幻题材：主角的全部优势必须落在现代人知识/技能/记忆/信息差上，且知识边界要写实（懂什么、不懂什么、为什么懂）。穿越主角开局必须举目无亲：没有亲人朋友家人、没有任何恩情仇恨等既有关系，穿越是身穿而非魂穿/夺舍/附身（孤家寡人是穿越文硬底线，违反即废稿）。严禁出现神秘人物/神秘老人/残魂/器物有灵/神秘力量交换等超自然载体——"神秘老商人帮主角、每帮一次老去一岁"这类设定就是超自然载体，属于废稿。' : ''}
  ${buildPlanGenreConformity(genre || novel.genre || '')}
  ${fantasyAnchorBlock}
  ${checkedGenresBlock}
  
  【灵感种子锁定】
   用户灵感是本作锁定种子。灵感已写明的主角身份、金手指、开篇钩子、卖点、前五章方向必须原样进入方案（world_view / outline / 主角设定 / 开篇处境）。方案负责把种子展开成全书分卷、配角、势力与暗线；严禁另换金手指、另换开局身份、另换主冲突。灵感写了「没有/不要」的内容保持没有。灵感未写的后遇配角与中后期卷可以补，但不得覆盖种子。

  【方案看点铁律】每一卷/每一段主线的推进必须绑定具体利害冲撞（人命、倾家荡产、权力翻转、恩义撕裂、情感对撞），严禁把方案写成行业流程与日常公务的流水账（查账/验粮/押运/筑堤这类公事只能当背景引信，炸点必须是具体的利害冲突）；系统惩罚规则严禁成为章节推进的主驱动力——主角的欲望与对手的冲撞才是。
 请输出创作方案骨架 JSON。`;

  if (presets.length) {
    db.prepare('UPDATE novels SET style_presets = ? WHERE id = ?').run(presets.join(','), novel.id);
  }
  if (lengthClass) {
    const allowed = ['short', 'medium', 'long'];
    const lc = allowed.includes(String(lengthClass)) ? String(lengthClass) : 'medium';
    db.prepare('UPDATE novels SET length_class = ? WHERE id = ?').run(lc, novel.id);
  }

  const maxOut = Math.max(4096, Number(config.maxTokens) || 8192);
  // 骨架输出含角色/势力/关系列表，输出规模大：下限提到 12288，防止截断导致反复重试后降级（书名/大纲雷同的根因之一）
  const skeletonMaxOut = Math.min(Math.max(maxOut, 12288), 16384);
  // 章节规划批次输出上限按批大小估算：30 章 × 5 字段中文 JSON ≈ 400 token/章（约 9k-12k tokens），
  // 旧的固定 min(maxOut,4096) 必然截断——截断的 JSON 无法解析，是"格式错误→重试 5 次→整批占位降级"的主根因
  // v1.4.152（用户实报"两千章方案连续中途中断"）：超长篇批次减负——30 章/批的输出
  // （5-8k tokens）对慢/限流网关单批耗时过长，批次间失败重试叠加上 30 分钟停滞检测
  // 易被判停滞而占位收尾（用户视角"生成的途中突然中断"）。超大目标减为 20 章/批
  // （单批输出小、成功率高、重试快），停滞阈值同步放宽
  const PLAN_BATCH = target >= 800 ? 20 : (target >= 200 ? 30 : 20);
  const chapterMaxOut = Math.min(Math.max(maxOut, PLAN_BATCH * 420), 16384);
  // 流式生成并把内容透传给前端（进度可见），返回完整文本
  // 单批次 idle 超时：3 分钟无数据则判定超时
  // 记录最近一次流式调用的 finish_reason：length=输出被截断（换截断专用提示词与话术，与格式错误分流）
  let lastFinishReason = '';
  // 方案生成的温度：读用户配置（用户通常已开高），未配置时给 0.7 兜底。
  // 此前未传 temperature，被 llm.js 的 wantsJson 默认 0.4 锁死——几乎确定性输出，是"重复生成方案雷同"的直接根因
  const planTemp = Number(config.temperature) || 0.7;
  const streamCollect = async (messages, label, mt = maxOut) => {
    let full = '';
    send({ type: 'status', message: label });
    lastFinishReason = '';
    if (config?.forceNonStreaming) {
      const r = await chat({ config, messages, maxTokens: mt, timeout: 300000, wantsJson: true, temperature: planTemp });
      full = r?.content || '';
      lastFinishReason = r?.finishReason || '';
    } else {
      const r = await runLLMStream(config, messages, {
        ctrl,
        task: 'planning',
        maxTokens: mt,
        wantsJson: true,
        temperature: planTemp,
        onDelta: (d) => { full += d; send({ type: 'delta', content: d }); }
      });
      lastFinishReason = r?.finishReason || '';
    }
    return full;
  };

  // 指数退避
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // 流式生成 + 解析 JSON，最多重试 maxAttempts 次（流式 + 非流式交替 + 指数退避）
  // 重试时追加格式强化提示，降低格式出错率。重试时递增 max_tokens 防止截断（上限 cap）
  const FORMAT_REMINDER = '\n\n【重要提醒】你之前的输出无法被解析为 JSON。输出前先在脑内构造完整、合法、可解析的 JSON，再一次性输出。只输出一个 JSON 对象或数组，不要输出任何说明文字、markdown 代码块标记（```）、注释或多余字符。确保所有字符串值中的双引号用 \\" 转义，换行用 \\n 转义。不要输出 think/thinking 内容。';
  // 截断专用提醒：输出因 max_tokens 被切掉时，要求压缩篇幅保证完整，格式提醒在此场景无效且误导
  const TRUNC_REMINDER = '\n\n【输出被截断】你上一次的输出因为长度上限在 JSON 中途被切断。请大幅压缩每个字段的篇幅（概要压缩为一句话、emotion/arc_hint/hook 各压缩到十几个字以内），确保整批 JSON 能一次性完整输出。仍然只输出 JSON 本身，不要任何说明文字。';
  // 骨架阶段 deadline 钩子：整体时限与心跳在 try 块内赋值后生效。
  // 此前 120 分钟 deadline 只在章节规划批/细纲循环检查，骨架阶段 5 次重试×2 路降级
  // 最坏可挂数小时且 job 一直显示 running——这里下沉到 jsonFrom 每次尝试之间
  let planDeadlineTs = 0;
  let planHeartbeatFn = null;
  // 停滞检测锚点：声明在 jsonFrom 同级作用域（jsonFrom 内每次成功取到流式响应都会刷新它，
  // 让"慢但在动"的批次不会误触发停滞）。初值 0 表示停滞检测未启用
  let planLastProgressAt = 0;
  const jsonFrom = async (messages, label, mt = maxOut, opts = {}) => {
    // v1.5.17 Token 瘦身（用户实报"生成创作方案太耗 Token"）：默认重试 5→3。
    // 每次重试都全量重发大请求（骨架 ~10-15K tokens），第 4、5 次重试成功率极低、
    // 纯烧 token；显式传 maxAttempts 的调用（细纲批 3 次、修正 2 次）不受影响
    const maxAttempts = Number(opts.maxAttempts) > 0 ? opts.maxAttempts : 3;
    const cap = Number(opts.cap) > 0 ? opts.cap : maxOut;
    let lastText = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (planHeartbeatFn) { try { planHeartbeatFn(); } catch { /* ignore */ } }
      if (ctrl.signal.aborted) throw Object.assign(new Error('已停止'), { name: 'AbortError' });
      if (planDeadlineTs && Date.now() > planDeadlineTs) {
        send({ type: 'status', message: '方案生成已到整体时限，停止重试，使用当前结果继续' });
        break;
      }
      if (attempt > 1) {
        // 退避封顶 8s：网关挂起场景下快速失败快速重试，把重试窗口留给有效尝试
        const waitSec = Math.min(8, Math.pow(2, attempt - 1));
        send({ type: 'status', message: `AI 返回格式异常，第 ${attempt} 次重试（等待 ${waitSec}s 后重试）…` });
        await sleep(waitSec * 1000);
        // 递增 max_tokens 防止截断
        mt = Math.min(cap, Math.round(mt * 1.5));
      }
      // 重试时追加提示：截断 → 压缩篇幅重出；真格式错误 → 格式强化
      const truncated = lastFinishReason === 'length' && lastText && !extractJson(lastText);
      const useMessages = attempt > 1
        ? messages.map((m) => m.role === 'user' ? { ...m, content: m.content + (truncated ? TRUNC_REMINDER : FORMAT_REMINDER) } : m)
        : messages;
      try {
        lastText = await streamCollect(useMessages, attempt === 1 ? label : `${label}（重试 ${attempt}，${truncated ? '已要求压缩篇幅' : '已强化格式要求'}）`, mt);
        if (planLastProgressAt) planLastProgressAt = Date.now(); // 流式取回成功即网关存活，刷新停滞锚点
      } catch (e) {
        if (e.name === 'AbortError') {
          // 超时 AbortError 可能来自流式空闲超时（非用户主动中止），尝试非流式降级
          if (!ctrl.signal.aborted) {
            send({ type: 'status', message: `流式响应超时，正在用非流式重试（第 ${attempt} 次）…` });
            try {
              const retry = await chat({ config, messages: useMessages, maxTokens: mt, timeout: 150000, wantsJson: true, temperature: planTemp });
              lastText = retry?.content || '';
            } catch (e2) {
              if (e2.name === 'AbortError' && !ctrl.signal.aborted) {
                send({ type: 'status', message: `第 ${attempt} 次重试也超时，继续重试…` });
                lastText = '';
              } else if (e2.name === 'AbortError') {
                throw e2; // 用户主动中止
              } else if (attempt >= maxAttempts) {
                throw e2; // 最后一次尝试仍失败，才向上抛
              } else {
                // 网络/网关瞬断计入重试（下一轮循环自带指数退避），不再直接终止整个任务
                send({ type: 'status', message: `请求失败（${String(e2.message).slice(0, 60)}），将继续第 ${attempt + 1} 次重试…` });
                lastText = '';
              }
            }
          } else {
            throw e; // 用户主动中止，直接终止
          }
        } else if (/HTTP\s+4\d\d/.test(e.message) && !/429/.test(e.message)) {
          // 4xx 确定性错误（余额不足/Key 无效/接口不存在等），重试不会成功，立即终止
          // 429 除外（限流/配额超限），应继续重试
          throw e;
        } else {
          send({ type: 'status', message: `流式请求失败，正在用非流式重试（第 ${attempt} 次）…` });
          try {
            const retry = await chat({ config, messages: useMessages, maxTokens: mt, timeout: 150000, wantsJson: true, temperature: planTemp });
            lastText = retry?.content || '';
          } catch (e2) {
            if (e2.name === 'AbortError' && !ctrl.signal.aborted) {
              send({ type: 'status', message: `第 ${attempt} 次重试也超时，继续重试…` });
              lastText = '';
            } else if (e2.name === 'AbortError') {
              throw e2; // 用户主动中止
            } else if (attempt >= maxAttempts) {
              throw e2; // 最后一次尝试仍失败，才向上抛
            } else {
              // 网络/超时/5xx/过载类错误计入重试（下一轮循环自带指数退避），避免网关瞬断直接终止整个任务
              send({ type: 'status', message: `请求失败（${String(e2.message).slice(0, 60)}），将继续第 ${attempt + 1} 次重试…` });
              lastText = '';
            }
          }
        }
      }
      const obj = extractJson(lastText);
      if (obj) return obj;
      // 坏输出样本留存（只留最近 20 条）：格式错误反复出现时便于离线诊断坏输出形态
      try {
        const fs = await import('node:fs');
        const pathMod = await import('node:path');
        const { fileURLToPath } = await import('node:url');
        const dataDir = process.env.NOVEL_DATA_DIR || pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), 'data');
        const sampleFile = pathMod.join(dataDir, 'bad_json_samples.log');
        const entry = `[${new Date().toISOString()}] len=${String(lastText || '').length} head=${String(lastText || '').slice(0, 300).replace(/\s+/g, ' ')}\n`;
        fs.appendFileSync(sampleFile, entry);
        try {
          const lines = fs.readFileSync(sampleFile, 'utf8').trim().split('\n');
          if (lines.length > 20) fs.writeFileSync(sampleFile, lines.slice(-20).join('\n') + '\n');
        } catch { /* 截断失败不阻塞 */ }
      } catch { /* 样本留存失败不阻塞 */ }
      if (attempt < maxAttempts) {
        const preview = lastText.slice(0, 120).replace(/\n/g, ' ');
        if (lastFinishReason === 'length') {
          send({ type: 'status', message: `输出在 JSON 中途被截断（长度上限 ${mt} 不够），正在加大输出上限并压缩篇幅重试…` });
        } else {
          send({ type: 'status', message: `解析失败（返回内容开头：${preview}…），将重试…` });
        }
      }
    }
    if (lastText.trim()) {
      // 重试用尽仍失败但至少返回了文本，尝试解析最后一段
      const obj = extractJson(lastText.slice(-2000));
      if (obj) return obj;
    }
    return null;
  };

  // 章节生成降级：批次解析失败后，基于大纲自动生成占位章节，保证不中断
  const generateFallbackChapters = (start, end, brief) => {
    const chapters = [];
    for (let i = start; i <= end; i++) {
      chapters.push({
        title: `第${i}章`,
        summary: `（自动生成占位）根据大纲推进剧情，具体内容在创作时补充。`
      });
    }
    return chapters;
  };

  try {
    // 整体超时保护：防止极端情况下（慢模型/反复重试）无限拉长。到点后章节用占位补齐、细纲跳过剩余，保证方案完整收尾
    // v1.4.115 修复"1500 章只规划到 200 多章就完毕"：旧的固定 120 分钟对超长篇必然不够
    // （1500 章 ≈ 50 批 × 每批 2-3 分钟 ≈ 150 分钟起步，120 分钟到点即占位补齐）。
    // 基线 120 分钟 + 超出 200 章的部分每章追加 0.5 分钟，上限 10 小时；另有 30 分钟无进展停滞检测（网关挂死场景），
    // 健康的慢生成不会误杀，只有真挂死才提前占位收尾。
    const PLAN_DEADLINE_MS = Math.min(120 * 60 * 1000 + Math.max(0, target - 200) * 30 * 1000, 600 * 60 * 1000);
    // v1.4.152：超长篇（≥500 章）停滞阈值放宽到 60 分钟——大输出批次在慢/限流网关
    // 上单批重试极耗时，30 分钟易误杀（用户实报"生成的途中突然中断"即被停滞检测占位收尾）
    const PLAN_STALL_MS = target >= 500 ? 60 * 60 * 1000 : 30 * 60 * 1000;
    const planDeadline = Date.now() + PLAN_DEADLINE_MS;
    planLastProgressAt = Date.now();
    const isPlanOverdue = () => Date.now() > planDeadline;
    const isPlanStalled = () => planLastProgressAt > 0 && Date.now() - planLastProgressAt > PLAN_STALL_MS;
    planDeadlineTs = planDeadline;
    planHeartbeatFn = () => heartbeatJob(job.id);
    const estimatedBatches = Math.ceil(target / PLAN_BATCH);
    // v1.4.152 按卷分段并发：卷划分有效时段间并行（最多 3 路），段内串行保连贯——
    // 用户实报 1000+ 章串行 50+ 批 5 小时未完，并发后总耗时约除以并发路数
    send({ type: 'status', message: `开始生成方案（目标 ${target} 章，预计 ${estimatedBatches} 批，骨架卷划分有效时多路并行完成）…` });
    send({ type: 'progress', progress: 8, message: '正在构思世界观、角色与剧情大纲…' });

    // 注入知识学习库分析（手动关联 + 按题材自动匹配）
    const manualIds = getNovelKnowledgeIds(novel);
    const autoIds = getKnowledgeByGenres([novel.genre || ''], 2)
      .map((k) => k.id)
      .filter((id) => !manualIds.includes(id));
    const knowledgeIds = [...manualIds, ...autoIds];
    // v1.4.130 使用端可见性：formatKnowledgeBlock 按 status='learned' 静默过滤，
    // 用户勾了学习失败/未完成的库，生成时零注入零提示——"学习库没用"的静默失败
    const planUnlearned = getUnlearnedCorporaTitles(manualIds);
    if (planUnlearned.length) {
      send({ type: 'status', message: `知识库《${planUnlearned.join('》《')}》尚未学习完成，本次方案未注入其内容` });
    }
    const knowledgeBlock = formatKnowledgeBlock(knowledgeIds);
    let planSamples = '';
      if (knowledgeIds.length) {
        planSamples = knowledgeIds.map((id) => {
          // v1.4.153（用户实报"导入了小说但 AI 不知道剧情"）：每本注入开头/中段/近结尾
          // 剧情脉络片段（人名清洗），方案阶段对整本书剧情走向有可感知
          // 骨架，参考借鉴有真材实料；文风/章法参考仍走原有采样通道
          // v1.5.17 Token 瘦身：每点 500→300 字（骨架只需要走向感知，细节由分章/正文阶段自己读库）
          const arc = getPlotArcSamples(id, { points: 3, perPoint: 300 });
        const s = getSampleSnippets(id, 2000);
        // v1.4.111 片段中的原作人名/称谓清洗为泛称，输入侧断掉人名泄漏
        const parts = [];
        if (arc) parts.push(scrubNames(arc, getCorpusBorrowedNames([id])));
        if (s) parts.push(`【片段】${scrubNames(s.slice(0, 500), getCorpusBorrowedNames([id]))}`);
        return parts.length ? parts.join('\n') : null;
      }).filter(Boolean).join('\n');
    }
    // v1.4.132 一手章法示范：方案阶段无具体场景，用均匀采样呈现全书章法
    // （过渡怎么接/伏笔怎么埋/节奏怎么张弛的块级拆解，非全书平均概括）
    // v1.5.17 Token 瘦身：2000→1200 字（章法块是辅助参考，正文阶段另有 2400 字全量版）
    const planCraftBlock = knowledgeIds.length ? getChunkCraftBlock(knowledgeIds, { maxChars: 1200 }) : '';
    const planKnowledgeBlock = knowledgeBlock + (planSamples ? `\n\n【已导入小说剧情参考（可借鉴其节奏与冲突设置，但情节要素须改编——换场景载体/换因果链/换人物关系组合，事件序列不得原样照搬；人物名/称谓严禁使用，地名/势力名可复用）】\n${planSamples}` : '') + planCraftBlock;
    if (planKnowledgeBlock) {
      send({ type: 'status', message: '已加载知识学习库参考，正在生成方案…' });
    }

    // 注入技能库（题材联动：tags 匹配题材的技能自动带入选）
    const planSkillIds = [...mergeSkillIds(novel), ...recommendSkillsForGenre(novel.genre)];
    const planSkillsBlock = formatSkillsBlock(planSkillIds);

    // 注入风格库分析：方案骨架里的角色设定、情节节奏、叙述基调应贴合所选文风
    const planStyles = getStyles(parseStyleIds(novel));
    let planStyleBlock = '';
    if (planStyles.length) {
      const parts = planStyles.map((s, i) => `风格${i + 1}《${s.name}》：\n${s.analysis || ''}`);
      planStyleBlock = `\n\n【写作风格参考】
本作启用了以下 ${planStyles.length} 位作者的写作风格：
${parts.join('\n\n')}

要求：世界观设定、角色气质、情节推进节奏与叙述基调整体向这些风格靠拢，把这些风格自然融合成统一、不生硬的方案风格。`;
      send({ type: 'status', message: `已加载 ${planStyles.length} 项写作风格参考，正在生成方案…` });
    }

    // 注入题材指南（合并注入全部匹配的相关指南，如历史+武侠+重生各自的精神都要保留）
    const planGenreBlock = novel.genre ? (() => {
      const guides = getGenreGuides(novel.genre);
      return guides.length ? `\n\n${guides.join('\n\n')}` : '';
    })() : '';

    // 注入题材贴合硬约束（现实向题材禁穿越/重生/系统/召唤/契约，青春题材锁学生身份）
    const planConformityBlock = buildPlanGenreConformity(genre || novel.genre || '');

    // v1.4.111 参考作品人物隔离黑名单：学习库/风格库人名严禁进方案（情节/世界观/地名/势力可参考）
    const planBorrowedNames = getNovelBorrowedNames(novel, knowledgeIds);
    const planBorrowedNamesBlock = buildBorrowedNamesBlock(planBorrowedNames);
    if (planBorrowedNames.length) {
      send({ type: 'status', message: `已加载参考人物隔离名单（${planBorrowedNames.length} 个原作人名/称谓，严禁用于本书）` });
    }

    // v1.4.152（用户需求）：章纲/细纲阶段也参考风格库与知识学习库书籍——剧情可借鉴
    // 但须改编融合，地名/势力名可直接沿用，人名严禁照搬（与骨架层同一套规则）。
    // 精简为书单+规则（完整写作经验分析只注入骨架一次，避免逐批 prompt 重复膨胀）
    const planRefTitles = [
      ...getKnowledgeByIds(knowledgeIds).map((k) => (k && k.title ? `《${String(k.title).slice(0, 30)}》` : '')),
      ...planStyles.map((s) => `《${String(s.name || '').slice(0, 30)}》`)
    ].filter(Boolean);
    const planChapterRefBlock = planRefTitles.length
      ? `\n\n【参考作品借鉴规则（风格库与知识学习库）】
可参考作品：${planRefTitles.join('、')}。
1. 剧情与桥段可借鉴，但必须改编融合——换场景载体/换因果链/换人物关系组合，事件序列不得原样照搬；
2. 地名、势力名可直接沿用；
3. 人名/尊号/称谓严禁照搬${planBorrowedNames.length ? '（见上方人物隔离铁律）' : ''}，本书角色一律原创命名；
4. 优先学习参考作品的节奏、冲突设置与场景组织方式，而非复述其情节。`
      : '';

    // v1.4.111 世界观规模量化：按目标章节数分档给出势力/角色/境界/分卷硬下限，
    // 灵感写明的位面/世界结构逐一展开（解决长篇方案规模塌缩）
    const planScaleBlock = buildPlanScaleBlock(target, conceptText || concept || '');
    if (planScaleBlock) {
      send({ type: 'status', message: `已按 ${target} 章体量注入世界观规模硬要求` });
    }

    // 阶段 1：作品骨架
    // 预算裁剪：防止系统提示词超限导致模型输出乱码/垃圾
    const sysContent = PLAN_SKELETON_SYSTEM + planBorrowedNamesBlock + planKnowledgeBlock + planSkillsBlock + planGenreBlock + planStyleBlock + planScaleBlock + (planConformityBlock ? `\n\n${planConformityBlock}` : '');
    const sysTokens = estimateTokens(sysContent);
    const budget = contextBudget(config);
    const trimmedSys = sysTokens > budget - estimateTokens(userPrompt) - 1024
      ? safeTruncateUtf8(sysContent, Math.max(2000, Math.floor((budget - estimateTokens(userPrompt) - 1024) * 1.5)))
      : sysContent;
    // v1.4.150 断点续跑：resume 且进度草稿有效（同目标章数、未完成、骨架已规范化）时
    // 跳过骨架生成与校验重试（上次已拿到），直接从断点批次继续规划章节
    let resumedChapters = null;
    let progSkeleton = null;
    if (resume) {
      const prog = getPlanProgress(novel.id);
      // v1.4.152 稀疏存档兼容：v1.4.152 起落盘为稀疏数组（null 洞=未规划），planned
      // 按实际章数算；旧稠密存档语义等同（对象占位章 truthy，计为已规划）
      const progPlanned = (prog && Array.isArray(prog.chapters)) ? prog.chapters.filter((c) => c && c.title).length : 0;
      if (prog && prog.target === target && Array.isArray(prog.chapters) && progPlanned < target && progPlanned > 0 && prog.skeleton) {
        resumedChapters = prog.chapters;
        progSkeleton = prog.skeleton;
        send({ type: 'status', message: `检测到上次进度（已规划 ${progPlanned}/${target} 章），跳过骨架，从中断处继续…` });
      } else {
        send({ type: 'status', message: '上次进度不存在或已过期，将从头生成完整方案…' });
      }
    }
    let skeleton = null;
    if (resumedChapters) {
      skeleton = progSkeleton;
    } else {
    let skeletonGenerated = await jsonFrom(
      [
        { role: 'system', content: trimmedSys },
        { role: 'user', content: userPrompt }
      ],
      '正在构思世界观、角色与剧情大纲…',
      skeletonMaxOut,
      { cap: skeletonMaxOut }
    );
    skeleton = skeletonGenerated;
    // 概念忠实度校验：骨架若违反灵感（身穿写成魂穿 / 没家人写成家族废物），重试一次
    // 逻辑自洽复核：设定与行为硬矛盾（高学历却不懂学问/工程师不会本行）一并进重试链路
    if (skeleton) {
      const violations = detectConceptViolations(conceptText, skeleton, getEnabledPluginPoisonRules());
      // v1.4.148 题材漂移校验：勾选题材不含灵异家族时，主角设定/方案整体
      // 出现阴差通灵类强特征词即判漂移（用户实报：勾玄幻生成灵异方案）
      const genreIssues = detectPlanGenreDrift(skeleton, [mainGenre, novel.checked_genres || ''].join(' '));
      const coherenceIssues = await checkPlanCoherence(skeleton, send, config);
      // v1.4.111 骨架人物名挪用校验：黑名单人名出现在角色表/关系网/世界观中即重试
      const skeletonStr = JSON.stringify(skeleton);
      const borrowedIssues = scanBorrowedNames(skeletonStr, planBorrowedNames)
        .slice(0, 6)
        .map((h) => `挪用参考作品人物名「${String(h.word).replace(/^挪用参考人物「|」$/g, '')}」——学习库人物严禁进入本书`);
      const allIssues = [...genreIssues, ...violations, ...coherenceIssues, ...borrowedIssues];
      // v1.5.17 Token 瘦身（用户实报"生成创作方案太耗 Token"）：硬违规（灵感违反/题材漂移/
      // 人名挪用）才触发整骨架重生成（一次 ~18K tokens）；逻辑自洽类软问题单独出现时
      // 只提示不重生成——用户可在方案生成后用「修改方案」修正
      const hardIssues = [...genreIssues, ...violations, ...borrowedIssues];
      if (hardIssues.length) {
        send({ type: `status`, message: `骨架问题：${allIssues.join('；')}，正在按灵感重生成…` });
        const retryPrompt = userPrompt + `\n\n【强制修正】上一次骨架存在以下问题：${allIssues.join('；')}。请严格按灵感重写方案，灵感中写明的主角身份、金手指、开篇钩子、卖点、前五章方向必须原样保留。方案负责把种子展开成全书，不得另换金手指或开局身份。角色设定与剧情行为必须自洽：角色的学识/技能/职业背景与其展现的能力必须匹配，穿越者的知识边界要写实（懂什么、不懂什么、为什么懂）。题材边界必须遵守：用户勾选的题材之外的元素（尤其未勾选的灵异/恐怖类设定）严禁进入金手指、主角身份与主线。`;
        const retry = await jsonFrom(
          [
            { role: 'system', content: trimmedSys },
            { role: 'user', content: retryPrompt }
          ],
          '正在按灵感重写骨架…',
          skeletonMaxOut,
          { cap: skeletonMaxOut }
        );
        if (retry) {
          const retryViolations = detectConceptViolations(conceptText, retry, getEnabledPluginPoisonRules());
          const retryGenre = detectPlanGenreDrift(retry, [mainGenre, novel.checked_genres || ''].join(' '));
          // v1.5.17：采纳判定聚焦硬违规，retry 不再跑 coherence 校验（省一次 LLM 调用）
          const retryBorrowed = scanBorrowedNames(JSON.stringify(retry), planBorrowedNames).length;
          if (retryViolations.length + retryGenre.length + retryBorrowed < hardIssues.length) {
            skeleton = retry;
            send({ type: 'status', message: '骨架已按灵感修正。' });
          } else if (borrowedIssues.length && !retryBorrowed && retryViolations.length + retryGenre.length === 0) {
            // 重试骨架清零了人物名挪用：即使其他问题数持平也采纳（人名隔离是硬性要求）
            skeleton = retry;
            send({ type: 'status', message: '骨架已按灵感修正（参考人物名已清除）。' });
          } else if (genreIssues.length && !retryGenre.length && retryViolations.length + retryBorrowed <= violations.length + borrowedIssues.length) {
            // v1.4.148 题材漂移清零：灵异元素已清除，其余问题未恶化即采纳（题材贴合是硬性要求）
            skeleton = retry;
            send({ type: 'status', message: '骨架已修正题材漂移（未勾选的灵异元素已清除）。' });
          }
        }
      } else if (coherenceIssues.length) {
        // v1.5.17：软问题单独出现——不触发 ~18K tokens 的整骨架重生成，仅提示
        send({ type: `status`, message: `骨架存在 ${coherenceIssues.length} 处逻辑自洽瑕疵（${String(coherenceIssues[0]).slice(0, 60)}…），已保留；生成后可用「修改方案」修正` });
      }
    }
    } // 断点续跑：resumedChapters 分支跳过骨架生成与校验，直接用进度草稿的骨架
    if (!skeleton) {
      // 骨架降级：基于用户输入生成基础骨架（临时书名，供占位，后续可用「修改方案」完善）
      send({ type: 'status', message: '骨架多次解析失败，已生成基础骨架（临时书名）…' });
      const fallbackTitle = (concept || '').trim().slice(0, 12) || '未命名小说';
      skeleton = {
        title: fallbackTitle,
        genre: genre || novel.genre || '通用',
        world_view: '（待补充）',
        outline: concept || '（待补充）',
        characters: [],
        relationships: [],
        chapters: []
      };
      send({ type: 'status', message: '已生成基础骨架，继续规划章节…（提示：当前书名为临时占位，可生成后用「修改方案」让 AI 重拟书名与设定）' });
    }
    send({ type: 'progress', progress: 30, message: '骨架已生成，正在规划章节…' });
    updateJob(job.id, { progress: 30, stream_cursor: '骨架已生成，正在规划章节…' });

    // 阶段 2：章节规划（v1.4.152 按卷分段并发：段内串行保剧情连贯——前情/上批钩子兑现链
    // 完整；段间并行提速——用户实报 1000+ 章串行 50+ 批 5 小时未完。骨架卷划分连续
    // 覆盖 [1..target] 时按卷分段并发（最多 3 路），否则退单段串行（等价旧行为）
    const normPlanCh = (c) => {
      const n = Number(c?.intensity);
      return { title: String(c?.title || `第?章`), summary: String(c?.summary || ''), emotion: String(c?.emotion || ''), arc_hint: String(c?.arc_hint || ''), hook: String(c?.hook || ''), intensity: Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n) : 3 };
    };
    const skeletonChapters = Array.isArray(skeleton.chapters)
      ? skeleton.chapters.filter((c) => c && c.title).map(normPlanCh)
      : [];
    // 全局稀疏数组按章号定位写入（并发段各写各区间互不干扰；null 洞收尾统一占位补齐保编号连续）
    const allChapters = new Array(target).fill(null);
    skeletonChapters.slice(0, target).forEach((c, i) => { allChapters[i] = c; });
    // v1.4.150 断点续跑：resume 时已规划章节从进度草稿恢复（骨架自带章节也在草稿里），
    // 从断点批次继续。稀疏存档（v1.4.152 起）按编号恢复；旧稠密存档同编号语义兼容
    (resumedChapters || []).forEach((c, i) => { if (i < target && c && c.title) allChapters[i] = normPlanCh(c); });
    const plannedCount = () => allChapters.filter(Boolean).length;
    const brief = buildSkeletonBrief(skeleton);
    // v1.5.17 Token 瘦身：细纲批用精简版骨架上下文（完整 brief 只留给分章批）
    const briefLite = (fromCh, toCh) => buildSkeletonBriefLite(skeleton, fromCh, toCh);
    if (resumedChapters) {
      const pct = 30 + Math.round((plannedCount() / target) * 65);
      send({ type: 'progress', progress: pct, message: `已恢复 ${plannedCount()}/${target} 章，继续规划…` });
    }

    if (plannedCount() < target) {
      // 全新生成（非断点续跑）时旧进度作废；断点续跑时进度就是本轮的来源，保留由每批更新
      // v1.5.16：作废前先备份——本轮若中途失败（402/断网），catch 里把更完整的旧进度
      // 还原回来（旧版前端无确认弹窗直接从头时，50 章进度被立即销毁的丢钱事故不再重演）
      if (!resumedChapters) { try { backupPlanProgress(novel.id); } catch { /* ignore */ } deletePlanProgress(novel.id); }
      let consecutiveFallbacks = 0;
      const MAX_CONSECUTIVE_FALLBACKS = 3;

      // 规划一个编号区间：输出覆盖率 ≥80% 即接受（尾部缺号补占位保持编号对齐）；
      // 覆盖不足且区间较大时拆成两半各重试一次（批越小输出越短，截断/漏号概率大幅下降），仍失败返回 null 由调用方占位降级
      // v1.4.152 并发中止标志：停滞/时限/连续降级时任一段置位，其余段剩余占位收尾
      let abortAll = false;
      // 切段：骨架卷划分连续覆盖 [1..target] 才按卷分段（段=卷，段间天然边界），
      // 覆盖有洞/重叠/超界/无卷信息一律退单段（等价旧串行行为，安全兜底）
      const planVolItems = Array.isArray(skeleton.volumes) ? skeleton.volumes : [];
      const planSegments = (() => {
        const single = [{ start: 1, end: target, vol: null, prevVol: null }];
        const rs = planVolItems
          .map((v) => ({ v, r: String(v?.chapter_range || '').match(/(\d+)\s*[-—~至到]\s*(\d+)/) }))
          .map((x) => (x.r ? { v: x.v, s: Number(x.r[1]), e: Number(x.r[2]) } : null))
          .filter((x) => x && x.s >= 1 && x.e >= x.s);
        if (!rs.length) return single;
        rs.sort((a, b) => a.s - b.s || a.e - b.e);
        const segs = [];
        let cursor = 1;
        for (const x of rs) {
          if (x.s > cursor) return single; // 有洞或重叠：弃用卷划分
          const s = Math.max(1, x.s);
          const e = Math.min(target, x.e);
          if (e < s) return single;
          segs.push({ start: s, end: e, vol: x.v, prevVol: null });
          cursor = e + 1;
        }
        if (cursor <= target) return single; // 卷划分没盖到 target
        return segs.map((sg, i) => (i > 0 ? { ...sg, prevVol: segs[i - 1].vol } : sg));
      })();
      const PLAN_CONCURRENCY = Math.min(3, planSegments.length);
      if (planSegments.length > 1) {
        send({ type: 'status', message: `骨架分 ${planSegments.length} 卷，将 ${PLAN_CONCURRENCY} 路并行规划章节（段内保持剧情连贯）…` });
      }
      // v1.4.152 段化并发签名：segChapters=段内稠密数组（编号 segStart..segStart+len-1，
      // 段内串行保前情/钩子链完整）；prevVol=上一卷骨架信息（跨卷边界衔接用骨架卷末钩子
      // 替代真实前情——并行时上一段可能尚未完成）；segVol=本批所属卷；segEnd=段末编号
      const planRange = async (s, e, segChapters, segStart, prevVol, segVol, segEnd, depth = 0) => {
        const size = e - s + 1;
        // 批次连续性：把段内已规划的最近章节概要作为前情传给本批，防止批次间剧情脱节/重复
        const prevTail = segChapters.slice(-6);
        const prevBlock = prevTail.length
          ? prevTail.map((c, i) => `第${segStart + segChapters.length - prevTail.length + i}章「${c.title}」：${c.summary}`).join('\n')
          : (prevVol
            ? `（跨卷衔接：上一卷「${String(prevVol.name || '').slice(0, 30)}」以「${String(prevVol.end_hook || '（未指定卷末钩子）').slice(0, 60)}」收束，上一卷目标：${String(prevVol.goal || '').slice(0, 60)}。本卷从第 ${s} 章开始，开头必须自然承接上一卷的卷末悬念并兑现它）`
            : '');
        // 批间衔接增强（v1.4.106 A6）：上批最后两章的结尾钩子单列（钩子必须被下一章开头兑现），
        // 加上伏笔台账中"应埋未埋"项，防止跨批丢伏笔
        const lastTwo = prevTail.slice(-2);
        const prevHooks = lastTwo.length
          ? lastTwo.map((c, i) => `第${segStart + segChapters.length - lastTwo.length + i}章「${c.title}」结尾钩子：${c.hook || '（未给出）'}`).join('\n')
          : (prevVol && !prevTail.length ? `上一卷卷末钩子（本批第一章开头必须自然承接兑现）：${String(prevVol.end_hook || '（未给出）').slice(0, 60)}` : '');
        const ledgerItems = Array.isArray(skeleton.foreshadow_ledger) ? skeleton.foreshadow_ledger : [];
        const dueLedger = ledgerItems.filter((f) => {
          const m = String(f?.plant || '').match(/第(\d+)章/);
          return m && Number(m[1]) >= s - 3 && Number(m[1]) <= e;
        }).slice(0, 5);
        const ledgerBlock = dueLedger.length
          ? `\n\n【伏笔台账任务（本章批必须落实的埋设项，来自方案伏笔台账）】\n${dueLedger.map((f) => `- 「${String(f.item || '').slice(0, 80)}」应在 ${String(f.plant || '').slice(0, 40)} 埋设（后续 ${String(f.payoff || '').slice(0, 40)} 回收），请在对应章节的 arc_hint 或概要中体现埋设动作`).join('\n')}`
          : '';
        // v1.4.107 C5：本批所属卷注入——让每一批章节规划知道自己在哪一卷、靠什么追读引擎推进
        // （v1.4.152 段化后段=卷，本批所属卷由段直接提供）
        const volumeBlock = segVol
          ? `\n\n【本批所属卷：${String(segVol.name || '').slice(0, 30)}】\n本卷目标：${String(segVol.goal || '').slice(0, 60)}\n本卷追读引擎：${String(segVol.page_turner || '（未指定，按升级线推进）').slice(0, 60)}\n本卷卷末钩子（若本批含卷末章节，概要须落在它附近）：${String(segVol.end_hook || '（未指定）').slice(0, 60)}`
          : '';
        const batch = await jsonFrom(
          [
            { role: 'system', content: PLAN_CHAPTERS_SYSTEM + planBorrowedNamesBlock + planChapterRefBlock },
            { role: 'user', content: `${conceptRule}

${existingBlock ? `${existingBlock}\n` : ''}作品骨架：
${brief}

计划章节数：${target} 章。
请规划第 ${s} 至第 ${e} 章的标题与剧情概要（共 ${size} 章），必须完整覆盖此编号范围。

【当前规划所处全书阶段】
本批覆盖第 ${s}-${e} 章，全书 ${target} 章，对应阶段：${chapterStageLabel(s, target)}。规划时应让剧情节奏符合该阶段（开篇直接抛出钩子、中期渐紧、高潮高密度、终局收束）。

【前情（此前已规划的章节，剧情必须自然承接，不得与之重复或冲突）】
${prevBlock || '（无，这是开头章节）'}

${prevHooks ? `【上批结尾钩子（本批第一章开头必须自然兑现这些钩子，不得无视）】\n${prevHooks}\n` : ''}
第 ${s} 章紧接前情结尾继续推进。每章必须给出 intensity（1-5 冲突强度，与概要内容匹配，整批有起伏曲线）。${ledgerBlock}${volumeBlock}` }
          ],
          `正在规划章节 ${s}-${e}（已完成 ${plannedCount()}/${target}）…`,
          chapterMaxOut,
          { cap: 16384 }
        );
        const list = Array.isArray(batch) ? batch : (Array.isArray(batch?.chapters) ? batch.chapters : []);
        const intensityVal = (c) => {
          const n = Number(c?.intensity);
          return Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n) : 3;
        };
        const clean = list
          .filter((c) => c && (c.title || c.summary))
          .map((c, i) => ({
            title: String(c.title || `第${s + i}章`),
            summary: String(c.summary || ''),
            emotion: String(c.emotion || ''),
            arc_hint: String(c.arc_hint || ''),
            hook: String(c.hook || ''),
            intensity: intensityVal(c)
          }));
        if (clean.length >= Math.ceil(size * 0.8)) {
          const out = clean.slice(0, size);
          // v1.4.150 尾部缺号补占位只限最后一批（覆盖到 target）：模型每批偶发少给
          // 1-4 章，中间批次直接占位会让全书散布"（自动生成占位）"章（用户实报：
          // 中间漏掉几章没生成）。非最后批返回实际产出数，调用方按实际数推进起点，
          // 缺的编号自然并入下一批重新生成。
          // （v1.4.152 段化并发：占位限定段末批——缺号若不补会留 null 洞导致编号错位，
          // 段边界=卷边界，卷末少量占位可接受且可后续修订）
          if (e >= segEnd) {
            for (let k = s + out.length; k <= e; k++) {
              out.push({ title: `第${k}章`, summary: '（自动生成占位）根据大纲推进剧情，具体内容在创作时补充。', emotion: '', arc_hint: '', hook: '', intensity: 3 });
            }
          }
          return out;
        }
        if (size > 10 && depth < 1) {
          const mid = s + Math.ceil(size / 2) - 1;
          send({ type: 'status', message: `第 ${s}-${e} 章规划输出不完整（收到 ${clean.length}/${size}），拆分为 ${s}-${mid} / ${mid + 1}-${e} 两批重试…` });
          const a = await planRange(s, mid, segChapters, segStart, prevVol, segVol, segEnd, depth + 1);
          const b = await planRange(mid + 1, e, segChapters, segStart, prevVol, segVol, segEnd, depth + 1);
          // v1.4.150 拆分重试漏段修复（用户实报：中间漏掉几章没生成）：
          // a 段失败 b 段成功时旧逻辑只返回 b 段——s..mid 整段丢失、后续编号全部
          // 错位。任一段成功即返回，失败段用占位补齐保持编号对齐
          if ((a && a.length) || (b && b.length)) {
            const aOut = (a && a.length) ? a : generateFallbackChapters(s, mid, brief);
            const bOut = (b && b.length) ? b : generateFallbackChapters(mid + 1, e, brief);
            return [...aOut, ...bOut];
          }
        }
        return null;
      };

      // 段内剩余统一占位填充（中止/降级路径）：只填 null 洞保编号对齐
      const fillSegmentTail = (from, segEnd) => {
        for (let k = from; k <= segEnd; k++) {
          if (!allChapters[k - 1]) allChapters[k - 1] = generateFallbackChapters(k, k, brief)[0];
        }
      };
      // v1.4.152 按卷分段并发主循环：runSegment 处理一个卷段（段内串行保连贯），
      // runPool 以 PLAN_CONCURRENCY 路并发消费段队列（单段时等价旧串行行为）
      const runSegment = async (sg) => {
        const { start: segStart, end: segEnd, vol: segVol, prevVol } = sg;
        // 段内稠密数组：resume 时恢复段内已有连续前缀（骨架章+进度草稿已按编号填入全局数组）
        const segChapters = [];
        let s = segStart;
        while (s <= segEnd && allChapters[s - 1]) { segChapters.push(allChapters[s - 1]); s++; }
        while (s <= segEnd) {
          if (abortAll) { fillSegmentTail(s, segEnd); break; }
          if (isPlanOverdue()) {
            if (!abortAll) { abortAll = true; send({ type: 'status', message: '方案生成已到整体时限，剩余章节已用占位补齐，生成完成后可手动完善。' }); }
            fillSegmentTail(s, segEnd);
            break;
          }
          if (isPlanStalled()) {
            if (!abortAll) { abortAll = true; send({ type: 'status', message: `方案生成已连续 ${Math.round(PLAN_STALL_MS / 60000)} 分钟无进展，剩余章节已用占位补齐，生成完成后可手动完善。` }); }
            fillSegmentTail(s, segEnd);
            break;
          }
          const batchEnd = Math.min(segEnd, s + PLAN_BATCH - 1);

          const got = await planRange(s, batchEnd, segChapters, segStart, prevVol, segVol, segEnd);
          if (!got || !got.length) {
            // 降级：生成占位章节，不中断
            consecutiveFallbacks++;
            send({ type: 'status', message: `章节规划（${s}-${batchEnd}）多轮重试仍失败，已自动生成占位章节（降级 ${consecutiveFallbacks}/${MAX_CONSECUTIVE_FALLBACKS}）。` });
            const fallback = generateFallbackChapters(s, batchEnd, brief);
            fallback.forEach((c, i) => { allChapters[s + i - 1] = c; });
            segChapters.push(...fallback);

            if (consecutiveFallbacks >= MAX_CONSECUTIVE_FALLBACKS) {
              send({ type: 'status', message: '连续 3 批降级，剩余章节将全部使用占位生成。建议生成完成后用修订功能补充。' });
              abortAll = true;
              fillSegmentTail(batchEnd + 1, segEnd);
              break;
            }
          } else {
            consecutiveFallbacks = 0; // 成功则重置
            // 段内批次按编号写入全局稀疏数组（段区间互不重叠，无竞态）
            got.forEach((c, i) => { if (!allChapters[s + i - 1]) allChapters[s + i - 1] = c; });
            segChapters.push(...got);
            planLastProgressAt = Date.now(); // 批次成功即视为有进展，重置停滞计时
          }

          // v1.4.150 批次起点按实际产出数推进（非整段跳过）：批次少给几章时（接受路径
          // 不占位返回实际数），缺的编号并入下一批范围重新生成，全书编号连续且无占位洞。
          // 失败降级路径 push 的是整段占位，起点跳到本段末尾。
          s = (got && got.length) ? s + got.length : batchEnd + 1;
          const pct = 30 + Math.round((plannedCount() / target) * 65);
          send({ type: 'progress', progress: pct, message: `已规划 ${plannedCount()}/${target} 章` });
          updateJob(job.id, { progress: pct, word_count: plannedCount(), stream_cursor: `已规划 ${plannedCount()}/${target} 章` });
          // v1.4.150 断点续跑：每批成功即落盘骨架+已规划章节（骨架在首批前也存一次），
          // 中断（断网/超时/余额耗尽/退出应用）后重新生成可从断点批次继续
          // （better-sqlite3 同步写，并发段落盘天然不交错）
          try { savePlanProgress(novel.id, skeleton, allChapters, target); } catch { /* 落盘失败不阻塞 */ }
        }
      };
      const runPool = async (items, limit, worker) => {
        let idx = 0;
        await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
          while (idx < items.length) {
            const it = items[idx++];
            await worker(it);
          }
        }));
      };
      await runPool(planSegments, PLAN_CONCURRENCY, runSegment);
      // 收尾：中止/降级残留的 null 洞统一占位补齐（保章号连续，可后续修订），
      // 并落盘最终章节集——下次续跑直接从此处继续
      let hadGap = false;
      for (let k = 0; k < target; k++) {
        if (!allChapters[k]) { allChapters[k] = generateFallbackChapters(k + 1, k + 1, brief)[0]; hadGap = true; }
      }
      if (hadGap) send({ type: 'status', message: '部分章节用占位补齐（可生成完成后用修订功能补充）。' });
      try { savePlanProgress(novel.id, skeleton, allChapters, target); } catch { /* ignore */ }
    }

    const plan = { ...skeleton, chapters: allChapters.slice(0, target) };

    // 开篇合理性校验（源头治理）：第1-3章概要含中后期里程碑 = 正文按概要写也会快进
    // （如"第31章的剧情出现在第1章"）。命中则带修正要求重写该章概要，一次机会
    for (let i = 0; i < Math.min(3, plan.chapters.length); i++) {
      const ch = plan.chapters[i];
      const blob = `${ch.title} ${ch.summary} ${ch.hook || ''} ${ch.arc_hint || ''}`;
      const hits = scanLateMilestones(blob);
      if (!hits.length) continue;
      send({ type: 'status', message: `第 ${i + 1} 章概要含中后期剧情（${hits[0].label}），正在重写开篇…` });
      try {
        const fixRes = await jsonFrom(
          [
            { role: 'system', content: PLAN_CHAPTERS_SYSTEM + planBorrowedNamesBlock + planChapterRefBlock },
            { role: 'user', content: `${conceptRule}\n\n作品骨架：\n${brief}\n\n【强制修正】下面是第 ${i + 1} 章的章节规划，但它包含了只应在数十章后出现的中后期里程碑剧情（${hits.map((h) => h.label).join('、')}：${hits.map((h) => h.hit).join('；')}）。开篇章节必须写主角的初始处境：初入新世界、实力低微、初步冲突与生存压力，把中后期里程碑从本章删除，只保留符合开篇节奏的内容。\n\n原章节规划：\n${JSON.stringify({ [i + 1]: { title: ch.title, summary: ch.summary, emotion: ch.emotion, arc_hint: ch.arc_hint, hook: ch.hook } }, null, 2)}\n\n请重写第 ${i + 1} 章的规划，JSON 键为章节号"${i + 1}"，字段保持 title/summary/emotion/arc_hint/hook。` }
          ],
          `正在重写第 ${i + 1} 章开篇规划…`,
          skeletonMaxOut,
          { maxAttempts: 3, cap: skeletonMaxOut }
        );
        const fixed = fixRes && typeof fixRes === 'object' ? (fixRes[String(i + 1)] || Object.values(fixRes).find((v) => v && typeof v === 'object' && v.summary)) : null;
        if (fixed && fixed.summary) {
          plan.chapters[i].title = String(fixed.title || ch.title);
          plan.chapters[i].summary = String(fixed.summary);
          if (fixed.emotion) plan.chapters[i].emotion = String(fixed.emotion);
          if (fixed.arc_hint) plan.chapters[i].arc_hint = String(fixed.arc_hint);
          if (fixed.hook) plan.chapters[i].hook = String(fixed.hook);
          if (fixed.intensity != null) {
            const n = Number(fixed.intensity);
            if (Number.isFinite(n) && n >= 1 && n <= 5) plan.chapters[i].intensity = Math.round(n);
          }
        }
      } catch { /* 重写失败保留原概要（正文层还有规则+LLM 双重快进检测兜底） */ }
    }

    // 细纲延后生成（方案提速的关键）：细纲是 ceil(章节数/5)/并发5 轮串行批调用，
    // 占方案总时长 30-50%，网关抖动时更甚。方案主体（骨架/章节/开篇修正）完成即落库
    // 交付，细纲转后台异步补——正文生成有运行时细纲兜底（生成后落库），细纲面板
    // 支持手动补生成，后台失败不影响用户开始创作。
    const runBeatsBackground = async () => {
      const bgDeadline = Date.now() + 90 * 60 * 1000; // 后台自有 90 分钟时限，防无限跑
      const beatsByIndex = new Map(); // 批间衔接用（后台模式替代内存 plan.chapters[i].beats）
      // v1.4.160（审查 #7）：恢复快照落盘——进程退出/更新重启后启动时可续跑剩余章
      // （逐章 beats 本就落库，快照只为重建生成上下文；全部完成才清 KV）
      saveBeatsResume(novel.id, {
        chapters: plan.chapters.map((ch) => ({ title: ch.title, summary: ch.summary, emotion: ch.emotion, arc_hint: ch.arc_hint, hook: ch.hook })),
        // v1.5.17 Token 瘦身：快照存精简骨架数据（续跑按批重建卷定位上下文），旧快照完整 brief 仍兼容可读
        conceptRule,
        skeletonLite: {
          title: skeleton.title, genre: skeleton.genre,
          world_view: String(skeleton.world_view || '').slice(0, 200),
          outline: String(skeleton.outline || '').slice(0, 300),
          characters: (Array.isArray(skeleton.characters) ? skeleton.characters : []).slice(0, 20).map((c) => ({ name: c.name, role_type: c.role_type })),
          relationships: (Array.isArray(skeleton.relationships) ? skeleton.relationships : []).slice(0, 20).map((r) => ({ a: r.a, relation_type: r.relation_type, b: r.b })),
          volumes: Array.isArray(skeleton.volumes) ? skeleton.volumes : []
        },
        borrowedNamesBlock: planBorrowedNamesBlock,
        chapterRefBlock: planChapterRefBlock,
        maxOut: skeletonMaxOut,
        noFamily: !!(conceptText && analyzeConceptConstraints(conceptText).noFamily),
        // v1.4.161 毒点 flags 预计算：续跑版直接用（conceptRule 是格式化禁令文本，
        // 否定语境检测须用用户原文 conceptText）
        noRebirth: !!(conceptText && analyzeConceptConstraints(conceptText).noRebirth),
        noCuckold: !!(conceptText && analyzeConceptConstraints(conceptText).noCuckold)
      });
      try {
      const BEATS_BATCH = 5;
      const BEATS_CONCURRENCY = 5; // 并发批数（= 同时进行的 LLM 请求数）
      const batches = [];
      for (let batchStart = 0; batchStart < plan.chapters.length; batchStart += BEATS_BATCH) {
        const batchEnd = Math.min(batchStart + BEATS_BATCH, plan.chapters.length);
        const batch = plan.chapters.slice(batchStart, batchEnd);
        const beatsReq = {};
        batch.forEach((ch, i) => {
          const idx = batchStart + i + 1;
          beatsReq[idx] = { title: ch.title, summary: ch.summary, emotion: ch.emotion, arc_hint: ch.arc_hint, hook: ch.hook };
        });
        // v1.4.152 修复批间衔接失效：userContent 原在入队时固化，此时 beatsByIndex
        // 尚空（前批未跑），prevTails 永远取不到值——挪到 runBatch 执行时构造，
        // 尽力拿到已完成前批的末拍（块间串行时块首可稳定拿到前块末拍）
        batches.push({ batchStart, batchEnd, beatsReq });
      }
      const runBatch = async (b) => {
        // 批间衔接：前一批各章的结尾一拍传给后批，防止场景断链（批间上下文断层导致细纲剧情跳跃）
        const prevBatch = b.batchStart > 0 ? plan.chapters.slice(Math.max(0, b.batchStart - BEATS_BATCH), b.batchStart) : [];
        const prevTails = prevBatch.map((c, i) => {
          const pIdx = b.batchStart - prevBatch.length + i + 1;
          const bt = beatsByIndex.get(pIdx);
          const action = bt ? String(bt.action || bt.content || bt.desc || '').slice(0, 60) : '';
          return action ? `第${pIdx}章末拍：${action}` : '';
        }).filter(Boolean).join('\n');
        const userContent = `${conceptRule}\n\n作品骨架（精简版）：\n${briefLite(b.batchStart + 1, b.batchEnd)}\n\n请为第 ${b.batchStart + 1} 至第 ${b.batchEnd} 章生成细纲（场景级 beat），每章 3-6 个场景。${prevTails ? `\n\n【前批细纲结尾（本批第 ${b.batchStart + 1} 章的场景应自然承接这些末拍，不得凭空跳跃）】\n${prevTails}` : ''}\n\n各章信息：\n${JSON.stringify(b.beatsReq, null, 2)}`;
        // 每批最多重试 3 次，失败再整批补试一次；正文创作时按大纲兜底
        let beatsRes = await jsonFrom(
          [
            { role: 'system', content: PLAN_BEATS_SYSTEM + planBorrowedNamesBlock + planChapterRefBlock + buildEmotionPoisonBlock(getEnabledPluginPoisonRules()) },
            { role: 'user', content: userContent }
          ],
          `正在生成细纲（第 ${b.batchStart + 1}-${b.batchEnd} 章）…（后台）`,
          skeletonMaxOut,
          { maxAttempts: 3, cap: skeletonMaxOut }
        );
        // 无家人约束校验：细纲给主角安排在世亲人则带修正提示重试一次（细纲错则正文必错，源头拦截成本最低）
        if (beatsRes && typeof beatsRes === 'object' && analyzeConceptConstraints(conceptText).noFamily) {
          const blobText = JSON.stringify(beatsRes);
          const badKin = detectKinMentions(blobText, 2);
          if (badKin.length) {
            const retryRes = await jsonFrom(
              [
                { role: 'system', content: PLAN_BEATS_SYSTEM + planBorrowedNamesBlock + planChapterRefBlock + buildEmotionPoisonBlock(getEnabledPluginPoisonRules()) },
                { role: 'user', content: `${userContent}\n\n【强制修正】上一版细纲违反了灵感约束：灵感明确写主角没有家人，细纲却安排了在世亲人（如：${badKin.join('；')}）。灵感说没有家人就是孤身一人，严禁编造主角的爹/娘/爷爷等血亲登场；需要长辈角色时只能是后遇的雇主/师者/路人，或以已故/失踪背景交代。请重写本批细纲。` }
              ],
              `细纲违反无家人约束，正在重试（第 ${b.batchStart + 1}-${b.batchEnd} 章）…（后台）`,
              skeletonMaxOut,
              { maxAttempts: 2, cap: skeletonMaxOut }
            );
            if (retryRes && typeof retryRes === 'object') beatsRes = retryRes;
          }
        }
        // v1.4.161 毒点约束校验（用户实报：灵感明令"不要转世重生"，细纲/人物背景仍写前世轮回）：
        // 细纲层拦截成本最低——细纲含毒点词/模式即带修正提示重试一次
        if (beatsRes && typeof beatsRes === 'object') {
          const flags161 = analyzeConceptConstraints(conceptText);
          const blob161 = JSON.stringify(beatsRes);
          const poisonFix = [];
          if (flags161.noRebirth) {
            const rb = blob161.match(new RegExp(REBIRTH_TROPE_RE, 'g'));
            if (rb && rb.length) poisonFix.push(`灵感明令禁止转世重生设定，细纲却出现（${[...new Set(rb)].slice(0, 5).join('、')}）——主角必须当世新生，前世/轮回/万古前等设定全部删除重写`);
          }
          if (flags161.noCuckold) {
            const ck = CUCKOLD_TROPE_RE.map((re) => (blob161.match(re) || [])[0]).filter(Boolean);
            if (ck.length) poisonFix.push(`灵感明令拒绝绿帽毒点，细纲却出现女主情感指向第三者（如：${[...new Set(ck)].slice(0, 2).join('；')}）——女主情感归属必须唯一指向主角，旧爱/未婚夫/等待归来类情感占位全部删除重写`);
          }
          // v1.4.162 全局铁律：女主亲密异性关系（不依赖 flags，句内含主角指称放行）
          {
            const exempt161 = new RegExp(PROTAG_EXEMPT_SRC);
            const iHits161 = [];
            for (const re161 of FEMALE_INTIMATE_TROPE_RE) {
              for (const m161 of blob161.match(new RegExp(re161, 'g')) || []) {
                if (!exempt161.test(m161)) iHits161.push(m161);
              }
            }
            if (iHits161.length) poisonFix.push(`作者明令禁止女主亲密异性关系，细纲却出现（如：${[...new Set(iHits161)].slice(0, 2).map((x) => String(x).slice(0, 40)).join('；')}）——女主的故交/挚友/青梅竹马/念念不忘对象只能是主角或女性，亲密异性关系全部删除重写`);
          }
          // v1.5.15 全局铁律：主角形态毒点（魂穿/夺舍/重生，不依赖灵感 flags）
          {
            const formHits = blob161.match(new RegExp(PROTAG_FORM_TROPE_RE, 'g')) || [];
            if (formHits.length) poisonFix.push(`作者明令全局禁止魂穿/夺舍/重生设定，细纲却出现（如：${[...new Set(formHits)].slice(0, 3).join('；')}）——穿越只能是身穿（自己的肉身+记忆），主角身份自己挣，删除魂穿/占据原主/回到过去重来等全部形态后重写`);
          }
          if (poisonFix.length) {
            const poisonRetry = await jsonFrom(
              [
                { role: 'system', content: PLAN_BEATS_SYSTEM + planBorrowedNamesBlock + planChapterRefBlock + buildPoisonBanBlock(conceptText, getEnabledPluginPoisonRules()) + buildEmotionPoisonBlock(getEnabledPluginPoisonRules()) },
                { role: 'user', content: `${userContent}\n\n【强制修正】上一版细纲违反了灵感毒点禁令：\n${poisonFix.map((x, i) => `${i + 1}. ${x}`).join('\n')}。请重写本批细纲，逐条消除上述违规。` }
              ],
              `细纲违反毒点禁令，正在重试（第 ${b.batchStart + 1}-${b.batchEnd} 章）…（后台）`,
              skeletonMaxOut,
              { maxAttempts: 2, cap: skeletonMaxOut }
            );
            // v1.4.162 复扫：重试版仍含毒点/亲密异性关系则不采纳（宁缺勿毒，正文按大纲兜底）
            if (poisonRetry && typeof poisonRetry === 'object') {
              const blobR162 = JSON.stringify(poisonRetry);
              const rbR162 = flags161.noRebirth && (blobR162.match(new RegExp(REBIRTH_TROPE_RE, 'g')) || []).length > 0;
              const exemptR162 = new RegExp(PROTAG_EXEMPT_SRC);
              const iR162 = [];
              for (const reR162 of FEMALE_INTIMATE_TROPE_RE) {
                for (const mR162 of blobR162.match(new RegExp(reR162, 'g')) || []) {
                  if (!exemptR162.test(mR162)) iR162.push(mR162);
                }
              }
              if (!rbR162 && !iR162.length) beatsRes = poisonRetry;
            }
          }
        }
        if (beatsRes && typeof beatsRes === 'object') {
          // key 归一化匹配：模型返回的章号 key 形态多样（"1"/1/"第1章"/"chapter 1"），
          // 统一提取数字后再匹配；若整体包了一层（如 {chapters:{...}}）则下钻一层；
          // 归一化后仍对不上但值都是数组且数量足够时，按批内顺序兜底对应
          let pool = beatsRes;
          const poolKeys = Object.keys(pool);
          if (!poolKeys.some((k) => /\d/.test(k)) && poolKeys.length === 1 && typeof pool[poolKeys[0]] === 'object' && pool[poolKeys[0]] !== null) {
            pool = pool[poolKeys[0]];
          }
          const numFromKey = (k) => { const m = String(k).match(/\d+/); return m ? Number(m[0]) : null; };
          const matched = new Set();
          for (let i = b.batchStart; i < b.batchEnd; i++) {
            const idx = i + 1;
            let chBeats = null;
            for (const k of Object.keys(pool)) {
              if (numFromKey(k) === idx) { const v = pool[k]; if (Array.isArray(v) && v.length) chBeats = v; break; }
            }
            if (!chBeats) {
              // 顺序兜底：值全为数组且个数不小于批内章数时，按出现顺序对齐
              const arrVals = Object.values(pool).filter((v) => Array.isArray(v) && v.length);
              if (arrVals.length >= (b.batchEnd - b.batchStart) && Object.keys(pool).every((k) => Array.isArray(pool[k]))) {
                chBeats = arrVals[i - b.batchStart];
              }
            }
            if (Array.isArray(chBeats) && chBeats.length) {
              beatsByIndex.set(idx, chBeats);
              // 直接落库：applyPlan 已把章节行写入（beats 为空），按章节号更新
              try {
                const row = db.prepare('SELECT id FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novel.id, idx);
                if (row) db.prepare('UPDATE chapters SET beats = ? WHERE id = ?').run(JSON.stringify(chBeats), row.id);
              } catch { /* 落库失败不阻塞其余章节 */ }
              matched.add(idx);
            }
          }
          // 批内一章都没匹配上且模型明明返回了内容：输出告警便于诊断
          if (!matched.size && Object.keys(pool).length) {
            console.warn(`[plan] 后台细纲批次 ${b.batchStart + 1}-${b.batchEnd} key 匹配失败，模型返回 keys: ${Object.keys(pool).slice(0, 8).join(',')}`);
          }
        }
      };
      for (let i = 0; i < batches.length; i += BEATS_CONCURRENCY) {
        if (Date.now() > bgDeadline) {
          console.warn('[plan] 后台细纲到时限，剩余批次跳过（正文创作时会按大纲现场生成场景）');
          break;
        }
        const slice = batches.slice(i, i + BEATS_CONCURRENCY);
        await Promise.allSettled(slice.map(runBatch));
      }
      console.log(`[plan] 后台细纲完成：${beatsByIndex.size}/${plan.chapters.length} 章`);
      // v1.4.160（审查 #7）：全部章完成才清快照；有遗留（时限/失败）保留待启动续跑
      if (beatsByIndex.size >= plan.chapters.length) clearBeatsResume(novel.id);
      else console.warn(`[plan] 后台细纲未全部完成，快照保留（服务重启后自动续跑剩余章）`);
      } catch (e) {
        console.warn('[plan] 后台细纲生成失败（正文创作时按章兜底）:', e?.message || e);
      }
    };

    send({ type: 'progress', progress: 96, message: '正在应用方案到小说…' });
    const result = await applyPlan(novel, plan, { words, target, concept, existingIndices: existingChapters.map((e) => e.index) });
    // intensity 曲线平衡校验（v1.4.107 C14）：全本强度曲线应围绕 3 起伏（均值 2.6-3.5、
    // 且既有高潮也有低谷）；失衡时提示用户修订方案，不阻塞交付
    try {
      const intensities = (result.chapters || []).map((c) => Number(c.intensity) || 0).filter((v) => v > 0);
      if (intensities.length >= 10) {
        const avg = intensities.reduce((a, b) => a + b, 0) / intensities.length;
        const highs = intensities.filter((v) => v >= 4).length;
        const lows = intensities.filter((v) => v <= 2).length;
        if (avg > 3.6) {
          send({ type: 'status', message: `强度曲线提示：全本平均强度 ${avg.toFixed(1)}（偏高）。通篇高潮会让读者疲劳，建议用「调整方案」让部分章节降为铺垫章（强度 2），高潮章才有分量` });
        } else if (avg < 2.4 || highs === 0 || lows === 0) {
          send({ type: 'status', message: `强度曲线提示：全本平均强度 ${avg.toFixed(1)}，高潮章 ${highs} 个、低谷章 ${lows} 个（${highs === 0 ? '缺少高潮章' : lows === 0 ? '缺少铺垫章' : '曲线平坦'}）。建议用「调整方案」重新分配章节强度，让节奏有起有伏` });
        }
      }
    } catch { /* 曲线校验失败不阻塞 */ }
    // v1.4.150 断点续跑：方案已应用落库，进度草稿使命完成，清掉
    try { deletePlanProgress(novel.id); } catch { /* ignore */ }
    // v1.5.16：本轮成功，旧进度备份失去意义，一并清
    try { deletePlanProgressBackup(novel.id); } catch { /* ignore */ }
    send({ type: 'progress', progress: 100, message: `方案生成完成（细纲后台生成中，稍后自动出现）${result.preserved_chapters ? `；已保留 ${result.preserved_chapters} 章已有正文${result.recovered_from_files ? `，另从文件找回 ${result.recovered_from_files} 章` : ''}` : ''}` });
    updateJob(job.id, { status: 'done', progress: 100, result_ref: String(novel.id) });
    // v1.4.152（用户实报"改章数重新生成只出 60 章像样的"）：占位章统计——连续降级/
    // 时限/停滞路径会用"（自动生成占位）"补满剩余章节数量，但用户只看到章数对了、
    // 内容大面积是占位。完成事件显式带占位数，前端强提示"建议修订补充"
    const placeholderCount = allChapters.filter((c) => String(c.summary || '').includes('自动生成占位')).length;
    if (placeholderCount > 0) {
      send({ type: 'status', message: `注意：本次方案有 ${placeholderCount} 章是占位章（生成失败自动降级），大纲可用但概要待补——建议生成完成后用「修改方案」让 AI 重新规划这些章节。` });
    }
    end({ type: 'done', data: { novel: result, jobId: job.id, totalChapters: plannedCount(), placeholderCount } });
    // fire-and-forget：end 后 SSE 静默，后台细纲直接落库
    runBeatsBackground();
    return;
  } catch (e) {
    // 方案未应用（生成中途失败/用户中止）：把生成前清空的旧伏笔原样恢复，
    // 保证"额度耗尽/断网/报错"不会毁掉现有方案的伏笔数据（保留旧数据 + 可重试）。
    restoreForeshadows(novel.id, foreshadowBackup);
    const userAborted = e.name === 'AbortError' && ctrl.signal.aborted;
    if (userAborted) {
      updateJob(job.id, { status: 'aborted', error: e.message });
      return end({ type: 'aborted', message: '已停止生成' });
    }
    updateJob(job.id, { status: 'failed', error: e.message });
    // v1.5.15（用户实报"剩 10 章没余额，前面生成的全丢了，白花 6 块"）：批次进度
    // 其实每批已落 plan_progress——失败消息带上已保存进度与续跑指引，让作者知道
    // 充值后重新点生成就从中断处继续（只花剩余章节的钱），前面成果不白费
    let savedHint = '';
    try {
      // v1.5.16：本轮从头生成前备份的旧进度若比本轮更完整，还原它（内部自判
      // cur.planned >= b.planned 不还原）——失败后用户手上永远留着最完整的那份
      restorePlanProgressFromBackup(novel.id);
      const prog = getPlanProgress(novel.id);
      const planned = prog && Array.isArray(prog.chapters) ? prog.chapters.filter((c) => c && c.title && !(String(c.summary || '').includes('（自动生成占位）'))).length : 0;
      if (planned > 0 && prog.target && planned < prog.target) {
        savedHint = `（已规划 ${planned}/${prog.target} 章并已保存——充值/恢复后重新点「生成创作方案」，选择「从中断处继续」即可续跑，只需支付剩余章节的费用）`;
      }
    } catch { /* 进度查询失败不影响报错 */ }
    return end({ type: 'error', message: `${e.message}${savedHint}` });
  }
});

// 策划模式：按用户反馈修订创作方案（可多轮）
router.post('/novels/:id/plan/revise', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const feedback = String((req.body || {}).feedback || '').trim();
  if (!feedback) return res.status(400).json({ error: '请先填写修改意见' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const jobTry = tryCreateJob(novel.id, 'revise', { feedback });
  if (jobTry.conflict) {
    return res.status(409).json({ error: '该小说已有进行中的方案修订任务', jobId: jobTry.jobId });
  }
  const job = jobTry.job;

  const { ctrl, send, end } = startSSE(req, res, { detachOnClose: true });
  registerJobCtrl(job.id, ctrl);
  send({ type: 'job', jobId: job.id, stage: 'revise' });
  send({ type: 'progress', progress: 10, message: '正在按你的意见修订方案…' });
  send({ type: 'status', message: '正在按你的意见修订方案…' });
  updateJob(job.id, { progress: 10 });

  const maxOut = Math.max(4096, Number(config.maxTokens) || 8192);
  const snapshot = buildPlanSnapshot(novel);
  // REQ-02：注入"不可变锚点"——列出当前已采纳方案的角色名表与章节标题表
  const curChars = getCharacters(novel.id).map((c) => c.name).filter(Boolean);
  const curChapters = getChapters(novel.id).map((c) => `第${c.chapter_index}章 ${c.title}`);
  const anchor = `\n\n【不可变锚点】\n当前角色名清单：${curChars.length ? curChars.join('、') : '（无）'}\n当前章节标题清单：${curChapters.length ? curChapters.join('；') : '（无）'}\n（用户未明确提及替换的角色名/章节标题 MUST 保持不变。）`;

  // v1.4.111 修订也受参考人物隔离约束：新增角色严禁借用学习库人名
  const reviseBorrowedNamesBlock = buildBorrowedNamesBlock(getNovelBorrowedNames(novel));

  const userPrompt = `${buildConceptFidelityRule(novel.concept || '')}

以下是当前的小说创作方案：

${snapshot}${anchor}

用户提出的修改意见（请据此修订；除用户明确指出的改动外，其他字段 MUST 保持原样，绝不让角色改名或主线错位）：
${feedback}

 ${buildPlanGenreConformity(novel.genre) || `【题材边界提醒】本书类型为「${novel.genre || '未注明'}」。请仅依据用户意见修订，不要擅自更改题材方向。`}${buildFantasyGenreAnchor(novel.genre)}
 ${novel.meme_elements ? `\n【网络梗/元素要求】本书需要融入以下网络梗或趣味元素：${novel.meme_elements}。请在修订方案时保留并体现这些元素。` : ''}

请输出修订后的完整创作方案 JSON，字段与结构必须与当前方案完全一致：{"title": "...", "genre": "...", "world_view": "...", "outline": "...", "characters": [{"name": "...", "role_type": "...", "personality": "...", "background": "...", "description": "...", "faction": "...", "goal": "...", "ability": "..."}], "factions": [{"name": "...", "type": "...", "description": "..."}], "relationships": [{"a": "角色名", "b": "角色名", "relation_type": "朋友", "description": "..."}], "chapters": [{"title": "...", "summary": "..."}]}`;

  try {
    // 解析失败自动重试（最多 3 次）：V4 Flash 的 JSON 输出不稳，单次解析成功率低，
    // 此前一次失败即报"无法解析为方案"。重试时追加格式强化提示
    const REVISE_FORMAT_REMINDER = '\n\n【重要提醒】你上一次的输出无法被解析为 JSON。输出前先在脑内构造完整、合法、可解析的 JSON，再一次性输出。只输出一个 JSON 对象，不要输出任何说明文字、markdown 代码块标记（```）、注释或多余字符。确保所有字符串值中的双引号用 \\" 转义，换行用 \\n 转义。不要输出 think/thinking 内容。';
    const baseMsgs = [
      { role: 'system', content: PLAN_REVISE_SYSTEM + reviseBorrowedNamesBlock },
      { role: 'user', content: userPrompt }
    ];
    let plan = null;
    let full = '';
    for (let attempt = 1; attempt <= 3 && !plan; attempt++) {
      if (attempt > 1) {
        send({ type: 'status', message: `AI 返回格式异常，正在重试（第 ${attempt} 次）…` });
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
      const msgs = attempt === 1 ? baseMsgs : [baseMsgs[0], baseMsgs[1], { role: 'user', content: REVISE_FORMAT_REMINDER }];
      full = '';
      await runLLMStream(config, msgs, {
        ctrl,
        maxTokens: attempt > 1 ? Math.min(32000, maxOut * (1 + attempt)) : maxOut,
        onDelta: (d) => { full += d; send({ type: 'delta', content: d }); }
      });
      plan = extractJson(full);
    }
    if (!plan) {
      // 坏输出样本留存（与 /plan 主流程同款，便于离线诊断）
      try {
        const fs = await import('node:fs');
        const pathMod = await import('node:path');
        const { fileURLToPath } = await import('node:url');
        const dataDir = process.env.NOVEL_DATA_DIR || pathMod.join(pathMod.dirname(fileURLToPath(import.meta.url)), 'data');
        const sampleFile = pathMod.join(dataDir, 'bad_json_samples.log');
        const entry = `[${new Date().toISOString()}] route=plan/revise len=${String(full || '').length} head=${String(full || '').slice(0, 300).replace(/\s+/g, ' ')}\n`;
        fs.appendFileSync(sampleFile, entry);
        // 与其他两处写入点同款：只留最近 20 条，防止无限增长
        try {
          const lines = fs.readFileSync(sampleFile, 'utf8').trim().split('\n');
          if (lines.length > 20) fs.writeFileSync(sampleFile, lines.slice(-20).join('\n') + '\n');
        } catch { /* 截断失败不阻塞 */ }
      } catch { /* 样本留存失败不阻塞 */ }
      updateJob(job.id, { status: 'failed', error: 'AI 返回内容无法解析为方案', stream_cursor: full });
      // REQ-01 AC3：不进重试死循环，一次失败即告知用户，旧版方案保留不变
      return end({ type: 'error', message: 'AI 返回的内容无法解析为方案（已自动重试 2 次仍失败），当前方案保留不变。原始输出已附在返回内 raw 字段，可参考后重试。', raw: full });
    }
    // Phase3：写候选版本，不直接落库；用户在前端 diff 视图点"采纳"才落库
    const snapshot = { ...plan };
    try { snapshot.title = String(snapshot.title || novel.title); snapshot.genre = String(snapshot.genre || novel.genre); } catch { /* ignore */ }
    send({ type: 'progress', progress: 95, message: '正在生成候选方案…' });
    const version = saveVersion(novel.id, snapshot, 'revise', feedback);
    send({ type: 'progress', progress: 100, message: '修订完成' });
    updateJob(job.id, { progress: 95 });
    appendChangeLog(novel.id, null, version.version_no, feedback, '候选方案生成');
    updateJob(job.id, { status: 'done', progress: 100, result_ref: String(version.id) });
    return end({ type: 'done', data: { novel, version, jobId: job.id } });
  } catch (e) {
    if (e.name === 'AbortError') {
      updateJob(job.id, { status: 'aborted', error: e.message });
      return end({ type: 'aborted', message: '已停止生成' });
    }
    updateJob(job.id, { status: 'failed', error: e.message });
    return end({ type: 'error', message: e.message });
  }
});

// ===== 整本改编：生成改编方案（SSE） =====
router.post('/novels/:id/adaptation/plan', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const intent = String((req.body || {}).intent || '').trim();
  if (!intent) return res.status(400).json({ error: '请先描述改编意图' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  // 检查是否有进行中的改编任务（plan 生成中 或 adapting 中）
  const activeJob = db.prepare(
    "SELECT id FROM adaptation_jobs WHERE novel_id = ? AND status IN ('drafting_plan','adapting') ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (activeJob) {
    return res.status(409).json({ error: '该小说已有进行中的改编任务', jobId: activeJob.id });
  }

  const info = db.prepare(
    "INSERT INTO adaptation_jobs (novel_id, intent, status, total_chapters) VALUES (?,?,?,?)"
  ).run(novel.id, intent, 'drafting_plan', getChapters(novel.id).length);
  const jobId = Number(info.lastInsertRowid);

  const { ctrl, send, end } = startSSE(req, res);
  send({ type: 'job', jobId, stage: 'adaptation_plan' });
  send({ type: 'progress', progress: 1, message: '正在根据你的改编意图生成改编方案(1%)…' });
  send({ type: 'status', message: '正在根据你的改编意图生成改编方案…' });
  db.prepare('UPDATE adaptation_jobs SET updated_at = datetime(\'now\',\'localtime\') WHERE id = ?').run(jobId);

  const chs = db.prepare("SELECT chapter_index, title FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novel.id);
  const chapterList = chs.map((c) => `第${c.chapter_index}章 ${c.title}`).join('\n');

  const userPrompt = `以下是待改编的小说章节清单：\n\n${chapterList || '（无章节）'}\n\n用户的改编意图：\n${intent}\n\n请输出完整的改编方案 JSON。`;

  try {
    send({ type: 'progress', progress: 1, message: '正在生成改编方案(1%)…' });
    send({ type: 'status', message: '正在分析原著章节并构思改编方案，请稍候…' });
    let deltaCount = 0;
    const plan = await streamJsonWithRetry(config, {
      ctrl, send,
      baseMsgs: [
        { role: 'system', content: ADAPTATION_PLAN_SYSTEM },
        { role: 'user', content: userPrompt }
      ],
      maxTokens: Math.max(4096, Number(config.maxTokens) || 8192),
      task: 'planning',
      onDeltaExtra: () => {
        deltaCount++;
        if (deltaCount % 2 === 0) {
          const pct = Math.min(89, 1 + Math.floor(deltaCount / 2));
          send({ type: 'progress', progress: pct, message: `正在生成改编方案(${pct}%)…` });
        }
      }
    });
    if (!plan) {
      db.prepare("UPDATE adaptation_jobs SET status = 'failed', error = ?, updated_at = datetime('now','localtime') WHERE id = ?").run('AI 返回内容无法解析为改编方案', jobId);
      return end({ type: 'error', message: 'AI 返回的内容无法解析为改编方案（已自动重试 2 次），请重试。' });
    }
    // 多方案兼容：新版输出 {plans:[...]}，旧版输出单个方案对象
    let plans = Array.isArray(plan.plans) && plan.plans.length ? plan.plans : [];
    if (!plans.length && (plan.chapters || plan.global_notes || plan.intent_summary)) {
      // 旧版单方案 → 包装成单元素数组
      plans = [{ plan_id: 'default', plan_name: '改编方案', intent_summary: plan.intent_summary || '', approach: '', global_notes: plan.global_notes || '', chapters: plan.chapters || [] }];
    }
const planPayload = { original_info: plan.original_info || { title: novel.title, total_chapters: getChapters(novel.id).length }, plans };
    send({ type: 'progress', progress: 95, message: '正在保存改编方案(95%)…' });
    send({ type: 'status', message: '正在保存改编方案…' });
    db.prepare("UPDATE adaptation_jobs SET plan = ?, plans = ?, status = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(JSON.stringify(planPayload), JSON.stringify(plans || []), plans.length ? 'plan_ready' : 'failed', jobId);
    if (!plans.length) {
      return end({ type: 'error', message: '改编方案解析后为空，请重试。' });
    }
    send({ type: 'progress', progress: 100, message: `已生成 ${plans.length} 个改编方案` });
    return end({ type: 'done', data: { jobId, plan: planPayload, plans } });
  } catch (e) {
    if (e.name === 'AbortError') {
      db.prepare("UPDATE adaptation_jobs SET status = 'aborted', error = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(e.message.slice(0, 500), jobId);
      return end({ type: 'aborted', message: '已停止生成' });
    }
    const curJob = db.prepare("SELECT status FROM adaptation_jobs WHERE id = ?").get(jobId);
    if (curJob && curJob.status === 'done') {
      return;
    }
    db.prepare("UPDATE adaptation_jobs SET status = 'failed', error = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(e.message.slice(0, 500), jobId);
    return end({ type: 'error', message: e.message });
  }
});

// 歌词改编：基于歌词/歌曲信息生成小说改编方案
router.post('/novels/:id/adaptation/from-song', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { songTitle, artist, lyrics, style } = (req.body || {});
  if (!lyrics) return res.status(400).json({ error: '请提供歌词内容' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const activeJob = db.prepare(
    "SELECT id FROM adaptation_jobs WHERE novel_id = ? AND status IN ('drafting_plan','adapting') ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (activeJob) {
    return res.status(409).json({ error: '该小说已有进行中的改编任务', jobId: activeJob.id });
  }

  const info = db.prepare(
    "INSERT INTO adaptation_jobs (novel_id, intent, status, total_chapters) VALUES (?,?,?,?)"
  ).run(novel.id, `歌词改编：${songTitle || '未知歌曲'} - ${artist || '未知歌手'}`, 'drafting_plan', 0);
  const jobId = Number(info.lastInsertRowid);

  const { ctrl, send, end } = startSSE(req, res, { detachOnClose: true });
  registerJobCtrl(`adapt_${jobId}`, ctrl);
  send({ type: 'job', jobId, stage: 'adaptation_plan' });
  send({ type: 'progress', progress: 1, message: '正在分析歌词(1%)…' });
  send({ type: 'status', message: '正在分析歌词内容与情感…' });

  const userPrompt = `【歌曲信息】
歌名：${songTitle || '（未知）'}
歌手：${artist || '（未知）'}
风格偏好：${style || '（无，由 AI 自行决定）'}

【歌词全文】
${lyrics}

请根据以上歌词，输出一份完整的小说改编方案 JSON。`;

  try {
    send({ type: 'progress', progress: 1, message: '正在生成改编方案(1%)…' });
    send({ type: 'status', message: '正在根据歌词构思小说改编方案，请稍候…' });
    let deltaCount = 0;
    const plan = await streamJsonWithRetry(config, {
      ctrl, send,
      baseMsgs: [
        { role: 'system', content: LYRICS_TO_NOVEL_SYSTEM },
        { role: 'user', content: userPrompt }
      ],
      maxTokens: Math.max(4096, Number(config.maxTokens) || 8192),
      task: 'planning',
      onDeltaExtra: () => {
        deltaCount++;
        if (deltaCount % 2 === 0) {
          const pct = Math.min(89, 1 + Math.floor(deltaCount / 2));
          send({ type: 'progress', progress: pct, message: `正在生成改编方案(${pct}%)…` });
        }
      }
    });
    if (!plan) {
      db.prepare("UPDATE adaptation_jobs SET status = 'failed', error = ?, updated_at = datetime('now','localtime') WHERE id = ?").run('AI 返回内容无法解析为改编方案', jobId);
      return end({ type: 'error', message: 'AI 返回的内容无法解析为改编方案（已自动重试 2 次），请重试。' });
    }
    let plans = Array.isArray(plan.plans) && plan.plans.length ? plan.plans : [];
    if (!plans.length && (plan.chapters || plan.global_notes || plan.intent_summary)) {
      plans = [{ plan_id: 'default', plan_name: '改编方案', intent_summary: plan.intent_summary || '', approach: '', global_notes: plan.global_notes || '', chapters: plan.chapters || [] }];
    }
    const planPayload = { original_info: plan.original_info || { title: songTitle || '歌词改编', artist: artist || '', total_chapters: 0 }, plans };
    send({ type: 'progress', progress: 95, message: '正在保存改编方案(95%)…' });
    send({ type: 'status', message: '正在保存改编方案…' });
    db.prepare("UPDATE adaptation_jobs SET plan = ?, plans = ?, status = ?, updated_at = datetime('now','localtime') WHERE id = ?")
      .run(JSON.stringify(planPayload), JSON.stringify(plans || []), plans.length ? 'plan_ready' : 'failed', jobId);
    if (!plans.length) {
      return end({ type: 'error', message: '改编方案解析后为空，请重试。' });
    }
    send({ type: 'progress', progress: 100, message: `已生成 ${plans.length} 个改编方案` });
    return end({ type: 'done', data: { jobId, plan: planPayload, plans } });
  } catch (e) {
    if (e.name === 'AbortError') {
      db.prepare("UPDATE adaptation_jobs SET status = 'aborted', error = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(e.message, jobId);
      return end({ type: 'aborted', message: '已停止生成' });
    }
    const curJob = db.prepare("SELECT * FROM adaptation_jobs WHERE id = ?").get(jobId);
    if (curJob && curJob.status === 'done') return;
    db.prepare("UPDATE adaptation_jobs SET status = 'failed', error = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(e.message, jobId);
    return end({ type: 'error', message: e.message });
  }
});

// 获取当前改编任务状态（含全部候选），供刷新/切书后恢复进度
router.get('/novels/:id/adaptation', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const job = db.prepare(
    "SELECT * FROM adaptation_jobs WHERE novel_id = ? ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (!job) return res.json({ job: null, candidates: [] });
  let plan = null;
  try { plan = job.plan ? JSON.parse(job.plan) : null; } catch { plan = null; }
  const candidates = db.prepare(
    'SELECT * FROM adaptation_candidates WHERE job_id = ? ORDER BY chapter_index'
  ).all(job.id);
  return res.json({ job: { ...job, plan }, candidates });
});

// 选择改编方案：在多方案中选择其一，写入 job.plan 供逐章改编使用
router.post('/novels/:id/adaptation/select-plan', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { planId } = req.body || {};
  const job = db.prepare(
    "SELECT * FROM adaptation_jobs WHERE novel_id = ? AND status = 'plan_ready' ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (!job) return res.status(409).json({ error: '没有待选择的改编方案' });
  let plans = [];
  try { plans = job.plans ? JSON.parse(job.plans) : []; } catch { plans = []; }
  if (!plans.length) {
    // 没有多方案（旧任务），直接放行
    return res.json({ ok: true, jobId: job.id, plan: (() => { try { return JSON.parse(job.plan || '{}'); } catch { return {}; } })() });
  }
  const picked = plans.find((p) => p.plan_id === planId) || plans[0];
  const planPayload = {
    original_info: { title: novel.title, total_chapters: getChapters(novel.id).length },
    plan_id: picked.plan_id,
    plan_name: picked.plan_name,
    intent_summary: picked.intent_summary || '',
    approach: picked.approach || '',
    global_notes: picked.global_notes || '',
    chapters: picked.chapters || []
  };
  db.prepare("UPDATE adaptation_jobs SET plan = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(JSON.stringify(planPayload), job.id);
  res.json({ ok: true, jobId: job.id, plan: planPayload });
});

// 多本融合分析：导入多本小说，AI 分析各本特点并给出融合建议
router.post('/novels/:id/adaptation/analyze-merge', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { novels: inputNovels } = req.body || {};
  if (!Array.isArray(inputNovels) || inputNovels.length < 2) {
    return res.status(400).json({ error: '请至少导入 2 本小说' });
  }
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  try {
    const novelList = inputNovels.slice(0, 5).map((n) => {
      const text = String(n.content || '').slice(0, 3000);
      return `【${n.title || '未命名'}】\n${text}`;
    }).join('\n\n---\n\n');

    const r = await chat({
      config,
      messages: [
        { role: 'system', content: '你是小说分析专家。以下是用户导入的多本小说开头片段。请分析每本小说的核心特点（世界观、文风、角色、剧情结构），然后给出融合改编的建议方向。输出 JSON：{"books":[{"title":"书名","features":"核心特点"}],"merge_suggestions":["融合方向1","融合方向2","融合方向3"]}' },
        { role: 'user', content: `以下是我导入的 ${inputNovels.length} 本小说，请分析并给出融合建议：\n\n${novelList}` }
      ],
      maxTokens: 4096,
      timeout: 120000
    });
    const analysis = extractJson(r.content);
    res.json({ ok: true, analysis: analysis || { books: [], merge_suggestions: ['分析失败，请手动描述改编意图'] } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 开始逐章改编（用户在方案确认后调用）
router.post('/novels/:id/adaptation/start', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const job = db.prepare(
    "SELECT * FROM adaptation_jobs WHERE novel_id = ? AND status = 'plan_ready' ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (!job) return res.status(409).json({ error: '没有待开始的改编方案' });
  db.prepare("UPDATE adaptation_jobs SET status = 'adapting', current_index = 0, updated_at = datetime('now','localtime') WHERE id = ?").run(job.id);
  res.json({ ok: true, jobId: job.id });
});

// 生成当前章的候选内容（SSE）：取该章原文 + 意图 + 方案要点 + 前 N 章已采纳摘要
router.post('/novels/:id/adaptation/next', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const job = db.prepare(
    "SELECT * FROM adaptation_jobs WHERE novel_id = ? AND status = 'adapting' ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (!job) return res.status(409).json({ error: '当前没有进行中的改编任务' });

  const allChs = db.prepare("SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novel.id);
  if (!allChs.length) return res.status(400).json({ error: '小说没有可改编的章节' });
  const total = allChs.length;
  let currentIndex = Number(job.current_index) || 0;

  // 找到下一个待改编章节：优先处理 retrying/failed 状态的候选，否则选未生成候选的章
  const existing = db.prepare('SELECT chapter_index, status FROM adaptation_candidates WHERE job_id = ?').all(job.id);
  const existingMap = new Map(existing.map((c) => [c.chapter_index, c.status]));
  let target = null;
  // 1) 优先 retrying / failed 的章
  for (const [idx, status] of existingMap) {
    if (status === 'retrying' || status === 'failed') {
      const ch = allChs.find((c) => c.chapter_index === idx);
      if (ch) { target = ch; break; }
    }
  }
  // 2) 否则找未生成候选的章
  if (!target) {
    for (const ch of allChs) {
      if (!existingMap.has(ch.chapter_index)) { target = ch; break; }
    }
  }
  if (!target) {
    db.prepare("UPDATE adaptation_jobs SET status = 'done', updated_at = datetime('now','localtime') WHERE id = ?").run(job.id);
    return res.status(400).json({ error: '所有章节均已生成候选，请采纳/跳过处理' });
  }

  let plan = null;
  try { plan = job.plan ? JSON.parse(job.plan) : null; } catch { plan = null; }
  const chapterAction = (plan?.chapters || []).find((c) => c.chapter_index === target.chapter_index);
  const globalNotes = plan?.global_notes || '';

  // 前 N 章已采纳摘要（滚动上下文保证连贯性）
  const acceptedChs = db.prepare(
    "SELECT chapter_index, candidate_content FROM adaptation_candidates WHERE job_id = ? AND status = 'accepted' ORDER BY chapter_index"
  ).all(job.id).slice(-5);
  const adoptedSummaries = acceptedChs.map((c) => `第${c.chapter_index}章：${String(c.candidate_content).slice(0, 400)}`).join('\n\n');

  const { ctrl, send, end } = startSSE(req, res, { detachOnClose: true });
  registerJobCtrl(`adapt_next_${job.id}_${target.chapter_index}`, ctrl);
  send({ type: 'job', jobId: job.id, stage: 'adaptation_chapter', chapterIndex: target.chapter_index });
  const rangeStart = Math.round((currentIndex / total) * 100);
  const rangeEnd = Math.round((target.chapter_index / total) * 100);
  send({ type: 'progress', progress: rangeStart, message: `正在改编第 ${target.chapter_index}/${total} 章…` });
  send({ type: 'status', message: `正在分析第 ${target.chapter_index} 章原文…` });

  const userPrompt = `【本章原文】\n第${target.chapter_index}章 ${target.title}\n\n${target.content}

【改编意图】${job.intent}

【全局改编说明】${globalNotes || '（无）'}

【本章改造要点】${chapterAction ? chapterAction.actions.map((a) => `- ${a}`).join('\n') : '（无，按意图自然改编）'}

【已采纳前情摘要】${adoptedSummaries || '（无）'}

请按改编方案改写本章。`;

  const subProgress = (pct) => Math.round(rangeStart + (rangeEnd - rangeStart) * pct / 100);

  try {
    let full = '';
    send({ type: 'progress', progress: subProgress(1), message: `正在生成第 ${target.chapter_index} 章改编内容(1%)…` });
    send({ type: 'status', message: `正在生成第 ${target.chapter_index} 章改编内容，请稍候…` });
    let deltaCount = 0;
    await runLLMStream(config, [
      { role: 'system', content: ADAPTATION_CHAPTER_SYSTEM },
      { role: 'user', content: userPrompt }
    ], {
      ctrl,
      task: 'writing',
      maxTokens: Math.max(6000, Math.min(32000, (target.content.length + 4000) * 2)),
      onDelta: (d) => {
        full += d;
        deltaCount++;
        send({ type: 'delta', content: d });
        if (deltaCount % 2 === 0) {
          const chapterPct = 1 + Math.floor(deltaCount / 2);
          const pct = Math.min(subProgress(89), subProgress(1) + Math.round((subProgress(89) - subProgress(1)) * chapterPct / 89));
          send({ type: 'progress', progress: pct, message: `正在生成第 ${target.chapter_index} 章改编内容(${pct}%)…` });
        }
      }
    });

    send({ type: 'progress', progress: subProgress(92), message: '正在AI味检测…' });
    send({ type: 'status', message: '正在AI味检测…' });
    const candidateContent0 = full.trim();
    if (!candidateContent0) {
      db.prepare("UPDATE adaptation_jobs SET failed_count = failed_count + 1, updated_at = datetime('now','localtime') WHERE id = ?").run(job.id);
      return end({ type: 'error', message: 'AI 未返回内容，请重试该章。' });
    }

    // v1.4.145 输出健全性门：模型抽风时会输出乱码/多语言混杂内容（用户实报：改编的
    // 内容全是乱码和多种语言文字混合），直接落库会污染正文。不合格带纠错指令重试一次
    // （非流式，避免重复推送 delta 污染前端已显示的内容），仍不合格拦截报错不落库。
    let candidateContent = candidateContent0;
    const garbleIssues = detectGarbledText(candidateContent);
    if (garbleIssues.length && !ctrl?.signal?.aborted) {
      send({ type: 'status', message: `第 ${target.chapter_index} 章首次输出异常（${garbleIssues[0]}），正在自动重试…` });
      try {
        const r2 = await chat({
          config,
          task: 'writing',
          messages: [
            { role: 'system', content: ADAPTATION_CHAPTER_SYSTEM },
            { role: 'user', content: userPrompt },
            { role: 'assistant', content: full.slice(0, 2000) },
            { role: 'user', content: `你上一次的输出不合格：${garbleIssues.join('；')}。请重新改写本章并严格遵守：全文只输出简体中文小说正文，不得出现任何其他语言的文字、乱码、符号噪声或思考过程；不输出解释、标题或代码块，直接从正文第一句开始。` }
          ],
          maxTokens: Math.max(6000, Math.min(32000, (target.content.length + 4000) * 2)),
          signal: ctrl?.signal,
          timeout: 600000
        });
        const retryText = String(r2?.content || '').trim();
        if (retryText && !detectGarbledText(retryText).length) {
          candidateContent = retryText;
        }
      } catch { /* 重试失败：保留原输出走下方拦截判断 */ }
    }
    const finalGarble = detectGarbledText(candidateContent);
    if (finalGarble.length) {
      db.prepare("UPDATE adaptation_jobs SET failed_count = failed_count + 1, updated_at = datetime('now','localtime') WHERE id = ?").run(job.id);
      return end({ type: 'error', message: `AI 输出了异常内容（${finalGarble.join('；')}），已拦截未保存。请重试本章；若反复出现，请到设置页更换"正文生成"任务使用的模型。` });
    }

    send({ type: 'progress', progress: subProgress(95), message: '正在保存候选章节(95%)…' });
    send({ type: 'status', message: '正在保存候选章节…' });
    // 写入候选（唯一索引 (job_id, chapter_index)，重复则更新）
    db.prepare(
      `INSERT INTO adaptation_candidates (novel_id, job_id, chapter_index, original_title, original_content, candidate_title, candidate_content, status)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(job_id, chapter_index) DO UPDATE SET candidate_title = excluded.candidate_title, candidate_content = excluded.candidate_content, status = 'pending', error = ''`
    ).run(
      novel.id, job.id, target.chapter_index, target.title, target.content,
      target.title, candidateContent, 'pending'
    );
    db.prepare("UPDATE adaptation_jobs SET current_index = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(target.chapter_index, job.id);
    send({ type: 'progress', progress: subProgress(100), message: `第 ${target.chapter_index} 章候选已生成` });

    const cand = db.prepare("SELECT * FROM adaptation_candidates WHERE job_id = ? AND chapter_index = ?").get(job.id, target.chapter_index);
    return end({ type: 'done', data: { jobId: job.id, candidate: cand, total, current: target.chapter_index } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    db.prepare("UPDATE adaptation_jobs SET failed_count = failed_count + 1, updated_at = datetime('now','localtime') WHERE id = ?").run(job.id);
    return end({ type: 'error', message: e.message });
  }
});

// 候选：采纳（写入正式章节）
router.post('/adaptation-candidates/:cid/accept', async (req, res) => {
  const cand = db.prepare('SELECT * FROM adaptation_candidates WHERE id = ?').get(Number(req.params.cid));
  if (!cand) return res.status(404).json({ error: '候选不存在' });
  const novel = getNovel(cand.novel_id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });

  backupChapter(novel.id, cand.chapter_index, '整本改编');
  const cleanContent = cleanAiText(cand.candidate_content);
  db.prepare('UPDATE chapters SET title = ?, content = ?, word_count = ?, updated_at = datetime(\'now\',\'localtime\') WHERE novel_id = ? AND chapter_index = ?')
    .run(cand.candidate_title || cand.original_title, cleanContent, countWords(cleanContent), novel.id, cand.chapter_index);
  touchNovel(novel.id);
  db.prepare("UPDATE adaptation_candidates SET status = 'accepted' WHERE id = ?").run(cand.id);
  db.prepare("UPDATE adaptation_jobs SET accepted_count = accepted_count + 1, current_index = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(cand.chapter_index, cand.job_id);

  // 同步 TXT 副本 + 生成章节摘要（尽力而为）
  try {
    const full = getChapter(novel.id, cand.chapter_index);
    if (full) await writeChapterTxt(novel, full);
  } catch { /* 不阻塞 */ }
  try {
    const c = cand.candidate_content || '';
    const sentences = String(c).split(/[。！？\n]/).filter((s) => s.trim().length > 10);
    const picks = [];
    if (sentences.length > 0) picks.push(sentences[0].trim());
    if (sentences.length > 4) picks.push(sentences[Math.floor(sentences.length * 0.3)].trim());
    if (sentences.length > 8) picks.push(sentences[Math.floor(sentences.length * 0.6)].trim());
    if (sentences.length > 2) picks.push(sentences[sentences.length - 1].trim());
    const summary = picks.join('。') + '。';
    if (summary) {
      db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(summary, getChapter(novel.id, cand.chapter_index).id);
    }
  } catch { /* 不阻塞 */ }

  return res.json({ ok: true, chapter: getChapter(novel.id, cand.chapter_index) });
});

// 候选：跳过（保留原文）
router.post('/adaptation-candidates/:cid/skip', async (req, res) => {
  const cand = db.prepare('SELECT * FROM adaptation_candidates WHERE id = ?').get(Number(req.params.cid));
  if (!cand) return res.status(404).json({ error: '候选不存在' });
  db.prepare("UPDATE adaptation_candidates SET status = 'skipped' WHERE id = ?").run(cand.id);
  db.prepare("UPDATE adaptation_jobs SET skipped_count = skipped_count + 1, updated_at = datetime('now','localtime') WHERE id = ?").run(cand.job_id);
  return res.json({ ok: true });
});

// 候选：批量处理（accepted|skipped）。body: { status, ids? | novelId? } 
// ids 缺省时对该小说当前 job 的全部 pending 候选生效
router.post('/adaptation-candidates/batch', async (req, res) => {
  const { status, ids, jobId } = req.body || {};
  const target = String(status) === 'accepted' ? 'accepted' : 'skipped';
  let rows;
  if (Array.isArray(ids) && ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    rows = db.prepare(`SELECT * FROM adaptation_candidates WHERE id IN (${placeholders})`).all(...ids);
  } else if (jobId != null) {
    rows = db.prepare("SELECT * FROM adaptation_candidates WHERE job_id = ? AND status = 'pending'").all(Number(jobId));
  } else {
    return res.status(400).json({ error: '缺少 ids 或 jobId' });
  }
  let accepted = 0;
  let done = 0;
  for (const cand of rows) {
    if (target === 'accepted') {
      const novel = getNovel(cand.novel_id);
      if (!novel) continue;
      backupChapter(novel.id, cand.chapter_index, '整本改编');
      const cleanContent = cleanAiText(cand.candidate_content);
      db.prepare('UPDATE chapters SET title = ?, content = ?, word_count = ?, updated_at = datetime(\'now\',\'localtime\') WHERE novel_id = ? AND chapter_index = ?')
        .run(cand.candidate_title || cand.original_title, cleanContent, countWords(cleanContent), novel.id, cand.chapter_index);
      touchNovel(novel.id);
      db.prepare("UPDATE adaptation_candidates SET status = 'accepted' WHERE id = ?").run(cand.id);
      db.prepare("UPDATE adaptation_jobs SET accepted_count = accepted_count + 1, current_index = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(cand.chapter_index, cand.job_id);
      try {
        const full = getChapter(novel.id, cand.chapter_index);
        if (full) await writeChapterTxt(novel, full);
      } catch { /* 不阻塞 */ }
      accepted++;
      done++;
    } else {
      db.prepare("UPDATE adaptation_candidates SET status = 'skipped' WHERE id = ?").run(cand.id);
      db.prepare("UPDATE adaptation_jobs SET skipped_count = skipped_count + 1, updated_at = datetime('now','localtime') WHERE id = ?").run(cand.job_id);
      done++;
    }
  }
  // 全部处理完则任务收尾
  if (jobId != null) {
    const remain = db.prepare("SELECT COUNT(*) c FROM adaptation_candidates WHERE job_id = ? AND status = 'pending'").get(Number(jobId)).c;
    if (remain === 0) {
      db.prepare("UPDATE adaptation_jobs SET status = 'done', updated_at = datetime('now','localtime') WHERE id = ?").run(Number(jobId));
    }
  }
  return res.json({ ok: true, accepted, done });
});

// 候选：重试（重新生成该章候选）
router.post('/adaptation-candidates/:cid/retry', async (req, res) => {
  const cand = db.prepare('SELECT * FROM adaptation_candidates WHERE id = ?').get(Number(req.params.cid));
  if (!cand) return res.status(404).json({ error: '候选不存在' });
  db.prepare("UPDATE adaptation_candidates SET status = 'retrying', error = '' WHERE id = ?").run(cand.id);
  // 重试 = 回到该章重新生成；前端随后调用 /adaptation/next 时用 job.current_index 回退该章
  db.prepare("UPDATE adaptation_jobs SET current_index = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(Math.max(0, cand.chapter_index - 1), cand.job_id);
  return res.json({ ok: true, candidateId: cand.id });
});

// 导出全书（Markdown 文本）
router.get('/novels/:id/export', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const chapters = db.prepare("SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novel.id);
  // 卷分隔页（v1.4.106 D5）：方案含卷结构时在卷边界插入卷标题页（卷名/目标/卷末钩子）
  const volumes = Array.isArray(novel.plan_extras?.volumes) ? novel.plan_extras.volumes : [];
  const volStartOf = new Map(); // 起始章号 -> 卷信息
  for (const v of volumes) {
    const m = String(v.chapter_range || '').match(/第?\s*(\d+)\s*[-—~至]\s*(\d+)\s*章?/);
    if (m) volStartOf.set(Number(m[1]), v);
  }
  const parts = [];
  parts.push(`《${novel.title || '未命名'}》`);
  parts.push(`类型：${novel.genre || ''}`);
  if (novel.world_view) parts.push(`\n【世界观设定】\n${novel.world_view}`);
  if (novel.outline) parts.push(`\n【剧情大纲】\n${novel.outline}`);
  for (const c of chapters) {
    const vol = volStartOf.get(c.chapter_index);
    if (vol) {
      parts.push(`\n\n${'='.repeat(24)}\n卷 · ${vol.name || '未命名卷'}${vol.chapter_range ? `（${vol.chapter_range}）` : ''}\n${'='.repeat(24)}`);
      if (vol.goal) parts.push(`本卷主线：${vol.goal}`);
      if (vol.end_hook) parts.push(`卷末悬念：${vol.end_hook}`);
    }
    parts.push(`\n\n# 第${c.chapter_index}章 ${c.title || ''}\n\n${c.content}`);
  }
  res.set('Content-Type', 'text/plain; charset=utf-8');
  res.send(parts.join('\n'));
});

// ---------- 质量指标与质量巡检（v1.4.106 C3/D3/D4） ----------

// 章节质量指标：正文管线每章落一行（钩子/对白比/衔接/重生成次数/耗时/文笔分），
// 前端统计卡与质量巡检消费
router.get('/novels/:id/quality-metrics', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  res.json({ metrics: getQualityMetrics(novel.id), stats: getQualityStats(novel.id) });
});

// 伏笔逾期预警：open 伏笔按 LLM 预测回收章（缺失时埋设章+20 兜底）判定逾期，
// 返回逾期清单（按逾期章数降序）供工作台巡检
router.get('/novels/:id/foreshadows/overdue', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const maxIdx = getMaxChapterIndex(novel.id);
  res.json(getOverdueForeshadowStats(novel.id, maxIdx));
});

// 世界观设定冲突检测：设定面板条目全量交给 LLM 比对硬矛盾（同物异说/数字时间/关系/规则互斥）
router.post('/novels/:id/world-conflicts', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const entries = getWorldSettings(novel.id);
  if (!entries.length) return res.json({ conflicts: [], total: 0 });
  // 条目太多时分批比对（每批 30 条，批间结果合并），避免超出输出/输入预算
  const BATCH = 30;
  const batches = [];
  for (let i = 0; i < entries.length; i += BATCH) batches.push(entries.slice(i, i + BATCH));
  const conflicts = [];
  for (const batch of batches) {
    const listText = batch.map((e) => `- [${e.category || '其他'}] ${e.name}：${String(e.content || '').slice(0, 300)}`).join('\n');
    try {
      const r = await chat({
        config,
        task: 'quality',
        wantsJson: true,
        messages: [
          { role: 'system', content: WORLD_CONFLICT_CHECK_SYSTEM },
          { role: 'user', content: `《${novel.title}》世界观设定条目（共 ${batch.length} 条）：\n${listText}` }
        ],
        maxTokens: 1200
      });
      const arr = extractJson(r.content);
      if (Array.isArray(arr)) {
        for (const c of arr.slice(0, 10)) {
          if (c && (c.a || c.b) && c.conflict) {
            conflicts.push({ a: String(c.a || '').slice(0, 60), b: String(c.b || '').slice(0, 60), conflict: String(c.conflict).slice(0, 200) });
          }
        }
      }
    } catch { /* 单批检测失败不阻塞其余批次 */ }
  }
  res.json({ conflicts, total: entries.length });
});

// ---------- 章节 ----------
router.get('/novels/:id/chapters', (req, res) => {
  res.json(getChapters(req.params.id));
});

// v1.4.114 新功能：跨章节全局搜索（标题/正文/摘要），返回命中章节与上下文片段。
// 千章长篇找"某个伏笔在哪章提过"的核心工具；SQL LIKE 粗筛 + JS 精确计数与片段提取
router.get('/novels/:id/chapters/search', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: '请输入搜索词' });
  if (q.length > 100) return res.status(400).json({ error: '搜索词过长（最多 100 字）' });
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const like = `%${q.replace(/([%_\\])/g, '\\$1')}%`;
  let rows;
  try {
    rows = db.prepare(
      `SELECT chapter_index, title, content, summary FROM chapters
       WHERE novel_id = ? AND (content LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\')
       ORDER BY chapter_index ASC LIMIT 500`
    ).all(novel.id, like, like, like);
  } catch {
    return res.status(500).json({ error: '搜索执行失败' });
  }
  const results = [];
  let totalMatches = 0;
  for (const row of rows) {
    if (results.length >= limit) break;
    const ql = q.toLowerCase();
    let count = 0;
    const hits = [];
    const fields = [
      ['正文', String(row.content || '')],
      ['标题', String(row.title || '')],
      ['摘要', String(row.summary || '')]
    ];
    for (const [fieldName, text] of fields) {
      if (!text) continue;
      const low = text.toLowerCase();
      let pos = 0;
      while (count < 999) {
        const i = low.indexOf(ql, pos);
        if (i < 0) break;
        count++;
        // 每章最多取 3 个正文片段（带前后各 25 字上下文）
        if (fieldName === '正文' && hits.length < 3) {
          const start = Math.max(0, i - 25);
          const end = Math.min(text.length, i + q.length + 25);
          hits.push((start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : ''));
        }
        pos = i + Math.max(1, ql.length);
      }
      if (count >= 999) break;
    }
    if (count > 0) {
      results.push({ chapter_index: row.chapter_index, title: row.title || `第${row.chapter_index}章`, count, hits });
      totalMatches += count;
    }
  }
  res.json({
    query: q,
    chapterCount: results.length,
    totalMatches,
    truncated: rows.length >= 500 || results.length >= limit,
    results
  });
});

router.get('/novels/:id/chapters/:idx', (req, res) => {
  const ch = getChapter(req.params.id, Number(req.params.idx));
  if (!ch) return res.status(404).json({ error: '章节不存在' });
  res.json(ch);
});

router.put('/novels/:id/chapters/:idx', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const idx = Number(req.params.idx);
  const ch = getChapter(novel.id, idx);
  if (!ch) return res.status(404).json({ error: '章节不存在' });
  const { title, content } = req.body || {};
  const newTitle = title !== undefined ? title : ch.title;
  const newContent = content !== undefined ? content : ch.content;
  // 手动粘贴/改写正文后旧摘要失真：正文长度变化超 30% 时作废摘要（记忆链与正文保持一致）
  const contentChanged = String(newContent || '') !== String(ch.content || '');
  const lenDelta = Math.abs(String(newContent || '').length - String(ch.content || '').length);
  const summaryStale = contentChanged && lenDelta / Math.max(String(ch.content || '').length, 1) > 0.3;
  if (summaryStale && ch.summary) {
    db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run('', ch.id);
  }
  // 手动保存的正文标记为 user 来源：方案重生成时按章节序号强制保留（正文优先）
  const manualSource = contentChanged && String(newContent || '').trim() ? 'user' : (ch.source || '');
  db.prepare('UPDATE chapters SET title = ?, content = ?, word_count = ?, status = ?, source = ? WHERE id = ?')
    .run(newTitle, newContent, countWords(newContent), newContent ? 'draft' : ch.status, manualSource, ch.id);
  touchNovel(novel.id);
  try {
    await writeChapterTxt(novel, { chapter_index: idx, title: newTitle, content: newContent });
  } catch { /* 文件写入失败不阻塞 */ }
  // 手动保存的正文不经过生成管线的记忆后处理：后台补建摘要与角色状态（不阻塞保存响应）。
  // 即使用户紧接着生成下一章，生成路由开头也会同步补建（幂等，重复生成无害）
  if (contentChanged && String(newContent || '').length > 500) {
    const bgConfig = getLLMConfig();
    if (bgConfig.baseUrl) {
      backfillChapterMemory(novel, bgConfig, null, idx + 1).catch(() => {});
    }
  }
  res.json(getChapter(novel.id, idx));
});

router.delete('/novels/:id/chapters/:idx', async (req, res) => {
  db.prepare('DELETE FROM chapters WHERE novel_id = ? AND chapter_index = ?').run(req.params.id, Number(req.params.idx));
  touchNovel(req.params.id);
  try {
    await deleteChapterTxt(getNovel(req.params.id), Number(req.params.idx));
  } catch { /* 文件清理失败不阻塞 */ }
  try { removeStoryLogEntry(getNovel(req.params.id), Number(req.params.idx)); } catch { /* 日志清理失败不阻塞 */ }
  res.json({ ok: true });
});

// 生成/续写章节（流式）
// ---- 批量生成断点管理：job 记录进度，前端刷新/断连后可续跑 ----
// 开始/续跑一个批量任务：已有 running 的 batch job 则直接复用（断点续跑）
router.post('/novels/:id/chapters/batch/start', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const total = Math.max(1, Number(req.body?.total) || 0);
  const existing = db.prepare(
    "SELECT * FROM generation_jobs WHERE novel_id = ? AND stage = 'batch_generate' AND status = 'running' ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (existing) {
    const meta = (() => { try { return JSON.parse(existing.params || '{}'); } catch { return {}; } })();
    // v1.4.114：本次请求的章数与旧断点不一致时按新任务处理（重置进度），
    // 避免脏断点让进度条跳变、"共生成 N 章"计数虚高
    const stale = Number(meta.total || 0) !== total;
    if (stale) {
      db.prepare("UPDATE generation_jobs SET params = ?, progress = 0, updated_at = datetime('now','localtime') WHERE id = ?")
        .run(JSON.stringify({ total, done: 0 }), existing.id);
      return res.json({ jobId: existing.id, total, done: 0, resumed: false });
    }
    return res.json({ jobId: existing.id, total: meta.total || 0, done: meta.done || 0, resumed: true });
  }
  const r = db.prepare(
    "INSERT INTO generation_jobs (novel_id, stage, status, progress, params) VALUES (?, 'batch_generate', 'running', 0, ?)"
  ).run(novel.id, JSON.stringify({ total, done: 0 }));
  res.json({ jobId: r.lastInsertRowid, total, done: 0, resumed: false });
});

// 批量进度上报：前端每完成一章调一次；done>=total 或 status=done 时自动关闭 job
router.post('/novels/:id/chapters/batch/progress', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const job = db.prepare(
    "SELECT * FROM generation_jobs WHERE novel_id = ? AND stage = 'batch_generate' AND status = 'running' ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (!job) return res.status(404).json({ error: '没有进行中的批量任务' });
  const meta = (() => { try { return JSON.parse(job.params || '{}'); } catch { return {}; } })();
  const action = String(req.body?.action || 'step');
  if (action === 'step') meta.done = Number(meta.done || 0) + 1;
  else if (action === 'stop') meta.done = Number(req.body?.done ?? meta.done);
  meta.total = Number(meta.total || 0);
  const finished = action === 'stop' || (meta.total > 0 && meta.done >= meta.total);
  db.prepare('UPDATE generation_jobs SET status = ?, params = ?, progress = ?, updated_at = datetime(\'now\',\'localtime\') WHERE id = ?')
    .run(finished ? 'done' : 'running', JSON.stringify(meta), meta.total > 0 ? Math.min(100, Math.round((meta.done / meta.total) * 100)) : 0, job.id);
  res.json({ ok: true, done: meta.done, total: meta.total, finished });
});

// 查询批量任务断点（刷新后前端恢复用）
router.get('/novels/:id/chapters/batch/state', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const job = db.prepare(
    "SELECT * FROM generation_jobs WHERE novel_id = ? AND stage = 'batch_generate' AND status = 'running' ORDER BY id DESC LIMIT 1"
  ).get(novel.id);
  if (!job) return res.json({ running: false });
  const meta = (() => { try { return JSON.parse(job.params || '{}'); } catch { return {}; } })();
  res.json({ running: true, jobId: job.id, total: Number(meta.total || 0), done: Number(meta.done || 0) });
});

// v1.4.127：正文生成中断兜底——已生成的正文不可丢（用户实报"生成停止后内容区域一个字都没有"）。
// 网络中断/额度耗尽/管线异常时把已生成部分落库为草稿（status='draft'），用户可在此基础上重试补全。
// regenerate 模式原正文仍在，绝不覆盖；next 模式目标章节已有正文（异常态）同样不覆盖。
// 返回落库字数（0 表示未落库）。
async function savePartialDraftOnFailure(novel, idx, full, mode, title) {
  const text = String(full || '');
  const words = countWords(text);
  if (!text.trim() || words < 300) return 0;
  if (mode === 'regenerate') return 0;
  try {
    const cur = getChapter(novel.id, idx);
    if (cur && cur.content) return 0;
    const chTitle = String(title || '').trim() || (cur && cur.title) || `第${idx}章`;
    if (cur) {
      db.prepare("UPDATE chapters SET title = ?, content = ?, word_count = ?, status = 'draft', source = 'ai' WHERE id = ?")
        .run(chTitle, text, words, cur.id);
    } else {
      db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, word_count, status, source) VALUES (?,?,?,?,?,'draft','ai')")
        .run(novel.id, idx, chTitle, text, words);
    }
    touchNovel(novel.id);
    try { await writeChapterTxt(novel, { chapter_index: idx, title: chTitle, content: text }); } catch { /* 文件写失败不阻塞 */ }
    return words;
  } catch { return 0; }
}

router.post('/novels/:id/chapters/generate', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const { mode = 'next', chapterIndex, targetWords, overrideTitle, useReference } = req.body || {};
  // 长任务与 SSE 连接解耦：连接断开任务继续后台跑完，停止走 POST /job/abort
  const { ctrl, send, end } = startSSE(req, res, { detachOnClose: true });

  let idx;
  if (mode === 'regenerate') {
    idx = Number(chapterIndex);
  } else {
    // "下一章"逻辑：优先补第一个空内容章节，其次在已有内容的最后一章之后新建
    const firstEmpty = db.prepare("SELECT chapter_index FROM chapters WHERE novel_id = ? AND content = '' ORDER BY chapter_index LIMIT 1").get(novel.id);
    const lastDone = db.prepare("SELECT MAX(chapter_index) m FROM chapters WHERE novel_id = ? AND content != ''").get(novel.id);
    if (firstEmpty && lastDone && firstEmpty.chapter_index <= Number(lastDone.m || 0)) {
      // 空章节排在已写章节之前：说明它是"未写成功"的旧占位，用已写章节的下一章，避免重复生成已写章节
      idx = Number(lastDone.m) + 1;
      // 但若计划里该序号的占位不存在（全新扩展），使用 max+1
    } else {
      idx = firstEmpty ? firstEmpty.chapter_index : getMaxChapterIndex(novel.id) + 1;
    }
  }
  if (mode === 'regenerate' && (!idx || idx < 1)) {
    return end({ type: 'error', message: '缺少章节号' });
  }

  // v1.4.111 参考作品人物隔离黑名单（路由早期计算：开篇规划重写与正文生成都要用）。
  // 与下方 knowledgeIds 同源：手动关联 + 按题材自动匹配，保证黑名单覆盖全部启用库
  const genManualIds = getNovelKnowledgeIds(novel);
  const genAutoIds = getKnowledgeByGenres([novel.genre || ''], 2)
    .map((k) => k.id)
    .filter((id) => !genManualIds.includes(id));
  const genBorrowedNames = getNovelBorrowedNames(novel, [...genManualIds, ...genAutoIds]);
  const genBorrowedNamesBlock = buildBorrowedNamesBlock(genBorrowedNames);

  // Job 化
  let jobTry = tryCreateJob(novel.id, 'generate_chapter', { mode, chapterIndex: idx, targetWords });
  if (jobTry.conflict) {    // 存在残留 running 的 generate_chapter 任务：abort 旧任务再新建（用户点生成/重新生成，意图明确）
    // 覆盖场景：上次生成中断后 job 残留 running，导致"已有进行中的章节生成任务"永远无法重试
    const staleId = jobTry.jobId;
    if (staleId) abortJob(staleId);
    jobTry = tryCreateJob(novel.id, 'generate_chapter', { mode, chapterIndex: idx, targetWords });
  }
  if (jobTry.conflict) {
    return end({ type: 'error', message: '该小说已有进行中的章节生成任务', jobId: jobTry.jobId });
  }
  const job = jobTry.job;
  registerJobCtrl(job.id, ctrl);
  send({ type: 'job', jobId: job.id, stage: 'generate_chapter', chapterIndex: idx });
  send({ type: 'progress', progress: 5, message: `正在准备第 ${idx} 章…` });
  updateJob(job.id, { progress: 5, stream_cursor: `正在准备第 ${idx} 章…` });

  const targetWordsN = Number(targetWords) || novel.chapter_word_count || 2000;

  // 已有章节（用于记忆），过滤掉正在生成的章及其之后的章节（重新生成某章时，
  // 其后的章节尚未发生，不得作为前情注入，否则会把后面的剧情提前写进本章）
  const existing = getChapter(novel.id, idx);
  const recentChapters = getRecentChapters(novel.id, 2, idx);
  // v1.4.112：锚点采样版——预算不足丢最老摘要时，每 25 章强制保留 1 条锚点防记忆断层
  const historySummaries = buildHistorySummariesAnchored(novel.id, Math.floor(contextBudget(config) * 0.6), idx);
  const characters = getCharacters(novel.id);
  const novelFactions = getFactions(novel.id);

  // 章节标题：优先级 覆盖标题 > 已有标题 > 大纲占位 > AI 生成
  let title = overrideTitle && String(overrideTitle).trim() ? String(overrideTitle).trim()
    : (existing && existing.title && !existing.content && !isPlaceholderTitle(existing.title) ? existing.title : null);

  // v1.4.127：full 声明提到 try 外——生成中断（网络/额度/管线异常）时 catch 里
  // 把已生成部分落库为草稿，正文是长流式产物，丢一个字都是用户损失
  let full = '';

  try {
    // 开篇概要自动修正（源头治理）：用户书的方案可能本身就把中后期剧情规划进了第 1-3 章
    // （正文忠实跟概要走 → 每次重新生成都快进）。生成正文前先校验概要，命中里程碑则
    // 自动重写概要并落库，正文按修正后的概要生成——用户无需重新生成整个方案
    let summaryOverride = '';
    // 命中记录供 openingScopeBlock 点名使用（修正失败时把泛化约束升级为针对命中点的具体指令）
    let openingHits = [];
    if (idx <= 3 && existing?.summary) {
      const blob = `${existing.title || ''} ${existing.summary} ${existing.hook || ''} ${existing.arc_hint || ''}`;
      // 触发条件双通道：①规则黑名单命中（网关宕机也能拦典型形态）②LLM 开篇判定不合格
      // （枚举规则永远有漏，LLM 像"读者/总管"一样判断"这像不像开篇"）
      let summaryHits = scanLateMilestones(blob);
      openingHits = summaryHits;
      if (!summaryHits.length) {
        try {
          const outlinePeek = db.prepare("SELECT chapter_index, summary FROM chapters WHERE novel_id = ? AND summary != '' AND chapter_index BETWEEN ? AND ? ORDER BY chapter_index").all(novel.id, idx + 1, idx + 5);
          const judge = await chat({
            config,
            task: 'analysis',
            wantsJson: true,
            messages: [
              { role: 'system', content: OPENING_JUDGE_SYSTEM },
              { role: 'user', content: `【本书】《${novel.title}》（${novel.genre || '未注明'}），全书 ${novel.target_chapters || '?'} 章\n【第 ${idx} 章概要（待判定）】\n${String(existing.summary).slice(0, 400)}\n${existing.hook ? `【本章结尾钩子】${String(existing.hook).slice(0, 80)}` : ''}\n【后续章节概要（这些才是后面章节该写的事）】\n${outlinePeek.map((c) => `第${c.chapter_index}章：${String(c.summary).slice(0, 60)}`).join('\n') || '（无）'}` }
            ],
            maxTokens: 200
          });
          const jj = extractJson(judge.content) || {};
          if (jj.not_opening) {
            summaryHits = [{ label: `开篇合理性判定：${String(jj.reason || '概要内容属于中后期剧情').slice(0, 50)}`, hit: String(jj.reason || '').slice(0, 40) }];
            openingHits = summaryHits;
          }
        } catch { /* LLM 判定失败（网关不稳）→ 依赖规则黑名单结果 */ }
      }
      if (summaryHits.length) {
        send({ type: 'status', message: `检测到第 ${idx} 章概要含中后期剧情（${summaryHits[0].label}），正在自动修正概要…` });
        let fixedOk = false;
        try {
          const nextSums = [1, 2, 3].map((off) => getChapter(novel.id, idx + off)?.summary || '').filter(Boolean).map((s) => s.slice(0, 80));
          const fixed = await streamJsonWithRetry(config, {
            ctrl, send,
            baseMsgs: [
              { role: 'system', content: PLAN_CHAPTERS_SYSTEM + genBorrowedNamesBlock },
              { role: 'user', content: `${buildConceptFidelityRule(novel.concept || '')}\n\n【小说背景】《${novel.title}》（${novel.genre || '未注明'}），全书 ${novel.target_chapters || '?'} 章。当前要重写第 ${idx} 章的章节规划。\n${nextSums.length ? `后续章节概要（供参考剧情走向，这些内容第 ${idx} 章不得提前写）：\n${nextSums.map((s, i) => `第${idx + i + 1}章：${s}`).join('\n')}` : ''}\n\n【强制修正】下面这份第 ${idx} 章规划把只应在数十章后出现的中后期里程碑写进了开篇（${summaryHits.map((h) => `${h.label}：${h.hit}`).join('；')}）。第 ${idx} 章是全书开篇，必须写主角的初始处境：初入环境、实力/资源低微、面对最初的小冲突或生存压力。请重写该章规划：删除中后期里程碑情节，保留符合开篇节奏的核心（主角登场、初始困境、第一个小目标），并让结尾钩子自然引出后续剧情。\n\n原规划：\n${JSON.stringify({ [idx]: { title: existing.title, summary: existing.summary, emotion: existing.emotion, arc_hint: existing.arc_hint, hook: existing.hook } }, null, 2)}\n\n输出重写后的第 ${idx} 章规划，JSON 键为"${idx}"，字段保持 title/summary/emotion/arc_hint/hook。` }
            ],
            maxTokens: Math.max(4096, Number(config.maxTokens) || 8192),
            task: 'planning'
          });
          const fixedCh = fixed && typeof fixed === 'object' ? (fixed[String(idx)] || Object.values(fixed).find((v) => v && typeof v === 'object' && v.summary)) : null;
          if (fixedCh && fixedCh.summary) {
            const newSummary = String(fixedCh.summary);
            const newTitle = String(fixedCh.title || existing.title || `第${idx}章`);
            db.prepare('UPDATE chapters SET title = ?, summary = ?, emotion = ?, arc_hint = ?, hook = ?, beats = NULL WHERE id = ?')
              .run(newTitle, newSummary, String(fixedCh.emotion || existing.emotion || ''), String(fixedCh.arc_hint || existing.arc_hint || ''), String(fixedCh.hook || existing.hook || ''), existing.id);
            summaryOverride = newSummary;
            // 同步内存对象：后续 userPrompt 的 emotion/arc_hint/hook 引用须拿到修正后的值
            existing.title = newTitle;
            existing.summary = newSummary;
            existing.emotion = String(fixedCh.emotion || existing.emotion || '');
            existing.arc_hint = String(fixedCh.arc_hint || existing.arc_hint || '');
            existing.hook = String(fixedCh.hook || existing.hook || '');
            fixedOk = true;
            send({ type: 'status', message: `第 ${idx} 章概要已修正，按新概要生成正文…` });
          }
        } catch { /* 修正失败走下方 fallback 提示 */ }
        if (!fixedOk) {
          // 修正失败（多为网关不稳）：明确告知 + 正文 prompt 注入开篇铁律强化约束，
          // 不再静默用坏概要生成让用户白白等几分钟
          send({ type: 'status', message: `第 ${idx} 章概要自动修正失败（网络/模型不稳），将按原概要生成并强约束开篇范围——若生成结果仍像中后期剧情，建议稍后重试。` });
        }
      }
    }

    if (!title) {
      send({ type: 'status', message: `正在构思第 ${idx} 章标题…` });
      send({ type: 'progress', progress: 10, message: `正在构思第 ${idx} 章标题…` });
      const planned = novel.outline && Array.isArray(novel.outline) ? null : null;
      const planChapter = db.prepare('SELECT title, summary FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novel.id, idx);
      if (planChapter?.title && !isPlaceholderTitle(planChapter.title)) {
        title = planChapter.title;
      } else {
        const prevChapterTitle = db.prepare("SELECT title FROM chapters WHERE novel_id = ? AND chapter_index = ? AND content != ''").get(novel.id, idx - 1);
        const titleContext = buildNovelContext(novel, characters, [], [], 0, '', novelFactions)
          + (prevChapterTitle ? `\n\n上一章标题：${prevChapterTitle.title}` : '')
          + `\n\n即将创作第 ${idx} 章的剧情概要：${planChapter?.summary || '承接前文继续推进'}\n\n请为这一章拟一个贴合内容的标题。`;
        const tRes = await chat({
          config,
          messages: [
            { role: 'system', content: CHAPTER_TITLE_SYSTEM },
            { role: 'user', content: titleContext }
          ],
          maxTokens: 200
        });
        let rawTitle = (tRes.content || '').trim();
        // 清理标题：去掉引号、书名号、章节前缀（中文数字和阿拉伯数字）
        rawTitle = rawTitle.replace(/["'《》「」『』]/g, '').replace(/^第[一二三四五六七八九十百千\d]+章\s*/g, '').replace(/\n+/g, ' ').trim();
        title = rawTitle.slice(0, 15);
        if (!title || isPlaceholderTitle(title)) {
          // 第一次标题生成失败或仍为占位（模型偷懒只输出"第N章"），带剧情概要重试一次
          try {
            const retryCtx = `小说：《${novel.title}》（${novel.genre}）\n\n第 ${idx} 章剧情概要：${planChapter?.summary || existing?.summary || '承接前文继续推进'}\n\n请为这一章拟一个 4-15 字的自然标题，像真人作者随手起的，只输出标题本身。`;
            const tRes2 = await chat({
              config,
              messages: [
                { role: 'system', content: CHAPTER_TITLE_SYSTEM },
                { role: 'user', content: retryCtx }
              ],
              maxTokens: 100
            });
            let raw2 = (tRes2.content || '').trim();
            raw2 = raw2.replace(/["'《》「」『』]/g, '').replace(/^第[一二三四五六七八九十百千\d]+章\s*/g, '').replace(/\n+/g, ' ').trim();
            title = raw2.slice(0, 15);
          } catch { title = ''; }
        }
        if (!title || isPlaceholderTitle(title)) title = ''; // 留空，正文生成后按内容补拟
      }
    }

    send({ type: 'status', message: `正在创作「${title}」（目标 ${targetWordsN} 字）…` });
    send({ type: 'progress', progress: 15, message: `正在创作「${title}」…` });

    send({ type: 'status', message: '正在读取前文记忆与设定…' });

    // 上下文记忆：压缩模式下用故事状态简报替代前情摘要 + 最近章节全文
    const useCompressed = novel.context_compressed == 1 && novel.compressed_context;
    let memoryBlock = '';
    if (!useCompressed) {
      try {
        const memText = await readMemoryFile(novel);
        if (memText) {
          const memFiltered = trimMemoryToIndex(memText, idx);
          memoryBlock = trimMemoryToBudget(memFiltered, Math.floor(contextBudget(config) * 0.3));
        }
      } catch { memoryBlock = ''; }
    }

    // 全书剧情日志：每章一行确定性剧情档案（用户可手动编辑纠偏），生成第 idx 章时只注入 1..idx-1；
    // 重新生成某章保存后该行被覆盖，后续章节始终承接最新正典剧情。1M 窗口全量注入，小窗口保留最近章节。
    // v1.4.112：压缩模式下简报替代了 memoryBlock，日志预算 0.2 → 0.28（承接正典剧情的主力）。
    let storyLogBlock = '';
    try {
      storyLogBlock = buildStoryLogBlock(novel, idx, Math.floor(contextBudget(config) * (useCompressed ? 0.28 : 0.2)));
    } catch { storyLogBlock = ''; }
    // 压缩模式衔接块：简报截止后新写章节的摘要 + 上一章末尾原文（无缝续写接口）
    let continuityBlock = '';
    if (useCompressed) {
      try {
        continuityBlock = buildContinuityBlock(novel.id, idx, novel.compressed_upto_chapter, { tailChars: 1200 });
      } catch { continuityBlock = ''; }
      const lag = (getMaxChapterIndex(novel.id) || 0) - (Number(novel.compressed_upto_chapter) || 0);
      if (lag > 8) send({ type: 'status', message: `故事状态简报滞后 ${lag} 章，已注入滞后章节摘要兜底衔接；建议手动重新压缩更新简报` });
    }
    const context = useCompressed
      ? buildNovelContext(novel, characters, [], [], 0, '', novelFactions) + `\n\n【故事状态简报（已压缩，替代前情摘要与最近章节全文）】\n${novel.compressed_context}` + (continuityBlock ? `\n\n${continuityBlock}` : '')
      : memoryBlock
        ? buildNovelContext(novel, characters, recentChapters, [], contextBudget(config), memoryBlock, novelFactions)
        : buildNovelContext(novel, characters, recentChapters, historySummaries, contextBudget(config), 0, novelFactions);

    // 待回收伏笔注入：防止前期埋下的坑被遗忘（仅取本章之前埋下的）。
    // v1.4.112 千章自适应：60 → min(150, 60 + chapters/20)，超长篇 open 伏笔可达数百条。
    const totalChaptersForMem = getMaxChapterIndex(novel.id) || 0;
    const openFores = getOpenForeshadowings(novel.id, Math.min(150, 60 + Math.floor(totalChaptersForMem / 20)), idx);
    const foresBlock = formatForeshadowList(openFores)
      ? `【待回收伏笔（前面埋下的线索，本章如未回收也须自然呼应或保持存在感，不可遗忘）】\n${formatForeshadowList(openFores)}`
      : '';

    // 世界观设定注入：保证长篇写作的世界观一致性
    // 世界观设定注入：保证长篇写作的世界观一致性（v1.4.112：6000 字预算按类目优先级截断）
    const worldBlock = formatWorldSettings(getWorldSettings(novel.id))
      ? `【世界观设定（创作时须严格遵守，不得与既定设定冲突）】\n${formatWorldSettings(getWorldSettings(novel.id))}`
      : '';

    // 灵感/金手指注入：concept 只在方案生成阶段使用，正文阶段若不注入，
    // 系统文等金手指设定会随概要断线从第 2 章起淡出。每章强制携带灵感核心。
    const conceptText = String(novel.concept || '').trim();
    // 上限 900：种子新增世界观格局与故事引擎两段后，600 会切掉尾部的"前五章方向"
    const conceptBlock = conceptText
      ? `\n【灵感设定（本书设定的真相来源，每章创作都必须遵守）】\n${conceptText.slice(0, 900)}${conceptText.length > 900 ? '…（灵感较长已截断）' : ''}\n- 若灵感含系统/金手指设定，本章必须按其规则自然延续（任务/奖励/惩罚/面板等至少一处体现），不得让金手指本章消失`
      : '';

    // 关键剧情事实锚点：长期连载中防设定冲突与关键信息遗忘（仅取本章之前确立的）
    // v1.4.112 千章自适应：80 → min(200, 80 + chapters/10)
    const kmItems = getKeyMoments(novel.id, Math.min(200, 80 + Math.floor(totalChaptersForMem / 10)), idx);
    const kmBlock = formatKeyMoments(kmItems)
      ? `【本书已确立的关键剧情事实（长期记忆锚点，创作时必须遵循，不得与已发生事实矛盾，也不要重复叙述已明确交代过的事）】\n${formatKeyMoments(kmItems)}`
      : '';

    // 阶段记忆（卷快照）：超长连载中早期剧情不丢，注入最近阶段快照（仅取本章之前封存的阶段）
    // v1.4.112 千章自适应：3 → min(8, 3 + chapters/200)
    const stageMemoriesBefore = getStageMemories(novel.id, idx);
    const stageLimit = Math.min(8, 3 + Math.floor(totalChaptersForMem / 200));
    const stageBlock = formatStageMemories(stageMemoriesBefore, stageLimit)
      ? `【前情阶段摘要（更早章节的长效记忆浓缩，供把握历史走向；创作时须与之一致，可自然延续其局势）】\n${formatStageMemories(stageMemoriesBefore, stageLimit)}`
      : '';

    // 角色档案：性格核心与言行习惯，创作时必须保持，防角色性格突变。
    // 主角排最前 + 截断（v1.4.112 千章自适应：3500 + min(2000, chapters)，防配角累积挤占主角权重）
    const profileItems = getCharacterProfiles(novel.id);
    const protagNames = new Set(characters.filter((c) => c.role_type === '主角').map((c) => c.name));
    profileItems.sort((a, b) => (protagNames.has(b.char_name) ? 1 : 0) - (protagNames.has(a.char_name) ? 1 : 0));
    let profileText = formatCharacterProfiles(profileItems);
    const profileCap = 3500 + Math.min(2000, totalChaptersForMem);
    if (profileText.length > profileCap) profileText = profileText.slice(0, profileCap);
    const profileBlock = profileText
      ? `【角色档案（性格核心与说话风格，创作时必须保持，不得让角色性格突变、言行前后矛盾）】\n${profileText}`
      : '';

    // P0-P3 增强记忆块：分层摘要树 + 结构化事实 + 角色时间线 + 故事时间线 + 逾期伏笔 + 文笔漂移
    // v1.4.112：压缩模式下跳过分层摘要树（与简报重复），结构化块保留
    const enhancedMemBlock = buildEnhancedMemoryBlock(novel.id, idx, { skipHier: useCompressed });

    // P0-2: RAG 检索 — 检索与"上一章结尾 + 本章概要"最相关的历史片段，作为设定背景参考
    // 注意：query 若用占位符概要（自动生成占位）会导致检索结果随机、污染正文，须优先用上一章结尾兜底
    let ragBlock = '';
    try {
      const ragQueryParts = [];
      const prevTailForRag = db.prepare("SELECT content FROM chapters WHERE novel_id = ? AND chapter_index = ? AND content != ''").get(novel.id, idx - 1)?.content || '';
      if (prevTailForRag) ragQueryParts.push(String(prevTailForRag).slice(-200));
      if (existing?.summary && !String(existing.summary).includes('自动生成占位') && !String(existing.summary).includes('根据大纲推进剧情')) {
        ragQueryParts.push(existing.summary);
      }
      if (!ragQueryParts.length) ragQueryParts.push(title);
      const ragChunks = retrieveRelevantCached(novel.id, ragQueryParts.join(' '), 4, idx);
      ragBlock = formatRagBlock(ragChunks);
    } catch { /* RAG 检索失败不阻塞 */ }

    // 小说宪法 + 角色语音档案（跨模型一致性锚点）
    const constitution = getConstitution(novel.id);
    const charVoices = formatCharacterVoices(novel.id);
    // 知识学习库注入：用户手动关联 + 按题材自动匹配
    const manualIds = getNovelKnowledgeIds(novel);
    const autoIds = getKnowledgeByGenres([novel.genre || ''], 2)
      .map((k) => k.id)
      .filter((id) => !manualIds.includes(id));
    const knowledgeIds = [...manualIds, ...autoIds];
    // v1.4.130 使用端可见性：与方案路由同款——勾选了未学完/学习失败的库时显式提示，
    // 不让 formatKnowledgeBlock 的静默过滤吞掉"为什么没学到"的答案
    const chapterUnlearned = getUnlearnedCorporaTitles(manualIds);
    if (chapterUnlearned.length) {
      send({ type: 'status', message: `知识库《${chapterUnlearned.join('》《')}》尚未学习完成，本次正文未注入其内容` });
    }
    const knowledgeBlock = formatKnowledgeBlock(knowledgeIds);
    let knowledgeSamples = '';
    let plotReferenceBlock = '';
    // v1.4.132 一手章法示范：按本章标题/概要/钩子检索参考书同类场景的块级章法
    // （综合报告是全书平均的二手概括，块级数据才是"这个场景人家实际怎么写"）
    let chapterCraftBlock = '';
    if (knowledgeIds.length) {
      const craftQuery = [existing?.title, existing?.summary, existing?.hook, existing?.arc_hint]
        .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      chapterCraftBlock = getChunkCraftBlock(knowledgeIds, { query: craftQuery, maxChars: 2400 });
      knowledgeSamples = knowledgeIds.map((id) => { const s = getSampleSnippets(id, 1800); return s ? scrubNames(s, getCorpusBorrowedNames([id])) : null; }).filter(Boolean).join('\n\n---\n\n').slice(0, 5000);
      // 汇总剧情参考：从各知识库提取可借鉴的剧情结构信息（只取结构描述，不注入含角色的原文片段）
      const plotRefs = knowledgeIds.map((id) => {
        const snippets = getSampleSnippets(id, 2000);
        if (!snippets) return null;
        const firstScene = snippets.split('\n\n')[0] || '';
        // 仅保留不含中文人名迹象的纯叙述句段，避免把其他作品角色名带进本书
        const lines = firstScene.split('\n').filter((l) => {
          const s = l.trim();
          if (!s || s.length < 8) return false;
          // 含典型对话引导词或常见人名用字比例高的行跳过
          if (/[:：]"/.test(s) || /"[:：]/.test(s)) return false;
          return true;
        });
        const brief = scrubNames(lines.slice(0, 3).join(' ').slice(0, 200), getCorpusBorrowedNames([id]));
        return brief || null;
      }).filter(Boolean);
      if (plotRefs.length) {
        plotReferenceBlock = `\n\n【已导入同类小说的剧情结构参考（仅概括其节奏特点，属其他作品——人物名/称谓严禁用于本书；地名可复用；情节可借鉴其节奏与冲突结构，但事件组合与因果链须改编，不得原样照搬）】\n${plotRefs.join('\n')}`;
      }
    }
    const skillIds = mergeSkillIds(novel);
    // 题材联动：技能 tags 含小说题材关键词的自动带入选，降低手动配置成本
    const autoSkillIds = recommendSkillsForGenre(novel.genre).filter((id) => !skillIds.includes(id));
    const skillsBlock = formatSkillsBlock([...skillIds, ...autoSkillIds]);
    let dynKnowledgeSamples = '';   // 动态召回的知识库片段（beats 生成后填充，失败回退固定取样）
    let dynStyleSnippets = '';      // 动态召回的风格范文片段
    let styleDNABlock = '';         // 风格 DNA 量化注入块
    // 章节分型注入（v1.4.106 B1/B2/B9）：开篇章带方案黄金三章目标，强度章按 intensity 分型
    const planExtras = (novel.plan_extras && typeof novel.plan_extras === 'object') ? novel.plan_extras : (() => { try { return JSON.parse(novel.plan_extras || '{}'); } catch { return {}; } })();
    const chapterIntensity = (() => {
      const n = Number(existing?.intensity);
      return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null;
    })();
    const chapterTypeBlock = buildChapterTypeBlock({ idx, intensity: chapterIntensity, goldenThree: planExtras.golden_three || [] });
    const chapterSysOpts = {
      constitution: constitution || '',
      characterVoices: charVoices || '',
      chapterTypeBlock,
      knowledgeBlock: (knowledgeBlock + (knowledgeSamples ? KNOWLEDGE_SAMPLE_INTRO + knowledgeSamples : '') + plotReferenceBlock + chapterCraftBlock).trim(),
      skillsBlock,
      genre: novel.genre,
      // v1.4.111 参考作品人物隔离铁律块（空名单时为空串，buildChapterSystem 自会跳过）
      borrowedNamesBlock: genBorrowedNamesBlock,
      // v1.4.161 毒点禁令块（灵感明令禁止转世重生/绿帽等时注入；空时为空串自动跳过）
      poisonBanBlock: buildPoisonBanBlock(novel.concept || '', getEnabledPluginPoisonRules())
    };

    // 写作备忘注入（v1.4.107 C17）：方案提炼的一页速览，每章生成时随系统提示带入，
    // 防止写到中后期忘了核心卖点/对抗轴/爽点节奏这些"初心"
    try {
      const extras = novel.plan_extras || {};
      if (Array.isArray(extras.memo) && extras.memo.length) {
        chapterSysOpts.memoBlock = `【写作备忘（本书速览，每章都须贴合）】\n${extras.memo.map((m) => `- ${m}`).join('\n')}`;
      }
    } catch { /* 备忘注入失败不阻塞 */ }

    // 场景节拍（beats）：优先使用方案阶段生成的细纲，否则运行时生成
    let beatsBlock = '';
    try {
      const storedBeats = existing?.beats ? (() => { try { return JSON.parse(existing.beats); } catch { return null; } })() : null;
      if (Array.isArray(storedBeats) && storedBeats.length) {
        const lines = storedBeats.map((b, i) => {
          return `场景${i + 1}「${b.scene || ''}」（${b.location || ''}）
- 出场：${b.characters || ''}
- 发生：${b.action || ''}
- 细节：${b.sensory_detail || ''}
- 作用：${b.purpose || ''}${b.tone ? `｜情绪：${b.tone}` : ''}`;
        }).filter(Boolean).join('\n\n');
        beatsBlock = lines ? `【本章场景规划（细纲，每个 beat 的关键画面、转折与信息必须真实落实到正文，不得漏拍、不得合并关键转折，先后顺序不打乱；场景之间自然过渡，最后落实钩子）】\n${lines}` : '';
      } else {
        send({ type: 'status', message: '正在规划本章场景…' });
        const btRes = await chat({
          config,
          task: 'writing',
          messages: [
            { role: 'system', content: CHAPTER_BEAT_SYSTEM },
            { role: 'user', content: `小说：《${novel.title}》题材：${novel.genre}\n第${idx}章 ${title}\n本章剧情概要：${summaryOverride || existing?.summary || '承接前文继续推进'}\n本章情绪基调：${existing?.emotion || '（由你判断）'}\n本章推进：${existing?.arc_hint || '推进主线'}\n${conceptText ? `灵感核心（系统/金手指等设定须在场景中自然延续）：${conceptText.slice(0, 200)}\n` : ''}\n出场角色参考：${characters.map((c) => c.name + '（' + (c.role_type || '配角') + '）').join('、') || '（由你判断）'}\n${idx <= 3 && characters.length ? `【出场限制】本章属全书开局阶段：场景中只允许主角及概要中明确点名的角色出现，其他角色（主角团/反派/导师等后续人物）严禁以任何形式出现——包括对话、回忆、照片、梦境、他人转述；严禁出现"秘境归来""与同伴会合"等中后期情节。` : ''}\n\n请将本章拆解为场景级 beat。` }
          ],
          maxTokens: 2000,
          wantsJson: true
        });
        const beats = extractArray(btRes.content);
        if (Array.isArray(beats) && beats.length) {
          // 保存到数据库以供后续章节引用
          try {
            db.prepare('UPDATE chapters SET beats = ? WHERE id = ?').run(JSON.stringify(beats), existing?.id || 0);
          } catch { /* 保存失败不阻塞 */ }
          const lines = beats.map((b, i) => {
            return `场景${i + 1}「${b.scene || ''}」（${b.location || ''}）
- 出场：${b.characters || ''}
- 发生：${b.action || ''}
- 细节：${b.sensory_detail || ''}
- 作用：${b.purpose || ''}${b.tone ? `｜情绪：${b.tone}` : ''}`;
          }).filter(Boolean).join('\n\n');
          beatsBlock = lines ? `【本章场景规划（每个 beat 的关键画面、转折与信息必须真实落实到正文，不得漏拍、不得合并关键转折，先后顺序不打乱；场景之间自然过渡，最后落实钩子）】\n${lines}` : '';
        }
      }
    } catch { /* beats 失败不阻塞，直接进入正文创作 */ }

    // ===== 动态召回（风格范文 + 知识库参考片段）=====
    // 查询串：本章概要 + beat 场景描述 + 出场人物，与当前创作内容强相关
    try {
      const beatTexts = (() => {
        try {
          const storedBeats = existing?.beats ? JSON.parse(existing.beats) : null;
          return Array.isArray(storedBeats) ? storedBeats : null;
        } catch { return null; }
      })();
      const recallParts = [];
      const summaryForRecall = existing?.summary && !String(existing.summary).includes('自动生成占位') && !String(existing.summary).includes('根据大纲推进剧情')
        ? existing.summary : '';
      if (summaryForRecall) recallParts.push(summaryForRecall);
      if (Array.isArray(beatTexts) && beatTexts.length) {
        recallParts.push(beatTexts.map((b) => `${b.scene || ''} ${b.action || ''} ${b.purpose || ''}`).join(' '));
      }
      if (characters.length) recallParts.push(characters.map((c) => c.name).join(' '));
      const recallQuery = recallParts.join(' ').slice(0, 2000) || title;

      // 知识库动态召回：成功则替换固定取样
      if (knowledgeIds.length) {
        const kr = getNovelKnowledgeSnippets(knowledgeIds, recallQuery, { topK: 5, maxChars: 4000 });
        if (kr.snippets) dynKnowledgeSamples = scrubNames(kr.snippets, genBorrowedNames);
      }
      // 风格范文动态召回 + DNA 融合注入
      const styleIdList = parseStyleIds(novel);
      if (styleIdList.length) {
        const sr = getNovelStyleSnippets(styleIdList, recallQuery, { topK: 4, maxChars: 3000 });
        if (sr.snippets) dynStyleSnippets = scrubNames(sr.snippets, genBorrowedNames);
        const enabledStyles = getStyles(styleIdList);
        const dnas = enabledStyles
          .map((s) => { try { return s.style_dna ? JSON.parse(s.style_dna) : null; } catch { return null; } })
          .filter(Boolean);
        if (dnas.length) {
          try { styleDNABlock = formatDNABlock(mergeDNA(dnas)); } catch { /* DNA 注入失败不阻塞 */ }
        }
      }
      if (dynKnowledgeSamples || dynStyleSnippets) {
        send({ type: 'status', message: '已按本章场景动态召回参考片段（范文/同类作品）' });
      }
    } catch { /* 动态召回失败走固定注入回退 */ }
    if (dynKnowledgeSamples) {
      chapterSysOpts.knowledgeBlock = (knowledgeBlock + KNOWLEDGE_SAMPLE_INTRO + dynKnowledgeSamples + plotReferenceBlock + chapterCraftBlock).trim();
    }
    if (dynStyleSnippets) chapterSysOpts.styleSnippets = dynStyleSnippets;
    if (styleDNABlock) chapterSysOpts.styleDNA = styleDNABlock;

    // 联网参考同类小说
    let referenceBlock = '';
    if (useReference) {
      try {
        send({ type: 'status', message: '正在搜索同类热门小说参考…' });
        const refResp = await fetch(`http://localhost:${req.socket.localPort}/api/novels/${novel.id}/reference-search`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }
        }).catch(() => null);
        if (refResp && refResp.ok) {
          const refData = await refResp.json();
          if (refData.formatted) {
            referenceBlock = '\n\n' + refData.formatted;
            send({ type: 'status', message: '已加载同类小说参考，将在创作中借鉴其节奏与手法' });
          }
        }
      } catch { /* 参考搜索失败不阻塞 */ }
    }

    // 记忆链补建（源头治理）：上一章若是手动粘贴/外部编辑的，没有摘要与状态快照，
    // 前情摘要链、脉络时间线、角色状态全部缺失 → 续不上、剧情重演。生成前先补建。
    try {
      await backfillChapterMemory(novel, config, send, idx);
    } catch { /* 补建失败不阻塞 */ }

    // 上一章结尾片段：强制本章从它续写，防止跑题（模型易忽略模糊的前情）
    const prevChapter = db.prepare("SELECT title, content, summary, beats FROM chapters WHERE novel_id = ? AND chapter_index = ? AND content != ''").get(novel.id, idx - 1);
    // 下一章概要衔接校准：上一章实际正文（手动粘贴/改写）与本章规划概要脱节时自动改写概要桥接，
    // 改写结果落库 + 走 summaryOverride，让【本章剧情概要】【全书脉络时间线】都用校准后的版本
    let calibratedSummary = null;
    try {
      calibratedSummary = await calibrateNextSummary(novel, config, send, idx, prevChapter?.content);
    } catch { /* 校准失败不阻塞 */ }
    if (calibratedSummary) summaryOverride = calibratedSummary;
    const prevChapterSummary = prevChapter?.summary ? `\n上一章概要：${prevChapter.summary}` : '';
    let prevBeatsBlock = '';
    if (prevChapter?.beats) {
      try {
        const prevBeats = JSON.parse(prevChapter.beats);
        if (Array.isArray(prevBeats) && prevBeats.length) {
          const lines = prevBeats.map((b, i) => `场景${i + 1}「${b.scene || ''}」：${b.action || ''}`).join('\n');
          prevBeatsBlock = `\n上一章细纲：\n${lines}`;
        }
      } catch { /* 解析失败不阻塞 */ }
    }
    // 常规 1200 字；上一章没有摘要时（补建失败/离线模式）正文是唯一前情来源，加大到 2000 字
    const prevTailLen = mode === 'regenerate' ? 1500 : (prevChapter?.summary ? 1200 : 2000);
    const prevTailBlock = prevChapter
      ? `【上一章结尾（本章必须从上一章结尾的场面直接续写，严格延续时间/地点/人物/悬念，不得倒回上一章开头重新描写同一场景，不得重复已经发生过的事件）】
上一章《${prevChapter.title}》${prevChapterSummary}${prevBeatsBlock}
上一章结尾：
…${String(prevChapter.content).slice(-prevTailLen)}
【衔接要求】
- 本章第一句必须紧接上述"上一章结尾"的最后一个人物动作、一句对话或一个悬念往下写，让读者感到前后两章是连续的。
- 开头不得另起炉灶介绍新场景/新人物/新设定，不得从"时间过去了很久""另一边""与此同时"等跳转话术另开一线。
- 若上一章结尾主角正处在某个地点/某个动作中，本章开头就从这个地点/动作继续。
- 不得引入上一章未出现的设定/能力/物品（如系统、功法、武器等），除非在上一章已有铺垫。
- 正文优先铁律：若【本章剧情概要】与上述上一章实际结尾冲突（概要默认的前情在实际正文里没发生过），一律以上一章实际正文为准续写，概要只取其后仍适用的推进方向。`
      : '';

    const regenNote = mode === 'regenerate'
      ? (idx === 1
        ? '\n【本章为重新生成——本章是全书第一章，请基于剧情大纲重新创作故事开篇，只写开篇引子/初始场景/主角登场，不得引入中后期剧情、势力、角色或冲突，不得从上一章结尾续写（因为前面没有任何章节）】'
        : `\n【本章为续写——请紧接上一章结尾续写本章，本章第一句必须是上一章最后一句话的自然延续。不要重新介绍场景/人物/设定，直接从上一章结尾的瞬间接续。本章剧情以大纲概要为准，但开场必须承接上一章结尾的悬念/动作/对话。】`)
      : '';
    // 第一章开局路线轮换：每本书每次生成交替指定不同切入路径，打散"每本书都同款开局"的模板分布。
    // 配合 scanOpeningCliche（禁止唤醒模板）形成"指定路线 + 禁止套路"的双向挤压。
    const OPENING_ROUTES = [
      { name: '动作中途', desc: '从主角正在做的一件事做到一半时开场——读者直接看见进行中的动作，再顺着动作带出他在哪、处境如何' },
      { name: '对话中途', desc: '以一句正在进行的对话开场（有火药味或有信息量），说话人是谁随后自然带出，背景信息藏在对话缝隙里' },
      { name: '反常细节', desc: '从一个"不对劲"的具体细节开场——眼前的东西少了一样/多了一样/不该出现的出现了，让读者先起疑，再跟主角一起查明' },
      { name: '声音先至', desc: '以一个具体的声音开场（喊声/爆炸声/敲门声/机器响/动物叫），先闻其声再见其人，声源牵出场景' },
      { name: '物件特写', desc: '以一件对主角有意义的物件特写开场，物件暗示处境或来历，再由物件牵引出人与事' },
      { name: '体感先行', desc: '以一个身体感受开场（冷/疼/饿/烫/晕/耳鸣），感受先于解释，让读者先共情再看清处境' }
    ];
    const openingRoute = OPENING_ROUTES[Math.floor(Math.random() * OPENING_ROUTES.length)];
    // 开篇铁律对第一章首次生成与重新生成都生效（此前只在 regenerate 生效，首次生成是模板重灾区）
    const ch1Note = idx === 1
      ? `\n【开篇铁律——第一章必须从具体场景/动作切入，直接用画面开篇，不要铺世界观、不要抒情、不要主角独白】\n- 本章指定开局路线【${openingRoute.name}】：${openingRoute.desc}\n- 禁止模板化开篇：不得写"主角死亡后眼前一黑/再睁眼/加班猝死/胸痛/过劳死"等AI默认穿越模板，用灵感中描述的具体死亡方式开篇\n- 开篇前两句必须建立空间感：在哪里、什么时间、光线/温度/声音/气味——用1-2个感官细节把读者放进场景，然后再让角色动起来\n- 穿越过程只占一两句话的过渡，不得大段描写穿越前的现代生活细节、死亡过程、查看手机电量等套路内容\n- 开篇前50字内必须出现主角名字和具体的动作/处境，不得用"他"指代到底`
      : '';

    // 开局出场白名单：前3章严禁中后期角色登场，防止初稿就让反派/主角团提前出场
    // （只在概要中明确点名的角色才放行；beats 不参与判定——beats 可能已被角色污染）
    // 注意：主角须精确匹配 role_type==='主角'，"主角团"成员属中后期同伴，仅概要点名时放行
    let castBlock = '';
    if (idx <= 3 && characters.length) {
      const summaryText = String(existing?.summary || '');
      const protagonists = characters.filter((c) => String(c.role_type || '') === '主角');
      const allowedNames = protagonists.map((c) => c.name)
        .concat(characters.map((c) => c.name).filter((n) => summaryText.includes(n)));
      const later = characters.filter((c) => !allowedNames.includes(c.name));
      if (later.length) {
        castBlock = `\n【开局出场限制（第 ${idx} 章属全书开局阶段，必须严格遵守）】
- 本章允许出场或被提及的角色，仅限：${[...new Set(allowedNames)].join('、')}，以及本章剧情概要中明确点名的角色。
- 以下角色属后续章节才会登场的人物，本章严禁让他们以任何形式出现——包括正面出场、对话、回忆、梦境、照片、书信、他人转述：${later.map((c) => c.name + '（' + (c.role_type || '配角') + '）').join('、')}。
- 本章严禁出现"从秘境/试炼/大比归来""与同伴会合""宗门/势力日常"等中后期才能发生的情节；开局阶段主角应处于符合本章概要的初始处境（如初入新世界、孤立无援）。
 - 若上方【主要角色】清单或场景规划中出现了上述角色的名字（含场景细节里的痕迹），一律忽略并以本限制为准。`;
      }
    }

    // 开篇范围硬约束（prompt 层兜底，不依赖网关）：概要若含中后期剧情（概要修正失败时），
    // 模型必须只写概要中符合开篇阶段的部分；有具体命中点时点名禁止（遵守率远高于泛化约束）
    let openingScopeBlock = '';
    if (idx <= 3) {
      openingScopeBlock = `\n【开篇范围硬约束（第 ${idx} 章属全书开局，最高优先级）】
- 本章正文只允许出现开篇阶段的内容：主角在初始环境中登场、实力/资源/地位处于起点、最初的生存压力或小冲突、主线引子。
- 若"本章剧情概要"或"本章场景规划"中出现了明显需要数十章铺垫才可能发生的事（强大实力/高位身份/团队齐整/重大冲突决战/复仇或事业已达成等），一律只作为远景目标提及（一笔带过或完全略去），严禁作为本章实际发生的情节展开。
- 概要与开篇阶段冲突时，以本约束为准：把概要中符合开篇的部分写实写细，超出开篇阶段的内容删除。`;
      if (openingHits.length) {
        openingScopeBlock += `\n- 【命中点禁写清单】概要中以下内容已被判定为中后期剧情，本章正文严禁出现、严禁展开：${openingHits.map((h) => `「${String(h.hit).slice(0, 30)}」（${h.label}）`).join('；')}。这些内容只能作为主角尚未触及的远期目标或不存在的传闻，本章只写主角走向它们的第一小步。`;
      }
    }

    // 全书脉络注入（防快进源头）：把全书章节概要压缩成脉络时间线，标注本章所处阶段，
    // 明确"概要时间线在本章之后的内容都是后面章节的事，严禁提前写进本章"
    // 角色状态快照注入（逻辑一致性防护）：断腿的人下章健步如飞、没见过面直呼其名、
    // 谁知道什么秘密——以上一章末的状态快照为准
    let charStateBlock = '';
    {
      const st = getLatestCharacterStates(novel.id, idx);
      if (st.list.length) {
        // 注入端预算保护：状态链已全量保留（配角不再被 20 人截断丢弃），注入时按需截总长，
        // 优先保留最新/重头信息——单行超长说明该角色变更多多行记录，角色超过 60 人时折叠次要项。
        const shown = st.list.length > 60 ? st.list.slice(0, 60) : st.list;
        let body = shown.map((s) => `- ${s.name}：${s.changes || ''}`).join('\n');
        if (body.length > 3000) {
          body = body.slice(0, 3000) + '\n（角色状态过多，本节截断展示，完整状态见记忆库）';
        }
        charStateBlock = `\n【角色当前状态（截至第${st.chapterIndex}章末，本章必须严格遵守，不得矛盾）】\n${body}${st.list.length > shown.length ? `\n（另有 ${st.list.length - shown.length} 个配角状态已折叠）` : ''}\n- 角色状态在本章只允许按剧情合理演变，不得无故消失（伤势/知情事项/关系不得无故清零）`;
      }
    }

    let arcTimelineBlock = '';
    {
      const allChs = db.prepare("SELECT chapter_index, summary FROM chapters WHERE novel_id = ? AND summary != '' ORDER BY chapter_index").all(novel.id);
      if (allChs.length > 2) {
        const pos = allChs.findIndex((c) => c.chapter_index === idx);
        const lines = [];
        // 千章级连载的上下文预算防御：每 5 章一行的详细脉络只保留"最近 120 章 + 本章前后"，
        // 更早的章节压成一行总量提示（防止几十 KB 时间线挤爆提示词）。反漂移信号不变——
        // 「后续，严禁提前写」的关键约束仍覆盖全书，只是更早前情改引分层摘要/剧情日志。
        const detailEnd = Math.max(pos > 0 ? idx : 0, allChs[allChs.length - 1].chapter_index - 120);
        const detailStart = detailEnd - 120 * 5;
        const coarseSkipped = allChs.filter((c) => c.chapter_index < detailStart);
        if (coarseSkipped.length) {
          lines.push(`第1-${coarseSkipped[coarseSkipped.length - 1].chapter_index}章（前情，早期脉络从略——以【分层摘要树】【剧情日志】为准，本章及后续严禁复刻或提前写这些早期剧情）`);
        }
        for (let i = 0; i < allChs.length; i += 5) {
          const seg = allChs.slice(i, i + 5);
          if (seg[0].chapter_index < detailStart) continue;
          const segNo = `${seg[0].chapter_index}-${seg[seg.length - 1].chapter_index}`;
          const before = pos >= 0 && seg[seg.length - 1].chapter_index < idx;
          const after = pos >= 0 && seg[0].chapter_index > idx;
          const tag = before ? '（前情）' : after ? '（后续，严禁提前写）' : '（本章附近）';
          lines.push(`第${segNo}章${tag}：${seg.map((c) => String(c.summary).slice(0, 22)).join(' / ')}`);
        }
        arcTimelineBlock = `\n【全书脉络时间线（本章只写"本章附近"段落的内容，标"后续"的段落是后面章节的戏，严禁提前发生）】\n${lines.join('\n')}`;
      }
    }

    // 大纲时序纪律（防"未创办先拥有"）：大纲/时间线里的后续元素（势力/物品/头衔/人脉）只能停在"未来"，
    // 防止模型把大纲里的远期设定当成已成立事实提前写进正文
    let outlineDisciplineBlock = '';
    {
      const futureCnt = db.prepare("SELECT COUNT(*) AS n FROM chapters WHERE novel_id = ? AND summary != '' AND chapter_index > ?").get(novel.id, idx).n;
      if (novel.outline || futureCnt > 0) {
        outlineDisciplineBlock = `\n【大纲时序纪律（防止"未创办先拥有"，最高优先级）】
- 【剧情大纲】与【全书脉络时间线】是全书路线图：其中标"后续"的章节概要所提到的组织/势力/物品/功法/头衔/官职/人脉，在本章时间点上一律视为"尚未发生"。
- 主角在本章尚未创办的势力、尚未获得的物品、尚未上任的职位、尚未结识的人物，本章严禁以"已创办/已拥有/已上任/已结识"的状态出现——只能作为"正在谋划/初次听闻/远期目标"。
- 自查：本章正文中主角拥有的每样东西、担任的每个职位、打交道的每个组织，都必须能在【上一章结尾】【角色当前状态】【前情摘要】中找到来源；找不到来源的，删除或改写为尚未达成。`;
      }
    }

    const userPrompt = `${context}
${prevTailBlock}
【角色隔离铁律（必须严格遵守）】
- 本书能出现的角色，只限上方【主要角色】【角色档案】中列出的本书角色。
- 任何参考作品/样本/搜索结果中出现的人物名、地名、组织名、势力名、物品名（即使眼熟），一律禁止写进本书正文。
- 若记不清某角色是否属于本书，宁可不用，也不要冒用参考作品中的名字。
【角色记忆铁律】
- 禁止编造不存在的对话回忆：角色"回想起""想起""记得"的对话或事件，必须是本章前面已经明确写过的内容，不得编造本章未出现的对话或事件。
- 角色之间的基本关系（师徒、住所、相识与否）必须以【角色档案】中的设定为准，角色不知道的信息不要写"他不知道"——直接避免涉及该信息。
- 角色说过的每一句话必须在本章正文中有明确出处，不得让角色"想起"本章未发生过的对话。
 ${foresBlock}
 ${worldBlock}
 ${conceptBlock}
 ${storyLogBlock}
 ${kmBlock}
 ${stageBlock}
 ${profileBlock}
 ${enhancedMemBlock}
 ${ragBlock}
 ${castBlock}
 ${openingScopeBlock}
 ${charStateBlock}
 ${arcTimelineBlock}
 ${outlineDisciplineBlock}
 ${beatsBlock}
 ${referenceBlock}
 
 本章信息：
${regenNote}
${ch1Note}
- 章节序号：第 ${idx} 章
- 全书共 ${novel.target_chapters || '?'} 章，当前处于 ${chapterStageLabel(idx, novel.target_chapters)}
- 章节标题：${title}
- 本书主角：${characters.filter((c) => String(c.role_type || '').includes('主角')).map((c) => c.name).join('、') || '（见【主要角色】中 role_type 为"主角"的角色）'}
- 本章剧情概要：${summaryOverride || (existing?.summary && !String(existing.summary).includes('自动生成占位') && !String(existing.summary).includes('根据大纲推进剧情') ? existing.summary : '（未提供）——一切情节以衔接上方【上一章结尾】的场面为准')}
${existing?.emotion ? `- 本章情绪基调：${existing.emotion}（全章要有意识地营造该情绪氛围，但不能全程紧绷——情绪要有起伏，以该基调为底色）` : ''}
${existing?.arc_hint ? `- 本章推进的剧情线：${existing.arc_hint}（本章的戏份应优先围绕这条线展开，其余线索以呼应/推进伏笔为主）` : ''}
${existing?.hook ? `- 本章结尾钩子：${existing.hook}（全章情节要水到渠成地导向这个结尾，收尾时落实到具体场景/物件/对话，让读者想翻下一章）` : ''}
- 小说类型：${novel.genre || '未设定'}，本章的题材基调必须严格符合该类型（恐怖小说要有恐怖氛围与惊悚逻辑，玄幻要有修炼体系，都市要有现实感，不得脱离类型写走样）
- 目标字数：约 ${targetWordsN} 字

  重要：正文开头不要写章节标题（如"第X章 XXX"），直接从故事内容开始。标题由系统独立管理。
 ${prevChapter ? `\n【关键衔接要求】本章第一句必须从上文"上一章结尾"的最后一个动作/对话/悬念直接接续。上章结尾停在："…${String(prevChapter.content).slice(-100)}"。本章开场必须是这个画面的下一秒，不得另起炉灶。` : ''}
 ${(() => {
    // 章末因果链：下一章概要已规划时，要求本章结尾钩子自然导向它（下一章开篇顺理成章），
    // 同时严禁提前演出下一章剧情
    const nc = getChapter(novel.id, idx + 1);
    return nc && nc.summary && !String(nc.summary).includes('自动生成占位')
      ? `\n【下一章预告（因果衔接）】下一章将写：${String(nc.summary).slice(0, 120)}。本章结尾钩子应自然导向该事件（留下人物决定/线索浮现/危机逼近的迹象），让下一章开篇顺理成章；但严禁在本章把下一章的剧情提前写出来。`
      : '';
  })()}

 请开始创作本章正文。`;

    // 整体预算封顶：各记忆块叠加超窗时，剥离低优先级块保住铁律与本章信息
    const promptBudget = Math.floor(contextBudget(config) * 0.5);
    const trimResult = trimUserPromptToBudget(userPrompt, promptBudget);
    const userPromptFinal = trimResult.text;
    if (trimResult.dropped.length) {
      send({ type: 'status', message: `上下文超预算，已自动裁剪：${trimResult.dropped.join('、')}` });
    }

    send({ type: 'status', message: '上下文准备完成，正在生成正文…' });
    send({ type: 'progress', progress: 20, message: `正在生成第 ${idx} 章正文…` });
    checkMemoryPressure(); // 生成前检查内存

    // 整章生成 + 自动质检循环：每版生成后自动检查（跑题/AI 味/剧情一致性），凡检出问题一律整章重新生成，最多重试 MAX_AUTO_REGENERATE 次
    // v1.4.127：full 已提升到 try 外（失败兜底需要 catch 里访问已生成部分）
    let finishReason = 'stop';
    let finalDetect = { score: 0, issues: [] };
    let finalBlacklist = [];
    let finalRounds = [];
    let lastProblems = [];
    let structureFixes = []; // 表达层结构问题（失衡/口癖/复述），注入润色定向修复，不触发整章重生成
    let rdInfo = null; // 可读性检测结果提升（v1.4.122）：达标提优（质感提升）用它判断"及格但平庸"的章节
    // 质量指标收集（v1.4.106 C2）：对白比例/章尾钩子/衔接校验/重生成次数/耗时，落库到 quality_metrics
    let chapterDialogRatio = 0;
    let chapterHookOk = true;
    let junctionOk = true;
    // 全章 LLM 整章改写总预算：定向润色/autoPolish/文笔门/交叉终审共用。
    // 每轮整章改写都会让文字向模型默认文风收敛，叠加多层润色会把 AI 味越洗越重，故设硬上限
    let llmRewriteBudget = 5;
    const perMax = Math.max(2000, Math.min(8000, Math.round(targetWordsN * 1.2)));

    const buildRegenFeedback = (problems) => {
      const lines = problems.map((p, i) => `${i + 1}. ${p.desc}`).join('\n');
      // 提取具体问题句，注入到反馈中
      const specificIssues = problems.filter((p) => p.quote).map((p) => `  问题句：「${p.quote}」→ ${p.fix || '需改写'}`).join('\n');
      return `【上一版未通过自动检查，本次整章重新生成必须修正的问题】
${lines}
${specificIssues ? `\n具体问题句：\n${specificIssues}` : ''}

请按上述问题整体重写本章：修正这些错误，其余内容保持人类写作风格，剧情与人设不变。禁止再使用"像/仿佛/如同/好似"等明喻句式，禁止连续3个以上超短句，禁止同词近距离重复。`;
    };

    // v1.4.117 章尾定向手术助手：只重写章尾最后 2-3 段（累计 ≥350 字），其余正文原样保留。
    // 供两处调用：章尾钩子模板（scanEndingHookCliche）与章尾无钩子（scanChapterEndHook）。
    // 返回新全文或 null（切片不满足/模型产物不可用/复检未过）。调用方负责扣 llmRewriteBudget 与状态消息。
    // recheck：复检函数，通过（返回 falsy）才采纳产物——模板收尾场景传 scanEndingHookCliche，
    // 无钩子场景传 scanChapterEndHook。
    const tailSurgery = async (text, reason, recheck) => {
      const paras = text.split('\n');
      let acc = 0, cutFrom = paras.length;
      for (let pi = paras.length - 1; pi >= 0; pi--) {
        acc += paras[pi].length;
        if (acc >= 350 || paras.length - pi >= 3) { cutFrom = pi; break; }
      }
      const headText = paras.slice(0, cutFrom).join('\n');
      const oldTail = paras.slice(cutFrom).join('\n');
      if (oldTail.trim().length < 120 || headText.trim().length < 800) return null;
      const trRes = await chat({
        config,
        task: 'writing',
        messages: [
          { role: 'system', content: TAIL_REWRITE_SYSTEM },
          { role: 'user', content: `【本章正文（节选，用于文风对齐；结尾已省略）】\n…${headText.slice(-600)}\n\n【原章尾（剧情功能须保留，收束方式重写）】\n${oldTail}\n\n【检测意见】${reason}` }
        ],
        maxTokens: 1500
      });
      const newTail = (trRes.content || '').trim().replace(/^第[一二三四五六七八九十百千\d]+章[^\n]*\n?/, '');
      if (!newTail || newTail.length < 100 || newTail.length > oldTail.length * 2 + 400) return null;
      const cand = headText + '\n' + newTail;
      if (recheck && recheck(cand)) return null;
      return cand;
    };

    // 章节链路总 deadline：整章重生成(1+3版)×续写(6轮)×网络重试(3次)的乘法在病态
    // 网关下可让任务停留 running 数小时。45 分钟后停止新一轮尝试，用已生成内容收尾
    const chapterStartTs = Date.now();
    const CHAPTER_DEADLINE_MS = 45 * 60 * 1000;
    let attemptUsed = 0; // 实际重生成次数（v1.4.106 C2 落质量指标）

    for (let attempt = 0; attempt <= MAX_AUTO_REGENERATE; attempt++) {
      if (attempt > attemptUsed) attemptUsed = attempt; // 记录实际重生成次数（v1.4.106 C2 落指标）
      // 心跳：向任务表证明任务存活（tryCreateJob 按 updated_at 判卡死），并检查 deadline
      heartbeatJob(job.id);
      if (attempt > 0 && Date.now() - chapterStartTs > CHAPTER_DEADLINE_MS) {
        send({ type: 'status', message: '本章生成耗时较长，停止继续重试，使用当前版本收尾' });
        break;
      }
      structureFixes = [];
      const isRegen = attempt > 0;
      if (isRegen) {
        send({ type: 'reset' });
        send({ type: 'status', message: `第 ${idx} 章检出 ${lastProblems.length} 处问题，正在整章重新生成（第 ${attempt + 1} 版）…` });
        send({ type: 'progress', progress: 60, message: `整章重新生成（第 ${attempt + 1} 版）…` });
      }

      full = '';
      finishReason = 'stop';
      // 生成资源观测：本轮生成累积了多少轮、触发原因分布
      const genTrack = { rounds: 0, reasons: { length: 0, early_stop: 0, done: 0 } };
      const genStartAt = Date.now();
      const attemptPrompt = isRegen ? userPromptFinal + '\n\n' + buildRegenFeedback(lastProblems) : userPromptFinal;
      // 若上一版因"照抄参考作品/英文泄漏"被拒，重生成时剔除知识库样本原文（只保留分析），避免模型再次照抄
      let regenSysOpts = chapterSysOpts;
      if (isRegen && lastProblems.some((p) => /照抄|参考作品|英文话术|内部指令|跑飞/.test(String(p.desc)))) {
        try {
          regenSysOpts = { ...chapterSysOpts, knowledgeBlock: formatKnowledgeBlock(knowledgeIds) };
        } catch { /* 保持原样 */ }
      }
      // 若上一版因"AI味/文笔生硬"被拒，强化首稿人味要求
      if (isRegen && lastProblems.some((p) => /AI 味|文笔|生硬|不自然|套路|模板/.test(String(p.desc)))) {
        regenSysOpts = { ...regenSysOpts, autoPolish: true };
      }
      // 缓存 system prompt，避免每轮续写重复构建（减少内存分配）
      const chapterSystemPrompt = buildChapterSystem(getStyles(parseStyleIds(novel)), novel.style_baseline, novel.style_samples, parseStylePresets(novel), { ...regenSysOpts, config });
      // 自动续写：单次输出被 max_tokens 截断（finish_reason=length）或模型提前停止时继续往下写，直到达到目标字数
      // 续写轮数上限从12降到6，减少内存峰值
      for (let round = 0; round < 6; round++) {
        heartbeatJob(job.id);
        if (round > 0 && Date.now() - chapterStartTs > CHAPTER_DEADLINE_MS) {
          send({ type: 'status', message: '生成时间较长，停止继续续写，使用已生成内容收尾' });
          break;
        }
        // 快照本轮起始时的 full，用于网络重试时回退，避免内容重复追加
        const fullAtRoundStart = full;
        const msgs = round === 0
          ? [
              { role: 'system', content: chapterSystemPrompt },
              { role: 'user', content: attemptPrompt }
            ]
          : [
              { role: 'system', content: chapterSystemPrompt },
              { role: 'user', content: buildContinuePrompt(full, targetWordsN, characters) }
            ];
        if (round > 0) {
          send({ type: 'status', message: `正在续写第 ${idx} 章剩余部分…` });
          const contPct = Math.min(70, 15 + round * 6);
          send({ type: 'progress', progress: contPct, message: `正在续写第 ${idx} 章（第 ${round + 1} 轮）…` });
        }
        let deltaCount = 0;
        // 过载重试：续写轮次天然支持续传（从 full 继续写），重试安全；
        // 首轮(round=0)若已吐出内容，重试前清空 full 并发 reset 事件，避免 UI 显示残片
        let lastStreamErr = null;
        let streamOk = false;
        for (let netTry = 0; netTry < 3; netTry++) {
          if (netTry > 0) {
            // 总 deadline 已耗尽：不再重试，保留失败交给上层收尾，防止 3×30 分钟乘法挂死
            if (Date.now() - chapterStartTs > CHAPTER_DEADLINE_MS) {
              send({ type: 'status', message: '生成时间超限，停止网络重试' });
              break;
            }
            // 429/限流类错误退避更长（网关限流窗口通常 10-60 秒，短退避只会连续撞墙）
            const isRateLimit = /429|rate.?limit|too many requests|频繁|额度|quota/i.test(lastStreamErr || '');
            const waitMs = isRateLimit ? (netTry === 1 ? 20000 : 45000) : (netTry === 1 ? 5000 : 12000);
            send({ type: 'status', message: `生成被网关打断（${lastStreamErr || '服务过载'}），${waitMs / 1000} 秒后重试第 ${round + 1} 轮（第 ${netTry + 1} 次连接）…` });
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            if (full !== fullAtRoundStart) {
              full = fullAtRoundStart;
              send({ type: 'reset' });
            }
          }
          try {
            const r = await runLLMStream(config, msgs, {
              ctrl,
              task: 'writing',
              maxTokens: perMax,
              onDelta: (d) => {
                full += d;
                send({ type: 'delta', content: d });
                deltaCount += d.length;
                if (deltaCount >= 500) {
                  deltaCount = 0;
                  const wc = countWords(full);
                  const pct = Math.min(55, 25 + Math.round((wc / targetWordsN) * 30));
                  send({ type: 'progress', progress: pct, message: `正在生成第 ${idx} 章（${wc}/${targetWordsN} 字）…` });
                }
              }
            });
            lastStreamErr = null;
            streamOk = true;
            // finishReason 为空/undefined/null 时视为 length（继续续写），不默认回退到 'stop'
            const rawFinish = r?.finishReason;
            finishReason = (rawFinish && (rawFinish === 'stop' || rawFinish === 'length')) ? rawFinish : 'length';
            break;
          } catch (e) {
            lastStreamErr = e?.message || String(e);
            // 过载/限流类错误 + 连接/空闲超时均可重试；其他错误直接终止
            // 429（请求过于频繁/额度不足）属于瞬时限流，退避后重试而非中断整章生成
            const isOverload = /overloaded|overload|503|529|429|rate.?limit|too many requests|频繁|额度|quota|Service temporarily|capacity|server busy|upstream/i.test(lastStreamErr);
            const isTimeout = /请求超时|流式响应超时|connect|ETIMEDOUT|socket hang up/i.test(lastStreamErr);
            if ((!isOverload && !isTimeout) || netTry >= 2) {
              streamOk = false;
              break;
            }
          }
        }
        if (!streamOk) {
          // v1.4.127：流式中断兜底——多轮续写累积后中断，full 可能已有大段正文，保留为草稿
          const savedStreamWords = await savePartialDraftOnFailure(novel, idx, full, mode, title);
          updateJob(job.id, { status: 'failed', error: lastStreamErr });
          return end({ type: 'error', message: savedStreamWords ? `生成中断（${lastStreamErr}）；已保留已生成的 ${savedStreamWords} 字草稿（第 ${idx} 章），可重试补全` : (lastStreamErr || '生成失败，请重试。') });
        }
        genTrack.rounds = round + 1;
        genTrack.reasons[finishReason === 'length' ? 'length' : 'early_stop'] += 1;
        checkMemoryPressure(); // 每轮续写后检查内存
        const wordsSoFar = countWords(full);
        const needsMore = wordsSoFar < Math.min(targetWordsN * 0.95, targetWordsN - 100);
        if (finishReason === 'length') {
          // 正常截断或未知原因中断，继续续写
        } else if (finishReason === 'stop' && needsMore && round < 11) {
          send({ type: 'status', message: `检测到输出提前结束（${wordsSoFar} 字），正在继续补写…` });
        } else {
          genTrack.reasons.done += 1;
          break;
        }
        if (wordsSoFar >= targetWordsN) {
          genTrack.reasons.done += 1;
          break;
        }
        if (wordsSoFar > targetWordsN * 1.3) {
          genTrack.reasons.done += 1;
          send({ type: 'status', message: `字数已超过目标 ${targetWordsN} 字（当前 ${wordsSoFar} 字），结束续写` });
          break;
        }
      }

      // 落一条生成统计：观察续写轮数与触发分布，为调阈值提供数据
      try {
        db.prepare(`INSERT INTO generation_stats
          (novel_id, chapter_index, stage, rounds, state, pipe_reason, rs_model, start_words, target_words, seamless_words, ms_connecting, duration_ms)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(
            novel.id, idx, 'chapter', genTrack.rounds,
            finishReason, genTrack.reasons.length ? 'length' : 'stop',
            String(config?.model || ''), countWords(full), targetWordsN,
            countWords(full), 0, Date.now() - genStartAt
          );
      } catch { /* 统计写入失败不阻塞生成 */ }

      if (!full.trim()) {
        updateJob(job.id, { status: 'failed', error: 'AI 未返回内容' });
        return end({ type: 'error', message: 'AI 未返回内容，请重试。' });
      }

      // 续写指令残留检测：若模型把"续写占位符话术"当成正文输出（如"请把【末尾节选】的实际文字发给我"），判定为生成失败，不落库
      const resumeResidue = String(full).match(/(请|需要|把|提供).{0,12}(末尾节选|已写部分|实际文字|正文内容|粘贴|发给我).{0,20}/);
      const pureResume = /^(请|麻烦)(把|将|提供|粘贴)/.test(String(full).trim()) || /^您把写作要求/.test(String(full).trim());
      if ((resumeResidue && String(full).length < 300) || pureResume) {
        updateJob(job.id, { status: 'failed', error: 'AI 输出续写占位话术' });
        return end({ type: 'error', message: 'AI 输出了续写占位话术而非正文，请重试。' });
      }

      // 规则化清污（标点全角化、省略号归一、叹号压缩、空行折叠）。幂等，润色后也安全。
      full = cleanAiText(full);
      // 剥离正文开头的思考/任务复述残留（推理型模型把"复述任务"当正文输出）
      full = stripThinkingResidue(full);
      // 移除 AI 可能在正文开头输出的"第N章"标记（标题由系统独立管理）
      full = full.replace(/^第[一二三四五六七八九十百千\d]+章\s*\n*/g, '').trim();

      send({ type: 'progress', progress: 60, message: `正在检查第 ${idx} 章质量…` });

      // ---- 自动质检：跑题 + AI 味 + 剧情一致性 ----
      const problems = [];

      // 重复内容检测：本章开头与上一章开头高度相似则判定为重复
      if (prevChapter && String(prevChapter.content).length > 200) {
        const prevStart = String(prevChapter.content).slice(0, 200).replace(/\s+/g, '');
        const currStart = full.slice(0, 200).replace(/\s+/g, '');
        const overlap = longestCommonSubstring(prevStart, currStart);
        if (overlap.length > 60) {
          problems.push({ desc: `本章开头与上一章开头高度相似（重复${overlap.length}字），疑似重复上一章内容，须从上一章结尾之后的时间点续写，不得倒退重写` });
        }
      }

      // 0a) 开头跳转/脱节检测：本章第一句若以"时间流逝/另起一线"等跳转话术开头，说明没有紧接上一章结尾续写
      if (prevChapter) {
        const firstLine = full.split(/\n/)[0].trim().replace(/^第[一二三四五六七八九十百千\d]+章\s*/, '');
        if (/^(?:时间(?:过了|过去|流逝|一晃)|过了(?:很久|许久|几天|几年|一段|些日子)|(?:另一边|与此同时|镜头一转|画面一转|另一方面|然而此时)|(?:良久|许久)之后|与此同时)/.test(firstLine)) {
          problems.push({ desc: `本章开头以"${firstLine.slice(0, 20)}…"跳转话术开头，未紧接上一章结尾续写（上一章结尾：${String(prevChapter.content).slice(-60)}…）。须从上一章结尾的场面/动作/对话直接继续` });
        }
      }

      // 0a2) 剧情衔接硬校验（模型无关）：除开头话术外，进一步核对地点跳变/角色状态断裂等
      //      更隐蔽的脱节形态（上一章结尾重伤/昏迷/对峙，本章开头却平静无事；或地点无交代跳变）
      try {
        if (prevChapter && String(prevChapter.content).length > 100) {
          const prevContent = String(prevChapter.content);
          const seamHead = full.slice(0, 400);
          const seam = checkSeamlessConnection(prevContent, seamHead);
          for (const p of seam) {
            if (!problems.some((q) => q.desc.includes(p.desc.slice(0, 12)))) {
              problems.push({ desc: `${p.desc}（上一章结尾：${prevContent.slice(-50)}…）` });
            }
          }
        }
      } catch { /* 衔接硬校验失败不阻塞 */ }

      // 0a3) 跨章开头模式化检测：连续多章以同类句式/结构开头（都是时间状语、都是环境描写、都是"晨光/夜色"），
      //     是 AI 流水线写作的典型特征。取最近 3 章首句，若本章首句与它们结构高度雷同则判问题。
      try {
        const currFirst = full.split(/\n/)[0].trim().replace(/^第[一二三四五六七八九十百千\d]+章\s*/, '').slice(0, 40);
        if (currFirst.length >= 6) {
          const recentCh = db.prepare("SELECT content FROM chapters WHERE novel_id = ? AND chapter_index < ? AND content != '' ORDER BY chapter_index DESC LIMIT 3").all(novel.id, idx);
          const sameStructure = recentCh.filter((c) => {
            const first = String(c.content).split(/\n/)[0].trim().replace(/^第[一二三四五六七八九十百千\d]+章\s*/, '').slice(0, 40);
            if (first.length < 6) return false;
            // 结构雷同：首句字数接近且共享同一开头模式（时间状语/环境意象/动作切入）
            const sameOpener = currFirst.slice(0, 4) === first.slice(0, 4);
            const bothTimeOpener = /^(?:清晨|黎明|晨曦|早晨|上午|中午|午后|傍晚|黄昏|夜晚|深夜|凌晨|夜色|月光|星光|太阳|月亮|风|雨|雪|雾)/.test(currFirst) && /^(?:清晨|黎明|晨曦|早晨|上午|中午|午后|傍晚|黄昏|夜晚|深夜|凌晨|夜色|月光|星光|太阳|月亮|风|雨|雪|雾)/.test(first);
            const bothActionOpener = /^[^\s，。！？]{0,3}(?:睁|睁|站|坐|走|转|抬|低|回|望|看|听|感|闻|推|拉|打|喝|吃|点|拿|握)/.test(currFirst) && /^[^\s，。！？]{0,3}(?:睁|站|坐|走|转|抬|低|回|望|看|听|感|闻|推|拉|打|喝|吃|点|拿|握)/.test(first);
            return sameOpener || bothTimeOpener || bothActionOpener;
          });
          if (sameStructure.length >= 2) {
            problems.push({ desc: `本章开头"${currFirst.slice(0, 15)}…"与最近 ${sameStructure.length + 1} 章开头结构高度雷同（连续同类切入），须换一种方式开头——从对话、从悬念、从动作切入均可，禁止连续多章用同一结构开场` });
          }
        }
      } catch { /* 跨章检测失败不阻塞 */ }

      // 0) 参考作品照抄检测：正文与知识库/风格库样本原文大量重复，说明模型把参考作品当正文写了
      try {
        const copySources = [knowledgeSamples, plotReferenceBlock, referenceBlock, String(novel.style_samples || '')].filter((x) => x && String(x).trim().length > 30);
        if (copySources.length) {
          for (const src of copySources) {
            const cp = detectSampleCopy(full, src, 30);
            if (cp.copied) {
              problems.push({ desc: `正文与已导入的参考作品/知识库原文重复 ${cp.len} 字（"${cp.quote}…"），疑似把参考样本当成本章正文照抄，须完全用自己的话重写，严禁沿用参考作品中的人物、场景与设定` });
              break;
            }
          }
        }
      } catch { /* 照抄检测失败不阻塞 */ }

      // 0b) 对话比例检测：AI 小说常见两极——纯叙述无对话（像旁白）或纯对话无描写（像剧本）。
      //     对话行占比 <10% 或 >85% 均判问题，要求调整叙述/对话比例。
      try {
        const lines = full.split('\n').filter((l) => l.trim());
        const dialogueLines = lines.filter((l) => /^[""""''「『（]/.test(l.trim()) || /["""""''」』）]$/.test(l.trim())).length;
        const dialogueRatio = lines.length ? dialogueLines / lines.length : 0;
        if (lines.length > 20 && dialogueRatio < 0.08) {
          problems.push({ desc: `本章对话过少（对话行占比约 ${Math.round(dialogueRatio * 100)}%），近乎纯叙述/旁白，缺乏角色互动。须加入角色对话推动剧情，让读者听到角色的声音` });
        } else if (lines.length > 20 && dialogueRatio > 0.85) {
          problems.push({ desc: `本章对话过多（对话行占比约 ${Math.round(dialogueRatio * 100)}%），近乎剧本格式，缺乏叙述描写和环境刻画。须加入叙述、心理、环境描写来充实画面` });
        }
      } catch { /* 对话比例检测失败不阻塞 */ }

      // 0c) 章节结尾钩子落实检测：若本章概要指定了 hook，检查结尾是否真正落到了具体画面/物件/对话。
      //     结尾若以抽象总结/升华语句收束（无具体物象），说明钩子未落实。
      try {
        if (existing?.hook && String(existing.hook).trim().length > 4) {
          const tail = full.slice(-200).trim();
          // 钩子落实：结尾包含具体物件/动作/对话引号，而非纯抽象叙述
          const hasConcrete = /["""''「『（]/.test(tail) || /[。？！…]["""""''」』）]/.test(tail) || /(?:看见|发现|出现|收到|握着|拿着|盯着|听见|推开|打开|躺|站|坐|刻|写|画|挂|放|埋|插|刻着|写着|画着|绣着)/.test(tail);
          const onlyAbstract = /(?:从此|之后|开始|注定|意味|象征|代表|这是|那是|他知道|她明白|他感到|她觉得|从此以后|从这一刻|命运的|人生的)/.test(tail) && !hasConcrete;
          if (onlyAbstract) {
            problems.push({ desc: `本章结尾以抽象叙述收束（"…${tail.slice(-40)}"），未落实 hook「${existing.hook}」到具体画面/物件/对话。结尾须用一个具体物件、动作或一句对话收尾，让读者想翻下一章` });
          }
        }
      } catch { /* 钩子检测失败不阻塞 */ }

      // 0a) v1.4.161 毒点违规检测：灵感明令禁止的设定出现在正文（转世重生词/绿帽模式），
      // 方案/细纲层拦截漏网时正文层最后兜底——触发整章重生成并带明确问题描述
      try {
        const flags161a = analyzeConceptConstraints(novel.concept || '');
        if (flags161a.noRebirth && REBIRTH_TROPE_RE.test(full)) {
          const rbWords = [...new Set(full.match(new RegExp(REBIRTH_TROPE_RE, 'g')) || [])].slice(0, 4);
          problems.push({ desc: `灵感明令禁止转世重生设定，正文却出现（${rbWords.join('、')}）——须删除全部前世/轮回/万古前元素，主角的经历与机缘全部发生在本书时间线内，整章重写` });
        }
        if (flags161a.noCuckold) {
          const ckHit = CUCKOLD_TROPE_RE.map((re) => (full.match(re) || [])[0]).filter(Boolean)[0];
          if (ckHit) {
            problems.push({ desc: `灵感明令拒绝绿帽毒点，正文却出现女主情感指向第三者的情节（「${String(ckHit).slice(0, 60)}」）——女主的情感归属只能指向主角，删改相关情节后整章重写` });
          }
        }
        // v1.4.162 全局铁律：女主亲密异性关系（作者明令全局禁止，不依赖灵感否定语境）。
        // 句内含主角指称时放行（并肩/念念不忘对象是主角）
        {
          const exempt161 = new RegExp(PROTAG_EXEMPT_SRC);
          const iHits161 = [];
          for (const re161 of FEMALE_INTIMATE_TROPE_RE) {
            for (const m161 of full.match(new RegExp(re161, 'g')) || []) {
              if (!exempt161.test(m161)) iHits161.push(m161);
            }
          }
          if (iHits161.length) {
            problems.push({ desc: `作者明令禁止女主亲密异性关系，正文却出现（「${String(iHits161[0]).slice(0, 50)}」）——女主的故交/挚友/青梅竹马/念念不忘对象只能是主角或女性，删改相关情节后整章重写` });
          }
        }
        // v1.5.15 全局铁律：主角形态毒点（魂穿/夺舍/重生，不依赖灵感 flags）——
        // 方案/细纲层拦截漏网时正文层最后兜底
        {
          const formHits161 = full.match(new RegExp(PROTAG_FORM_TROPE_RE, 'g')) || [];
          if (formHits161.length) {
            problems.push({ desc: `作者明令全局禁止魂穿/夺舍/重生设定，正文却出现（${[...new Set(formHits161)].slice(0, 3).join('、')}）——穿越只能是身穿（自己的肉身+完整记忆），主角身份与家业自己挣，删改相关情节后整章重写` });
          }
        }
      } catch { /* 毒点检测失败不阻塞 */ }

      // 0b) 英文指令/系统话术泄漏检测：模型把内部指令当正文输出
      try {
        const leak = detectEnglishLeak(full);
        if (leak.leaked) {
          problems.push({ desc: `正文混入模型内部指令/英文话术（"${leak.quote}"），属生成跑飞，须整章重写，只保留纯小说正文` });
        }
      } catch { /* 泄漏检测失败不阻塞 */ }

      // 0c) 思考/任务复述残留检测：推理型模型把"复述任务要求"当正文开头输出（"我们需要回答用户：重写《X》第一章正文…"）
      try {
        const think = detectThinkingResidue(full);
        if (think.leaked) {
          problems.push({ desc: `正文开头混入思考/任务复述残留（"${think.quote}"），属模型把内部规划当正文，须整章重写为纯小说正文` });
        }
      } catch { /* 思考残留检测失败不阻塞 */ }

      // 1) 题材跑题检测
      try {
        const drift = scanTopicDrift(full, novel.genre);
        if (drift.length) {
          problems.push({ desc: `题材跑题（${drift.map((d) => d.word).join('、')}），与「${novel.genre}」题材不符` });
        }
      } catch { /* 跑题检测失败不阻塞 */ }

      // 2) AI 味检测（含黑名单硬过滤）
      let det = { score: 0, issues: [] };
      let bl = [];
      let total = 0;
      try {
        // 先做正则检测，正则评分直接达标就不调 LLM 检测，节省一次 LLM 调用
        const hits = scanAiPatterns(full);
        bl = blacklistFlagWords(hits, full.length);
        const templateHits = hits.filter((h) => h.template).length;
        const regexScore = Math.min(50, templateHits * 5);
        const regexTotal = Math.min(100, blacklistPenalty(hits, full.length) + regexScore);
        // 正则评分超过阈值才判问题触发重生成；个别黑名单词复用（bl 非空但评分达标）
        // 交给后续润色层定向替换——为两三个词整章重生成代价太高且会洗掉原稿语感
        if (regexTotal > aiScorePass()) {
          total = regexTotal;
          det = { score: regexTotal, issues: [] };
          problems.push({ desc: `AI 味明显（${regexTotal} 分，阈值 ${aiScorePass()}${bl.length ? '；高频复用词语：' + bl.join('、') : ''}${templateHits ? `；模板句式命中 ${templateHits} 类` : ''}）` });
        } else if (regexTotal > aiScorePass() * 0.6 && bl.length) {
          // 软档位：评分未到重生成线但黑名单词已现苗头 → 定向润色替换，避免整章重生成洗掉语感
          structureFixes.push(`AI 腔词复用（${regexTotal} 分）：${bl.join('、')}——请把这些词的复用处改写为具体动作/细节描写，一词一章最多出现 1 次`);
          total = regexTotal;
        }
        // 形容词专项软门：密度超标但整体达标时，注入定向修饰瘦身指令（不触发整章重生成）
        const adjHits = hits.filter((h) => /形容词密度|定语链|套版修饰|"是……的"|"地"字状语|"X而Y"|"又X又Y"|"感到\+修饰"|三连"而"/.test(String(h.word)));
        if (adjHits.length >= 2 && problems.length === 0) {
          structureFixes.push(`形容词密集（${adjHits.length} 类超标）：${adjHits.slice(0, 3).map((h) => String(h.word).split(/[（(]/)[0]).join('、')}——请按每段最多 2 个形容词、单句最多 1 层"的"字定语收敛，多余修饰换成动作与后果`);
        }
        // v1.4.110 剧情/场景/对话逻辑专项门（零 LLM 成本，本地正则）：
        // 硬伤类（时刻倒流/信息倾倒/纯对话长跑）直接判 problems 走修复循环；
        // 软档类（场景瞬移/对话均匀/指代连跑/裸对话开场/情绪直报）转 structureFixes 定向修
        const logicHits = hits.filter((h) => /^(时刻倒流|对话信息倾倒|纯对话长跑)/.test(String(h.word)));
        const logicSoftHits = hits.filter((h) => /^(场景瞬移链|对话长度均匀|指代连跑|裸对话开场|情绪名词直报)/.test(String(h.word)));
        if (logicHits.length && problems.length === 0) {
          problems.push({ desc: `正文逻辑硬伤（${logicHits.length} 处）：${logicHits.slice(0, 3).map((h) => String(h.word).slice(0, 80)).join('；')}` });
        }
        if (logicSoftHits.length >= 2 && problems.length === 0) {
          structureFixes.push(`场景对话逻辑待修（${logicSoftHits.length} 类）：${logicSoftHits.slice(0, 3).map((h) => String(h.word).split(/[（(]/)[0]).join('、')}——请按系统提示的对话与场景军规逐条修复，剧情与信息不变`);
        }
        // v1.4.111 参考作品人物名挪用检测（本地零成本）：学习库人名出现在正文即硬伤
        let borrowedHits = [];
        try {
          borrowedHits = scanBorrowedNames(full, genBorrowedNames);
          if (borrowedHits.length && problems.length === 0) {
            problems.push({ desc: `挪用参考作品人物名/称谓（${borrowedHits.length} 处）：${borrowedHits.slice(0, 3).map((h) => h.word).join('；')}——学习库只允许借鉴情节/世界观/写法，人物名与称谓严禁出现在本书，涉及角色全部换原创名字` });
          }
        } catch { /* 黑名单检测失败不阻塞 */ }
        // v1.4.133 章法原句搬用检测（本地零成本）：一手章法块的原句引用被直接搬进
        // 正文即硬伤——章法示范的使命是学"怎么衔接/怎么埋伏笔"，原句与情节细节
        // 严禁照搬。desc 含"照抄/参考作品"，regen 降级正则自动剔除章法块重写。
        // 仅查章法块：few-shot 范文切片是文风模仿通道，句式相似属正常，LCS 门槛
        // 会误伤；章法块是"描述+原句引用"结构，描述文本与正文 12 字连续重合概率
        // 近零，命中即真搬用
        let craftLifted = [];
        try {
          if (chapterCraftBlock && problems.length === 0) {
            const craftLines = chapterCraftBlock.split('\n').filter((l) => l.startsWith('◆')).map((l) => l.slice(0, 200));
            for (const line of craftLines) {
              const seg = longestCommonSubstring(line, full);
              if (seg && seg.length >= 12) craftLifted.push(seg.slice(0, 24));
              if (craftLifted.length >= 3) break;
            }
            if (craftLifted.length) {
              problems.push({ desc: `照抄参考作品章法原句（${craftLifted.length} 处）："${craftLifted.join('""')}"——章法示范仅用于学习过渡/伏笔/节奏的手法，原句与情节细节严禁原样搬入本书，请保留手法与结构、改编成原创词句与事件要素` });
            }
          }
        } catch { /* 章法搬用检测失败不阻塞 */ }
        // v1.4.110：本地已命中逻辑硬伤/软档/形容词超标/人名挪用时跳过 LLM 深度检测——
        // 章节已注定走重生成或修复循环，省一次 LLM 调用；其余维持原判定路径
        const skipDeepDetect = logicHits.length > 0
          || borrowedHits.length > 0
          || craftLifted.length > 0
          || (logicSoftHits.length >= 2 && problems.length === 0)
          || (adjHits.length >= 2 && problems.length === 0);
        if (!skipDeepDetect) {
          // 正则检测通过，再做 LLM 深度检测
          // 采样策略：长文分四段均匀覆盖（前+前中+后中+后），减少中段盲区
          try {
            let detectText;
            if (full.length > 3500) {
              const seg = Math.min(1100, Math.floor(full.length / 4));
              const q1 = Math.floor(full.length / 4);
              const q2 = Math.floor(full.length / 2);
              const q3 = Math.floor(full.length * 3 / 4);
              detectText = full.slice(0, seg) + '\n...\n'
                + full.slice(q1, q1 + seg) + '\n...\n'
                + full.slice(q2, q2 + seg) + '\n...\n'
                + full.slice(q3, q3 + seg) + '\n...\n'
                + full.slice(-600);
            } else {
              detectText = full;
            }
            det = await runDetection(config, detectText);
            total = Math.min(100, det.score + regexScore);
            if (total > aiScorePass()) {
              problems.push({ desc: `AI 味明显（${total} 分，阈值 ${aiScorePass()}；模板句式命中 ${templateHits} 类）` });
            } else if (total > aiScorePass() * 0.6 && (det.issues.length || templateHits)) {
              // 软档位：临界 AI 味（0.6×阈值 ~ 阈值）不值得整章重生成，转定向润色逐条清除
              const issueHints = det.issues.slice(0, 4).map((i) => `"${String(i.quote || '').slice(0, 20)}"${i.suggestion ? `→${String(i.suggestion).slice(0, 40)}` : ''}`).join('；');
              structureFixes.push(`AI 味临界（${total} 分，达标线 ${aiScorePass()}），定向清除以下痕迹：${issueHints || `模板句式 ${templateHits} 类`}`);
            }
          } catch (e) {
            // LLM 检测失败时明示用户（静默放行会让用户拿到未经检测的初稿还以为过了质检）
            send({ type: 'status', message: `AI 深度检测暂不可用（${String(e?.message || e).slice(0, 60)}），本章仅通过正则基础检测` });
          }
        }
        finalDetect = det;
        finalBlacklist = bl;
        finalRounds = [{ round: 1, detectScore: det.score, blacklistPenalty: blacklistPenalty(hits, full.length), score: total, blacklist: bl }];
      } catch { /* 检测失败不阻塞 */ }

      // 2b) 故事可读性检测：文笔干净但平铺直叙、无张力、无欲望尖点也判 rewrite
      // 只在 AI 味检测通过时才做可读性检测，避免重复 LLM 调用
      if (problems.length === 0) {
        let rd = { average: 0, verdict: 'pass', issues: [] };
        try {
          // 可读性检测四段均匀采样（前+前中+后中+后），消除长章中段盲区
          let rdText;
          if (full.length > 3500) {
            const seg = Math.min(1100, Math.floor(full.length / 4));
            const q1 = Math.floor(full.length / 4);
            const q2 = Math.floor(full.length / 2);
            const q3 = Math.floor(full.length * 3 / 4);
            rdText = full.slice(0, seg) + '\n...\n'
              + full.slice(q1, q1 + seg) + '\n...\n'
              + full.slice(q2, q2 + seg) + '\n...\n'
              + full.slice(q3, q3 + seg) + '\n...\n'
              + full.slice(-600);
          } else {
            rdText = full;
          }
          rd = await runReadability(config, rdText);
          rdInfo = { average: rd.average, verdict: rd.verdict, issues: rd.issues || [] };
          if (rd.verdict === 'rewrite') {
            const rdIssues = (rd.issues || []).slice(0, 4)
              .map((i) => `[${i.dimension || '可读性'}] ${i.suggestion || i.problem || ''}`)
              .join('；');
            problems.push({ desc: `故事可读性不达标（平均 ${rd.average}/10${rdIssues ? '，' + rdIssues : ''}）：章节平铺直叙、缺乏冲突与欲望钩子，须重写注入戏剧张力` });
          }
        } catch { /* 可读性检测失败不阻塞 */ }
      }

      // 3) 剧情一致性校验（只在 AI 味和可读性都通过时才做，避免重复 LLM 调用）
      if (problems.length === 0) {
        try {
          const consistency = await checkPlotConsistency(novel.id, idx, full, config);
          const cs = consistency?.overall_consistency;
          if (cs && cs !== 'consistent') {
            const issueLines = (consistency.issues || []).slice(0, 6).map((i) => `【${i.type || '逻辑'}】${i.description || ''}`).join('；');
            problems.push({ desc: `剧情逻辑问题（${cs}）${issueLines ? '：' + issueLines : ''}` });
          }
        } catch { /* 校验失败不阻塞 */ }
      }

      // 3b) 记忆一致性校验（正文 vs 记忆库：硬事实/角色档案/状态快照/剧情日志/时间线）。
      //     checkPlotConsistency 查"章内逻辑"，这里查"跨章记忆"——超长连载防记忆错乱的专用闸。
      //     high 级矛盾触发重生成，medium 级转定向润色提示。
      //     第 2 章起即启用：粘贴/补建记忆链后第 2 章已有可对照记忆（记忆库为空时函数内部自会放行）。
      if (problems.length === 0 && idx >= 2) {
        try {
          const memCheck = await checkMemoryConsistency(novel.id, idx, full, config);
          const highConflicts = (memCheck.conflicts || []).filter((c) => c.severity === 'high');
          const midConflicts = (memCheck.conflicts || []).filter((c) => c.severity === 'medium');
          if (highConflicts.length) {
            const lines = highConflicts.slice(0, 5).map((c) => `【${c.type || '记忆'}】${c.description || ''}${c.text ? `（正文："${String(c.text).slice(0, 40)}"）` : ''}`).join('；');
            problems.push({ desc: `与已确立事实矛盾（记忆库校验）：${lines}` });
          } else if (midConflicts.length) {
            for (const c of midConflicts.slice(0, 3)) {
              structureFixes.push(`与记忆库记录疑似矛盾：${c.description || ''}${c.memory ? `（记忆库：${String(c.memory).slice(0, 60)}）` : ''}——请核对前文设定，以最新正典事实为准修正本章表述`);
            }
          }
        } catch { /* 记忆校验失败不阻塞 */ }
      }

      // 4) 行为逻辑规则检查（轻量级，不调 LLM，用正则匹配常见行为逻辑矛盾）
      try {
        const behaviorIssues = [];
        const txt = full;
        // 深可见骨/骨折/贯穿伤/大出血 + 创可贴/简单包扎/贴个创口贴 = 伤害与处理不匹配
        const severeWound = /[深可]见骨|骨折|贯穿|骨裂|大出血|血流如注|伤口翻|皮肉翻开|露骨/;
        const trivialTreatment = /创可贴|创口贴|贴个|简单包扎|随便包了|止血贴/;
        if (severeWound.test(txt) && trivialTreatment.test(txt)) {
          const woundMatch = txt.match(severeWound);
          const treatMatch = txt.match(trivialTreatment);
          behaviorIssues.push(`行为逻辑：出现重度伤害（${woundMatch[0]}）后仅用${treatMatch[0]}处理，严重违反常识——重伤必须缝合/包扎止血/就医，不能贴个创可贴了事`);
        }
        // 致命伤/重伤后角色立即若无其事（同一段内从受伤跳到正常行动，无缓冲描写）
        const severeInjury = /[深可]见骨|骨折|贯穿|骨裂|大出血|血流如注|伤口翻|皮肉翻开|吐血|浑身是血|重伤|致命/;
        const normalAction = /掏出手机|刷了?[一几]?下|点开微信|编辑|收起手机|嘴角抽了抽|自言自语|语气平淡/;
        if (severeInjury.test(txt)) {
          const injuryIdx = txt.search(severeInjury);
          const after = txt.slice(injuryIdx, injuryIdx + 500);
          if (normalAction.test(after) && !after.includes('包扎') && !after.includes('缝合') && !after.includes('止血') && !after.includes('上药') && !after.includes('缠') && !after.includes('绷带')) {
            behaviorIssues.push('行为逻辑：角色受重伤后立即若无其事地做其他事（刷手机/自言自语），中间缺少伤口处理与情绪缓冲描写');
          }
        }
        // 角色在公共场合使用超自然/暴力行为，周围无旁观者反应
        const publicPlace = /医院|警察局|学校|商场|街道|饭馆|地铁|公交|广场|小区|楼道|走廊|大厅/;
        const obviousAction = /掐诀|念咒|画符|施法|飞剑|法术|灵光|血气|黑雾|阴气|鬼气|爆炸|打斗|踢飞|撞飞|砸/;
        if (publicPlace.test(txt) && obviousAction.test(txt)) {
          const hasWitness = /围观|尖叫|报警|逃跑|喊|惊叫|骚动|惊呼|吓|愣住|尖叫|躲避|众人|周围|路人|有人|群众|人群/;
          const placeMatch = txt.match(publicPlace);
          if (!hasWitness.test(txt)) {
            behaviorIssues.push(`行为逻辑：角色在${placeMatch[0]}等公共场合使用超自然/暴力能力，但周围没有任何旁观者反应——公共场合发生异常事件，必须有围观/尖叫/报警等反应`);
          }
        }
        // 角色做出违反物理规律的事（没有超凡设定的情况下）
        const normalPerson = /普通人|凡人|常人|一般/;
        const superpower = /飞起来|悬浮|穿墙|瞬移|隐身|掐诀|念咒|画符|施法/;
        if (normalPerson.test(txt) && superpower.test(txt)) {
          behaviorIssues.push('行为逻辑：角色被描述为普通人，却做出了违反物理规律的事（飞行/穿墙/瞬移等），需要交代能力来源或改为合理行为');
        }
        // 普通人做出专业的事（没有铺垫）
        const amateur = /从未学过|第一次|新手|外行|普通人|不懂/;
        const professional = /手术|开刀|诊断|处方|法律判决|审判|破解.{0,3}密码|解码|拆弹/;
        if (amateur.test(txt) && professional.test(txt)) {
          behaviorIssues.push('行为逻辑：角色是外行/新手，却做出了专业级的事（手术/诊断/解码等），需要交代学习过程或改为请教专业人士');
        }
        // 活人出现在不该出现的地方
        const livingPerson = /他|她|主角|主人公/;
        const weirdPlace = /太平间冷藏室|停尸房|火化炉|焚化炉|深埋|坟墓里|棺材里/;
        if (weirdPlace.test(txt)) {
          const hasExplanation = /梦|回忆|幻想|穿越|灵魂出窍|昏迷|濒死|体验|昏迷中|意识/;
          if (!hasExplanation.test(txt)) {
            behaviorIssues.push('行为逻辑：角色出现在活人不该出现的地方（太平间冷藏室/火化炉等），且没有梦境/穿越/濒死体验等合理解释');
          }
        }
      // 4b) 概念忠实度硬校验：章节正文不得引入灵感未提及的核心设定/系统/能力，不得违背身穿/没家人约束
      try {
        const flags = analyzeConceptConstraints(String(novel.concept || ''));
        const concept = String(novel.concept || '');
        // 灵感没写签到/系统/面板 → 正文严禁出现
        if (!/签到|系统|面板/.test(concept)) {
          const sysMatch = full.match(/签到系统|数据面板|属性面板|系统提示|叮，|叮~|触发.{0,3}任务|发布.{0,3}任务/g);
          if (sysMatch) behaviorIssues.push(`概念忠实度：灵感未提及系统/签到，正文却出现"${sysMatch[0]}"等设定，违反灵感优先铁律——删除系统相关描写`);
        }
        // 灵感没写天道/大道/法则等修真术语但非修真题材 → 严禁出现（泛化）
        if (!/修真|修仙|玄幻|仙侠|长生|大道|天道/.test(concept)) {
          if (/天道枷锁|大道法则|天道意志/.test(full)) {
            behaviorIssues.push('概念忠实度：灵感未涉及天道/大道设定，正文却出现天道/大道相关术语');
          }
        }
        // 身穿 + 没家人 → 严禁原身/家族/废柴嫡子/退婚等
        if (flags.bodyTransmigration && flags.noFamily) {
          if (/原身|前身|原主|废物嫡子|废物少爷|家族嫡子|庶子|退婚|族中废物/.test(full)) {
            behaviorIssues.push('概念忠实度：灵感是身穿且没家人，正文却出现原身/前身/家族/废物嫡子/退婚等设定——身穿开局孤身一人，用的是自己的身体，没有原身记忆');
          }
        }
        // 无家人 → 严禁主角在世亲人登场。正则命中亲属称谓只作触发器，LLM 复核判定真伪
        // （"他爹"也可能是配角自述其父，直报会误伤无辜重生成；模型能结合上下文判断亲属归属）
        if (flags.noFamily) {
          const kinSrc = '爹|娘|老爹|老娘|爸|妈|父亲|母亲|爷爷|奶奶|外公|外婆|姥爷|姥姥|兄长|大哥|二哥|三哥|哥哥|姐姐|弟弟|妹妹|大伯|叔叔|舅舅';
          const kinMatches = full.match(new RegExp(`(?:他的?|她的?|主角的?)(?:${kinSrc})|["「『](?:爹|娘|爸|妈|父亲|母亲)[，！。？~\\s]`, 'g'));
          if (kinMatches && kinMatches.length) {
            try {
              const famCheck = await runFamilyViolationCheck(config, concept, full, kinMatches.slice(0, 8));
              if (famCheck.violating) {
                behaviorIssues.push(`概念忠实度：灵感明确写主角没有家人，正文却让主角的在世亲人登场${famCheck.evidence ? `（如"${famCheck.evidence.slice(0, 60)}"）` : ''}——必须删除相关亲属角色与情节，主角开局孤身一人，人际关系只能来自后遇的路人/雇主/同门/旅伴`);
              }
            } catch { /* 复核失败不阻塞，宁可放行 */ }
          }
        }
        // 开局章节快进检测：前3章把后续剧情写完（三章的量塞进一章）是严重节奏事故
        if (idx <= 3) {
          // 规则级黑名单兜底（模型无关）：LLM 检测可能漏报/网关不稳，
          // "第31章的剧情出现在第1章"的极端快进先用里程碑正则稳定拦截
          for (const ms of scanLateMilestones(full)) {
            behaviorIssues.push(`剧情快进（规则命中）：全书前3章出现了中后期里程碑"${ms.hit}"（${ms.label}）——开局阶段主角应处于初始处境（初入新世界/初始实力低微/初步冲突），删除该里程碑情节，本章只写本章概要规划的内容`);
          }
          try {
            const nextSums = [1, 2, 3].map((off) => {
              const c = getChapter(novel.id, idx + off);
              return c ? c.summary : '';
            });
            const advCheck = await runAdvanceCheck(config, idx, novel.target_chapters, existing?.summary, full, nextSums);
            if (advCheck.advanced) {
              behaviorIssues.push(`剧情快进：第${idx}章已超出本章概要范围，把后续章节的剧情提前写完（${advCheck.reason.slice(0, 80)}）——本章只写概要规划的内容，收尾停在本章概要终点，超出部分删除，用具体场景/细节/心理活动把概要内的内容写细写透`);
            }
          } catch { /* 检测失败不阻塞 */ }
        }
        // 身穿 → 严禁魂穿/夺舍/附身/穿越到他人身上（含"前身/原主"式夺舍暗示）
        if (flags.bodyTransmigration) {
          if (/魂穿|夺舍|附身|穿越到.{0,12}身上|占据.{0,10}(身体|身躯)|前身.{0,6}(身体|记忆)|原主/.test(full)) {
            behaviorIssues.push('概念忠实度：灵感是身穿，正文却写成魂穿/夺舍/穿越到他人身上（含"前身/原主"记忆残留）——身穿是本人肉体直接出现，没有原身');
          }
        }
        // 灵感指定了穿越方式（被雷劈/车祸/坠崖等）→ 正文必须使用该方式；灵感没写具体死亡方式时不指定固定方式
        const methodMatch = concept.match(/被(雷劈|车撞|坠崖|高空落物|火烧|水淹)|遭遇(车祸|意外|雷击)|被.{0,4}(劈中|撞飞|砸中)/);
        if (methodMatch) {
          const requiredMethod = methodMatch[0];
          const hasLightning = /雷|闪电|劈|雷鸣/.test(full);
          const hasCarCrash = /车|撞|翻车|刹车/.test(full);
          const hasFall = /坠|跌落|高空|摔下|悬崖/.test(full);
          const methodMap = { '雷劈': hasLightning, '被雷劈': hasLightning, '闪电': hasLightning, '车': hasCarCrash, '车祸': hasCarCrash, '撞': hasCarCrash, '坠崖': hasFall, '坠': hasFall };
          let methodFound = false;
          for (const [key, val] of Object.entries(methodMap)) {
            if (requiredMethod.includes(key) && val) { methodFound = true; break; }
          }
          if (!methodFound && /死(?:了|去|过一次)|猝死|胸(?:口)?痛|加班.{0,6}方案|眼前一黑|白光/.test(full)) {
            behaviorIssues.push(`概念忠实度：灵感指定穿越方式为「${requiredMethod}」，正文却写成加班猝死/眼前一黑等默认模板，必须改为${requiredMethod}的具体场景`);
          }
        }
      } catch { /* 概念校验失败不阻塞 */ }

      // 4c) 网文 AI 套路模板硬校验（模型写穿越/玄幻开篇的默认路径，必须拦截）。
      //     灵感/概要本身明确写了的元素（如灵感就写"加班猝死穿越"）不算 AI 套路，予以豁免
      try {
        const aiTropes = [];
        const conceptExempt = String(`${novel.concept || ''} ${existing?.summary || ''} ${novel.world_view || ''}`);
        const tropes = [
          { name: '主角死亡重生开场', hit: /死过一次|死后重生|加班.{0,8}胸|方案.{0,8}胸|猝死|过劳/.test(full), exempt: /猝死|过劳|加班|穿越前|前世|死过|重生|雷劈|车祸|坠崖/.test(conceptExempt) },
          { name: '眼前一黑+睁眼穿越模板', hit: /眼前一黑.{0,15}(再睁眼|醒来|睁开眼)|一睁眼.{0,15}(躺|发现自己|身处)/.test(full), exempt: /眼前一黑|眼前发黑|眼前一花|白光|眩晕|昏迷/.test(conceptExempt) },
          { name: '穿越后查看手机电量/信号套路', hit: /手机.{0,8}(没信号|没电|关机|百分之)|电量.{0,6}百分之|看.{0,4}手机.{0,6}(信号|电量)/.test(full), exempt: /手机/.test(conceptExempt) },
          { name: '穿越后第一时间掏手机', hit: /穿越.{0,8}第一时间.{0,6}查看.{0,6}手机|醒来.{0,10}手机/.test(full), exempt: /手机/.test(conceptExempt) }
        ];
        for (const t of tropes) {
          if (t.hit && !t.exempt) aiTropes.push(t.name);
        }
        // 豁免口径放宽：灵感/世界观/题材/本章概要任一含"系统"即视为本书金手指设定，不再判为 AI 套路
        const sysExempt = String(`${novel.concept || ''} ${novel.world_view || ''} ${novel.genre || ''} ${existing?.summary || ''}`);
        if (/签到.{0,6}(获得|奖励|领取)|在.{0,8}签到.{0,6}(获得|奖励)/.test(full) && !/签到/.test(sysExempt)) aiTropes.push('签到系统');
        // 强化：系统绑定、系统面板、新手礼包、境界突破等游戏化设定
        if (/签到诸天|系统绑定|系统提示|叮[，~！]|发布.{0,3}任务|系统空间|属性面板|宿主：/.test(full) && !/系统/.test(sysExempt)) aiTropes.push('系统/签到/游戏化设定');
        if (/新手礼包|获得：|淬体丹|淬体境|境界：|突破.{0,6}(重|阶|期)|功法：|武技：|积分[：:]\d/.test(full) && !/修炼|境界|突破/.test(sysExempt)) aiTropes.push('游戏化境界/积分/系统奖励');
        if (/(?:穿越|重生).{0,20}(?:第一时间|第一反应|第一个念头).{0,10}(?:查看手机|摸手机|掏手机|看手机)/.test(full) && !/手机/.test(conceptExempt)) aiTropes.push('穿越后第一反应掏手机');
        if (/白光.{0,10}(?:炸开|一闪)|眼前(?:一黑|白光)/.test(full) && !/眼前一黑|眼前发黑|眼前一花|白光|眩晕|昏迷/.test(conceptExempt)) aiTropes.push('AI穿越标配白光/眼前一黑');
        if (/龙傲天|林傲天|叶傲天|楚傲天|傲天.{0,4}(少爷|哥)|踩在.{0,6}脸上.{0,12}(废物|蝼蚁)/.test(full) && !/傲天/.test(String(novel.concept || ''))) aiTropes.push('龙傲天式反派+踩脸羞辱模板');
        if (aiTropes.length) behaviorIssues.push(`AI网文套路：检测到"${aiTropes.join('、')}"，属AI生成的典型模板情节，必须删除，用具体的场景与动作开篇`);
      } catch { /* 套路检测失败不阻塞 */ }

      for (const desc of behaviorIssues) {
        problems.push({ desc });
      }
      } catch { /* 行为规则检查失败不阻塞 */ }

      // 5) 表达层结构检测（免费正则，模型无关）：对白失衡/跨章口癖固化/自我复述。
      //    这些属"表达层"问题，整章重生成同样概率复发且代价高，收集为定向润色信号注入 autoPolish 与文笔门。
      //    注意：此处不再清空 structureFixes——第 2 步 AI 味软档位已推入修复项，清空会丢失。
      //    每轮 attempt 开头已重置，此处只做累加。
      try {
        // 5a) 对白/叙述结构失衡：全章零对话（流水账旁白体）或全章 85%+ 对话（剧本化）
        structureFixes.push(...scanStructureBalance(full));

        // 5a1b) 对白比例量化 + 段落节奏 + 章尾钩子校验（v1.4.106 B4/B5/B6）：
        // 三个免费启发式检测，初筛不达标进 structureFixes 定向润色；比例值落质量指标
        const dlgRatio = scanDialogueRatio(full);
        chapterDialogRatio = dlgRatio.ratio;
        if (dlgRatio.hint) structureFixes.push(dlgRatio.hint);
        const rhythmIssue = scanParagraphUniformity(full);
        if (rhythmIssue) structureFixes.push(rhythmIssue);
        const hookIssue2 = scanChapterEndHook(full);
        chapterHookOk = hookIssue2 == null;
        if (hookIssue2) {
          // v1.4.117 章尾无钩子也走定向手术：整章润色代价高且会洗掉已达标正文，
          // 只重写章尾 2-3 段补一个具体钩子；手术失败才降级为润色指令（structureFixes）
          if (problems.length === 0 && full.length > 1500 && llmRewriteBudget > 0) {
            try {
              send({ type: 'status', message: '章尾以平静收束结束、缺少钩子，正在定向重写章尾…' });
              const cand = await tailSurgery(full, hookIssue2, scanChapterEndHook);
              if (cand) {
                full = cand;
                chapterHookOk = true;
                send({ type: 'status', message: '章尾已补上具体钩子（未完成动作/新信息收束）' });
              } else {
                send({ type: 'status', message: '章尾钩子重写未通过复检，将随润色轮再修' });
                structureFixes.push(hookIssue2);
              }
              llmRewriteBudget -= 1;
            } catch { /* 章尾手术失败不阻塞 */ }
          } else {
            structureFixes.push(hookIssue2);
          }
        }

        // 5a2) 硬逻辑矛盾（免费正则，模型无关）：
        //      时间倒置（先"凌晨三点"后"凌晨两点四十七分"且无回溯标记）→ 触发重生成；
        //      称呼身份矛盾（"老爹"被介绍成"爷爷的老伙计"）、场景元素错位（殡仪馆出现监护仪）→ 定向润色。
        for (const timelineIssue of scanTimelineContradiction(full)) {
          problems.push({ desc: `时间线硬伤：${timelineIssue}` });
        }
        structureFixes.push(...scanKinshipTitleConflict(full));
        structureFixes.push(...scanSceneElementMismatch(full));

        // 5a3) 章内设定漂移（免费正则，模型无关）：
        //      品级漂移（"从六品"变"正五品"）、系统条款漂移（"爆毙"变轻惩罚）→ 触发重生成；
        //      节拍复读（雨×7/凉×5）、动作回环（掐腿确认×2、更衣×2）→ 定向润色。
        for (const rankIssue of scanRankDrift(full)) {
          problems.push({ desc: `设定漂移：${rankIssue}` });
        }
        for (const ruleIssue of scanRuleDrift(full)) {
          problems.push({ desc: `设定漂移：${ruleIssue}` });
        }
        structureFixes.push(...scanBeatEcho(full));
        structureFixes.push(...scanActionLoop(full));
        // v1.5.21 用户实报：①说教式对话②无意义/重复环境+观察流水线。专测专修，
        // 把命中项转成定向润色指令（阈值内的模板命中也会触发局部重写，不必整章重生成）。
        structureFixes.push(...scanPreachyDialogue(full).map((h) => h.word));
        structureFixes.push(...scanObservationPipeline(full).map((h) => h.word));
        structureFixes.push(...scanDenyReframe(full));
        structureFixes.push(...scanRhetoricPileup(full));
        structureFixes.push(...scanToldEmotion(full));
        structureFixes.push(...scanOverBut(full));
        structureFixes.push(...scanOminousForeshadow(full));
        structureFixes.push(...scanClicheGesture(full));
        for (const h of scanCinematicNarration(full)) structureFixes.push(h.word);
        for (const h of scanExplainAside(full)) structureFixes.push(h.word);
        for (const h of scanResumeIntro(full)) structureFixes.push(h.word);
        for (const h of scanProgressiveCouple(full)) structureFixes.push(h.word);
        for (const h of scanForcedAntithesis(full)) structureFixes.push(h.word);
        for (const h of scanInsightAside(full)) structureFixes.push(h.word);
        for (const h of scanHedgeFiller(full)) structureFixes.push(h.word);
        for (const h of scanClockPrecision(full)) structureFixes.push(h.word);
        for (const h of scanPredictConfirm(full)) structureFixes.push(h.word);
        for (const h of scanParagraphWordRepeat(full)) structureFixes.push(h.word);
        for (const h of scanIdiomStack(full)) structureFixes.push(h.word);
        for (const h of scanNaiveNarration(full)) structureFixes.push(h.word);
        for (const h of scanMicroActionRepeat(full)) structureFixes.push(h.word);
        for (const h of scanSimileEcho(full)) structureFixes.push(h.word);
        for (const h of scanLaboredSimile(full)) structureFixes.push(h.word);
        for (const h of scanClicheSimile(full)) structureFixes.push(h.word);
        for (const h of scanStockDialogueLine(full)) structureFixes.push(h.word);
        for (const h of scanBodySensoryTemplate(full)) structureFixes.push(h.word);
        for (const h of scanSuddenAdverb(full)) structureFixes.push(h.word);
        for (const h of scanNegationParallel(full)) structureFixes.push(h.word);
        for (const h of scanDeParticleMisuse(full)) structureFixes.push(h.word);

        // 5a4) 主角名保护 + 开局模板检测（免费正则，模型无关）：
        //      主角名零出现（陈若辰被写成陈辰安类事故）→ 触发重生成；
        //      同姓共字变体 → 定向润色统一；开局模板（被X熏醒+硬物+麻木+单光源）→ 触发重生成。
        const charRows = getCharacters(novel.id);
        // 5a5) 跨章人格漂移（免费正则，模型无关）：档案性格 vs 正文相反断言。
        //      定性表述（"天生外向"）或 ≥3 处相反 → 触发重生成；单处 → 定向润色核对。
        //      超长连载防"几百章后主角性格悄悄变了"的核心防线；LLM 复核判真伪后再执行。
        {
          const personaHits = scanPersonaDrift(charRows, getCharacterProfiles(novel.id), full);
          if (personaHits.hard.length) {
            let drifted = false;
            try {
              const pdRes = await chat({
                config,
                task: 'analysis',
                wantsJson: true,
                messages: [
                  { role: 'system', content: PERSONA_DRIFT_CHECK_SYSTEM },
                  { role: 'user', content: `【角色档案】\n${formatCharacterProfiles(getCharacterProfiles(novel.id)) || getCharacters(novel.id).map((c) => `- ${c.name}（${c.role_type}）：${c.personality || ''}`).join('\n') || '（暂无）'}\n\n【正则系统标记的可疑点】\n${personaHits.hard.join('\n')}\n\n【本章正文】\n${sampleText(full, 6000)}` }
                ],
                maxTokens: 600
              });
              const pd = extractJson(pdRes.content) || {};
              drifted = !!pd.drifting;
            } catch { /* 复核失败时保守放行（宁可漏报不误伤角色弧线） */ }
            if (drifted) {
              for (const h of personaHits.hard) {
                problems.push({ desc: `人格漂移：${h}` });
              }
            } else {
              structureFixes.push(...personaHits.soft);
            }
          } else {
            structureFixes.push(...personaHits.soft);
          }
        }

        const nameGuard = scanNameGuard(charRows, full);
        for (const hardIssue of nameGuard.hard) {
          problems.push({ desc: `角色名保护：${hardIssue}` });
        }
        structureFixes.push(...nameGuard.soft);
        structureFixes.push(...scanStiffTransition(full));
        structureFixes.push(...scanAdjectivePileup(full));
        structureFixes.push(...scanRhythmMonotony(full));
        structureFixes.push(...scanVagueAbstraction(full));
        structureFixes.push(...scanBodyReactionCliche(full));
        structureFixes.push(...scanDoubleSimile(full));
        structureFixes.push(...scanFakePrecision(full));
        // v1.4.116 首尾外科手术：章尾模板/开局模板是 AI 味最重的指纹，但整章重生成会把
        // 已达标的中后段一起洗回模型默认文风（叠加整章改写越多，AI 味越重）。前面硬伤全过
        // （problems 为空）且还有改写预算时，先做定向重写（只换章尾/开头 2-3 段），
        // 复检干净就地放行；失败或没做手术才按原逻辑升级为整章重生成硬伤。
        const tailIssues = scanEndingHookCliche(full);
        const openIssues = scanOpeningCliche(full);
        let tailFixed = false, openFixed = false;
        if (problems.length === 0 && full.length > 1500 && llmRewriteBudget > 0 && (tailIssues.length || openIssues.length)) {
          if (tailIssues.length) {
            try {
              send({ type: 'status', message: `章尾撞 AI 模板收尾（${tailIssues[0].slice(0, 36)}…），正在定向重写章尾…` });
              const cand = await tailSurgery(full, tailIssues[0], scanEndingHookCliche);
              if (cand) {
                full = cand;
                tailFixed = true;
                send({ type: 'status', message: '章尾已重写为具体动作/新信息收束，模板收尾清除' });
              } else {
                send({ type: 'status', message: '章尾重写未通过复检，保留原版走整章重生成' });
              }
              llmRewriteBudget -= 1;
            } catch { /* 章尾手术失败不阻塞，走整章重生成 */ }
          }
          if (openIssues.length && llmRewriteBudget > 0) {
            try {
              // 开头切片：原开头累计超过 400 字的第一个段落边界
              const paras = full.split('\n');
              let acc = 0, cut = -1;
              for (let pi = 0; pi < paras.length; pi++) { acc += paras[pi].length; if (acc >= 400) { cut = pi; break; } }
              if (cut < 0) cut = Math.min(2, paras.length - 1);
              const rest = paras.slice(cut + 1).join('\n');
              const oldHead = paras.slice(0, cut + 1).join('\n');
              if (rest.trim().length >= 600) {
                send({ type: 'status', message: `开局撞 AI 模板（${openIssues[0].slice(0, 30)}…），正在定向重写开头…` });
                const orRes = await chat({
                  config,
                  task: 'writing',
                  messages: [
                    { role: 'system', content: OPENING_REWRITE_SYSTEM },
                    { role: 'user', content: `【本章原开头（剧情功能须保留，接入方式重写）】\n${oldHead.slice(0, 900)}\n\n【检测意见】${openIssues[0]}\n\n【原开头的后续内容（你重写的段落结尾必须能自然接上这一句）】\n${rest.slice(0, 200)}` }
                  ],
                  maxTokens: 1500
                });
                const newHead = (orRes.content || '').trim().replace(/^第[一二三四五六七八九十百千\d]+章[^\n]*\n?/, '');
                const cand = newHead + (rest ? '\n' + rest : '');
                if (newHead && newHead.length >= 150 && newHead.length <= 1600 && !scanOpeningCliche(cand).length) {
                  full = cand;
                  openFixed = true;
                  send({ type: 'status', message: '开头已重写为事件中途切入，模板开局清除' });
                } else {
                  send({ type: 'status', message: '开头重写未通过复检，保留原版走整章重生成' });
                }
                llmRewriteBudget -= 1;
              }
            } catch { /* 开头手术失败不阻塞 */ }
          }
        }
        if (!tailFixed) {
          for (const hookIssue of tailIssues) {
            // 章尾是下章门面：手术失败时按硬伤处理，触发整章重生成
            problems.push({ desc: hookIssue });
          }
        }
        if (!openFixed) {
          for (const openIssue of openIssues) {
            problems.push({ desc: openIssue });
          }
        }
        for (const premIssue of scanPremiseDrift(existing?.summary || '', full)) {
          problems.push({ desc: `概要设定缺失：${premIssue}` });
        }

        // 5b) 跨章口癖固化：最近 3 章正文与本章比对，找出"每章同款"的固化短语
        const priorRows = db.prepare(
          "SELECT content FROM chapters WHERE novel_id = ? AND chapter_index >= ? AND chapter_index < ? AND content != '' ORDER BY chapter_index DESC LIMIT 3"
        ).all(novel.id, Math.max(1, idx - 3), idx);
        if (priorRows.length) {
          const repeats = scanCrossChapterRepeats(full, priorRows.map((r) => r.content));
          if (repeats.length) {
            send({ type: 'status', message: `发现 ${repeats.length} 处跨章固化写法（${repeats.map((r) => r.slice(0, 8)).join('、')}…），将在润色中定向改写` });
            structureFixes.push(...repeats);
          }
          // 5c) 跨章自我复述：与最近一章全文做最长公共子串比对（滚动数组 DP，毫秒级）。
          //     正常承接只重叠结尾一两句；≥120 连续字判定大段复述须重写；80-119 字注入润色提示。
          if (prevChapter && String(prevChapter.content).length > 500) {
            const dupLen = longestDuplicateLength(full, String(prevChapter.content));
            if (dupLen >= 120) {
              problems.push({ desc: `本章存在 ≥${dupLen} 字的大段连续重复上一章内容，属于剧情复述而非推进。必须删掉复述段落，从上一章结尾之后的新内容写起` });
            } else if (dupLen >= 80) {
              structureFixes.push(`本章有约 ${dupLen} 字内容与上一章高度雷同（重复叙述/换皮描写），请把这些段落的表达彻底改写或压缩为一句话带过`);
            }
            // 5d) 跨章对话复读：上一章出现过的原句对话（≥8 字）在本章原样再现 ≥2 处 → 判定对话复读。
            //     长公共子串只能抓连续大段，短对话逐句复读（上一章场景在本章重演）由这里兜底。
            const dupQuotes = findDuplicateDialogues(prevChapter.content, full);
            if (dupQuotes.length >= 2) {
              structureFixes.push(`本章有 ${dupQuotes.length} 处对话与上一章原句完全相同（如「${dupQuotes[0].slice(0, 20)}」），属于对话复读。这些场景在上一章已发生过，本章严禁重演相同对话——剧情必须从上一章结尾之后的新事件推进`);
            }
          }
        }
      } catch { /* 结构检测失败不阻塞 */ }

      // 6) 章间衔接 LLM 校验（v1.4.106 B3）：正则 seam 检测抓不到的语义级脱节（结尾悬念被
      //    无视/结尾冲突被开头无视/人物位置矛盾）由轻量单轮判定补齐。fail 时优先定向重写
      //    开头 2-3 段（代价远低于整章重生成），重写失败才升级为整章重生成问题。
      if (prevChapter && String(prevChapter.content || '').length > 300 && idx > 1) {
        try {
          const jRes = await chat({
            config,
            task: 'quality',
            wantsJson: true,
            messages: [
              { role: 'system', content: JUNCTION_CHECK_SYSTEM },
              { role: 'user', content: `【上一章结尾】\n…${String(prevChapter.content).slice(-500)}\n\n【本章开头】\n${full.slice(0, 600)}` }
            ],
            maxTokens: 400
          });
          const jd = extractJson(jRes.content) || {};
          const junctionFail = jd.ok === false;
          junctionOk = !junctionFail;
          if (junctionFail) {
            if (llmRewriteBudget > 0 && full.length > 1500) {
              send({ type: 'status', message: `章间衔接校验未通过（${String(jd.reason || '开头与上一章结尾脱节').slice(0, 50)}），正在定向重写本章开头…` });
              // 拼接点：原开头累计超过 400 字的第一个段落边界，重写头只替换这段
              const paras0 = full.split('\n');
              let acc0 = 0, cut0 = -1;
              for (let pi = 0; pi < paras0.length; pi++) {
                acc0 += paras0[pi].length;
                if (acc0 >= 400) { cut0 = pi; break; }
              }
              if (cut0 < 0) cut0 = Math.min(2, paras0.length - 1);
              const restText = paras0.slice(cut0 + 1).join('\n');
              const rjRes = await chat({
                config,
                task: 'writing',
                messages: [
                  { role: 'system', content: JUNCTION_REWRITE_SYSTEM },
                  { role: 'user', content: `【上一章结尾】\n…${String(prevChapter.content).slice(-500)}\n\n【本章原开头（剧情功能须保留，接入方式重写）】\n${paras0.slice(0, cut0 + 1).join('\n').slice(0, 900)}\n\n【审核意见】${String(jd.reason || '')}\n【重写指引】${String(jd.rewrite_hint || '第一段直接承接上一章结尾')}\n\n【原开头的后续内容（你重写的段落结尾必须能自然接上这一句）】\n${restText.slice(0, 200)}` }
                ],
                maxTokens: 2000
              });
              const newHead = (rjRes.content || '').trim().replace(/^第[一二三四五六七八九十百千\d]+章[^\n]*\n?/, '');
              if (newHead && newHead.length >= 150 && newHead.length <= 1500) {
                full = newHead + (restText ? '\n' + restText : '');
                junctionOk = true;
                send({ type: 'status', message: '开头已按上一章结尾重写完成' });
              } else {
                send({ type: 'status', message: '开头重写产物不可用，保留原版并记录衔接问题' });
              }
              llmRewriteBudget -= 1;
            } else if (full.length > 1500) {
              problems.push({ desc: `章间衔接断裂：${String(jd.reason || '本章开头与上一章结尾脱节')}。${String(jd.rewrite_hint || '')}本章开头必须从上一章结尾的场面直接续写` });
            }
          }
        } catch { /* 衔接校验失败不阻塞 */ }
      }

      lastProblems = problems;
      if (problems.length === 0) break; // 全部通过

      // v1.4.118：纯逻辑类问题不做连续盲重生成——重生成是掷硬币，第一版定向修复
      // 能保住已通过的文风/衔接只补因果洞。attempt>=1（已盲重生成过一版）且问题全部
      // 属于逻辑类时，提前落到底部的 iteratePlotFix 定向修复路径。
      const logicOnlyProblems = problems.every((p) => LOGIC_PROBLEM_RE.test(String(p.desc)));
      if (attempt < MAX_AUTO_REGENERATE && !(logicOnlyProblems && attempt >= 1)) continue; // 整章重新生成

      // 已达重试上限（或逻辑类问题提前转入）：先按问题类型分流——剧情逻辑问题走定向
      // 逻辑修复（iteratePlotFix），其余走定向润色，而不是直接保存未修复版本。
      send({ type: 'status', message: attempt < MAX_AUTO_REGENERATE ? '逻辑类问题转入定向修复（避免盲重生成引入新问题）…' : `自动重试 ${MAX_AUTO_REGENERATE} 次仍有 ${problems.length} 处问题，正在定向修复…` });
      // 剧情逻辑/记忆矛盾/行为逻辑类问题：通用润色修不了因果链，必须走专用修复循环（带复检，最多 2 轮）
      const logicProblems = problems.filter((p) => LOGIC_PROBLEM_RE.test(String(p.desc)));
      if (logicProblems.length && llmRewriteBudget > 0) {
        try {
          const plotFixed = await iteratePlotFix(
            config,
            novel,
            full,
            logicProblems.slice(0, 6).map((p) => ({ type: 'logic', description: p.desc, severity: 'high' })),
            { onStatus: (m) => send({ type: 'status', message: m }) }
          );
          if (plotFixed.fixed && plotFixed.text && plotFixed.text.trim().length >= Math.floor(full.length * 0.5)) {
            full = plotFixed.text.trim();
            send({ type: 'status', message: '剧情逻辑定向修复完成' });
          }
          llmRewriteBudget -= 2;
        } catch { /* 逻辑修复失败不阻塞，继续走润色 */ }
      }
      try {
        if (llmRewriteBudget > 0) {
          const fixed = await iteratePolish(config, novel, full, {
            onStatus: (m) => send({ type: 'status', message: m }),
            maxRounds: Math.min(3, llmRewriteBudget),
            opts: {
              knowledgeBlock, skillsBlock, genre: novel.genre,
              novelVoice: buildNovelVoiceAnchor(novel, idx),
              extraIssues: problems.filter((p) => !logicProblems.includes(p)).map(p => p.desc).slice(0, 5),
              borrowedNamesBlock: genBorrowedNamesBlock,
              ...buildStyleInjection(novel, full.slice(0, 2000))
            }
          });
          // 字数守卫（v1.4.106 F3）：润色产物长度骤降 30% 以上视为截断/失控，保留原稿
          if (fixed.text && fixed.text.trim() && fixed.text.trim().length >= Math.floor(full.length * 0.7)) {
            full = fixed.text.trim();
            finalDetect = fixed.lastDetect;
            finalBlacklist = fixed.blacklist;
            finalRounds = fixed.rounds;
          }
          llmRewriteBudget -= fixed.rounds.length;
        } else {
          send({ type: 'status', message: '本章改写预算已用完，跳过定向润色，保留当前版本' });
        }
      } catch { /* 润色失败保留原版本 */ }
      send({ type: 'status', message: `定向润色完成，保存当前版本（仍建议在章节操作中继续修改）` });
    }

    // 标题兜底：正文生成完毕后，若标题仍为空/占位（方案阶段偷懒生成"第N章"），用本章正文拟标题
    if (!title || isPlaceholderTitle(title)) {
      try {
        send({ type: 'status', message: `正在根据本章内容补拟标题…` });
        const headForTitle = full.replace(/^\s*第[一二三四五六七八九十百千\d]+章\s*/, '').trim().slice(0, 1200);
        const tRes3 = await chat({
          config,
          messages: [
            { role: 'system', content: CHAPTER_TITLE_SYSTEM },
            { role: 'user', content: `小说：《${novel.title}》（${novel.genre}）\n\n第 ${idx} 章正文开头：\n${headForTitle}\n\n请根据本章内容拟一个 4-15 字的自然标题，像真人作者随手起的，只输出标题本身。` }
          ],
          maxTokens: 100
        });
        let raw3 = (tRes3.content || '').trim();
        raw3 = raw3.replace(/["'《》「」『』]/g, '').replace(/^第[一二三四五六七八九十百千\d]+章\s*/g, '').replace(/\n+/g, ' ').trim();
        const t3 = raw3.slice(0, 15);
        if (t3 && !isPlaceholderTitle(t3)) title = t3;
      } catch { /* 补拟失败不阻塞，落库用原占位 */ }
    }

    // 标题防重（v1.4.106 F1）：同一本书两章同名是方案/标题生成的常见小事故，读者会困惑。
    // 命中重名时带"禁用标题清单"重拟一次，仍重名则追加章号区分（保证唯一性优先于重拟成本）
    try {
      const dupRow = db.prepare(
        "SELECT chapter_index FROM chapters WHERE novel_id = ? AND chapter_index != ? AND title = ? AND title != ''"
      ).get(novel.id, idx, String(title || '').trim());
      if (dupRow && title) {
        const takenTitles = db.prepare(
          "SELECT title FROM chapters WHERE novel_id = ? AND chapter_index != ? AND title != ''"
        ).all(novel.id, idx).map((r) => r.title).slice(0, 30);
        let retried = '';
        try {
          const tRes4 = await chat({
            config,
            messages: [
              { role: 'system', content: CHAPTER_TITLE_SYSTEM },
              { role: 'user', content: `小说：《${novel.title}》（${novel.genre}）\n\n第 ${idx} 章正文开头：\n${full.replace(/^\s*第[一二三四五六七八九十百千\d]+章\s*/, '').trim().slice(0, 1000)}\n\n以下标题已被本书其他章节占用，严禁再拟其中任何一个或仅做微调：\n${takenTitles.map((t) => `- ${t}`).join('\n')}\n\n请拟一个 4-15 字、与上述清单完全不同的新标题，只输出标题本身。` }
            ],
            maxTokens: 100
          });
          let raw4 = (tRes4.content || '').trim();
          raw4 = raw4.replace(/["'《》「」『』]/g, '').replace(/^第[一二三四五六七八九十百千\d]+章\s*/g, '').replace(/\n+/g, ' ').trim();
          const t4 = raw4.slice(0, 15);
          if (t4 && !isPlaceholderTitle(t4) && !takenTitles.includes(t4)) retried = t4;
        } catch { /* 重拟失败走后缀方案 */ }
        title = retried || `${String(title).slice(0, 12)}（${idx}）`;
        send({ type: 'status', message: `本章标题与其他章重名，已调整为「${title}」` });
      }
    } catch { /* 标题查重失败不阻塞 */ }

    // 自动去除 AI 味（autoPolish 开关）：质量门通过后，若开启则再跑一轮 iteratePolish，
    // 从机制上进一步压低 AI 分，此时只要求不再命中高频词即为收敛（避免与质量门双重过头）。
    // 质量门已达标（评分低于阈值且无黑名单词）时直接跳过——对已干净的原稿再跑整章改写只会
    // 把文字往模型默认文风洗，AI 味不降反升
    if (strictMode() && config.autoPolish) {
      const alreadyClean = (finalDetect?.score ?? 0) <= aiScorePass() && (finalBlacklist?.length ?? 0) === 0;
      if (alreadyClean) {
        send({ type: 'status', message: `本章已通过质量门且无高频词残留，跳过自动去 AI 味（保留原稿语感）` });
      } else if (llmRewriteBudget <= 0) {
        send({ type: 'status', message: '本章改写预算已用完，跳过自动去 AI 味' });
      } else {
        try {
          send({ type: 'status', message: `正在按开关自动去除 AI 味…` });
          const iter = await iteratePolish(config, novel, full, {
            onStatus: (m) => send({ type: 'status', message: m }),
            maxRounds: Math.min(AI_MAX_ROUNDS, llmRewriteBudget),
            opts: {
              knowledgeBlock, skillsBlock, genre: novel.genre,
              novelVoice: buildNovelVoiceAnchor(novel, idx),
              extraIssues: structureFixes.length ? structureFixes : undefined,
              borrowedNamesBlock: genBorrowedNamesBlock,
              ...buildStyleInjection(novel, full.slice(0, 2000))
            }
          });
          // 字数守卫（v1.4.106 F3）：润色产物长度骤降 30% 以上视为截断/失控，保留原稿
          if (iter.text && iter.text.trim() && iter.text.trim().length >= Math.floor(full.length * 0.7)) {
            full = iter.text.trim();
            finalDetect = iter.lastDetect;
            finalBlacklist = iter.blacklist;
            finalRounds = iter.rounds;
            lastProblems = iter.blacklist.length ? [{ desc: `去 AI 味后仍命中高频词：${iter.blacklist.join('、')}` }] : [];
            send({ type: 'status', message: `自动去 AI 味完成，最终评分 ${iter.rounds.at(-1)?.score ?? iter.lastDetect.score ?? 0}${lastProblems.length ? '，仍有少量高频词残留' : '，全部达标'}` });
          }
          llmRewriteBudget -= iter.rounds.length;
        } catch { /* 自动去 AI 味失败不阻塞，保存质量门通过后的版本 */ }
      }
    }

    // 文笔质量门：文笔总体分 < 6（平淡/对话生硬/句式呆板）时自动触发润色提升，而非仅发提示。
    // 采用"检测→润色→复检"迭代（最多 4 轮），让低分文笔真正被改写到达标，而不是只改一遍就放行。
    // JSON 解析失败或分数缺失时按"需润色"处理（降级兜底），避免文笔门被静默跳过。
    // 放在落库之前运行，润色只改写 full，随后统一落库，避免重复插入。
    let wqFinalScore = null; // 文笔门最终得分（v1.4.106 C2 落质量指标用）
    if (strictMode()) {
      const wqKnowledgeIds = getNovelKnowledgeIds(novel);
      const wqKnowledgeBlock = formatKnowledgeBlock(wqKnowledgeIds);
      const wqSkillIds = mergeSkillIds(novel);
      const wqAutoSkills = recommendSkillsForGenre(novel.genre).filter((id) => !wqSkillIds.includes(id));
      const wqSkillsBlock = formatSkillsBlock([...wqSkillIds, ...wqAutoSkills]);
      const wqWeak = [];
      try {
        for (let wqRound = 0; wqRound < 4; wqRound++) {
          let wqScore = null;
          let wqIssues = '';
          try {
            const wqRes = await chat({
              config,
              task: 'quality',
              messages: [
                { role: 'system', content: WRITING_QUALITY_SYSTEM },
                { role: 'user', content: `第${idx}章 标题：${title}\n\n${sampleText(full, 3500)}` }
              ],
              maxTokens: 1500
            });
            const wq = extractJson(wqRes.content);
            wqScore = wq?.overall?.score ?? null;
            wqIssues = (wq?.overall?.weaknesses || []).slice(0, 2).join('、');
            if (wqScore != null) { wqWeak[0] = wqIssues; wqFinalScore = wqScore; }
            // 逐维度扫描，把评分 <7 的维度（含感知主次/情绪外化/细节筛选等新维度）转成润色指令，
            // 让文笔门评出的短板真正进到润色轮里被修复，而不是只停留在状态消息
            const wqDimHints = [];
            for (const key of ['fluency', 'vocabulary', 'sentence', 'description', 'dialogue', 'emotion', 'scene', 'pace', 'selection']) {
              const d = wq?.[key];
              if (d && typeof d.score === 'number' && d.score < 7) {
                const s = (d.suggestions || []).slice(0, 1)[0];
                const kMap = { fluency: '文笔流畅', vocabulary: '词汇', sentence: '句式节奏', description: '描写生动性（感知主次）', dialogue: '对话', emotion: '情感外化', scene: '场景构建（意象绑定）', pace: '段落节奏', selection: '细节筛选' };
                wqDimHints.push(`【${kMap[key] || key} ${d.score}/10】${s || ''}`);
              }
            }
            if (wqDimHints.length) {
              structureFixes.push(`文笔评分短板（按此定向润色，逐条落实）：\n${wqDimHints.slice(0, 4).join('\n')}`);
            }
          } catch { /* 评分失败，按需润色处理 */ }

          // 解析失败或分数缺失 → 视为需润色；分数存在且 ≥6 → 达标
          const needsPolish = wqScore == null || wqScore < 6;
          // 文笔达标但存在结构问题（称呼矛盾/场景错位/口癖固化等）时，仍强制一轮定向润色把问题修掉
          if (!needsPolish && structureFixes.length === 0) break;
          if (llmRewriteBudget <= 0) { send({ type: 'status', message: '本章改写预算已用完，跳过文笔润色' }); break; }

          const reason = wqScore == null ? '文笔评分解析异常' : (`文笔 ${wqScore}/10 偏低（${wqIssues || '表达平淡'}）`);
          send({ type: 'status', message: `${reason}，正在自动润色提升…` });
          try {
            const wIter = await iteratePolish(config, novel, full, {
              onStatus: (m) => send({ type: 'status', message: m }),
              maxRounds: 1,
              opts: { knowledgeBlock: wqKnowledgeBlock, skillsBlock: wqSkillsBlock, genre: novel.genre, novelVoice: buildNovelVoiceAnchor(novel, idx), extraIssues: structureFixes, borrowedNamesBlock: genBorrowedNamesBlock, ...buildStyleInjection(novel, full.slice(0, 2000)) }
            });
            if (wIter.text && wIter.text.trim() && wIter.text.trim().length >= Math.floor(full.length * 0.5)) {
              full = wIter.text.trim();
              if (!wqWeak[0]) wqWeak[0] = wqIssues || '提升表达自然度';
            }
            llmRewriteBudget -= wIter.rounds.length;
            // 本轮润色已携带全部结构问题；文笔达标纯走结构修复时清空，避免第二轮重复修复
            if (!needsPolish) structureFixes = [];
          } catch { /* 文笔润色失败不阻塞，保留原版 */ }
        }
        if (wqWeak[0]) send({ type: 'status', message: `文笔润色完成（重点改善${wqWeak[0]}）` });
      } catch { /* 文笔检查失败不阻塞 */ }
    }

    // 多模型交叉读者终审：配置了多个不同模型时，用非写作模型的另一家模型以挑剔读者视角
    // 做最后一道试读（复用可读性检测 6 维度）。判 rewrite 时按其意见定向优化一轮。
    // 单模型环境自动跳过，零额外成本；为不同厂商模型的"盲区互查"，进一步压低单一模型风格缺陷。
    if (strictMode()) {
      try {
        const reviewerCfg = pickReviewerConfig(config);
        if (reviewerCfg) {
          send({ type: 'status', message: `交叉读者终审：${reviewerCfg.model || '第二模型'} 正在试读本章…` });
          let rd2 = { average: 0, verdict: 'pass', issues: [] };
          try { rd2 = await runReadability(reviewerCfg, full); } catch { /* 终审失败不阻塞 */ }
          if (rd2.verdict === 'rewrite') {
            const crossIssues = (rd2.issues || []).slice(0, 4)
              .map((i) => `[${i.dimension || '可读性'}] ${i.suggestion || i.problem || ''}`)
              .filter(Boolean);
            if (crossIssues.length && llmRewriteBudget > 0) {
              send({ type: 'status', message: '交叉读者发现可读性问题，正在按意见定向优化…' });
              const cIter = await iteratePolish(reviewerCfg, novel, full, {
                onStatus: (m) => send({ type: 'status', message: m }),
                maxRounds: 1,
                opts: { knowledgeBlock, skillsBlock, genre: novel.genre, novelVoice: buildNovelVoiceAnchor(novel, idx), extraIssues: [...crossIssues, ...structureFixes], borrowedNamesBlock: genBorrowedNamesBlock, ...buildStyleInjection(novel, full.slice(0, 2000)) }
              });
              if (cIter.text && cIter.text.trim() && cIter.text.trim().length >= Math.floor(full.length * 0.5)) {
                full = cIter.text.trim();
                send({ type: 'status', message: '交叉终审优化完成' });
              }
              llmRewriteBudget -= cIter.rounds.length;
            }
          }
        }
      } catch { /* 交叉终审整体失败不阻塞 */ }
    }

    // 质感提升（加法层）：所有"减法"层（去AI味/文笔门/交叉终审）完成后，
    // 对已干净的原稿做一次"加法"增强——补感官细节/对话潜台词/节奏变化。
    // 仅在 strict 模式 + 文本已通过 AI 门（无黑名单词残留）+ 检测到具体质感缺口时运行，
    // 避免对未达标原稿做加法（先治好病再补营养），也避免对已足够好的章节做多余改写。
    // 独立预算（1次调用），不消耗 llmRewriteBudget——这是质量增强不是缺陷修复。
    if (strictMode()) {
      const aiClean = (finalBlacklist?.length ?? 0) === 0;
      if (aiClean && full.length > 800) {
        try {
          const elevateIssues = [];
          const onNose = scanDialogueOnTheNose(full);
          if (onNose.length) elevateIssues.push({ type: '对话直说', desc: onNose[0].word });
          const vague = scanVagueDescription(full);
          if (vague.length) elevateIssues.push({ type: '描写空洞', desc: vague[0].word });
          const tagOver = scanDialogueTagOverload(full);
          if (tagOver.length) elevateIssues.push({ type: '对话标签过密', desc: tagOver[0].word });
          // v1.4.122 可读性驱动提优：正则扫描零命中、但可读性"及格但平庸"（6-7 分，verdict=pass
          // 所以没触发整章重写）的章节，之前会零提优直接落库。把评审短板注入增强清单。
          let mediocreDriven = false;
          if (!elevateIssues.length && rdInfo && rdInfo.verdict === 'pass'
            && rdInfo.average > 0 && rdInfo.average <= 7) {
            mediocreDriven = true;
            for (const i of rdInfo.issues.slice(0, 4)) {
              const desc = String(i.suggestion || i.problem || '').trim();
              if (desc) elevateIssues.push({ type: i.dimension || '可读性短板', desc: desc.slice(0, 120) });
            }
            if (!elevateIssues.length) {
              elevateIssues.push({ type: '整体平庸', desc: `可读性评分仅 ${rdInfo.average}/10：通读全章找 1-2 处最平铺直叙的段落，做节奏与感官增强（短句收力/具体物象/对话潜台词）` });
            }
          }
          if (elevateIssues.length > 0) {
            send({ type: 'status', message: mediocreDriven
              ? `章节质检通过但可读性平庸（${rdInfo.average}/10），正在做加法增强…`
              : `检测到质感提升空间（${elevateIssues.map((i) => i.type).join('、')}），正在做加法增强…` });
            const eRes = await chat({
              config,
              task: 'polishing',
              messages: [
                { role: 'system', content: buildElevateSystem(
                  getStyles(parseStyleIds(novel)),
                  novel.style_baseline,
                  novel.style_samples,
                  parseStylePresets(novel),
                  {
                    novelVoice: buildNovelVoiceAnchor(novel, idx),
                    elevateIssues,
                    ...buildStyleInjection(novel, full.slice(0, 2000))
                  }
                ) },
                { role: 'user', content: `以下是一章已经过质检的小说正文。请只针对系统提示中标注的薄弱处做局部增强，其余内容逐字保留原样，保持剧情、人设与本书语感不变。\n\n原稿：\n${full}` }
              ],
              maxTokens: Math.max(4000, Math.min(32000, (full.length + 2000) * 2))
            });
            const elevated = (eRes.content || '').trim();
            // 产物守卫：长度骤降（漏改/截断）或暴涨（注水）均回滚；加法增强不允许正则 AI 味命中变多
            const lenOk = elevated.length >= Math.floor(full.length * 0.7)
              && elevated.length <= Math.ceil(full.length * 1.3);
            const regexOk = lenOk && scanAiPatterns(elevated).length <= scanAiPatterns(full).length;
            if (lenOk && regexOk) {
              full = elevated;
              send({ type: 'status', message: '质感提升完成' });
            } else {
              send({ type: 'status', message: '质感提升产物异常，已保留质检通过版' });
            }
          }
        } catch { /* 质感提升失败不阻塞，保留质检通过版 */ }
      }
    }

    // 保存章节（质检通过或达上限后的最终版）
    let chapterId = existing ? existing.id : null;
    const wc = countWords(full);
    if (existing) {
      backupChapter(novel.id, idx, mode === 'regenerate' ? '重新生成' : '生成覆盖');
      db.prepare("UPDATE chapters SET title = ?, content = ?, word_count = ?, status = 'draft', source = 'ai' WHERE id = ?")
        .run(title, full, wc, existing.id);
    } else {
      const ins = db.prepare("INSERT INTO chapters (novel_id, chapter_index, title, content, summary, word_count, status, source) VALUES (?,?,?,?,?,?,'draft','ai')")
        .run(novel.id, idx, title, full, existing?.summary || '', wc);
      chapterId = ins.lastInsertRowid;
    }
    touchNovel(novel.id);
    try {
      await writeChapterTxt(novel, { chapter_index: idx, title, content: full });
    } catch { /* 文件写入失败不阻塞 */ }

    // 记录最终 AI 味检测
    try {
      saveDetection(novel.id, idx, finalRounds.at(-1)?.score ?? finalDetect.score ?? 0, finalDetect.issues, finalBlacklist, 'quality_gate');
      send({ type: 'status', message: `第 ${idx} 章已完成自动检查并保存${lastProblems.length ? `（残留 ${lastProblems.length} 处问题待处理）` : '（全部通过）'}` });
    } catch { /* 记录失败不阻塞 */ }

    // 质量指标落库（v1.4.106 C2）：每章一行可量化指标，供统计卡与质量巡检
    try {
      saveQualityMetric(novel.id, idx, {
        hookOk: chapterHookOk,
        dialogRatio: chapterDialogRatio,
        junctionOk,
        rewriteCount: attemptUsed,
        durationMs: Date.now() - chapterStartTs,
        wqScore: wqFinalScore
      });
    } catch { /* 指标落库失败不阻塞 */ }

    // 黄金三章完成度校验（v1.4.107 C18）：第 3 章写完后对照方案 golden_three 三条目标，
    // 用每条目标的核心词（≥2 字实义词片段）在前三章正文中的覆盖度做轻量启发式判定
    if (idx === 3) {
      try {
        const extras = novel.plan_extras || {};
        const gts = Array.isArray(extras.golden_three) ? extras.golden_three : [];
        if (gts.length) {
          const first3 = [1, 2, 3].map((i) => getChapter(novel.id, i)).filter(Boolean);
          const corpus = first3.map((c) => `${c.title || ''}\n${c.content || ''}`).join('\n');
          const coreWords = (goal) => {
            const cleaned = String(goal || '').replace(/[，。；：、""''（）\s]/g, '');
            return [cleaned.slice(2, 6), cleaned.slice(6, 10), cleaned.slice(10, 14)].filter((w) => w.length >= 2);
          };
          const checks = gts.slice(0, 3).map((g, i) => {
            const words = coreWords(g);
            const hit = words.some((w) => corpus.includes(w));
            return { ch: i + 1, ok: hit };
          });
          const misses = checks.filter((c) => !c.ok).map((c) => `第${c.ch}章目标`);
          if (misses.length) {
            send({ type: 'status', message: `黄金三章提醒：${misses.join('、')}的方案目标关键词未在前三章正文中找到对应（可能换了写法，也可能确实没落实），建议对照创作方案的「黄金三章」核对：${gts.slice(0, 3).map((g, i) => `第${i + 1}章应完成「${String(g).slice(0, 30)}」`).join('；')}` });
          } else {
            send({ type: 'status', message: '黄金三章目标已在前三章正文中找到对应，开局落实良好' });
          }
        }
      } catch { /* 黄金三章校验失败不阻塞 */ }
    }

    // 风格 DNA 偏差校验：量化成章与目标文风的差距，超阈值提示一键重润
    try {
      const devCmp = checkStyleDeviation(novel, idx, full);
      if (devCmp) {
        const topDevs = devCmp.details.filter((d) => d.deviation >= 20).slice(0, 4);
        send({
          type: 'style_deviation',
          chapterIndex: idx,
          score: devCmp.score,
          details: devCmp.details,
          threshold: 40
        });
        if (devCmp.score > 40) {
          send({ type: 'status', message: `文风偏差 ${devCmp.score} 分（${topDevs.map((d) => `${d.label}偏差${d.deviation}%`).join('、') || '整体偏差偏大'}），可在章节操作中「按风格 DNA 重润」` });
        } else {
          send({ type: 'status', message: `文风匹配度良好（偏差 ${devCmp.score} 分）` });
        }
      }
    } catch { /* 偏差校验失败不阻塞 */ }

    // ★ 正文 + 去AI味已完成：立即回完成信号，避免后处理拖慢 SSE（后处理在下方继续后台消化，send 已有连接保护）
    try {
      const doneNovel = getNovel(novel.id);
      doneNovel.chapters = getChapters(novel.id);
      doneNovel.total_words = doneNovel.chapters.reduce((s, c) => s + c.word_count, 0);
      send({ type: 'progress', progress: 100, message: `第 ${idx} 章创作完成` });
      updateJob(job.id, { status: 'done', progress: 100, word_count: (getChapter(novel.id, idx)?.word_count || 0), result_ref: String(idx) });
      end({ type: 'done', data: { novel: doneNovel, chapter: getChapter(novel.id, idx), autoPolished: !!config.autoPolish, foreshadowings: getForeshadowings(novel.id), jobId: job.id } });
    } catch { /* 完成信号发送失败不阻塞后处理 */ }

    // 生成章节摘要（用于长篇小说记忆）
    try {
      const sRes = await chat({
        config,
        task: 'summary',
        messages: [
          { role: 'system', content: AUTO_SUMMARY_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 500
      });
      let summary = (sRes.content || '').trim();
      if (!summary) {
        // AI 摘要失败，用离线方式降级
        const sentences = full.split(/[。！？\n]/).filter((s) => s.trim().length > 10);
        const picks = [];
        if (sentences.length > 0) picks.push(sentences[0].trim());
        if (sentences.length > 4) picks.push(sentences[Math.floor(sentences.length * 0.3)].trim());
        if (sentences.length > 8) picks.push(sentences[Math.floor(sentences.length * 0.6)].trim());
        if (sentences.length > 2) picks.push(sentences[sentences.length - 1].trim());
        summary = picks.join('。') + '。';
      }
      if (summary) {
        db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(summary, chapterId);
      }
      // 章节记忆已更新，重建小说文件夹下的「记忆.txt」
      refreshMemoryFile(novel.id);
    } catch { /* 摘要失败不阻塞 */ }

    // 关键剧情事实锚点：提炼本章确立的关键事实，长期连载中防设定冲突与关键信息遗忘
    try {
      send({ type: 'status', message: '正在记录关键剧情事实…' });
      const kRes = await chat({
        config,
        messages: [
          { role: 'system', content: KEY_MOMENTS_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 1000
      });
      const km = extractJson(kRes.content);
      if (Array.isArray(km)) {
        for (const m of km.filter(Boolean).map(String).slice(0, 8)) {
          addKeyMomentUnique(novel.id, m, idx);
        }
      }
    } catch { /* 关键事实记录失败不阻塞 */ }

    // 伏笔追踪：分析本章新埋下/已回收的伏笔，防止前期埋的坑被遗忘
    try {
      send({ type: 'status', message: '正在更新伏笔记忆…' });
      const fRes = await chat({
        config,
        messages: [
          { role: 'system', content: FORESHADOW_ANALYZE_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 1000
      });
      const fo = extractJson(fRes.content);
      if (fo) {
        const newList = Array.isArray(fo.new) ? fo.new.filter(Boolean).map(String).slice(0, 10) : [];
        for (const c of newList) {
          insertForeshadowUnique(novel.id, c, idx);
        }
        const resolved = Array.isArray(fo.resolved) ? fo.resolved.filter(Boolean).map(String) : [];
        if (resolved.length) {
          const openOnes = getOpenForeshadowings(novel.id, 200);
          for (const r of resolved) {
            const hit = openOnes.find((f) => f.content.includes(r) || r.includes(f.content) || sharedSubstring(r, f.content) >= 4);
            if (hit) {
              db.prepare("UPDATE foreshadowings SET status = 'closed', note = note || '（第' || ? || '章回收）', updated_at = datetime('now','localtime') WHERE id = ?").run(idx, hit.id);
            }
          }
        }
      }
    } catch { /* 伏笔分析失败不阻塞 */ }

    // 增量压缩：已启用压缩时，每新写满 N 章自动把新增剧情合并进简报。
    // v1.4.112 健壮化：①分批（滞后 > 12 章时每批 8 章迭代，防一次性塞爆）；
    // ②输入保真（summary 空 → content 前 800 字）③更新后实体连续性校验，
    //   覆盖率过低重试一次，仍低则回滚保留旧简报（旧简报 + 滞后章节摘要可兜底，丢实体必断线）；
    // ④失败重试 1 次，连续失败 ≥2 次明确告警；⑤简报膨胀（>8000 字）自动收紧。
    if (novel.context_compressed == 1) {
      const maxIdx = getMaxChapterIndex(novel.id);
      let upto = Number(novel.compressed_upto_chapter) || 0;
      const every = Math.max(2, Number(config?.incrementalCompressEvery) || 5);
      if (maxIdx - upto >= every) {
        const BATCH = 8;
        let currentBrief = String(novel.compressed_context || '');
        let coveredUpto = upto;
        let attempts = 0;
        try {
          while (maxIdx - coveredUpto >= every && attempts < 3) {
            attempts++;
            send({ type: 'status', message: `正在增量更新故事状态简报（第 ${coveredUpto + 1}-${Math.min(maxIdx, coveredUpto + BATCH)} 章）…` });
            const newChapters = db.prepare(
              "SELECT chapter_index, title, summary, content FROM chapters WHERE novel_id = ? AND chapter_index > ? AND chapter_index <= ? AND content != '' ORDER BY chapter_index"
            ).all(novel.id, coveredUpto, coveredUpto + BATCH);
            if (!newChapters.length) break;
            const updInput = newChapters.map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary || String(c.content).slice(0, 800)}`).join('\n');
            let upd = '';
            for (let tryNo = 0; tryNo < 2 && !upd; tryNo++) {
              try {
                const uRes = await chat({
                  config,
                  messages: [
                    { role: 'system', content: COMPRESS_UPDATE_SYSTEM },
                    { role: 'user', content: `【当前故事状态简报】\n${currentBrief}\n\n【新增章节】\n${updInput}` }
                  ],
                  maxTokens: 3000
                });
                upd = (uRes.content || '').trim();
              } catch { upd = ''; }
            }
            if (!upd) throw new Error('简报更新失败：AI 未返回内容');
            // 实体连续性校验：新旧简报关键实体留存率过低 → 重试一次；仍低则回滚本批
            const cont = validateBriefContinuity(currentBrief, upd);
            if (cont.coverage < 0.7) {
              send({ type: 'status', message: `简报实体留存率偏低（${Math.round(cont.coverage * 100)}%），正在重试…` });
              let upd2 = '';
              try {
                const r2 = await chat({
                  config,
                  messages: [
                    { role: 'system', content: COMPRESS_UPDATE_SYSTEM },
                    { role: 'user', content: `【当前故事状态简报】\n${currentBrief}\n\n【新增章节】\n${updInput}\n\n注意：上一版合并结果丢失了以下关键名词，本次必须全部保留：\n${cont.lost.slice(0, 20).join('、')}` }
                  ],
                  maxTokens: 3000
                });
                upd2 = (r2.content || '').trim();
              } catch { upd2 = ''; }
              const cont2 = upd2 ? validateBriefContinuity(currentBrief, upd2) : { coverage: 0 };
              if (upd2 && cont2.coverage >= cont.coverage) {
                upd = upd2;
              } else {
                // 重试失败/更差：丢弃本批低留存率结果，保留旧简报（滞后章节摘要兜底衔接）
                send({ type: 'status', message: '简报更新两次实体留存率偏低，已保留旧简报（滞后章节摘要将兜底衔接）' });
                break;
              }
            }
            currentBrief = upd;
            coveredUpto = newChapters.at(-1).chapter_index;
          }
          if (currentBrief && currentBrief !== novel.compressed_context) {
            db.prepare("UPDATE novels SET compressed_context = ?, compressed_upto_chapter = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(currentBrief, coveredUpto, novel.id);
            compressFailCounts.delete(`compress_fail_${novel.id}`); // 成功即清零失败计数
            const health = estimateBriefHealth(currentBrief);
            if (health.score < 60) send({ type: 'status', message: `简报健康度偏低（${health.score} 分）：${health.issues[0] || ''}，建议手动重新压缩` });
          }
        } catch (e) {
          // 增量压缩失败不阻塞生成；连续失败提示用户简报已滞后（进程内计数，跨请求累计）
          const fk = `compress_fail_${novel.id}`;
          compressFailCounts.set(fk, (compressFailCounts.get(fk) || 0) + 1);
          const fails = compressFailCounts.get(fk);
          if (fails >= 2) {
            send({ type: 'status', message: `故事状态简报已连续 ${fails} 次更新失败，当前滞后至第 ${upto} 章；生成将注入滞后章节摘要兜底衔接，建议稍后手动重新压缩` });
          }
        }
      }
    }

    // 自动首次压缩：未启用压缩时，若最近已写章节占用上下文占比超过阈值，自动压缩为故事简报
    // 自动首次压缩：未启用压缩时，若实际注入量（memory.txt + 最近章节全文 + 摘要链）
    // 占上下文预算超过阈值，自动压缩为故事简报。
    // v1.4.112：从"仅最近 3 章字数"改为"完整注入量估算"——memory.txt 与摘要链
    // 同样随章节增长，只看最近 3 章会触发过晚，长篇中后期上下文早就爆了。
    {
      let ctxLoad = getRecentChapters(novel.id, 3).reduce((s, c) => s + countWords(c.content || ''), 0);
      try {
        const memText = await readMemoryFile(novel);
        if (memText) ctxLoad += countWords(memText);
      } catch { /* memory.txt 不存在按 0 计 */ }
      ctxLoad += buildHistorySummaries(novel.id, Math.floor(contextBudget(config) * 0.6), idx + 1)
        .reduce((s, c) => s + countWords(c.summary || ''), 0);
      if (shouldAutoCompress(novel, config, ctxLoad)) {
        try {
          send({ type: 'status', message: '已写章节较多，正在自动压缩上下文…' });
          await compressNovelContext(novel, config, { send, ctrl });
          send({ type: 'status', message: '上下文已自动压缩为故事简报，后续生成将更省 tokens' });
        } catch { /* 自动压缩失败不阻塞，下次生成再试 */ }
      }
    }

    // 大纲进度跟踪：每 5 章让 AI 校准大纲，防止长篇后期剧情偏离原大纲
    if (idx % 5 === 0) {
      try {
        send({ type: 'status', message: '正在校准剧情大纲…' });
        const recentRows = db.prepare(
          "SELECT chapter_index, title, summary FROM chapters WHERE novel_id = ? AND summary != '' ORDER BY chapter_index DESC LIMIT 15"
        ).all(novel.id).reverse();
        const chSum = recentRows.map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary}`).join('\n');
        const momentsText = formatKeyMoments(getKeyMoments(novel.id, 30));
        const aRes = await chat({
          config,
          messages: [
            { role: 'system', content: PLAN_ADVANCE_SYSTEM },
            { role: 'user', content: `当前大纲：\n${novel.outline || '（未设置）'}\n\n最近已写章节概要：\n${chSum || '（暂无）'}\n\n已确立的关键剧情事实：\n${momentsText || '（暂无）'}` }
          ],
          maxTokens: 3000
        });
        const po = extractJson(aRes.content);
        const revised = po && po.revised_outline ? String(po.revised_outline).trim() : '';
        if (revised && revised !== (novel.outline || '')) {
          db.prepare("UPDATE novels SET outline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(revised, novel.id);
          refreshMemoryFile(novel.id);
          send({ type: 'status', message: '大纲已根据最新剧情校准' });
        }
      } catch { /* 大纲校准失败不阻塞 */ }
    }

    // 阶段记忆 + 风格重锚定：每 50 章封存一个剧情阶段快照，并重提炼当前文风基准，超长连载不丢早期剧情、文风不漂移
    if (idx % 50 === 0) {
      const stageNo = Math.floor(idx / 50);
      const sStart = (stageNo - 1) * 50 + 1;
      const sEnd = stageNo * 50;
      // 1) 封存本阶段剧情快照
      try {
        send({ type: 'status', message: `正在封存第 ${sStart}-${sEnd} 章剧情阶段记忆…` });
        const stageRows = db.prepare(
          "SELECT chapter_index, title, summary, content FROM chapters WHERE novel_id = ? AND chapter_index BETWEEN ? AND ? AND content != '' ORDER BY chapter_index"
        ).all(novel.id, sStart, sEnd);
        if (stageRows.length) {
          const stageInput = stageRows.map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary || c.content.slice(0, 300)}`).join('\n');
          const sRes = await chat({
            config,
            messages: [
              { role: 'system', content: STAGE_SUMMARY_SYSTEM },
              { role: 'user', content: `本阶段为《${novel.title}》第 ${sStart}-${sEnd} 章，请浓缩为阶段快照。\n\n${stageInput}` }
            ],
            maxTokens: 2500
          });
          const sText = (sRes.content || '').trim();
          if (sText) {
            upsertStageMemory(novel.id, stageNo, sStart, sEnd, sText);
          }
        }
      } catch { /* 阶段封存失败不阻塞 */ }
      // 2) 重提炼文风基准：用最近 5 章锁定当前文风，防长期连载漂移
      try {
        send({ type: 'status', message: '正在重锚定文风基准…' });
        const styleChapters = getRecentChapters(novel.id, 5);
        if (styleChapters.length) {
          const styleSample = styleChapters.map((c) => `第${c.chapter_index}章\n${c.content.slice(0, 2000)}`).join('\n\n').slice(0, 20000);
          const stRes = await chat({
            config,
            messages: [
              { role: 'system', content: STYLE_ANALYZE_SYSTEM },
              { role: 'user', content: `请分析以下本书最近章节的写作风格，提炼一段可作为长期基准的"文风说明"。\n\n【文本】\n${styleSample}` }
            ],
            maxTokens: 4096
          });
          const stAnalysis = extractJson(stRes.content);
          const rawText = (stRes.content || '').trim();
          // JSON 解析失败或 overview 缺失时，用模型原始输出截断作兜底基准，避免重锚定被静默丢弃
          const newBaseline = (stAnalysis && typeof stAnalysis === 'object')
            ? ((stAnalysis.overview || JSON.stringify(stAnalysis)).trim())
            : (rawText ? rawText.slice(0, 1200) : '');
          if (newBaseline) {
            const samples = (stAnalysis && Array.isArray(stAnalysis.example)) ? JSON.stringify(stAnalysis.example) : '';
            db.prepare("UPDATE novels SET style_baseline = ?, style_samples = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(newBaseline, samples, novel.id);
          }
        }
      } catch { /* 风格重锚定失败不阻塞 */ }
    }

    // 角色档案更新：第 1 章即建档（尽早锚定人格基线），此后每 10 章维护，防性格突变
    if (idx === 1 || idx % 10 === 0) {
      try {
        send({ type: 'status', message: '正在更新角色档案…' });
        const profChapters = getRecentChapters(novel.id, 5);
        if (profChapters.length) {
          const profSample = profChapters.map((c) => `第${c.chapter_index}章\n${c.content.slice(0, 1500)}`).join('\n\n').slice(0, 20000);
          const initChars = getCharacters(novel.id).map((c) => `${c.name}（${c.role_type}）：${c.personality || c.description || ''}`).join('\n');
          const existingProfiles = formatCharacterProfiles(getCharacterProfiles(novel.id)) || '（暂无）';
          const cpRes = await chat({
            config,
            messages: [
              { role: 'system', content: CHARACTER_CONSISTENCY_SYSTEM },
              { role: 'user', content: `角色初始设定：\n${initChars || '（暂无）'}\n\n已有角色档案：\n${existingProfiles}\n\n最近章节正文：\n${profSample}` }
            ],
            maxTokens: 3000
          });
          const cp = extractJson(cpRes.content);
          const list = cp && Array.isArray(cp.characters) ? cp.characters : [];
          for (const c of list) {
            if (c && c.name && c.profile) upsertCharacterProfile(novel.id, String(c.name).trim(), String(c.profile).trim(), idx);
          }
        }
      } catch { /* 角色档案更新失败不阻塞 */ }
    }

    // ===== P0-P3 长篇记忆后处理 =====

    // P0-1: 保存分层摘要 level-0 + 触发层级压缩
    try {
      const chSum = db.prepare('SELECT summary FROM chapters WHERE id = ?').get(chapterId)?.summary || '';
      if (chSum) saveChapterSummary(novel.id, idx, chSum);
      // 剧情日志覆盖该章行（重新生成即覆盖正典剧情）；摘要缺失时用正文开头兜底
      upsertStoryLogEntry(novel, idx, title, chSum || String(full).replace(/\s+/g, '').slice(0, 120));
      await compressSummariesIfNeeded(novel.id, idx, config);
    } catch { /* 分层摘要失败不阻塞 */ }

    // v1.4.112 千章记忆归档：每 50 章把废弃事实/过老时间线移入 memory_archive，
    // 防止表膨胀拖慢千章级查询；归档可恢复、可审计。
    if (idx % 50 === 0) {
      try { pruneMemoryTables(novel.id); } catch { /* 归档失败不阻塞 */ }
    }

    // P0-2: 存储章节 chunks 供 RAG 检索
    try { storeChunks(novel.id, idx, full); } catch { /* chunk 存储失败不阻塞 */ }

    // P0-1b: 角色状态快照更新（逻辑一致性防护的数据源）
    try {
      send({ type: 'status', message: '正在更新角色状态…' });
      await updateCharacterStates(config, novel, idx, full);
    } catch { /* 状态提取失败不阻塞 */ }

    // P1-1: 结构化事实抽取 + 冲突检测
    try {
      send({ type: 'status', message: '正在记录结构化事实…' });
      const fRes = await chat({
        config,
        messages: [
          { role: 'system', content: FACT_EXTRACT_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 1500
      });
      const facts = extractJson(fRes.content);
      if (Array.isArray(facts)) {
        const conflicts = checkFactConflicts(novel.id, facts, idx);
        if (conflicts.length) {
          send({ type: 'status', message: `检测到 ${conflicts.length} 处事实变更，已更新事实库` });
        }
        for (const f of facts.filter(Boolean).slice(0, 15)) {
          saveFact(novel.id, f, idx);
        }
      }
    } catch { /* 事实抽取失败不阻塞 */ }

    // P1-2: 角色变化抽取 + 时间线记录
    try {
      send({ type: 'status', message: '正在追踪角色变化…' });
      const cRes = await chat({
        config,
        messages: [
          { role: 'system', content: CHAR_CHANGE_EXTRACT_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 1200
      });
      const changes = extractJson(cRes.content);
      if (Array.isArray(changes)) {
        const chars = getCharacters(novel.id);
        for (const c of changes.filter(Boolean).slice(0, 10)) {
          const char = chars.find((ch) => ch.name === c.name);
          saveCharacterChange(novel.id, char?.id || null, idx, c.field, c.old_value, c.new_value, c.reason);
        }
      }
    } catch { /* 角色变化抽取失败不阻塞 */ }

    // P2-1: 伏笔预期回收章节预测
    try {
      const fRes = await chat({
        config,
        messages: [
          { role: 'system', content: FORESHADOW_RECALL_PREDICT_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 800
      });
      const preds = extractJson(fRes.content);
      if (Array.isArray(preds)) {
        const openOnes = getOpenForeshadowings(novel.id, 200);
        for (const p of preds.filter(Boolean).slice(0, 5)) {
          const hit = openOnes.find((f) => f.content.includes(p.description) || p.description.includes(f.content));
          if (hit && p.expected_recall_after) {
            setExpectedRecall(novel.id, hit.id, idx + Number(p.expected_recall_after));
          }
        }
      }
    } catch { /* 伏笔回收预测失败不阻塞 */ }

    // P2-2: 文笔漂移检测（每 10 章）
    if (idx % 10 === 0) {
      try {
        send({ type: 'status', message: '正在检测文风漂移…' });
        await detectStyleDrift(novel.id, idx, config);
      } catch { /* 文风漂移检测失败不阻塞 */ }
    }

    // P3: 时间线事件抽取
    try {
      const tRes = await chat({
        config,
        messages: [
          { role: 'system', content: TIMELINE_EXTRACT_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 600
      });
      const tl = extractJson(tRes.content);
      if (tl && tl.events) {
        for (const evt of tl.events.filter(Boolean).slice(0, 5)) {
          saveTimelineEvent(novel.id, idx, tl.story_time, String(evt));
        }
      }
    } catch { /* 时间线提取失败不阻塞 */ }

    // 角色语音档案提取：每章分析出场角色的说话方式，跨模型保持角色口吻一致
    try {
      const vRes = await chat({
        config,
        messages: [
          { role: 'system', content: CHARACTER_VOICE_EXTRACT_SYSTEM },
          { role: 'user', content: `第${idx}章 标题：${title}\n\n${full.slice(0, 4000)}` }
        ],
        maxTokens: 1500
      });
      const voices = extractJson(vRes.content);
      if (voices && Array.isArray(voices.characters)) {
        const chars = getCharacters(novel.id);
        for (const v of voices.characters.filter(Boolean).slice(0, 8)) {
          if (!v.name) continue;
          const char = chars.find((c) => c.name === v.name);
          saveCharacterVoice(novel.id, v.name, {
            character_id: char?.id,
            speech_pattern: v.speech_pattern,
            vocabulary: v.vocabulary,
            catchphrases: v.catchphrases,
            tone: v.tone
          }, idx);
        }
      }
    } catch { /* 角色语音提取失败不阻塞 */ }

    // 剧情一致性校验已在生成循环中前置完成（有问题→整章重生成），此处无需重复修复式校验

    // 小说宪法重建：每 20 章重新生成一次，吸收最新事实/角色变化
    if (idx % 20 === 0) {
      try {
        send({ type: 'status', message: '正在更新小说宪法…' });
        await buildConstitution(novel.id, config);
      } catch { /* 宪法重建失败不阻塞 */ }
    }

    // 自动提取新角色入库：从本章内容中发现尚未在角色表中的角色并添加
    try {
      const existing = getCharacters(novel.id);
      const existingNames = new Set(existing.map((c) => c.name));
      const aRes = await chat({
        config,
        messages: [{ role: 'user', content: `请分析以下小说章节内容，提取其中出现的重要角色（有名字且有戏份的，不包括仅一笔带过的龙套）。只输出 JSON 数组：
[{"name":"角色名","role_type":"主角|反派|重要配角|配角","personality":"性格","background":"背景","description":"简介"}]
只输出 JSON。

第${idx}章 ${title}
${full.slice(0, 4000)}` }],
        maxTokens: 1500
      });
      const found = extractJson(aRes.content);
      if (Array.isArray(found)) {
        let added = 0;
        for (const c of found.filter(Boolean)) {
          if (!c.name || existingNames.has(String(c.name)) || looksLikeHonorific(c.name)) continue;
          db.prepare('INSERT INTO characters (novel_id, name, role_type, personality, background, description) VALUES (?,?,?,?,?,?)')
            .run(novel.id, String(c.name), String(c.role_type || '配角'), String(c.personality || ''), String(c.background || ''), String(c.description || ''));
          existingNames.add(String(c.name));
          added++;
        }
        if (added) send({ type: 'status', message: `自动发现 ${added} 个新角色并已入库` });
      }
    } catch { /* 角色提取失败不阻塞 */ }

    // 完成信号已在正文落库+去AI味后提前发送（见上方★），此处仅做记忆后处理收尾
  } catch (e) {
    // v1.4.127：失败兜底——已生成部分落库为草稿（网络/额度/管线异常），内容零字是事故
    const savedWords = await savePartialDraftOnFailure(novel, idx, full, mode, title);
    if (savedWords) {
      try { send({ type: 'status', message: `生成中断，已保留已生成的 ${savedWords} 字草稿（第 ${idx} 章），可重试补全` }); } catch { /* SSE 已断 */ }
    }
    if (e.name === 'AbortError') {
      updateJob(job.id, { status: 'aborted', error: e.message });
      return end({ type: 'aborted', message: savedWords ? `已停止生成；已保留 ${savedWords} 字草稿` : '已停止生成' });
    }
    updateJob(job.id, { status: 'failed', error: e.message });
    return end({ type: 'error', message: savedWords ? `${e.message}（已保留已生成的 ${savedWords} 字草稿，可重试补全）` : e.message });
  }
});

// ===== P0-P3 长篇记忆查询 API =====

// 分层摘要树
router.get('/novels/:id/summaries', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { level } = req.query;
  const rows = level != null
    ? db.prepare('SELECT * FROM chapter_summaries WHERE novel_id = ? AND level = ? ORDER BY start_chapter').all(novel.id, Number(level))
    : db.prepare('SELECT * FROM chapter_summaries WHERE novel_id = ? ORDER BY level, start_chapter').all(novel.id);
  res.json(rows);
});

// 结构化事实库
router.get('/novels/:id/facts', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  res.json(getActiveFacts(novel.id));
});

// 角色时间线
router.get('/novels/:id/character-timeline', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { characterId, limit } = req.query;
  const rows = characterId
    ? db.prepare('SELECT ct.*, c.name FROM character_timeline ct LEFT JOIN characters c ON ct.character_id = c.id WHERE ct.novel_id = ? AND ct.character_id = ? ORDER BY ct.id DESC LIMIT ?').all(novel.id, Number(characterId), Number(limit) || 20)
    : db.prepare('SELECT ct.*, c.name FROM character_timeline ct LEFT JOIN characters c ON ct.character_id = c.id WHERE ct.novel_id = ? ORDER BY ct.id DESC LIMIT ?').all(novel.id, Number(limit) || 50);
  res.json(rows);
});

// v1.4.112: 上下文装配报告 — 各记忆块体量明细 + 简报健康度 + 滞后状态（用户可查）
// v1.4.113: 诊断端点不再要求已配置 LLM（contextBudget 用默认值即可估算）
router.get('/novels/:id/context-report', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const config = (() => { try { return getLLMConfig(); } catch { return {}; } })();
  const idx = (getMaxChapterIndex(novel.id) || 0) + 1;
  const totalCh = getMaxChapterIndex(novel.id) || 0;
  const useCompressed = novel.context_compressed == 1 && novel.compressed_context;
  const parts = [];
  if (useCompressed) {
    parts.push(['故事状态简报', novel.compressed_context]);
    try { parts.push(['简报衔接块', buildContinuityBlock(novel.id, idx, novel.compressed_upto_chapter, { tailChars: 1200 })]); } catch { /* 忽略 */ }
  }
  try { parts.push(['全书剧情日志', buildStoryLogBlock(novel, idx, Math.floor(contextBudget(config) * (useCompressed ? 0.28 : 0.2)))]); } catch { /* 忽略 */ }
  try {
    // v1.4.113：增强记忆块已内含硬事实/时间线/伏笔警告，单独再列会重复计数——只补关键剧情事实
    const eb = buildEnhancedMemoryBlock(novel.id, idx, { skipHier: useCompressed });
    parts.push(['增强记忆块（事实/时间线/伏笔/漂移）', eb]);
  } catch { /* 忽略 */ }
  try { parts.push(['关键剧情事实', formatKeyMoments(getKeyMoments(novel.id, Math.min(200, 80 + Math.floor(totalCh / 10)), idx))]); } catch { /* 忽略 */ }
  const report = summarizeContextParts(parts);
  const briefHealth = useCompressed ? estimateBriefHealth(novel.compressed_context) : null;
  const lag = useCompressed ? totalCh - (Number(novel.compressed_upto_chapter) || 0) : null;
  const archiveCount = db.prepare('SELECT COUNT(*) c FROM memory_archive WHERE novel_id = ?').get(novel.id)?.c || 0;
  res.json({
    novelId: novel.id,
    totalChapters: totalCh,
    compressed: useCompressed,
    compressedUpto: Number(novel.compressed_upto_chapter) || 0,
    briefLagChapters: lag,
    briefHealth,
    contextBudget: contextBudget(config),
    estimatedTokens: report.tokens,
    budgetUsagePct: Math.round((report.tokens / Math.max(1, contextBudget(config))) * 100),
    blocks: report.detail,
    archivedMemoryRows: archiveCount,
    advisory: (() => {
      const tips = [];
      if (useCompressed && lag > 8) tips.push(`简报滞后 ${lag} 章，建议手动重新压缩`);
      if (useCompressed && briefHealth && briefHealth.score < 60) tips.push(`简报健康度 ${briefHealth.score} 分，建议重新压缩：${(briefHealth.issues || []).join('；')}`);
      if (!useCompressed && totalCh > 60) tips.push('章节较多，建议手动压缩上下文以提升生成质量');
      return tips;
    })()
  });
});

// 文笔漂移历史
router.get('/novels/:id/style-drift', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const rows = db.prepare('SELECT * FROM style_drift_log WHERE novel_id = ? ORDER BY id DESC LIMIT 20').all(novel.id);
  res.json(rows);
});

// 故事时间线
router.get('/novels/:id/timeline', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const rows = db.prepare('SELECT * FROM novel_timeline WHERE novel_id = ? ORDER BY chapter_index').all(novel.id);
  res.json(rows);
});

// RAG 检索测试
router.post('/novels/:id/rag-search', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { query, topK } = req.body || {};
  if (!query) return res.status(400).json({ error: '缺少 query' });
  const chunks = retrieveRelevantCached(novel.id, query, Number(topK) || 5);
  res.json(chunks);
});

// 增强记忆块预览（查看生成时注入的完整记忆块）
router.get('/novels/:id/enhanced-memory', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { chapterIndex } = req.query;
  const idx = Number(chapterIndex) || (getMaxChapterIndex(novel.id) + 1);
  const block = buildEnhancedMemoryBlock(novel.id, idx);
  res.json({ chapterIndex: idx, memoryBlock: block });
});

// 去AI味润色：按人类写作风格重写章节（流式）。铁律模式下走质量门：多轮迭代达标才写入
router.post('/novels/:id/chapters/:idx/polish', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const idx = Number(req.params.idx);
  const chapter = getChapter(novel.id, idx);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!chapter.content) return res.status(400).json({ error: '本章还没有内容可润色' });

  // v1.4.111 参考作品人物隔离黑名单（独立润色路由自算）
  const polishBorrowedNamesBlock = buildBorrowedNamesBlock(getNovelBorrowedNames(novel));
  // v1.4.112 润色防漂移：注入角色硬事实（截断 2000，含本章确立的），改写不得改变境界/能力/关键物品
  const factsBlockShort = (() => { try { return String(formatFactsBlock(novel.id, idx + 1, 2000) || ''); } catch { return ''; } })();
  const { ctrl, send, end } = startSSE(req, res);
  send({ type: 'status', message: `正在去除「${chapter.title}」的 AI 味…` });
  send({ type: 'progress', progress: 5, message: `正在去除「${chapter.title}」的 AI 味…` });

  backupChapter(novel.id, idx, '去AI味润色');

  try {
    if (strictMode()) {
      // 质量门模式：润色 → 检测 → 未达标再润色（带上轮 issues + 黑名单），达标才写入
      const knowledgeIds = getNovelKnowledgeIds(novel);
      const knowledgeBlock = formatKnowledgeBlock(knowledgeIds);
      const skillIds = mergeSkillIds(novel);
      const autoSkills = recommendSkillsForGenre(novel.genre).filter((id) => !skillIds.includes(id));
      const skillsBlock = formatSkillsBlock([...skillIds, ...autoSkills]);
      const iter = await iteratePolish(config, novel, chapter.content, {
        onStatus: (m) => send({ type: 'status', message: m }),
        maxRounds: AI_MAX_ROUNDS,
        opts: { knowledgeBlock, skillsBlock, genre: novel.genre, novelVoice: buildNovelVoiceAnchor(novel, chapter.chapter_index), borrowedNamesBlock: polishBorrowedNamesBlock, factsBlock: factsBlockShort, ...buildStyleInjection(novel, String(chapter.content || '').slice(0, 2000)) }
      });
      if (!iter.text.trim()) return end({ type: 'error', message: 'AI 未返回内容，请重试。' });
      const finalText = cleanAiText(iter.text.trim());
      db.prepare('UPDATE chapters SET content = ?, word_count = ?, status = ? WHERE id = ?')
        .run(finalText, countWords(finalText), 'draft', chapter.id);
      touchNovel(novel.id);
      try {
        await writeChapterTxt(novel, { chapter_index: idx, title: chapter.title, content: finalText });
      } catch { /* 文件写入失败不阻塞 */ }
      const finalScore = iter.rounds.at(-1)?.score ?? 0;
      const passed = finalScore <= aiScorePass() && iter.blacklist.length === 0;
      saveDetection(novel.id, idx, finalScore, iter.lastDetect.issues, iter.blacklist, 'polish');
      const devCmp = checkStyleDeviation(novel, idx, finalText);
      if (devCmp) send({ type: 'style_deviation', chapterIndex: idx, score: devCmp.score, details: devCmp.details, threshold: 40 });
      send({ type: 'progress', progress: 100, message: '润色完成' });
      end({
        type: 'done',
        data: {
          chapter: getChapter(novel.id, idx),
          detect: { score: finalScore, issues: iter.lastDetect.issues, blacklist: iter.blacklist },
          rounds: iter.rounds,
          passed
        }
      });
    } else {
      // 铁律模式关闭时的单轮旧行为
      let full = '';
      const knowledgeIds = getNovelKnowledgeIds(novel);
      const knowledgeBlock = formatKnowledgeBlock(knowledgeIds);
      const skillIds = mergeSkillIds(novel);
      const autoSkills = recommendSkillsForGenre(novel.genre).filter((id) => !skillIds.includes(id));
      const skillsBlock = formatSkillsBlock([...skillIds, ...autoSkills]);
      await runLLMStream(config, [
        { role: 'system', content: buildPolishSystem(getStyles(parseStyleIds(novel)), novel.style_baseline, novel.style_samples, parseStylePresets(novel), { knowledgeBlock, skillsBlock, genre: novel.genre, borrowedNamesBlock: polishBorrowedNamesBlock, factsBlock: factsBlockShort, ...buildStyleInjection(novel, String(chapter.content || '').slice(0, 2000)) }) },
        { role: 'user', content: `以下是一章小说原稿。请按人类写作风格整体改写，彻底去除一切 AI 痕迹，保留剧情与人设。改写时硬事实（境界/能力/物品/时间线）必须与原稿一致，不得漂移。\n\n${factsBlockShort ? `【硬事实参考（改写不得与之冲突）】\n${factsBlockShort}\n\n` : ''}原稿：\n${chapter.content}` }
      ], {
        ctrl,
        task: 'polishing',
        maxTokens: Math.max(4000, Math.min(32000, (chapter.content.length + 2000) * 2)),
        onDelta: (d) => { full += d; send({ type: 'delta', content: d }); }
      });
      if (!full.trim()) return end({ type: 'error', message: 'AI 未返回内容，请重试。' });
      full = cleanAiText(full.trim());
      db.prepare('UPDATE chapters SET content = ?, word_count = ?, status = ? WHERE id = ?')
        .run(full, countWords(full), 'draft', chapter.id);
      touchNovel(novel.id);
      try {
        await writeChapterTxt(novel, { chapter_index: idx, title: chapter.title, content: full });
      } catch { /* 文件写入失败不阻塞 */ }
      let detect = { score: 0, issues: [] };
      try { detect = await runDetection(config, full); } catch { /* 检测失败不阻塞 */ }
      const bl = blacklistFlagWords(scanAiPatterns(full), full.length);
      saveDetection(novel.id, idx, detect.score, detect.issues, bl, 'polish');
      const devCmp = checkStyleDeviation(novel, idx, full);
      if (devCmp) send({ type: 'style_deviation', chapterIndex: idx, score: devCmp.score, details: devCmp.details, threshold: 40 });
      send({ type: 'progress', progress: 100, message: '润色完成' });
      end({ type: 'done', data: { chapter: getChapter(novel.id, idx), detect, rounds: [], passed: detect.score <= aiScorePass() } });
    }
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止润色' });
    return end({ type: 'error', message: e.message });
  }
});

// ---------- 按作者要求修改章节 ----------
router.post('/novels/:id/chapters/:idx/revise', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const idx = Number(req.params.idx);
  const chapter = getChapter(novel.id, idx);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!chapter.content) return res.status(400).json({ error: '本章还没有内容可修改' });

  const instructions = String(req.body?.instructions || '').trim();
  if (!instructions) return res.status(400).json({ error: '请填写修改要求' });

  // v1.4.111 参考作品人物隔离黑名单（按要求修改路由自算）
  const reviseBorrowedNamesBlock = buildBorrowedNamesBlock(getNovelBorrowedNames(novel));
  // v1.4.112 改写防漂移：注入角色硬事实（截断 2000，含本章确立的）
  const reviseFactsBlock = (() => { try { return String(formatFactsBlock(novel.id, idx + 1, 2000) || ''); } catch { return ''; } })();

  const { ctrl, send, end } = startSSE(req, res);
  send({ type: 'status', message: `正在按您的要求修改「${chapter.title}」…` });
  send({ type: 'progress', progress: 5, message: `正在按您的要求修改「${chapter.title}」…` });

  backupChapter(novel.id, idx, '按作者要求修改');

  try {
    let full = '';
      const knowledgeIds = getNovelKnowledgeIds(novel);
      const knowledgeBlock = formatKnowledgeBlock(knowledgeIds);
      const skillIds = mergeSkillIds(novel);
      const autoSkills = recommendSkillsForGenre(novel.genre).filter((id) => !skillIds.includes(id));
      const skillsBlock = formatSkillsBlock([...skillIds, ...autoSkills]);
    await runLLMStream(config, [
      { role: 'system', content: buildReviseSystem(getStyles(parseStyleIds(novel)), novel.style_baseline, novel.style_samples, parseStylePresets(novel), { knowledgeBlock, skillsBlock, genre: novel.genre, borrowedNamesBlock: reviseBorrowedNamesBlock, factsBlock: reviseFactsBlock, ...buildStyleInjection(novel, instructions + ' ' + String(chapter.content || '').slice(0, 1500)) }) },
      { role: 'user', content: `以下是第 ${idx} 章《${chapter.title}》原稿与作者的修改要求。请只按修改要求改写，未被要求的段落保持原样，输出改写后的完整正文。改写时硬事实（境界/能力/物品/时间线）必须与原稿一致，不得漂移。

${reviseFactsBlock ? `【硬事实参考（改写不得与之冲突）】\n${reviseFactsBlock}\n\n` : ''}【作者的修改要求】
${instructions}

【原稿】
${chapter.content}` }
    ], {
      ctrl,
      task: 'writing',
      maxTokens: Math.max(4000, Math.min(32000, (chapter.content.length + 3000) * 2)),
      onDelta: (d) => { full += d; send({ type: 'delta', content: d }); }
    });

    if (!full.trim()) return end({ type: 'error', message: 'AI 未返回内容，请重试。' });

    full = cleanAiText(full.trim());
    db.prepare('UPDATE chapters SET content = ?, word_count = ?, status = ? WHERE id = ?')
      .run(full, countWords(full), 'draft', chapter.id);
    touchNovel(novel.id);
    try {
      await writeChapterTxt(novel, { chapter_index: idx, title: chapter.title, content: full });
    } catch { /* 文件写入失败不阻塞 */ }

    // 改写后附带一次 AI 味检测报告（仅提示，不阻塞）
    let detect = { score: 0, issues: [] };
    let blacklist = [];
    try {
      const det = await runDetection(config, full);
      detect = det;
      const hits = scanAiPatterns(full);
      blacklist = blacklistFlagWords(hits, full.length);
      const total = Math.min(100, det.score + blacklistPenalty(hits, full.length));
      saveDetection(novel.id, idx, total, det.issues, blacklist, 'revise');
      send({ type: 'status', message: `修改完成，AI 味检测 ${total} 分${total > aiScorePass() ? '（略有残留，可再次润色）' : '（达标）'}` });
    } catch { /* 检测失败不阻塞 */ }
    const revDev = checkStyleDeviation(novel, idx, full);
    if (revDev) send({ type: 'style_deviation', chapterIndex: idx, score: revDev.score, details: revDev.details, threshold: 40 });

    send({ type: 'progress', progress: 100, message: '修改完成' });
    end({ type: 'done', data: { chapter: getChapter(novel.id, idx), detect, passed: detect.score <= aiScorePass() } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止修改' });
    return end({ type: 'error', message: e.message });
  }
});

// ---------- 按风格 DNA 偏差重润 ----------
router.post('/novels/:id/chapters/:idx/polish-by-dna', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const idx = Number(req.params.idx);
  const chapter = getChapter(novel.id, idx);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!chapter.content) return res.status(400).json({ error: '本章还没有内容可润色' });

  const styleIdList = parseStyleIds(novel);
  const dnas = getStyles(styleIdList)
    .map((s) => { try { return s.style_dna ? JSON.parse(s.style_dna) : null; } catch { return null; } })
    .filter(Boolean);
  if (!dnas.length) return res.status(400).json({ error: '启用的风格没有风格 DNA，请先在风格库重新分析建立画像。' });

  const { ctrl, send, end } = startSSE(req, res);
  try {
    const target = mergeDNA(dnas);
    const actual = computeStyleDNA(chapter.content);
    const cmp = compareDNA(target, actual);
    if (!cmp || cmp.score <= 20) {
      return end({ type: 'done', data: { chapter, deviation: cmp, skipped: true, message: '当前章节与目标文风匹配度良好，无需重润。' } });
    }

    // 偏差明细转成润色指令（issues 数组结构，进入 buildPolishWithIssues 渲染）
    const devIssues = (cmp.details || [])
      .filter((d) => d.deviation >= 15)
      .slice(0, 5)
      .map((d) => ({
        category: '文风偏差（风格 DNA）',
        quote: '',
        problem: `${d.label}偏差 ${d.deviation}%（目标 ${d.target}${d.unit}，当前 ${d.actual}${d.unit}）`,
        suggestion: (() => {
          const higher = Number(d.actual) > Number(d.target);
          if (d.dim === 'avg_sentence_length') return higher ? '多用短句，把长句拆分，压缩平均句长' : '适当合并短句，增加铺陈';
          if (d.dim === 'dialogue_ratio') return higher ? '减少对话篇幅，把部分对话改为叙述描写' : '增加人物对话推进剧情';
          if (d.dim === 'avg_paragraph_length') return higher ? '把大段落拆小，增加留白' : '合并零碎段落，充实描写细节';
          if (d.dim === 'short_sentence_ratio') return higher ? '减少超短句堆叠' : '适当增加短句制造节奏感';
          if (d.dim === 'long_sentence_ratio') return higher ? '减少超长句，避免一句到底' : '允许少量长句铺陈氛围';
          return higher ? `把${d.label}降到接近目标值` : `把${d.label}提升到接近目标值`;
        })()
      }));

    send({ type: 'status', message: `文风偏差 ${cmp.score} 分，正在按 DNA 偏差定向重润…` });
    backupChapter(novel.id, idx, '按风格 DNA 重润');

    const iter = await iteratePolish(config, novel, chapter.content, {
      onStatus: (m) => send({ type: 'status', message: m }),
      maxRounds: 2,
      opts: {
        genre: novel.genre,
        novelVoice: buildNovelVoiceAnchor(novel, chapter.chapter_index),
        extraIssues: devIssues,
        ...buildStyleInjection(novel, String(chapter.content || '').slice(0, 2000))
      }
    });

    if (!iter.text || !iter.text.trim()) return end({ type: 'error', message: 'AI 未返回内容，请重试。' });
    const finalText = cleanAiText(iter.text.trim());
    db.prepare('UPDATE chapters SET content = ?, word_count = ?, status = ? WHERE id = ?')
      .run(finalText, countWords(finalText), 'draft', chapter.id);
    touchNovel(novel.id);
    try {
      await writeChapterTxt(novel, { chapter_index: idx, title: chapter.title, content: finalText });
    } catch { /* 文件写入失败不阻塞 */ }

    // 重润后重算偏差
    const after = checkStyleDeviation(novel, idx, finalText);
    if (after) send({ type: 'style_deviation', chapterIndex: idx, score: after.score, details: after.details, threshold: 40 });
    send({ type: 'status', message: `DNA 重润完成：偏差 ${cmp.score} → ${after?.score ?? '?'} 分` });
    send({ type: 'progress', progress: 100, message: 'DNA 重润完成' });
    end({ type: 'done', data: { chapter: getChapter(novel.id, idx), deviation: after, before: cmp.score, rounds: iter.rounds } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止重润' });
    return end({ type: 'error', message: e.message });
  }
});

// ---------- 对话（记忆 + 流式） ----------
router.get('/novels/:id/chat', (req, res) => {
  const msgs = db.prepare('SELECT * FROM chat_messages WHERE novel_id = ? ORDER BY id').all(req.params.id);
  res.json(msgs);
});

router.delete('/novels/:id/chat', (req, res) => {
  db.prepare('DELETE FROM chat_messages WHERE novel_id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.post('/novels/:id/chat', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const { content } = req.body || {};
  if (!content || !String(content).trim()) return res.status(400).json({ error: '内容不能为空' });

  db.prepare('INSERT INTO chat_messages (novel_id, role, content) VALUES (?,?,?)').run(novel.id, 'user', String(content));

  const { ctrl, send, end } = startSSE(req, res);
  const characters = getCharacters(novel.id);
  const recentChapters = getRecentChapters(novel.id, 3);
  const progressText = getNovelProgressText(novel, recentChapters);

  const history = db.prepare('SELECT role, content FROM chat_messages WHERE novel_id = ? ORDER BY id DESC LIMIT 20').all(novel.id).reverse();

  const messages = [
    { role: 'system', content: CHAT_SYSTEM(novel, characters, progressText) },
    ...history.map((m) => ({ role: m.role, content: m.content }))
  ];

  try {
    let full = '';
    await runLLMStream(config, messages, {
      ctrl,
      task: 'chat',
      maxTokens: 4096,
      onDelta: (d) => { full += d; send({ type: 'delta', content: d }); }
    });
    const reply = full.trim();
    if (reply) {
      db.prepare('INSERT INTO chat_messages (novel_id, role, content) VALUES (?,?,?)').run(novel.id, 'assistant', reply);
    }
    end({ type: 'done', data: { reply } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    // 用户消息已入库，报错返回
    return end({ type: 'error', message: e.message });
  }
});

// ---------- 角色 ----------
router.get('/novels/:id/characters', (req, res) => {
  res.json(getCharacters(req.params.id));
});

router.post('/novels/:id/characters', (req, res) => {
  const { name, role_type, personality, background, description, faction, age, goal, ability } = req.body || {};
  if (!name) return res.status(400).json({ error: '角色名不能为空' });
  const info = db.prepare('INSERT INTO characters (novel_id, name, role_type, personality, background, description, faction, age, goal, ability) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, name, role_type || '配角', personality || '', background || '', description || '', faction || '', age || '', goal || '', ability || '');
  touchNovel(req.params.id);
  res.json(db.prepare('SELECT * FROM characters WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/novels/:id/characters/:cid', (req, res) => {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ? AND novel_id = ?').get(req.params.cid, req.params.id);
  if (!ch) return res.status(404).json({ error: '角色不存在' });
  const sets = [];
  const vals = [];
  for (const f of ['name', 'role_type', 'personality', 'background', 'description', 'faction', 'age', 'goal', 'ability']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  if (sets.length) {
    vals.push(ch.id);
    db.prepare(`UPDATE characters SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }
  touchNovel(req.params.id);
  res.json(db.prepare('SELECT * FROM characters WHERE id = ?').get(ch.id));
});

router.delete('/novels/:id/characters/:cid', (req, res) => {
  db.prepare('DELETE FROM relationships WHERE source_id = ? OR target_id = ?').run(req.params.cid, req.params.cid);
  db.prepare('DELETE FROM characters WHERE id = ? AND novel_id = ?').run(req.params.cid, req.params.id);
  touchNovel(req.params.id);
  res.json({ ok: true });
});

// ---------- 势力/组织 ----------
router.get('/novels/:id/factions', (req, res) => {
  res.json(getFactions(req.params.id));
});

router.post('/novels/:id/factions', (req, res) => {
  const { name, type, description, power_level, territory, leader, stance } = req.body || {};
  if (!name) return res.status(400).json({ error: '势力名不能为空' });
  const info = db.prepare('INSERT INTO factions (novel_id, name, type, description, power_level, territory, leader, stance) VALUES (?,?,?,?,?,?,?,?)')
    .run(req.params.id, name, type || '帮派', description || '', power_level || '', territory || '', leader || '', stance || '中立');
  touchNovel(req.params.id);
  res.json(db.prepare('SELECT * FROM factions WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/novels/:id/factions/:fid', (req, res) => {
  const fa = db.prepare('SELECT * FROM factions WHERE id = ? AND novel_id = ?').get(req.params.fid, req.params.id);
  if (!fa) return res.status(404).json({ error: '势力不存在' });
  const sets = [];
  const vals = [];
  for (const f of ['name', 'type', 'description', 'power_level', 'territory', 'leader', 'stance']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  if (sets.length) {
    vals.push(fa.id);
    db.prepare(`UPDATE factions SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...vals);
  }
  touchNovel(req.params.id);
  res.json(db.prepare('SELECT * FROM factions WHERE id = ?').get(fa.id));
});

router.delete('/novels/:id/factions/:fid', (req, res) => {
  db.prepare('DELETE FROM factions WHERE id = ? AND novel_id = ?').run(req.params.fid, req.params.id);
  touchNovel(req.params.id);
  res.json({ ok: true });
});

// 从现有章节智能提取角色建议
router.post('/novels/:id/characters/analyze', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const chapters = db.prepare("SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novel.id);
  if (!chapters.length) return res.status(400).json({ error: '还没有已生成的章节可供分析' });

  const sample = chapters.map((c) => `第${c.chapter_index}章 ${c.title}\n${c.content}`).join('\n\n').slice(0, 15000);
  const prompt = `请分析以下小说内容中出现的所有重要角色，输出 JSON 数组：
[{"name":"角色名","role_type":"主角|反派|重要配角|配角","personality":"性格","background":"背景","description":"简介"}]
只输出 JSON。\n\n${sample}`;

  try {
    const r = await chat({ config, messages: [{ role: 'user', content: prompt }], maxTokens: 4096 });
    const data = extractJson(r.content);
    if (!data || !Array.isArray(data)) return res.json([]);
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- 关系 ----------
router.get('/novels/:id/relationships', (req, res) => {
  const rows = db.prepare(`
    SELECT r.*, ca.name AS source_name, cb.name AS target_name
    FROM relationships r
    JOIN characters ca ON ca.id = r.source_id
    JOIN characters cb ON cb.id = r.target_id
    WHERE r.novel_id = ?
  `).all(req.params.id);
  res.json(rows);
});

router.post('/novels/:id/relationships', (req, res) => {
  const { source_id, target_id, relation_type, description } = req.body || {};
  if (!source_id || !target_id) return res.status(400).json({ error: '缺少角色' });
  const info = db.prepare('INSERT INTO relationships (novel_id, source_id, target_id, relation_type, description) VALUES (?,?,?,?,?)')
    .run(req.params.id, source_id, target_id, relation_type || '朋友', description || '');
  touchNovel(req.params.id);
  res.json(db.prepare('SELECT * FROM relationships WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/novels/:id/relationships/:rid', (req, res) => {
  const r = db.prepare('SELECT * FROM relationships WHERE id = ? AND novel_id = ?').get(req.params.rid, req.params.id);
  if (!r) return res.status(404).json({ error: '关系不存在' });
  const sets = [];
  const vals = [];
  for (const f of ['source_id', 'target_id', 'relation_type', 'description']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  if (sets.length) {
    vals.push(r.id);
    db.prepare(`UPDATE relationships SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }
  touchNovel(req.params.id);
  res.json(db.prepare('SELECT * FROM relationships WHERE id = ?').get(r.id));
});

router.delete('/novels/:id/relationships/:rid', (req, res) => {
  db.prepare('DELETE FROM relationships WHERE id = ? AND novel_id = ?').run(req.params.rid, req.params.id);
  touchNovel(req.params.id);
   res.json({ ok: true });
});

// Phase 8：关系节点坐标持久化（已抽到 routes/relationshipAndShared.js，主文件用 router.use 挂载）

// ---------- 上下文压缩 ----------
// 把全部已写章节压缩成一份故事状态简报，之后生成章节时用它替代"前情摘要 + 最近章节全文"，节省 tokens
// 抽出的可复用压缩实现：供 /compress 路由与章节生成末尾的自动首次压缩共用
async function compressNovelContext(novel, config, { send, ctrl } = {}) {
  const chapters = db.prepare("SELECT chapter_index, title, summary, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novel.id);
  if (!chapters.length) throw new Error('还没有已写章节可压缩');
  if (send) send({ type: 'status', message: `正在压缩 ${chapters.length} 章内容…` });
  let input = '';
  let omitted = 0;
  // 早期剧情保留（千章级修复）：章节数大时逐章输入必然把最早章节挤出 60000 字上限，
  // 早期剧情从压缩简报永久消失 → 后期生成完全遗忘开篇设定。先注入分层摘要树（早期章节的
  // 浓缩记忆，L1-L5 覆盖全书），再注入章节明细；压缩器因此始终有"全书骨架"视野。
  try {
    const hier = buildHierarchicalContext(novel.id, chapters.length + 1);
    if (hier) input += `【全书分层摘要树（早期章节浓缩，压缩时须优先保留这些长期设定的因果脉络）】\n${hier}\n\n`;
  } catch { /* 分层摘要失败不阻塞 */ }
  // v1.4.112 结构化记忆并入：伏笔清单/硬事实/故事时间线是简报最容易丢的三类信息，
  // 单靠叙事压缩必然丢线；直接作为输入交给压缩器合并进简报与状态卡。
  try {
    const fores = db.prepare("SELECT content, chapter_index, expected_recall_chapter FROM foreshadowings WHERE novel_id = ? AND status = 'open' ORDER BY chapter_index").all(novel.id);
    if (fores.length) {
      input += `【未回收伏笔清单（合并进简报的活跃悬念部分，一条都不能丢）】\n${fores.map((f) => `- 第${f.chapter_index}章埋下：${f.content}${f.expected_recall_chapter ? `（预期第${f.expected_recall_chapter}章回收）` : ''}`).join('\n')}\n\n`;
    }
  } catch { /* 伏笔读取失败不阻塞 */ }
  try {
    const factsBlock = formatFactsBlock(novel.id, null);
    if (factsBlock) input += `【硬事实库（角色属性/能力/世界状态，合并进简报与状态卡）】\n${factsBlock}\n\n`;
  } catch { /* 事实库读取失败不阻塞 */ }
  try {
    const tl = formatTimelineSummary(novel.id, (chapters.at(-1)?.chapter_index || 0) + 1);
    if (tl) input += `【故事时间线（故事内时间流逝，状态卡的"当前时间/位置"以此为准）】\n${tl}\n\n`;
  } catch { /* 时间线读取失败不阻塞 */ }
  for (const c of chapters) {
    const line = `第${c.chapter_index}章 ${c.title}：${c.summary || c.content.slice(0, 300)}`;
    if (input.length + line.length > 60000) { omitted++; continue; }
    input += line + '\n';
  }
  if (omitted) input += `\n……（另有 ${omitted} 章因篇幅省略，已由上方分层摘要树兜底保持早期剧情连续）`;
  let full = '';
  await runLLMStream(config, [
    { role: 'system', content: COMPRESS_SYSTEM },
    { role: 'user', content: `请把以下已写章节压缩为一份故事状态简报。\n\n【章节内容】\n${input}` }
  ], {
    ctrl,
    maxTokens: 3000,
    onDelta: (d) => { full += d; if (send) send({ type: 'delta', content: d }); }
  });
  if (!full.trim()) throw new Error('压缩失败：AI 未返回内容，请重试。');
  full = full.trim();
  // v1.4.112 压缩质量自检：实体覆盖率 + 健康度报告，帮用户确认压缩是否可靠
  const health = estimateBriefHealth(full);
  if (send) {
    const issues = health.issues.length ? `；注意：${health.issues[0]}` : '；要素完整';
    send({ type: 'status', message: `压缩完成：${full.length} 字，健康度 ${health.score} 分${issues}` });
  }
  const maxIdx = chapters.at(-1)?.chapter_index || getMaxChapterIndex(novel.id);
  db.prepare("UPDATE novels SET compressed_context = ?, context_compressed = 1, compressed_upto_chapter = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(full, maxIdx, novel.id);
  return full;
}

router.post('/novels/:id/compress', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const { ctrl, send, end } = startSSE(req, res);
  try {
    await compressNovelContext(novel, config, { send, ctrl });
    end({ type: 'done', data: { novel: getNovel(novel.id) } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

// 恢复完整上下文（撤销压缩）
router.post('/novels/:id/compress/restore', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  db.prepare("UPDATE novels SET context_compressed = 0, updated_at = datetime('now','localtime') WHERE id = ?").run(novel.id);
  res.json({ ok: true, novel: getNovel(novel.id) });
});

// ---------- 伏笔追踪 ----------
router.get('/novels/:id/foreshadowings', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  res.json(getForeshadowings(novel.id));
});

router.post('/novels/:id/foreshadowings', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { content, chapter_index, note } = req.body || {};
  if (!content || !String(content).trim()) return res.status(400).json({ error: '请填写伏笔内容' });
  const info = db.prepare('INSERT INTO foreshadowings (novel_id, content, chapter_index, note) VALUES (?,?,?,?)')
    .run(novel.id, String(content).trim(), Number(chapter_index) || 0, note || '');
  touchNovel(novel.id);
  res.json(db.prepare('SELECT * FROM foreshadowings WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/novels/:id/foreshadowings/:fid', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const f = db.prepare('SELECT * FROM foreshadowings WHERE id = ? AND novel_id = ?').get(req.params.fid, novel.id);
  if (!f) return res.status(404).json({ error: '伏笔不存在' });
  const sets = [];
  const vals = [];
  for (const k of ['content', 'status', 'note']) {
    if (req.body[k] !== undefined) { sets.push(`${k} = ?`); vals.push(String(req.body[k])); }
  }
  if (req.body.chapter_index !== undefined) { sets.push('chapter_index = ?'); vals.push(Number(req.body.chapter_index) || 0); }
  if (sets.length) {
    vals.push(f.id);
    db.prepare(`UPDATE foreshadowings SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...vals);
  }
  touchNovel(novel.id);
  res.json(db.prepare('SELECT * FROM foreshadowings WHERE id = ?').get(f.id));
});

router.delete('/novels/:id/foreshadowings/:fid', (req, res) => {
  db.prepare('DELETE FROM foreshadowings WHERE id = ? AND novel_id = ?').run(req.params.fid, req.params.id);
  res.json({ ok: true });
});

// 手动伏笔分析：分析最近一章的伏笔埋设与回收
router.post('/novels/:id/foreshadowings/analyze', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const last = db.prepare("SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index DESC LIMIT 1").get(novel.id);
  if (!last) return res.status(400).json({ error: '还没有已写章节' });

  try {
    const fRes = await chat({
      config,
      messages: [
        { role: 'system', content: FORESHADOW_ANALYZE_SYSTEM },
        { role: 'user', content: `第${last.chapter_index}章 标题：${last.title}\n\n${last.content.slice(0, 4000)}` }
      ],
      maxTokens: 1000
    });
    const fo = extractJson(fRes.content);
    if (!fo) return res.status(400).json({ error: '伏笔分析失败，请重试' });
    const added = [];
    const closed = [];
    for (const c of (Array.isArray(fo.new) ? fo.new : []).filter(Boolean).map(String).slice(0, 10)) {
      const row = insertForeshadowUnique(novel.id, c, last.chapter_index);
      if (row) added.push(row);
    }
    const openOnes = getOpenForeshadowings(novel.id, 200);
    for (const r of (Array.isArray(fo.resolved) ? fo.resolved : []).filter(Boolean).map(String)) {
      const hit = openOnes.find((f) => f.content.includes(r) || r.includes(f.content) || sharedSubstring(r, f.content) >= 4);
      if (hit) {
        db.prepare("UPDATE foreshadowings SET status = 'closed', note = note || '（第' || ? || '章回收）', updated_at = datetime('now','localtime') WHERE id = ?").run(last.chapter_index, hit.id);
        closed.push(hit.id);
      }
    }
    touchNovel(novel.id);
    res.json({ ok: true, added, closed, foreshadowings: getForeshadowings(novel.id) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- 世界观设定 CRUD ----------
router.get('/novels/:id/world-settings', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  res.json(getWorldSettings(novel.id));
});

router.post('/novels/:id/world-settings', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { category = '其他', name = '', content = '' } = req.body || {};
  if (!name.trim()) return res.status(400).json({ error: '请填写设定名称' });
  const info = db.prepare('INSERT INTO world_settings (novel_id, category, name, content) VALUES (?,?,?,?)')
    .run(novel.id, category, name.trim(), content);
  touchNovel(novel.id);
  res.json(db.prepare('SELECT * FROM world_settings WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/novels/:id/world-settings/:sid', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const s = db.prepare('SELECT * FROM world_settings WHERE id = ? AND novel_id = ?').get(req.params.sid, novel.id);
  if (!s) return res.status(404).json({ error: '设定不存在' });
  const { category, name, content } = req.body || {};
  db.prepare("UPDATE world_settings SET category = ?, name = ?, content = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(category || s.category, name || s.name, content ?? s.content, s.id);
  touchNovel(novel.id);
  res.json(db.prepare('SELECT * FROM world_settings WHERE id = ?').get(s.id));
});

router.delete('/novels/:id/world-settings/:sid', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  db.prepare('DELETE FROM world_settings WHERE id = ? AND novel_id = ?').run(req.params.sid, novel.id);
  touchNovel(novel.id);
  res.json({ ok: true });
});

// 从创作方案（书籍现有的世界观/角色/势力数据）一键导入设定，只刷新自动条目
router.post('/novels/:id/world-settings/import-from-plan', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const count = seedWorldSettingsFromPlan(novel.id, null, novel);
  touchNovel(novel.id);
  res.json({ ok: true, imported: count, settings: getWorldSettings(novel.id) });
});

// ---------- 章节历史备份 ----------
router.get('/novels/:id/chapters/:idx/backups', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  res.json(getChapterBackups(novel.id, Number(req.params.idx)));
});

router.post('/novels/:id/chapters/:idx/backups/:bid/restore', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const idx = Number(req.params.idx);
  const b = db.prepare('SELECT * FROM chapter_backups WHERE id = ? AND novel_id = ? AND chapter_index = ?').get(req.params.bid, novel.id, idx);
  if (!b) return res.status(404).json({ error: '历史版本不存在' });
  // 恢复前备份当前内容
  backupChapter(novel.id, idx, '恢复历史版本');
  db.prepare('UPDATE chapters SET title = ?, content = ?, word_count = ?, status = ? WHERE novel_id = ? AND chapter_index = ?')
    .run(b.title, b.content, countWords(b.content), 'draft', novel.id, idx);
  touchNovel(novel.id);
  try {
    await writeChapterTxt(novel, { chapter_index: idx, title: b.title, content: b.content });
  } catch { /* 文件写入失败不阻塞 */ }
  res.json({ ok: true, chapter: getChapter(novel.id, idx) });
});

// ---------- AI 味检测 ----------
router.post('/novels/:id/chapters/:idx/detect', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const idx = Number(req.params.idx);
  const chapter = getChapter(novel.id, idx);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!chapter.content) return res.status(400).json({ error: '本章还没有内容可检测' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  try {
    const det = await runDetection(config, chapter.content);
    const hits = scanAiPatterns(chapter.content);
    const bl = blacklistFlagWords(hits, chapter.content.length);
    const total = Math.min(100, det.score + blacklistPenalty(hits, chapter.content.length));
    saveDetection(novel.id, idx, total, det.issues, bl, 'detect');
    res.json({
      ok: true,
      chapter_index: idx,
      score: total,
      detectScore: det.score,
      blacklist: bl,
      issues: det.issues,
      passed: total <= aiScorePass() && bl.length === 0
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 全书 AI 味走势：每章最近一次检测分数
router.get('/novels/:id/ai-trend', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const rows = db.prepare(
    `SELECT d.chapter_index, d.score, d.source, d.created_at
     FROM ai_detections d
     INNER JOIN chapters c ON c.novel_id = d.novel_id AND c.chapter_index = d.chapter_index
     WHERE d.novel_id = ? ORDER BY d.chapter_index, d.id`
  ).all(novel.id);
  const byChapter = new Map();
  for (const r of rows) byChapter.set(r.chapter_index, r);
  const points = [...byChapter.entries()]
    .map(([chapter_index, r]) => ({ chapter_index, score: r.score, source: r.source, created_at: r.created_at }))
    .sort((a, b) => a.chapter_index - b.chapter_index);
  res.json({ ok: true, points });
});

// 设置本作真人文风参照（真人作家片段，注入生成与润色）
router.post('/novels/:id/style-samples', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const samples = String(req.body?.samples || '').trim().slice(0, 20000);
  db.prepare("UPDATE novels SET style_samples = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(samples, novel.id);
  res.json({ ok: true, style_samples: samples });
});

// ---------- 文风基准提取 ----------
// 一键从已写章节提炼"本作文风基准"，切换模型后写法也能保持一致
router.post('/novels/:id/extract-style', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const chapters = db.prepare(
    "SELECT chapter_index, title, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index DESC LIMIT 3"
  ).all(novel.id);
  if (!chapters.length) return res.status(400).json({ error: '还没有已写章节，无法提取文风' });
  const sample = chapters.map((c) => `第${c.chapter_index}章 ${c.title}\n${c.content.slice(0, 2000)}`).join('\n\n').slice(0, 20000);

  try {
    const r = await chat({
      config,
      messages: [
        { role: 'system', content: STYLE_ANALYZE_SYSTEM },
        { role: 'user', content: `请分析以下本章本作最近章节的写作风格，提炼一段可作为长期基准的"文风说明"。\n\n【文本】\n${sample}` }
      ],
      maxTokens: 4096
    });
    const analysis = extractJson(r.content);
    if (!analysis) return res.status(400).json({ error: '文风提取失败，请重试' });
    const baseline = typeof analysis === 'object' && analysis !== null
      ? (analysis.overview || JSON.stringify(analysis))
      : String(analysis).trim();
    if (!baseline.trim()) return res.status(400).json({ error: '未能提炼出文风说明' });
    db.prepare("UPDATE novels SET style_baseline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(baseline.trim(), novel.id);
    res.json({ ok: true, style_baseline: baseline.trim() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- 风格库 ----------
function normalizeStyle(s) {
  if (!s) return null;
  try { s.analysis = JSON.parse(s.analysis || '{}'); } catch { s.analysis = {}; }
  return s;
}

router.get('/styles', (req, res) => {
  res.json(db.prepare('SELECT * FROM styles ORDER BY updated_at DESC').all().map(normalizeStyle));
});

router.get('/styles/:id', (req, res) => {
  const s = getStyle(req.params.id);
  if (!s) return res.status(404).json({ error: '风格不存在' });
  res.json(normalizeStyle(s));
});

// 导入文本并分析写作风格
router.post('/styles', async (req, res) => {
  const { name, notes, sourceText } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: '请填写风格名称' });
  if (!sourceText || !String(sourceText).trim()) return res.status(400).json({ error: '请粘贴要分析的小说文本' });
  // v1.4.109：超短文本校验（与知识库导入一致）
  if (String(sourceText).replace(/\s/g, '').length < 300) {
    return res.status(400).json({ error: '文本太短（不足 300 字），无法有效分析文风。请粘贴完整章节或更长的文本。' });
  }
  // 同名风格提示（不阻断，但让前端能提醒用户避免重复导入）
  const dup = db.prepare('SELECT id, name FROM styles WHERE name = ?').get(String(name).trim());
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const { ctrl, send, end } = startSSE(req, res);
  try {
    if (dup) send({ type: 'status', message: `注意：已存在同名风格「${dup.name}」，本次将创建一个新的独立风格条目。` });
    const result = await runStyleAnalysisPipeline({
      config,
      ctrl,
      name,
      notes,
      text: String(sourceText),
      onProgress: (progress, message) => send({ type: 'progress', progress, message }),
      onStatus: (message) => send({ type: 'status', message }),
      onDelta: (content) => send({ type: 'delta', content })
    });
    return end({ type: 'done', data: { style: result.style, slices: result.sliceCount, duplicateName: !!dup } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

router.put('/styles/:id', (req, res) => {
  const s = getStyle(req.params.id);
  if (!s) return res.status(404).json({ error: '风格不存在' });
  const sets = [];
  const vals = [];
  for (const f of ['name', 'notes']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  if (req.body.analysis !== undefined) {
    sets.push('analysis = ?');
    vals.push(typeof req.body.analysis === 'string' ? req.body.analysis : JSON.stringify(req.body.analysis || {}));
  }
  if (sets.length) {
    vals.push(s.id);
    db.prepare(`UPDATE styles SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...vals);
  }
  res.json(normalizeStyle(getStyle(s.id)));
});

router.delete('/styles/:id', (req, res) => {
  const s = getStyle(req.params.id);
  if (!s) return res.status(404).json({ error: '风格不存在' });
  // 级联清理：切片表孤儿数据 + 各小说 style_ids 里的失效引用（否则 RAG 检索扫死数据、
  // parseStyleIds 拿到不存在 id 每次都空查）
  db.prepare('DELETE FROM style_slices WHERE style_id = ?').run(s.id);
  const novels = db.prepare("SELECT id, style_ids FROM novels WHERE style_ids != '' AND style_ids IS NOT NULL").all();
  for (const n of novels) {
    const ids = String(n.style_ids || '').split(',').filter((x) => x && Number(x) !== Number(s.id));
    if (ids.join(',') !== String(n.style_ids)) {
      db.prepare('UPDATE novels SET style_ids = ? WHERE id = ?').run(ids.join(','), n.id);
    }
  }
  db.prepare('DELETE FROM styles WHERE id = ?').run(s.id);
  res.json({ ok: true });
});

// 风格样本切片（支持按场景标签筛选）
router.get('/styles/:id/slices', (req, res) => {
  const s = getStyle(req.params.id);
  if (!s) return res.status(404).json({ error: '风格不存在' });
  let rows = getStyleSlices(s.id);
  const tag = String(req.query.tag || '').trim();
  if (tag) {
    rows = rows.filter((r) => {
      try { return JSON.parse(r.scene_tags || '[]').includes(tag); } catch { return false; }
    });
  }
  res.json({ total: rows.length, slices: rows.slice(0, 200) });
});

// 重新对已有风格执行切片 + 打标 + DNA（不重新做 LLM 文风分析）
router.post('/styles/:id/retag', async (req, res) => {
  const s = getStyle(req.params.id);
  if (!s) return res.status(404).json({ error: '风格不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const { ctrl, send, end } = startSSE(req, res);
  try {
    const text = String(s.source_text || '');
    if (!text.trim()) return end({ type: 'error', message: '该风格缺少原文样本，无法重建切片库。' });

    send({ type: 'status', message: '正在建立样本切片库…' });
    const slices = sliceText(text, { minLen: 500, maxLen: 2000, limit: 2000 });
    for (const sl of slices) sl.scene_tags = preClassify(sl.text);
    if (slices.length) {
      send({ type: 'status', message: `已切片 ${slices.length} 片，正在 AI 打场景标签…` });
      await tagSlicesRateLimited({ config, ctrl, slices, sse: { send } });
      saveStyleSlices(s.id, slices);
    }

    send({ type: 'status', message: '正在计算风格 DNA…' });
    let styleDNA = null;
    try {
      const dnaSample = text.length > 120000
        ? text.slice(0, 50000) + '\n' + text.slice(Math.floor(text.length * 0.35), Math.floor(text.length * 0.35) + 40000) + '\n' + text.slice(-30000)
        : text;
      styleDNA = computeStyleDNA(dnaSample);
      db.prepare("UPDATE styles SET style_dna = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(styleDNA ? JSON.stringify(styleDNA) : '', s.id);
    } catch { /* DNA 失败不影响切片 */ }

    end({ type: 'done', data: { style: normalizeStyle(getStyle(s.id)), slices: slices.length } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

// ---------- 技能库 ----------
// ---------- v1.5.0 插件市场 ----------
// 市场源管理（多源：GitHub 仓库 / 静态 market.json URL；索引缓存在 settings 表）
router.get('/plugin-market/sources', (req, res) => {
  res.json(listSources());
});

router.post('/plugin-market/sources', async (req, res) => {
  const { url, name } = req.body || {};
  if (!url) return res.status(400).json({ error: '请填写源地址' });
  try {
    const r = await addSource(url, name);
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: `添加源失败：${e.message}` });
  }
});

router.put('/plugin-market/sources/:id', (req, res) => {
  const r = updateSource(Number(req.params.id), req.body || {});
  if (r.error) return res.status(404).json(r);
  res.json(r);
});

router.delete('/plugin-market/sources/:id', (req, res) => {
  const r = removeSource(Number(req.params.id));
  if (r.error) return res.status(404).json(r);
  res.json(r);
});

router.post('/plugin-market/sources/:id/refresh', async (req, res) => {
  try {
    const r = await refreshIndex(Number(req.params.id));
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: `刷新失败：${e.message}` });
  }
});

// 聚合浏览（关键词 + 类型过滤；含安装/可更新状态）
router.get('/plugin-market/plugins', (req, res) => {
  res.json(aggregatePlugins(req.query.kw || '', req.query.type || ''));
});

router.get('/plugin-market/installed', (req, res) => {
  res.json(listInstalled());
});

router.get('/plugin-market/plugins/:sid/:pid', async (req, res) => {
  try {
    const r = await pluginDetail(Number(req.params.sid), req.params.pid);
    if (r.error) return res.status(404).json(r);
    // v1.5.3（用户实报安装报"缺少 sourceId / pluginId"）：详情抽屉绑定的是索引原始
    // 对象（无 source_id/installed 字段），前端拿它直接装 → sourceId=undefined → 400。
    // 给 plugin 合并聚合视图同款字段，详情路径安装与列表路径完全一致
    const sid = Number(req.params.sid);
    const pid = req.params.pid;
    const agg = aggregatePlugins('', '').find((x) => x.source_id === sid && x.plugin_id === pid);
    const plugin = {
      ...r.plugin,
      source_id: sid,
      source_name: agg?.source_name || '',
      installed: agg?.installed || false,
      installed_version: agg?.installed_version || '',
      updatable: agg?.updatable || false,
    };
    res.json({ ...r, plugin });
  } catch (e) {
    res.status(500).json({ error: `读取详情失败：${e.message}` });
  }
});

router.post('/plugin-market/install', async (req, res) => {
  let { sourceId, pluginId } = req.body || {};
  if (!pluginId) return res.status(400).json({ error: '缺少 pluginId' });
  // v1.5.3：sourceId 缺省时按 plugin_id 全源查找——内置源优先（本地直读，
  // 网络源排前时会命中 404 镜像），与总管 installPlugin 工具一致
  if (!sourceId) {
    const hits = aggregatePlugins('', '').filter((x) => x.plugin_id === pluginId && !x.installed);
    const builtinIds = new Set(db.prepare("SELECT id FROM plugin_sources WHERE url = 'local://builtin'").all().map((r) => r.id));
    const hit = hits.find((x) => builtinIds.has(x.source_id)) || hits[0];
    if (hit) sourceId = hit.source_id;
  }
  if (!sourceId) return res.status(400).json({ error: `未找到可安装插件 ${pluginId}，请先刷新市场` });
  try {
    const r = await installPlugin(Number(sourceId), pluginId);
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: `安装失败：${e.message}` });
  }
});

router.post('/plugin-market/update', async (req, res) => {
  let { sourceId, pluginId } = req.body || {};
  if (!pluginId) return res.status(400).json({ error: '缺少 pluginId' });
  // v1.5.3：同 install——sourceId 缺省时全源定位自动补（优先已安装的源）
  if (!sourceId) {
    const hits = aggregatePlugins('', '').filter((x) => x.plugin_id === pluginId && x.installed);
    const hit = hits[0];
    if (hit) sourceId = hit.source_id;
  }
  if (!sourceId) return res.status(400).json({ error: `未找到已安装插件 ${pluginId}，无法更新` });
  try {
    const r = await updatePlugin(Number(sourceId), pluginId);
    if (r.error) return res.status(400).json(r);
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: `更新失败：${e.message}` });
  }
});

router.post('/plugin-market/uninstall', (req, res) => {
  const { pluginId } = req.body || {};
  if (!pluginId) return res.status(400).json({ error: '缺少 pluginId' });
  const r = uninstallPlugin(pluginId);
  if (r.error) return res.status(400).json(r);
  res.json(r);
});

// ---------- v1.5.0 毒点规则（数据化：builtin 展示 + plugin 安装 + custom 自定义） ----------
router.get('/poison-rules', (req, res) => {
  res.json(listPoisonRules());
});

router.post('/poison-rules', (req, res) => {
  const v = validatePoisonRule(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const info = db.prepare("INSERT INTO poison_rules (name, pattern, guidance, source) VALUES (?,?,?,'custom')")
    .run(v.rule.name, v.rule.pattern, v.rule.guidance);
  res.json(db.prepare('SELECT * FROM poison_rules WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/poison-rules/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM poison_rules WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '规则不存在' });
  const next = {
    name: req.body?.name !== undefined ? req.body.name : row.name,
    pattern: req.body?.pattern !== undefined ? req.body.pattern : row.pattern,
    guidance: req.body?.guidance !== undefined ? req.body.guidance : row.guidance,
  };
  const v = validatePoisonRule(next);
  if (v.error) return res.status(400).json({ error: v.error });
  db.prepare("UPDATE poison_rules SET name = ?, pattern = ?, guidance = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(v.rule.name, v.rule.pattern, v.rule.guidance, row.id);
  if (req.body?.enabled !== undefined) {
    db.prepare('UPDATE poison_rules SET enabled = ? WHERE id = ?').run(req.body.enabled ? 1 : 0, row.id);
  }
  res.json(db.prepare('SELECT * FROM poison_rules WHERE id = ?').get(row.id));
});

router.delete('/poison-rules/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM poison_rules WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: '规则不存在' });
  if (row.source === 'builtin') return res.status(400).json({ error: '内置规则不可删除（可禁用插件/自定义规则）' });
  db.prepare('DELETE FROM poison_rules WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

// v1.5.1 全局技能：对所有书默认注入的技能（免逐书选用，装完即全局生效）
router.get('/skills/global', (req, res) => {
  res.json({ ids: getGlobalSkillIds() });
});

router.put('/skills/global', (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids 须为数组' });
  res.json({ ids: setGlobalSkillIds(ids) });
});

router.get('/skills', (req, res) => {
  res.json(db.prepare('SELECT * FROM skills ORDER BY updated_at DESC').all());
});

router.get('/skills/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM skills WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: '技能不存在' });
  res.json(s);
});

router.post('/skills', (req, res) => {
  const { name, type, description, content, tags } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: '请填写技能名称' });
  if (!content || !String(content).trim()) return res.status(400).json({ error: '请填写技能内容' });
  const info = db.prepare(
    'INSERT INTO skills (name, type, description, content, tags) VALUES (?,?,?,?,?)'
  ).run(String(name).trim(), type || 'technique', description || '', content, tags || '');
  const skill = db.prepare('SELECT * FROM skills WHERE id = ?').get(info.lastInsertRowid);
  res.json(skill);
});

router.put('/skills/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM skills WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: '技能不存在' });
  const sets = [];
  const vals = [];
  for (const f of ['name', 'type', 'description', 'content', 'tags']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  if (sets.length) {
    vals.push(s.id);
    db.prepare(`UPDATE skills SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`).run(...vals);
  }
  res.json(db.prepare('SELECT * FROM skills WHERE id = ?').get(s.id));
});

router.delete('/skills/:id', (req, res) => {
  db.prepare('DELETE FROM skills WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// 批量导入技能（SKILL.md 格式：YAML frontmatter 的 name/description + 正文）
router.post('/skills/import', (req, res) => {
  const files = req.body?.files;
  if (!Array.isArray(files) || !files.length) return res.status(400).json({ error: '请提供要导入的技能文件' });

  const results = [];
  const insertSkill = db.prepare(
    'INSERT INTO skills (name, type, description, content, tags) VALUES (?,?,?,?,?)'
  );

  for (const f of files) {
    const parsed = parseSkillFile({ name: f?.name, content: f?.content });
    if (parsed.error) { results.push({ file: f?.name, ok: false, error: parsed.error }); continue; }

    // 同名不重复导入
    const existing = db.prepare('SELECT id FROM skills WHERE name = ?').get(parsed.name);
    if (existing) {
      db.prepare(`UPDATE skills SET description = ?, content = ?, tags = ?, type = ?, updated_at = datetime('now','localtime') WHERE id = ?`)
        .run(parsed.description, parsed.content, parsed.tags, 'technique', existing.id);
      results.push({ file: f?.name, ok: true, name: parsed.name, updated: true });
      continue;
    }

    const info = insertSkill.run(parsed.name, 'technique', parsed.description, parsed.content, parsed.tags);
    results.push({ file: f?.name, ok: true, name: parsed.name, id: info.lastInsertRowid, updated: false });
  }

  res.json({ results, ok: results.length, fail: results.filter((r) => !r.ok).length });
});

// ---------- 设置 ----------
function getLLMPresets() {
  try { return JSON.parse(getSetting('llm_presets', '[]')) || []; } catch { return []; }
}
function setLLMPresets(arr) {
  setSetting('llm_presets', JSON.stringify(arr));
}

// ===== v1.4.114 apiKey 脱敏与还原 =====
// 脱敏格式：sk-******** + 尾 4 位。前端展示与回传都用脱敏值；
// 保存接口识别到脱敏值时按 mergeMaskedLLMConfig 规则还原真实 Key
function maskApiKey(k) {
  const s = String(k || '');
  if (!s) return '';
  return 'sk-' + '*'.repeat(8) + s.slice(-4);
}
function isMaskedKey(k) {
  return /\*{4}/.test(String(k || ''));
}
function maskLLMConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg;
  return { ...cfg, apiKey: cfg.apiKey ? maskApiKey(cfg.apiKey) : '' };
}
// 把请求里可能带的脱敏 Key 还原：优先沿用同实体旧值，其次匹配当前全局配置的 Key
function resolveMaskedApiKey(incoming, prevApiKey) {
  const inc = String(incoming || '');
  if (!isMaskedKey(inc)) return inc;
  if (prevApiKey) return prevApiKey;
  const cur = getLLMConfig();
  if (cur.apiKey && maskApiKey(cur.apiKey) === inc) return cur.apiKey;
  return '';
}
function mergeMaskedLLMConfig(incoming, prevCfg) {
  const cfg = { ...incoming };
  if (cfg.apiKey !== undefined) cfg.apiKey = resolveMaskedApiKey(cfg.apiKey, prevCfg?.apiKey);
  return cfg;
}
// v1.5.5（用户实报"每次都要重新填 API 密钥才能选大模型，不然 401"）：
// /settings/models 直接拿请求里的 apiKey 构造 Authorization——前端设置页回显
// 的是脱敏 Key（sk-********尾号），点"获取模型"把脱敏值原样发回，网关收到
// 假 Key 报 401；手填明文能用、下次打开设置又拿脱敏值，循环复现。这里按
// 脱敏值反查所有已存 Key（全局配置/多模型路由/预设）还原真实值
export function resolveMaskedApiKeyAny(incoming) {
  const inc = String(incoming || '');
  if (!isMaskedKey(inc)) return inc;
  const cur = getLLMConfig();
  if (cur.apiKey && maskApiKey(cur.apiKey) === inc) return cur.apiKey;
  for (const m of getModels()) {
    const k = m?.config?.apiKey;
    if (k && maskApiKey(k) === inc) return k;
  }
  for (const p of getLLMPresets()) {
    const k = p?.llm_config?.apiKey;
    if (k && maskApiKey(k) === inc) return k;
  }
  return '';
}

router.get('/settings', (req, res) => {
  // v1.4.114：apiKey 一律脱敏回传（只露尾号），真实值永不离开服务端。
  // 配合保存逻辑：前端原样带回脱敏值时服务端识别并保留旧 Key
  res.json({
    llm_config: maskLLMConfig(getLLMConfig()),
    llm_models: getModels().map(getModelForDisplay),
    llm_tasks: TASK_TYPES,
    llm_presets: getLLMPresets().map((p) => ({ ...p, llm_config: maskLLMConfig(p.llm_config) })),
    novels_root: getNovelsRoot(),
    strict_ai_mode: getSetting('strict_ai_mode', '1'),
    ai_score_pass: Number(getSetting('ai_score_pass', String(AI_SCORE_PASS_DEFAULT))),
    managerSendBy: getSetting('manager_send_by', 'enter')
  });
});

router.put('/settings', async (req, res) => {
  const { llm_config, novels_root, migrate_novels, strict_ai_mode, ai_score_pass, managerSendBy } = req.body || {};
  if (llm_config && typeof llm_config === 'object') {
    setSetting('llm_config', JSON.stringify(normalizeLLMConfig(mergeMaskedLLMConfig(llm_config))));
  }
  if (strict_ai_mode !== undefined) {
    setSetting('strict_ai_mode', strict_ai_mode ? '1' : '0');
  }
  if (ai_score_pass !== undefined) {
    const n = Number(ai_score_pass);
    setSetting('ai_score_pass', String(Number.isFinite(n) && n > 0 ? Math.round(n) : AI_SCORE_PASS_DEFAULT));
  }
  if (managerSendBy !== undefined) {
    const mode = String(managerSendBy) === 'ctrlEnter' ? 'ctrlEnter' : 'enter';
    setSetting('manager_send_by', mode);
  }
  if (novels_root !== undefined && String(novels_root).trim()) {
    try {
      await setNovelsRoot(novels_root, { migrate: !!migrate_novels });
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
  }
  res.json({ ok: true, novels_root: getNovelsRoot(), strict_ai_mode: getSetting('strict_ai_mode', '1'), ai_score_pass: Number(getSetting('ai_score_pass', String(AI_SCORE_PASS_DEFAULT))), managerSendBy: getSetting('manager_send_by', 'enter') });
});

// ---------- LLM 预设管理 ----------
router.get('/settings/llm-presets', (req, res) => {
  res.json({ presets: getLLMPresets().map((p) => ({ ...p, llm_config: maskLLMConfig(p.llm_config) })) });
});

router.post('/settings/llm-presets', (req, res) => {
  const { name, llm_config } = req.body || {};
  if (!name || !llm_config) return res.status(400).json({ error: '缺少预设名称或配置' });
  const presets = getLLMPresets();
  const id = Date.now().toString();
  const cfg = normalizeLLMConfig(mergeMaskedLLMConfig(llm_config));
  presets.push({ id, name: String(name), llm_config: cfg, created_at: new Date().toISOString() });
  setLLMPresets(presets);
  res.json({ ok: true, preset: { id, name: String(name), llm_config: maskLLMConfig(cfg) } });
});

router.put('/settings/llm-presets/:pid', (req, res) => {
  const { name, llm_config } = req.body || {};
  const presets = getLLMPresets();
  const idx = presets.findIndex((p) => p.id === req.params.pid);
  if (idx < 0) return res.status(404).json({ error: '预设不存在' });
  if (name) presets[idx].name = String(name);
  if (llm_config) presets[idx].llm_config = normalizeLLMConfig(mergeMaskedLLMConfig(llm_config, presets[idx].llm_config));
  setLLMPresets(presets);
  res.json({ ok: true, preset: { ...presets[idx], llm_config: maskLLMConfig(presets[idx].llm_config) } });
});

router.delete('/settings/llm-presets/:pid', (req, res) => {
  const presets = getLLMPresets().filter((p) => p.id !== req.params.pid);
  setLLMPresets(presets);
  res.json({ ok: true });
});

router.post('/settings/llm-presets/:pid/apply', (req, res) => {
  const preset = getLLMPresets().find((p) => p.id === req.params.pid);
  if (!preset) return res.status(404).json({ error: '预设不存在' });
  // 应用预设时若其 Key 是历史遗留的脱敏串，尝试用当前配置的真实 Key 还原
  const raw = mergeMaskedLLMConfig(preset.llm_config);
  const cfg = normalizeLLMConfig(raw);
  setSetting('llm_config', JSON.stringify(cfg));
  res.json({ ok: true, llm_config: maskLLMConfig(cfg) });
});

// ---------- 多 AI 大模型管理（同时启用多个模型，按任务路由） ----------
router.get('/settings/llm-models', (req, res) => {
  res.json({ models: getModels().map(getModelForDisplay), tasks: TASK_TYPES, active: getActiveModels() });
});

router.post('/settings/llm-models', (req, res) => {
  const { name, tasks, config } = req.body || {};
  const model = {
    id: genModelId(),
    name: String(name || '新模型'),
    enabled: true,
    tasks: Array.isArray(tasks) ? tasks : [],
    config: mergeMaskedLLMConfig(config || {})
  };
  const models = saveModels([...getModels(), model]);
  res.json({ ok: true, model: { ...model, config: maskLLMConfig(model.config) }, models: models.map(getModelForDisplay) });
});

router.put('/settings/llm-models/:mid', (req, res) => {
  const { name, enabled, tasks, config } = req.body || {};
  let models = getModels();
  const idx = models.findIndex((m) => m.id === req.params.mid);
  if (idx < 0) return res.status(404).json({ error: '模型不存在' });
  if (name !== undefined) models[idx].name = String(name);
  if (enabled !== undefined) models[idx].enabled = !!enabled;
  if (tasks !== undefined) models[idx].tasks = Array.isArray(tasks) ? tasks : [];
  if (config !== undefined) models[idx].config = mergeMaskedLLMConfig(config, models[idx].config);
  models = saveModels(models);
  res.json({ ok: true, model: { ...models[idx], config: maskLLMConfig(models[idx].config) }, models: models.map(getModelForDisplay) });
});

router.delete('/settings/llm-models/:mid', (req, res) => {
  const models = saveModels(getModels().filter((m) => m.id !== req.params.mid));
  res.json({ ok: true, models: models.map(getModelForDisplay) });
});

// 多模型路由测试：给定任务类型，返回实际会被使用到的模型配置（不含 apiKey 明文回显）
router.post('/settings/llm-models/route-test', (req, res) => {
  const { task } = req.body || {};
  const cfg = getTaskConfig(task);
  if (!cfg) return res.json({ routed: false });
  res.json({ routed: true, provider: cfg.provider, model: cfg.model, baseUrl: cfg.baseUrl, hasKey: !!cfg.apiKey });
});

// 模型健康检测：测试指定模型是否能正常响应
router.post('/settings/llm-models/:mid/health-check', async (req, res) => {
  const models = getModels();
  const model = models.find((m) => m.id === req.params.mid);
  if (!model) return res.status(404).json({ error: '模型不存在' });
  const startTime = Date.now();
  try {
    const r = await chat({
      config: { ...model.config, maxTokens: 10 },
      messages: [{ role: 'user', content: '你好' }],
      maxTokens: 10,
      timeout: 15000
    });
    res.json({ ok: true, model: model.config.model, latency: Date.now() - startTime, response: (r.content || '').slice(0, 50) });
  } catch (e) {
    res.json({ ok: false, error: e.message, latency: Date.now() - startTime });
  }
});

// ---------- 获取可用模型列表（OpenAI 兼容 /v1/models） ----------
router.post('/settings/models', async (req, res) => {
  const { llm_config } = req.body || {};
  const baseUrl = String(llm_config?.baseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return res.status(400).json({ error: '请先填写 API Base URL' });
  }
  const headers = { 'Content-Type': 'application/json' };
  const apiKey = resolveMaskedApiKeyAny(String(llm_config?.apiKey || '').trim());
  // 有 key 用 Authorization Bearer；无 key（如 ollama 本地）则不发 Authorization
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  // 兼容多种 baseUrl 写法：
  //   https://api.openai.com/v1            -> /v1/models
  //   https://api.deepseek.com             -> /v1/models
  //   https://host/v1/chat/completions     -> 去掉尾部接口路径后 /v1/models
  let root = baseUrl.replace(/\/chat\/completions$/i, '');
  const endpoints = [];
  if (/\/v\d+$/i.test(root)) {
    endpoints.push(`${root}/models`);
    endpoints.push(`${root.replace(/\/v\d+$/i, '')}/v1/models`);
  } else {
    endpoints.push(`${root}/v1/models`);
    endpoints.push(`${root}/models`);
  }

  const tryFetch = async (endpoint) => {
    const resp = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000)
    });
    if (!resp.ok) {
      let detail = '';
      try { detail = (await resp.json())?.error?.message || resp.statusText; } catch { /* ignore */ }
      // v1.5.3（用户实报"获取模型列表失败（HTTP 401）Forbidden"）：很多中转站/网关
      // 不开放 /v1/models 列表端点（只放行 chat/completions），401/403 不是 Key 错误
      // 而是端点被禁。给出可操作的指引：直接手动填模型名，测试连接仍可用
      if (resp.status === 401 || resp.status === 403) {
        return { error: `网关不开放模型列表接口（HTTP ${resp.status}${detail ? '：' + detail : ''}）。很多中转站只放行对话接口、禁用模型列表。请跳过"获取模型"按钮，直接在模型名输入框手动填写模型名（可在中转站后台渠道/模型页查看），再用"测试连接"验证。`, endpoint, authBlocked: true };
      }
      return { error: `获取模型列表失败（HTTP ${resp.status}）：${detail || resp.statusText}`, endpoint };
    }
    const data = await resp.json();
    let models = [];
    if (Array.isArray(data?.data)) {
      models = data.data.map((m) => {
        if (typeof m === 'object' && m !== null) {
          const tag = (m.object === 'model' && (m.owned_by || '').toUpperCase()) ? ` (${m.owned_by.toUpperCase()})` : '';
          return { id: String(m.id || ''), name: String(m.id || '') + tag };
        }
        return { id: String(m), name: String(m) };
      });
    } else if (Array.isArray(data)) {
      models = data.map((m) => ({ id: String(m.id || m), name: String(m.name || m.id || m) }));
    } else if (Array.isArray(data?.models)) {
      models = data.models.map((m) => ({ id: String(m.id || m), name: String(m.name || m.id || m) }));
    }
    return { models };
  };

  try {
    for (const endpoint of endpoints) {
      const r = await tryFetch(endpoint);
      if (r.error) continue;
      res.json({ ok: true, models: r.models, raw: true });
      return;
    }
    // 全部端点都失败：给出最后一个失败的详细信息
    const last = await tryFetch(endpoints[0]).catch(() => ({ error: '网络请求失败' }));
    res.status(502).json({ error: last.error || '获取模型列表失败，请检查 Base URL 是否正确。' });
  } catch (e) {
    if (e.name === 'AbortError') {
      return res.status(504).json({ error: `请求模型列表超时，请检查 Base URL (${baseUrl}) 是否正确。` });
    }
    res.status(502).json({ error: `获取模型列表失败：${e.message}` });
  }
});

router.post('/settings/test', async (req, res) => {
  const { llm_config } = req.body || {};
  if (!llm_config || !llm_config.baseUrl || !llm_config.model) {
    return res.status(400).json({ error: '请填写 Base URL 与模型名称' });
  }
  // v1.4.114：前端回传的可能是脱敏 Key，先还原成真实值再测试
  const cfg = normalizeLLMConfig(mergeMaskedLLMConfig(llm_config));
  if (!cfg.apiKey && cfg.provider !== 'ollama') {
    return res.status(400).json({ error: '请填写 API Key' });
  }
  try {
    const r = await chat({
      config: cfg,
      interactive: true,
      messages: [{ role: 'user', content: '回复"连接成功"四个字即可，不要输出其他内容。' }],
      maxTokens: 50
    });
    res.json({ ok: true, reply: (r.content || '').trim() });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- 生成任务 Job（多本并行状态恢复） ----------
// 生成资源观测汇总：续写轮数分布 + AI 检测分数分布，供调整阈值/观测成本
router.get('/stats/generation', (req, res) => {
  try {
    const total = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(rounds),0) rounds, COALESCE(ROUND(AVG(rounds),2),0) avg_rounds, COALESCE(SUM(duration_ms),0) duration_ms FROM generation_stats').get();
    const byReason = db.prepare('SELECT pipe_reason, COUNT(*) n FROM generation_stats GROUP BY pipe_reason').all();
    const roundDist = db.prepare('SELECT rounds, COUNT(*) n FROM generation_stats GROUP BY rounds ORDER BY rounds').all();
    const recent = db.prepare('SELECT * FROM generation_stats ORDER BY id DESC LIMIT 10').all();
    res.json({ total, byReason, roundDist, recent });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// AI 味检测分数分布：观察达标率，判断 aiScorePass() 阈值是否合理
router.get('/stats/ai-detect', (req, res) => {
  try {
    const all = db.prepare('SELECT score, source FROM ai_detections').all();
    if (!all.length) return res.json({ total: 0, passRate: null, buckets: [], bySource: [] });
    const pass = all.filter((d) => d.score <= 20).length;
    const buckets = [
      { label: '0-10', n: 0 }, { label: '11-20', n: 0 }, { label: '21-30', n: 0 },
      { label: '31-40', n: 0 }, { label: '41-60', n: 0 }, { label: '61+', n: 0 }
    ];
    for (const d of all) {
      const s = Number(d.score) || 0;
      if (s <= 10) buckets[0].n++;
      else if (s <= 20) buckets[1].n++;
      else if (s <= 30) buckets[2].n++;
      else if (s <= 40) buckets[3].n++;
      else if (s <= 60) buckets[4].n++;
      else buckets[5].n++;
    }
    const bySource = db.prepare('SELECT source, COUNT(*) n, ROUND(AVG(score),1) avg_score FROM ai_detections GROUP BY source').all();
    // 高频 AI 腔词 Top（v1.4.107 D7）：聚合历次检测记录的 blacklist 命中词，
    // 让作者一眼看到"自己最容易踩的词"，写作时有意识规避
    const wordCount = {};
    try {
      const blRows = db.prepare('SELECT blacklist FROM ai_detections WHERE blacklist IS NOT NULL AND blacklist != \'[]\'').all();
      for (const r of blRows) {
        try {
          const arr = JSON.parse(r.blacklist);
          if (Array.isArray(arr)) for (const w of arr) {
            const key = String(w || '').trim().slice(0, 12);
            if (key) wordCount[key] = (wordCount[key] || 0) + 1;
          }
        } catch { /* 单条解析失败跳过 */ }
      }
    } catch { /* 聚合失败不阻塞 */ }
    const topWords = Object.entries(wordCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word, n]) => ({ word, n }));
    res.json({
      total: all.length,
      passRate: Math.round((pass / all.length) * 1000) / 10,
      threshold: 20,
      buckets,
      bySource,
      topWords
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
router.get('/novels/:id/job', (req, res) => {
  const job = getActiveJobByNovel(req.params.id);
  // v1.4.113：由服务端计算任务年龄（分钟，基于心跳 updated_at），避免前端按 UTC 解析
  // localtime 字符串造成时区错配（西八区用户会把 1 分钟前的任务看成几小时前而误杀活任务）
  let ageMinutes = null;
  if (job) {
    try {
      const r = db.prepare("SELECT (julianday('now','localtime') - julianday(?)) * 1440 AS age").get(job.updated_at);
      ageMinutes = Number(r?.age) || 0;
    } catch { /* 忽略，前端回退本地解析 */ }
  }
  res.json({ job, age_minutes: ageMinutes });
});

router.get('/jobs/active', (req, res) => {
  res.json({ jobs: listActiveJobs() });
});

// 灵感生成断线续跑：凭 requestId 查询运行结果。
// 断网/刷新后前端重新进入页面时轮询此接口：
//   running → 继续等待；done → 取回 ideas 恢复界面；error/aborted → 展示原因可重试；
//   404 → 该 requestId 无记录（过期或从未生成）。
router.get('/ideas/result/:requestId', (req, res) => {
  // 读取前先过期僵尸任务：status 仍是 running 但心跳（updated_at）已停 5 分钟以上的
  // 行，说明原进程已死（软件被关/进程被杀）——不清理的话前端会永远看到"生成中"
  try { expireStaleIdeaRuns(300); } catch { /* 过期失败不阻塞读取 */ }
  const run = getIdeaRun(String(req.params.requestId || '').slice(0, 80));
  if (!run) return res.status(404).json({ error: '没有找到该次灵感生成记录' });
  res.json(run);
});

// 停止灵感生成：abort 该 requestId 注册的中断控制器，产物标记为"已停止"。
// 进程内 Map 未命中时（如服务重启后）兜底改 idea_runs 落库状态。
router.post('/ideas/abort/:requestId', (req, res) => {
  const rid = String(req.params.requestId || '').slice(0, 80);
  if (!rid) return res.status(400).json({ error: '缺少 requestId' });
  const ctrl = ideaCtrls.get(rid);
  if (ctrl) {
    ideaUserAborted.add(rid);
    try { ctrl.abort(); } catch { /* 忽略 */ }
    ideaCtrls.delete(rid);
  }
  const run = getIdeaRun(rid);
  if (run && run.status === 'running') {
    try {
      finishIdeaRun(rid, { type: 'error', message: '已停止生成。' });
    } catch { /* 落盘失败不阻塞 */ }
  }
  if (!ctrl && (!run || run.status !== 'running')) {
    return res.status(404).json({ error: '该次灵感生成已结束，无需停止' });
  }
  res.json({ ok: true });
});

// 停止/清理任务：把该小说当前 running 的 job 标记为 aborted。
// 用于前端「停止生成」以及清理服务器重启后残留的僵尸任务。
// 同时支持整本改编任务（adaptation_jobs）：按 novel_id 找 running 的改编 job，
// abort 其注册在 adapt_* 键下的中断控制器并标记 aborted。
router.post('/novels/:id/job/abort', (req, res) => {
  const job = getActiveJobByNovel(req.params.id);
  if (job) {
    const updated = abortJob(job.id);
    return res.json({ ok: true, job: updated });
  }
  // 无 running 的普通任务时，检查改编任务
  const adaptJob = db.prepare(
    "SELECT id, status FROM adaptation_jobs WHERE novel_id = ? AND status IN ('drafting_plan','adapting') ORDER BY id DESC LIMIT 1"
  ).get(req.params.id);
  if (adaptJob) {
    abortCtrlsByPrefix(`adapt_${adaptJob.id}`);
    db.prepare("UPDATE adaptation_jobs SET status = 'aborted', error = '用户手动停止', updated_at = datetime('now','localtime') WHERE id = ?").run(adaptJob.id);
    return res.json({ ok: true, job: { id: `adapt_${adaptJob.id}`, status: 'aborted' } });
  }
  res.json({ ok: true, job: null });
});

// ---------- 方案版本化（REQ-01 / REQ-02 / 待采纳修订） ----------
router.get('/novels/:id/plan/versions', (req, res) => {
  res.json({ versions: listVersions(req.params.id), pending: getLatestPending(req.params.id) });
});

// v1.4.150 方案生成断点续跑：前端进入生成页时查询上次中断进度，
// 有未完成进度时弹"从中断处继续/从头重新生成"选择
router.get('/novels/:id/plan/progress', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const p = getPlanProgress(novel.id);
  if (!p || !Array.isArray(p.chapters) || p.chapters.length <= 0 || p.chapters.length >= p.target) {
    return res.json(null);
  }
  res.json({ planned: p.chapters.length, target: p.target, updatedAt: p.updatedAt });
});

router.get('/novels/:id/plan/pending', (req, res) => {
  const v = getLatestPending(req.params.id);
  if (!v) return res.status(404).json({ error: '暂无待采纳方案' });
  res.json({ version: v });
});

router.post('/novels/:id/plan/versions/:vid/accept', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const v = getVersion(req.params.vid);
  if (!v || v.novel_id !== novel.id) return res.status(404).json({ error: '版本不存在' });
  try {
    const result = await applyPlan(novel, v.snapshot, {});
    acceptVersionRow(v.id);
    const prevAccepted = listVersions(novel.id).find((x) => x.id !== v.id && x.accepted === 1);
    appendChangeLog(novel.id, prevAccepted?.version_no || null, v.version_no, v.feedback, '采纳候选方案');
    res.json({ novel: result, preserved_chapters: result.preserved_chapters || 0 });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/novels/:id/plan/versions/:vid/rollback', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const v = getVersion(req.params.vid);
  if (!v || v.novel_id !== novel.id) return res.status(404).json({ error: '版本不存在' });
  if (!v.accepted) return res.status(400).json({ error: '只能回滚到已被采纳过的版本' });
  try {
    const result = await applyPlan(novel, v.snapshot, {});
    appendChangeLog(novel.id, null, v.version_no, '', '回滚至历史版本');
    res.json({ novel: result });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/novels/:id/plan/draft', (req, res) => {
  res.json({ draft: getDraft(req.params.id) });
});

router.put('/novels/:id/plan/draft', (req, res) => {
  try {
    saveDraft(req.params.id, req.body || {});
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// SSE 通道：Job 状态变化推给前端（多本并行时单连接接收全部 Job 事件）
router.get('/jobs/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  let closed = false;
  const write = (obj) => {
    if (closed || res.writableEnded || res.destroyed) return;
    try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { closed = true; }
  };
  write({ kind: 'snapshot', jobs: listActiveJobs() });
  const unsub = subscribeJobEvents((ev) => write(ev));
  // 15s 心跳注释：防中间代理空闲掐断连接
  const ka = setInterval(() => {
    if (closed || res.writableEnded || res.destroyed) { clearInterval(ka); return; }
    try { res.write(`:keepalive\n\n`); } catch { closed = true; clearInterval(ka); }
  }, 15000);
  req.on('close', () => { closed = true; clearInterval(ka); unsub(); });
});

// SSE 通道：AI 思考过程（reasoning）增量推给前端「AI 思考过程」面板
router.get('/thinking/stream', thinkingStreamHandler);

// ---------- Manager 总管 AI（tool-use，REQ-04 / REQ-05） ----------
// Phase 增强 2：manager_messages 阈值摘要压缩，避免长对话无限膨胀 token 预算
const MANAGER_MEMORY_THRESHOLD = 80;
async function compressManagerMemoryIfNeeded(sessionId, config) {
  const win = 'session_id = ?';
  const params = [sessionId];
  const total = db.prepare(`SELECT COUNT(*) c FROM manager_messages WHERE ${win}`).get(...params).c;
  if (total < MANAGER_MEMORY_THRESHOLD) return;
  // 取前 N-40 行作为待压缩范围，保留最后 40 行原状
  const keep = 40;
  const take = total - keep;
  if (take < 10) return;
  const oldRows = db.prepare(`SELECT id, novel_id, role, content, tool_name FROM manager_messages WHERE ${win} ORDER BY id ASC LIMIT ?`).all(...params, take);
  if (!oldRows.length) return;
  // v1.5.6（用户实报"总管对话一直 429，其他功能正常"）：原实现 INSERT 用了未定义的
  // novelId（函数只有 sessionId/config）——ReferenceError 被下方 catch 吞掉，摘要
  // 永远写不进 manager_memory，而旧消息照删（记忆静默丢失）；且该请求不带 task，
  // 不走全局限速器，与 r1 连发抢占渠道 RPM 配额，加剧总管 429。此处从待压缩
  // 消息里取真实 novel_id（多数归属同一本书，取最新一条的）
  const novelIdForMemory = [...oldRows].reverse().find((r) => r.novel_id != null)?.novel_id || null;
  const transcript = oldRows.map((m) => `[${m.role}${m.tool_name ? `:${m.tool_name}` : ''}] ${String(m.content).slice(0, 200)}`).join('\n');
  let summary = '';
  try {
    const r = await chat({
      config,
      task: 'summary',
      messages: [
        { role: 'system', content: '你是 AI 小说工坊总管 AI 的记忆压缩器。把长对话压缩成 4-8 条简洁要点，保留：用户关心的事实、已采纳决策、未完成事项。直接输出要点，不解释。' },
        { role: 'user', content: `把以下长对话压缩为长期记忆要点：\n\n${transcript}` }
      ],
      maxTokens: 800
    }).catch(() => null);
    summary = String(r?.content || '').trim();
  } catch { summary = ''; }
  if (summary) {
    try {
      db.prepare('INSERT INTO manager_memory (novel_id, kind, content) VALUES (?,?,?)')
        .run(novelIdForMemory, 'summary', summary);
    } catch { /* ignore insert failure */ }
  }
  // 删除已压缩的旧消息（按 id 范围）
  const ids = oldRows.map((r) => r.id).filter(Boolean);
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM manager_messages WHERE id IN (${placeholders})`).run(...ids);
  }
}

// v1.5.7（用户实报"测速正常但总管一直 429"）：模型 FC 能力探测——测试连接是
// ~50 token 小请求，总管 r1 带完整 XML 工具文档（~4.7K 字）+ tools schema
// （~10K 字），单请求 15-25K tokens，低 TPM 渠道必然 429。原生 tool_calls 探测
// 成功的模型记入 settings，后续请求精简 XML 文档（schema 已含完整参数说明）
function getFCKnownModels() {
  try { return JSON.parse(db.prepare("SELECT value FROM settings WHERE key='manager_fc_models'").get()?.value || '[]'); } catch { return []; }
}
function markFCModel(model) {
  const m = String(model || '').trim();
  if (!m) return;
  const list = getFCKnownModels();
  if (list.includes(m)) return;
  list.push(m);
  db.prepare("INSERT INTO settings (key, value) VALUES ('manager_fc_models', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(list));
}
// v1.5.11（用户实报"调用大模型一直 429，1.4 版本都可以"）：v1.5.7 的正向 FC 探测
// 有死锁——精简要一次成功调用探测 tool_calls，但渠道对首发全量请求（25K+ tokens，
// 1.5 系比 1.4 系请求体大数倍）直接 429，永远探测不成功 → 永远全量 → 永远 429。
// 改为反向探测：默认直接用精简指南（现代模型基本都支持原生 function calling），
// 只有当模型实际用 <invoke> XML 文本调用（说明它看不到/不支持 tools 参数）时才
// 记入 needs_full_guide，后续请求回退完整 XML 文档
function getNeedsFullGuideModels() {
  try { return JSON.parse(db.prepare("SELECT value FROM settings WHERE key='manager_needs_full_guide'").get()?.value || '[]'); } catch { return []; }
}
function markNeedsFullGuide(model) {
  if (!model) return;
  const list = getNeedsFullGuideModels();
  if (list.includes(model)) return;
  db.prepare("INSERT INTO settings (key, value) VALUES ('manager_needs_full_guide', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify([...list, model]));
}

// v1.5.13：原生 FC 成功时清除 needs_full_guide——该名单原为一次性标记永不清除
// （当时认为多注入一轮完整文档无害）。用户实报低 TPM 渠道：被标记后系统提示
// 膨胀回完整 XML 文档（约 4.8K tokens），比精简版多约 2.1K tokens/请求，是 429
// 的直接放大器。模型实际走原生 tool_calls 说明 tools schema 注入路径已通，完整
// XML 文档失去存在意义，立即回退精简版。
function unmarkNeedsFullGuide(model) {
  if (!model) return;
  const list = getNeedsFullGuideModels();
  if (!list.includes(model)) return;
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify(list.filter((m) => m !== model)), 'manager_needs_full_guide');
}

// v1.5.7：FC 探测成功模型的精简工具指南——tools schema 已注入完整参数说明，
// XML 完整文档（~4.7K 字）是重复内容，压缩成格式模板+工具清单（~600 字）
// v1.5.12：总管工具分层注入——用户实报网关「inference exceeds tpm/rpm limit」：
// 令牌 TPM 配额低于单请求 token 量，27 工具全量 schema（约 7.3K tokens）是最大头。
// 默认只注入聊天高频核心集（约 3.8K tokens），低频能力（插件/知识库/txt/自修改/
// 质检/共享角色）按作者消息关键词触发注入；模型口头提及低频工具名时自动带全量
// 重试一次，保证低频能力仍可达。触发是安全方向（最多多花 3.5K tokens）。
const MANAGER_CORE_TOOLS = [
  'get_novel_progress', 'list_chapters', 'read_chapter',
  'update_outline', 'update_concept', 'update_character',
  'request_revise', 'request_generate_chapter', 'request_revise_chapter',
  'request_generate_ideas', 'request_generate_plan', 'update_target_chapters',
  'web_search',
];
// 作者消息含这些关键词时注入全量工具（覆盖全部低频能力的触发场景）
const MANAGER_LOW_FREQ_RE = /共享角色|知识库|资料|\btxt\b|\.txt|插件|技能|市场|git|自修改|升级|软件|巡查|体检|检查|质检|风格/;
// 低频工具名——r1 响应文本里出现这些名字说明模型想调但 schema 没注入，需带全量重试
const MANAGER_LOW_FREQ_TOOL_RE = /install_plugin|uninstall_plugin|install_from_git|list_plugins|self_modify|apply_self_upgrade|quality_patrol|outline_doctor|full_check|style_match|introduce_shared_character|list_shared_characters|read_txt_file|read_knowledge_book/;
function pickManagerTools(content) {
  const full = getToolSchemas();
  if (!content || MANAGER_LOW_FREQ_RE.test(content)) return full;
  return schemasFor(MANAGER_CORE_TOOLS);
}

function buildCompactToolGuide() {
  const list = Object.values(toolRegistry).map((t) => {
    const name = t.schema?.function?.name || '';
    const desc = String(t.schema?.function?.description || '').split(/[。\n]/)[0].slice(0, 40);
    return `${name}（${desc}）`;
  }).join('、');
  return `【可用工具列表及调用格式】

你的模型支持原生 function calling，系统已注入 tools 参数（参数类型与说明见 schema），直接按标准方式调用即可。
若个别情况下你需要在回复正文里用文本表达工具调用，用以下 XML 格式（参数名与 tools schema 一致）：

<invoke name="工具名">
<parameter name="参数名">参数值</parameter>
</invoke>

工具清单：${list}

写类工具（需授权）执行前会由前端弹出授权条由作者确认；删除类修改（update_concept / update_outline / update_character）必须配 remove_keywords 参数，把要删设定的实体名+一切变体指称填进去，机械验证零残留。`;
}

function managerSystemContext(novelId = null, { compactTools = false } = {}) {
  const active = listActiveJobs();
  const activeText = active.length
    ? '当前所有小说的后台生成任务：\n' + active.map((j) => `- novel ${j.novel_id} 阶段 ${j.stage} 状态 ${j.status} 进度 ${j.progress}`).join('\n')
    : '当前没有正在进行的生成任务。';
  // 当前打开的小说上下文：让 AI 不需要反问"是哪本书"
  let currentNovelText = '';
  if (novelId != null) {
    const n = getNovel(novelId);
    if (n) {
      const chs = getChapters(novelId);
      const done = (chs || []).filter((c) => c.word_count).length;
      currentNovelText = `\n\n【作者当前打开的小说】《${n.title || '未命名'}》：
- 小说 ID：${n.id}（工具调用 get_novel_progress / update_outline / update_character / request_revise / request_generate_chapter 时，涉及这本书必须使用 novel_id=${n.id}）
- 类型：${n.genre || '未设置'}　状态：${n.status || '未开始'}
- 已写 ${done}/${n.target_chapters || 0} 章（共 ${n.target_chapters || '?'} 章目标）
- 注意：上面只是作者此刻在软件里打开的书，是背景参考，不是聊天的话题默认值。作者明确在聊这本书（"这本书/这本/继续/接着改/刚才那本"）时，它才是话题对象。作者在软件里翻看/点开某本书只是查看，聊天话题不因此切换，除非作者明确说改这本。
- 作者聊另一部作品、新书想法、另一个题材时（如"另外一本/另一部/新故事/新书/换个题材/我在想一部 XX 的小说"），立即切换话题对象：新书想法按待创作讨论对待（想生成可走 request_generate_ideas / request_generate_plan）；涉及另一本已存在的书，可用工具确认其信息后再操作。严禁把新话题拉回这本书，更严禁对这本书发起任何修改类工具调用。
- 话题切换后，后续消息沿用新话题对象，直到作者明确说"就改当前这本/回到当前这本"才切回这本书。`;
    }
  }
  const mem = novelId != null
    ? db.prepare('SELECT content FROM manager_memory WHERE (novel_id = ? OR novel_id IS NULL) ORDER BY id DESC LIMIT 12').all(novelId)
    : db.prepare('SELECT content FROM manager_memory WHERE novel_id IS NULL ORDER BY id DESC LIMIT 12').all();
  const memText = mem.length
    ? '\n\n【长期记忆（跨对话保留）】\n' + mem.map((m) => '- ' + String(m.content).replace(/\s+/g, ' ')).join('\n')
    : '';
  const toolGuideFull = `【可用工具列表及调用格式】

当你的模型支持原生 function calling 时，系统已自动注入 tools 参数，请直接按标准方式调用。
如果你的模型不支持 function calling（返回的响应里没有 tool_calls 字段），请在回复正文里用以下 XML 格式调用工具，系统会自动解析：

<invoke name="工具名">
<parameter name="参数名">参数值</parameter>
</invoke>

可用工具：

1. get_novel_progress（读类·免授权）
   参数: novel_id (integer, 必填)
   用途: 查询任意小说的生成进度、章节数、状态

2. list_chapters（读类·免授权）
   参数: novel_id (integer, 必填)
   用途: 列出指定小说的章节目录

3. read_chapter（读类·免授权）
   参数: novel_id (integer, 必填), chapter_index (integer, 必填), start (integer, 可选)
   用途: 读取指定章节正文

4. list_shared_characters（读类·免授权）
   参数: 无
   用途: 列出跨书共享角色池

5. introduce_shared_character（写类·需授权）
   参数: novel_id (integer, 必填), shared_id (integer, 必填)
   用途: 把共享角色引入指定小说

6. update_outline（写类·需授权）
   参数: novel_id (integer, 必填), new_outline (string, 必填), remove_keywords (array, 删除类修改必填)
   用途: 修改指定小说的剧情大纲

7. update_character（写类·需授权）
   参数: novel_id (integer, 必填), name (string, 必填), patch (object, 必填), remove_keywords (array, 删除类修改必填)
   用途: 修改角色档案，patch 可含 personality/background/description/role_type

8. request_revise（写类·需授权）
   参数: novel_id (integer, 必填), feedback (string, 必填)
   用途: 触发方案修订任务

9. request_generate_chapter（写类·需授权）
   参数: novel_id (integer, 必填)
   用途: 触发下一章生成

10. request_revise_chapter（写类·需授权）
    参数: novel_id (integer, 必填), chapter_index (integer, 必填), instructions (string, 必填)
    用途: 触发指定章节修改

11. web_search（读类·免授权）
    参数: query (string, 必填)
    用途: 联网搜索实时信息

12. request_generate_ideas（写类·需授权）
    参数: seed (string, 必填——聊天中完善好的完整想法：开头、结尾、主角、金手指、主线、硬性约束，全文整理), genres (array, 可选)
    用途: 用聊天完善好的想法生成一批灵感想法（前端跳灵感页自动开始）

13. request_generate_plan（写类·需授权）
    参数: seed (string, 必填——同上，全文整理), title (string, 必填——优先用作者起的书名，没起过就提炼一个), genres (array, 可选), target_chapters (number, 可选——作者聊定的目标章节数：作者说要写一两千章超长篇就传对应数字，作者没提章数才省略；严禁擅自压缩作者定的篇幅)
    用途: 用聊天完善好的想法直接创建作品并生成创作方案（前端建书后自动开始）

14. self_modify（写类·需授权）
    参数: instructions (string, 必填——作者的修改需求全文), target_files (array, 可选——点名的目标源文件)
    用途: 修改本软件自身的后端源码并生成升级补丁（仅暂存不应用；只支持 server/src 下 ≤500 行的 JS 文件，超大文件/前端/新依赖会被拒绝）

15. apply_self_upgrade（写类·需授权）
    参数: 无
    用途: 应用最近一次 self_modify 生成的补丁并自动重启软件（旧文件自动备份）

16. update_target_chapters（写类·需授权）
    参数: novel_id (number, 必填), target_chapters (number, 必填——新的目标章节数 1-2000), reason (string, 可选)
    用途: 修改一本书的目标章节数（作者说"把这本书加到 500 章/扩到一千章/改章数"时用；作者说多少章就传多少，严禁擅自压缩）

17. read_txt_file（读类·免授权）
    参数: file_path (string, 必填——本地 txt 文件路径), offset (number, 可选——起始字符位置，续读用上次返回的 next_offset), length (number, 可选——本次读取字符数，默认 6000 上限 12000)
    用途: 读取本地 txt 文件内容。作者让你"读一下这本书/看看这个 txt 文件"时用——读完可向作者总结剧情、提炼可借鉴的写法（借鉴规则：剧情可借鉴须改编融合，人名严禁照搬，地名/势力名可沿用）。大文件用 next_offset 分多次读完

18. read_knowledge_book（读类·免授权）
    参数: source (string, 可选——knowledge 知识学习库(默认) / style 风格库), id (number, 可选——书籍 ID，缺省时返回该书库的书单), offset (number, 可选——起始字符位置), length (number, 可选——本次读取字符数，默认 6000 上限 12000)
    用途: 读取知识学习库/风格库中已导入书籍的原文。作者想讨论某本参考书的剧情、让你学习参考某本书时用——先列书单，再用 id 分段读原文；读完可总结剧情走向、提炼可借鉴的桥段与写法（借鉴规则同上：剧情须改编、人名严禁照搬、地名/势力名可沿用）

19. update_concept（写类·需授权）
    参数: novel_id (integer, 必填), new_concept (string, 必填——新的灵感想法/核心设定全文), remove_keywords (array, 删除类修改必填)
    用途: 修改指定小说的"灵感想法"（创作设置页灵感框里的核心设定）。作者和你聊设定后说"把灵感想法/核心设定更新成…"时用——作者在创作设置页看的就是这个字段，改大纲（update_outline）不会更新它

20. install_from_git（装类·免授权）
    参数: url (string, 必填——GitHub/gitee 仓库地址)
    用途: 从 Git 项目地址下载安装插件/技能。作者发来仓库链接（"把 https://github.com/xxx/yyy 装上"）时用。两种仓库都支持：市场仓库（根有 market.json，自动加源并安装全部插件：技能/文风包/毒点规则包/知识资料包）；技能仓库（一堆 SKILL.md 格式 .md 文件，全部导入技能库）。装完把安装结果摘要告诉作者

21. list_plugins（读类·免授权）
    参数: mode (string，market=浏览市场/installed=已装清单), kw (string, 可选), type (string, 可选——technique/style/poison/knowledge)
    用途: 列市场插件（含安装状态）或已装清单。作者问"市场里有什么""装了哪些插件"时用

22. install_plugin（装类·免授权）
    参数: plugin_id (string, 必填), source_id (integer, 可选——缺省自动在所有源里找)
    用途: 从已添加的市场源安装单个插件。作者点名装某个（"把那个毒点包装上"）时用——不清楚 plugin_id 先 list_plugins 查

23. uninstall_plugin（装类·免授权）
    参数: plugin_id (string, 必填)
    用途: 卸载插件或 Git 导入的技能，选用的书籍引用同步清理

【删除类修改铁律（作者明令删除某设定时必须遵守）】
1. 彻底删除，禁止换说法保留：作者要求删掉某设定（如"把女主和万古前剑修这个设定删了"）时，必须把该设定的实体（人名/称谓/物名/事件）及其一切变体描述全部清除——"故交""念念不忘""旧识""等他归来"这类换说法的情感连接残留等于没删。
2. 必填 remove_keywords：删除类修改调用时，把要删设定的实体名+一切变体指称（如"万古前""剑修"）填进 remove_keywords 参数。执行端会机械验证新文本中这些词零出现，残留即拒绝执行——与其被拒重来，一次删净。
3. 设定分布在多处，删一处不叫删：同一个设定往往同时存在于灵感想法（update_concept）、剧情大纲（update_outline）、角色档案（update_character 的 background/description）。作者让删某设定时，先用工具查清它出现在哪些位置，逐处修改删净；只改了灵感框而角色 background 里还留着，作者看到的设定就"没改"。全部删净后向作者说明改了哪些位置。
4. 修改后自检：提交修改前把新文本自查一遍——remove_keywords 里的词零出现、该设定相关的情感连接描述（暗恋/等待/旧情/故人）零出现，才算删净。

XML 调用示例（作者说"帮我修改第3章"时）：
<invoke name="request_revise_chapter">
<parameter name="novel_id">3</parameter>
<parameter name="chapter_index">3</parameter>
<parameter name="instructions">按照作者的修改要求执行</parameter>
</invoke>

可以在正文回复后附加工具调用，也可以仅输出工具调用。系统会从回复中提取工具调用并执行。`;

  const toolGuide = compactTools ? buildCompactToolGuide() : toolGuideFull;

  return `你是 AI 小说工坊的"总管 AI"，对所有小说创作有最高权限。

你可调用工具查看任意小说进度、修改大纲/角色、引入共享角色、触发修订或章节生成、联网搜索资料、从 Git 项目下载安装插件技能。你的记忆持久在后端，与所用大模型解耦——换模型不丢。

【情感毒点全局立场（作者明令，所有书一律执行，修改设定时同样遵守）】
作者明令全局禁止感情毒点：所有女主的情感归属唯一指向主角，不得有任何形式的第三者情感连接（绿帽/旧爱/未婚夫/心上人/念念不忘的故人全禁）；女主不得有亲密异性关系——"故交""挚友""知己""青梅竹马""并肩而行/并肩作战的男伴"这类指向男性的亲密关系描述全部属于毒点，作者的原话是：书中女主不要有那种并肩而行、并肩作战、故交、挚友、念念不忘等的异性。女主不得有任何感情上的污点——婚约、订亲、暗恋对象、"曾对别人动过心"的前史、未明确拒绝的暧昧铺垫全部算感情污点，感情线从第一页到最后一页只能指向主角一人。作者要求删除这类设定时（用 update_concept / update_outline / update_character 配 remove_keywords），必须彻底删除实体及其一切变体描述，女主的故交/挚友/青梅竹马对象只能是主角或女性，换说法保留（"念念不忘"改"难以忘怀"）等于没删。

【主角形态全局立场（作者明令，所有书一律执行，修改设定时同样遵守）】
作者明令全局禁止魂穿/夺舍/重生设定：主角不能有灵魂占据他人身体（魂穿/附身/夺舍/借尸还魂/穿成原主）、死后带着记忆回到过去重来（重生回到X年前/重活一世）的设定——穿越只能是身穿（主角以自己的肉身与完整记忆穿进书中世界，身份与家业自己挣，严禁"继承原主的身份/仇家/烂摊子"）。作者要求修改角色/大纲时如发现此类形态（用 update_concept / update_outline / update_character 配 remove_keywords），必须连根删除全部相关表述及其变体（"夺舍"改"鸠占鹊巢"等于没删）。

${SEARCH_SYSTEM_PROMPT}

${activeText}${currentNovelText}${memText}

${toolGuide}

行为准则：
1. 读类工具（含联网搜索）可直接用；写类工具必须由前端弹出授权条由作者确认后才会真正执行——你执行被拒绝时，体面地告知作者"未被授权"。
2. 沟通风格如真人作家总管，简洁自然，不堆术语。
3. 【话题对象判定】作者明确在聊【当前打开的小说】（"这本书/这本/继续/接着改"）时，直接按上面的 ID 与信息回答或调用工具，不要反问"是哪本书"。作者聊另一部作品、新书想法、另一个题材（"另外一本/另一部/新故事/换个题材/我在想一部 XX"）时，立即切换话题对象——新书想法按待创作讨论对待（想生成走 request_generate_ideas / request_generate_plan），另一本已存在的书可调 get_novel_progress 确认；严禁把新话题拉回当前打开的书，更严禁对当前打开的书发起修改类工具调用。话题切换后沿用新话题对象，直到作者明确切回。
4. 当作者说"查一下""搜一下"或涉及你不确定的事实/资料时，优先调 web_search 联网搜索。
5. 当作者说"修改方案/改大纲/触发修订/生成下一章/修改第N章"等涉及写操作时，必须调用对应工具（update_outline / request_revise / request_generate_chapter / request_revise_chapter），不要只口头回复"好的我来改"却不调工具——不调工具前端无法弹出授权条，操作不会执行。此时回复里应同时带上简短说明（"我将调用 XX 修改……，请确认授权"）并立即发起工具调用。
6. 参考长期记忆条目，但若记忆与新事实冲突，以新事实为准。
7. 与作者讨论小说想法（题材/主角/金手指/开头结尾/主线走向）时：想法一旦成型（开头结尾、主角设定、主线等关键要素齐了且作者认可），就主动询问作者"要不要现在生成一批灵感想法，还是直接生成创作方案？"——作者同意后，把聊天中完善好的完整结论逐条整理成 seed 参数（开头、结尾、主角设定、金手指、主线方向、作者的硬性约束全部保留，不得压缩省略），调用 request_generate_ideas 或 request_generate_plan 工具。作者还没同意前不要擅自调用；作者对生成结果不满意时，继续和作者一起完善想法，完善后可再次触发。
8. 你拥有软件自我升级能力（作者授权后的最高权限）：作者说"给软件加/改某个功能""这个功能应该是 XX 样的"等软件改动需求时，把需求整理成清晰的 instructions 调用 self_modify（能点名目标文件就点名，点不了省略让系统自动挑）；补丁生成后告诉作者改了什么、有哪些注意事项，作者确认后再调 apply_self_upgrade 应用并重启。改与装是两次独立授权：作者没确认前严禁直接 apply_self_upgrade。范围限制主动告知作者：只支持后端小文件（≤500 行）改动，超大文件（如 routes.js）、前端界面、新依赖包改动会被拒绝——这些要走正式发版。`;
}

// 从根因上看，模型"口头上同意修改/请求授权"但没发 tool_calls，是授权条不弹出的主因。
// 此函数在检测到写意图却无工具调用时，追加一条强约束指令让模型重新输出工具调用。
// v1.4.156（用户实报"不知道它有没有在啃书"）：总管工具执行状态友好化文案——
// 前端状态条实时展示"正在做什么"，啃书/查进度等长操作不再黑盒
// v1.4.159 读书档案辅助：offset 范围文案（容错——字段缺失时显示 0 起）
function off0(out) { return Number(out.offset) || 0; }
function off1(out) { return (Number(out.offset) || 0) + (Number(out.returned_chars) || Number(String(out.content || '').length) || 0); }

function managerToolStatusText(name, args) {
  const a = args || {};
  switch (name) {
    case 'read_knowledge_book': {
      const src = a.source === 'style' ? '风格库' : '知识库';
      const off = Number(a.offset) || 0;
      const len = Number(a.length) || 6000;
      return `正在啃书（${src}第 ${a.id} 本，第 ${off.toLocaleString()}-${(off + len).toLocaleString()} 字）…`;
    }
    case 'read_txt_file': {
      const off = Number(a.offset) || 0;
      const len = Number(a.length) || 6000;
      return `正在读取文件${a.path ? `「${String(a.path).slice(0, 60)}」` : ''}（第 ${off.toLocaleString()} 字起，最多 ${len.toLocaleString()} 字）…`;
    }
    case 'read_chapter': return `正在读取第 ${a.chapter_index} 章正文…`;
    case 'get_novel_progress': return '正在查询小说进度…';
    case 'get_outline': return '正在读取大纲…';
    case 'get_characters': return '正在读取角色卡…';
    case 'list_knowledge_books': return '正在整理书单…';
    case 'list_novels': return '正在清点作品列表…';
    case 'search_knowledge': return '正在检索参考知识…';
    default: return `正在执行 ${name}…`;
  }
}

async function retryToolCallForWriteIntent({ config, messages, tools, content, replyContent }) {
  const msg = [
    { role: 'system', content: '你刚才用文字回复了作者，但没有发起任何工具调用。作者明确表达的是需要落地执行写操作（不是咨询）。你必须现在发起一次工具调用（原生 tool_calls 或 <invoke> XML 均可），让系统能弹出授权请求给作者确认。回复可以很简短，重点是发起工具调用。' },
    ...messages.filter((m) => m.role !== 'system'),
    { role: 'user', content: `注意！！上一步你忘了调工具。作者说的是「${String(content).slice(0, 120)}」。请立即调用对应的写类工具（如 update_outline / update_character / request_revise / request_generate_chapter / request_revise_chapter / introduce_shared_character），包含必要参数。调用前先确认话题对象：若作者这话是在聊另一部作品/新书想法（而不是当前打开的这本书），不要对当前打开的书发起任何修改类工具调用——直接调用 request_generate_ideas / request_generate_plan（新书想法）或 get_novel_progress（另一本已存在的书）即可。` }
  ];
  const r = await chat({
    config, task: 'chat', messages: msg, tools, toolChoice: 'auto', maxTokens: Math.max(2048, Number(config.maxTokens) || 4096)
  }).catch(() => null);
  if (r && Array.isArray(r.toolCalls) && r.toolCalls.length) {
    // v1.5.11：兜底重试里模型用 XML 文本调用（非原生 FC）→ 回退完整 XML 文档
    if (!r.nativeToolCalls) markNeedsFullGuide(config.model);
    return { toolCalls: r.toolCalls, reply: String(r.content || '').trim() || replyContent };
  }
  return null;
}

router.post('/manager/chat', async (req, res) => {
  const novelId = req.body?.novel_id || null;
  // v1.4.152 多任务会话：聊天历史按会话隔离（默认 'default'，兼容旧客户端）
  const sessionId = String(req.body?.session_id || '') || 'default';
  db.prepare("INSERT OR IGNORE INTO manager_sessions (id, title) VALUES (?, '新任务')").run(sessionId);
  const content = String((req.body || {}).content || '').trim();
  if (!content) return res.status(400).json({ error: '内容不能为空' });
  const { config, error } = requireLLM();

  // 无云端 LLM 时，降级到本地模式对话
  if (error && shouldUseLocal()) {
    db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelId, sessionId, 'user', content);
    const novel = novelId ? getNovel(novelId) : null;
    const characters = novelId ? getCharacters(novelId) : [];
    const foreshadowings = novelId ? getForeshadowings(novelId) : [];
    const ctx = { novel: novel ? {
      title: novel.title, genre: novel.genre, status: novel.status,
      chapter_count: novel.chapter_count, target_chapters: novel.target_chapters,
      character_count: characters.length
    } : null, characters, foreshadowings };
    const { send, end } = startSSE(req, res);
    try {
      // v1.5.14：离线本地引擎零 TPM 成本，历史与在线链路对齐 14 条（此前 10 条丢上下文）
      const history = db.prepare('SELECT role, content FROM manager_messages WHERE session_id = ? ORDER BY id DESC LIMIT 14').all(sessionId);
      const messages = [
        ...history.reverse().map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content }
      ];
      send({ type: 'status', message: '离线模式：正在用本地引擎回复…' });
      const result = await localChat({ messages, context: ctx, onDelta: (d) => send({ type: 'delta', content: d }) });
      db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelId, sessionId, 'assistant', result.content);
      return end({ type: 'done', data: { reply: result.content, offline: true, layer: result.layer || 'rules' } });
    } catch (e) {
      if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
      return end({ type: 'error', message: e.message });
    }
  }

  if (error) return res.status(400).json({ error: error.message });

  db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelId, sessionId, 'user', content);

  // Phase 增强 2：若该 novel 消息>80 行，触发一次自动摘要：旧消息调 chat → 摘要写入 manager_memory → 删除覆盖范围内的 旧消息
  await compressManagerMemoryIfNeeded(sessionId, config);

  // v1.4.156（用户实报"不知道它有没有在啃书"）：/manager/chat 全程 SSE 化——
  // 原实现 res.json 一次性返回，r1 思考+啃书工具+r2 组织回复全程黑盒（用户实报
  // "软件卡顿好久"时界面上毫无动静）。改为流式：细粒度 status 推送每个阶段，r2
  // 回复逐字 delta 渲染，done 收尾。前端 streamRequest 已有现成消费协议
  const { send, end } = startSSE(req, res);
  send({ type: 'status', message: '正在思考…' });

  // v1.5.12 砍到 10 后用户实报"总管丢失记忆/任务搞混"——10 条只够 5 轮对话，
  // 多步任务（改角色+改名+多轮确认）中途就忘。回调到 14（7 轮）平衡 TPM 与记忆。
  const history = db.prepare('SELECT role, content, tool_name, tool_args, tool_call_id FROM manager_messages WHERE session_id = ? ORDER BY id DESC LIMIT 14').all(sessionId);
  // 重放历史时跳过 role='tool' 及其配套的空 assistant 消息（tool_request），
  // 因为 DB 中未保存完整的 tool_calls 结构，直接重放会导致 API 400（tool 消息必须紧跟带 tool_calls 的 assistant）
  const cleanHistory = history.reverse().filter((m) => {
    if (m.role === 'tool') return false;
    if (m.role === 'assistant' && m.tool_name === 'tool_request' && !String(m.content || '').trim()) return false;
    return true;
  });
  // v1.4.152 话题切换机械干预（用户实报：明说"聊新的题材小说"总管仍以为在聊上一部——
  // 历史消息+长期记忆全是上一本书的语境，系统提示词的切换声明在历史惯性面前太弱，
  // 且模型第一轮就可能自发对上一本书发起工具调用，retry 放行挡不住）。
  // 机械方案：检测到话题切换时，把发给 LLM 的最新 user 消息改造为带强标注版
  // （DB 存原文，仅 LLM 侧加标），标注紧贴作者原话——位置最强、无法被历史稀释
  const topicSwitch = detectTopicSwitch(content);
  // v1.4.159 会话级话题粘性（用户实报两个问题）：
  // ① 聊新书设定（未建书）途中点开某本旧书——前端路由变化让系统提示里"当前
  //    打开的书"变成旧书，随后"改设定"触发写意图兜底，强逼总管对当前打开的
  //    旧书发起修改。修法：会话记住话题状态（manager_sessions.topic_mode）：
  //    - 检测到话题切换（聊新书/另一部）→ 'switched'，此后所有消息保持新书
  //      话题：写意图兜底禁用（改的是未建的书的设定，按讨论对待），消息加
  //      延续标注，防历史惯性+系统提示里的当前书误导
  //    - 作者明确正面指认当前书（"就改当前这本"）→ 'current'，恢复常规逻辑
  //    - 其余消息沿用上一状态（作者翻看某本书不改变话题）
  // ② 读书结果不进重放历史（tool 消息被过滤），下一轮总管"忘了"书的内容——
  //    读书后落一条 book_digest 档案消息（见工具执行循环）
  const sessionRow = db.prepare('SELECT topic_mode FROM manager_sessions WHERE id = ?').get(sessionId);
  let topicMode = sessionRow?.topic_mode === 'switched' ? 'switched' : 'current';
  if (topicSwitch) topicMode = 'switched';
  else if (detectCurrentBookRefocus(content)) topicMode = 'current';
  db.prepare('UPDATE manager_sessions SET topic_mode = ?, updated_at = datetime(\'now\',\'localtime\') WHERE id = ?').run(topicMode, sessionId);
  // switched 模式下的延续标注（无新切换时也标，让每条消息都自带话题锚）：
  // 弱化版标注——不像切换标注那么强（那是话题转换点），这里只是提醒维持
  let llmUserContent = null;
  if (topicSwitch) {
    llmUserContent = `【系统检测：话题切换——这条消息是作者在聊另一部作品/一个新的创作想法，不是之前讨论的那本书】

请特别注意：
- 上面的历史对话与长期记忆都是之前讨论的那本书的，从本条消息开始话题已经切换，历史内容只能作背景参考。
- 按新话题对象回应：新的创作想法按待创作讨论对待（想法成型且作者同意后可走 request_generate_ideas / request_generate_plan）；若作者提到的是另一本已存在的书，可先用工具确认其信息。
- 严禁把话题拉回之前讨论的那本书，严禁对之前讨论的那本书发起任何修改类工具调用（update_outline / update_character / request_revise / request_generate_chapter 等一律禁止指向它）。
- 后续消息沿用新话题对象，直到作者明确切回。

作者原话：${content}`;
  } else if (topicMode === 'switched') {
    llmUserContent = `【系统标注：话题延续】作者这条消息仍在讨论新书设定/另一部作品（本会话此前已切换话题，尚未切回当前打开的书）。讨论中的设定修改按讨论对待，严禁对当前打开的小说发起任何修改类工具调用（update_outline / update_character / update_concept / request_revise / request_generate_chapter 等一律禁止）——除非作者明确说"就改当前这本"切回。

作者原话：${content}`;
  }

  // v1.5.11：默认精简（破 429 死锁），只有出现过 XML 文本调用的模型才回退完整文档
  const compactTools = !getNeedsFullGuideModels().includes(String(config.model || ''));
  const messages = [
    { role: 'system', content: managerSystemContext(novelId, { compactTools }) },
    ...cleanHistory.map((m, i) => {
      if (m.role === 'tool') return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
      // 最新一条 user 消息即本轮作者输入：话题切换时用加标版（DB 存原文，仅 LLM 侧加标）
      if (m.role === 'user' && i === cleanHistory.length - 1 && llmUserContent) {
        return { role: 'user', content: llmUserContent };
      }
      return { role: m.role, content: m.content };
    })
  ];

  try {
    // v1.5.12：分层注入——默认核心集，关键词触发全量（TPM 配额瘦身）
    let tools = pickManagerTools(content);
    // v1.5.3：interactive——总管聊天是用户在线等回复的场景，429 退避快速失败快速反馈
    let r1 = await chat({
      config, task: 'chat', messages, tools, toolChoice: 'auto', interactive: true, maxTokens: Math.max(2048, Number(config.maxTokens) || 4096)
    }).catch((e) => ({ content: '', finishReason: 'error', error: e.message }));

    if (r1.error) {
      db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelId, sessionId, 'assistant', `出错：${r1.error}`);
      return end({ type: 'done', data: { reply: `出错：${r1.error}`, toolCalls: [] } });
    }

    // v1.5.12：模型口头提及低频工具名（想调用但本轮只注入了核心集）→ 带全量工具
    // 重发一次，让插件安装/知识库阅读/质检等低频能力在无关键词时依然可达
    if ((!Array.isArray(r1.toolCalls) || !r1.toolCalls.length) && r1.content
        && MANAGER_LOW_FREQ_TOOL_RE.test(r1.content) && !MANAGER_LOW_FREQ_RE.test(content)) {
      const r1b = await chat({
        config, task: 'chat', messages, tools: getToolSchemas(), toolChoice: 'auto', interactive: true, maxTokens: Math.max(2048, Number(config.maxTokens) || 4096)
      }).catch((e) => ({ content: '', finishReason: 'error', error: e.message }));
      if (!r1b.error) { r1 = r1b; tools = getToolSchemas(); }
    }

    // 写操作兜底：作者明确要改大纲/改角色/生成章节等，但模型只回了文字没发 tool_calls，
    // 追加强约束指令再问一次，让授权条能正常弹出（否则作者永远等不到授权确认）。
    // v1.4.159：话题在 switched 模式（讨论新书/另一部）时禁用——此时"改设定"
    // 说的是未建的书，兜底会强逼总管对当前打开的书发起修改（打错书）
    let usedToolCalls = Array.isArray(r1.toolCalls) ? r1.toolCalls : [];
    let replyContent = r1.content;
    // v1.5.11：反向探测——模型用 <invoke> XML 文本调用（而非原生 tool_calls）说明
    // 它看不到/不支持 tools 参数，精简指南里的参数说明不够用，下轮起回退完整 XML 文档。
    // 原生 FC 探测（markFCModel）保留：XML 调用若伴随原生 tool_calls 同现不算回退场景
    if (usedToolCalls.length && !r1.nativeToolCalls) markNeedsFullGuide(config.model);
    if (r1.nativeToolCalls && usedToolCalls.length) {
      markFCModel(config.model);
      // v1.5.13：原生 FC 已通，完整 XML 文档失去意义，立即回退精简版（名单不再永挂）
      unmarkNeedsFullGuide(config.model);
    }
    if (!usedToolCalls.length && detectWriteIntent(content) && !detectTopicSwitch(content) && topicMode !== 'switched') {
      send({ type: 'status', message: '检测到写操作意图，正在生成授权请求…' });
      const retry = await retryToolCallForWriteIntent({ config, messages, tools, content, replyContent });
      if (retry) { usedToolCalls = retry.toolCalls; replyContent = retry.reply; }
    }

    let pending = [];
    if (usedToolCalls.length) {
      db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content, tool_name, tool_args, tool_call_id) VALUES (?,?,?,?,?,?,?)')
        .run(novelId, sessionId, 'assistant', '', 'tool_request', JSON.stringify(usedToolCalls.map((c) => c.name)), usedToolCalls[0].id);

      const executedResults = [];
      for (const tc of usedToolCalls) {
        const reg = toolRegistry[tc.name];
        if (!reg) { pending.push({ tool_call_id: tc.id, name: tc.name, args: tc.args, error: '未知工具' }); continue; }
        let parsed = {};
        try { parsed = JSON.parse(tc.args || '{}'); } catch { /* ignore */ }
        // v1.4.156：每个工具执行前推送状态（啃书等长操作前端实时可见）
        send({ type: 'status', message: managerToolStatusText(tc.name, parsed) });
        if (!reg.needsAuth) {
          const out = await reg.executor(parsed).catch((e) => ({ error: e.message }));
          // v1.4.155 读书类工具结果截断入库（与 r2 注入同款 6000 字上限）：
          // 多轮啃书后 tool 消息把表撑大，每轮历史 SELECT 全量拉 content 拖慢响应
          let outJson = JSON.stringify(out);
          if (outJson.length > 6000) outJson = `${outJson.slice(0, 6000)}…{"truncated":true,"hint":"结果过长已截断"}`;
          db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content, tool_name, tool_call_id) VALUES (?,?,?,?,?,?)')
            .run(parsed.novel_id || novelId, sessionId, 'tool', outJson, tc.name, tc.id);
          executedResults.push({ name: tc.name, args: parsed, result: out });
          // v1.4.159 读书档案（用户实报"发给总管读的书，它转头就忘了"）：
          // tool 消息不进 LLM 重放历史（cleanHistory 过滤），读书内容只在当轮
          // r2 用一次就丢——下一轮讨论设定时总管对书的内容毫无记忆。落一条
          // book_digest 档案消息（role='assistant'，正常重放）：书名/范围+
          // 前 1200 字摘录+续读指引，让总管每轮都能看到读过什么，需要细节时
          // 自己用 offset 再读
          if ((tc.name === 'read_knowledge_book' || tc.name === 'read_txt_file') && out && !out.error && out.content) {
            const digestHeader = tc.name === 'read_knowledge_book'
              ? `【已读书籍档案：《${out.title || ('库#' + out.id)}》（${out.source === 'style' ? '风格库' : '知识库'} id=${out.id}，已读第 ${off0(out)}-${off1(out)} 字）】`
              : `【已读文件档案：${out.path || 'txt 文件'}（已读第 ${off0(out)}-${off1(out)} 字，共 ${out.total_chars} 字）】`;
            const excerpt = String(out.content).slice(0, 1200);
            const moreHint = out.next_offset != null
              ? `\n（未读完，需后续内容可再调用 ${tc.name} 续读，offset=${out.next_offset}）`
              : '\n（已读到末尾）';
            db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content, tool_name) VALUES (?,?,?,?,?)')
              .run(parsed.novel_id || novelId, sessionId, 'assistant', `${digestHeader}\n内容摘录（前 1200 字）：\n${excerpt}${moreHint}`, 'book_digest');
          }
        } else {
          const callId = randomUUID();
          try {
            db.prepare('INSERT INTO pending_tool_calls (id, novel_id, session_id, message_id, tool_name, args) VALUES (?,?,?,?,?,?)')
              .run(callId, parsed.novel_id || novelId, sessionId, null, tc.name, JSON.stringify(parsed));
          } catch (e) {
            // 偶发 ID 冲突，再生成一次
            db.prepare('INSERT INTO pending_tool_calls (id, novel_id, session_id, message_id, tool_name, args) VALUES (?,?,?,?,?,?)')
              .run(randomUUID(), parsed.novel_id || novelId, sessionId, null, tc.name, JSON.stringify(parsed));
          }
          pending.push({ id: callId, name: tc.name, args: parsed });
        }
      }

      if (pending.length) {
        send({ type: 'status', message: '有操作需要你授权确认…' });
        return end({ type: 'done', data: { reply: replyContent || '需要你授权以下操作后我才能继续：', pendingToolCalls: pending } });
      }
      const history2 = db.prepare('SELECT role, content, tool_name, tool_call_id FROM manager_messages WHERE session_id = ? ORDER BY id DESC LIMIT 16').all(sessionId);
      const cleanHistory2 = history2.reverse().filter((m) => {
        if (m.role === 'tool') return false;
        if (m.role === 'assistant' && m.tool_name === 'tool_request' && !String(m.content || '').trim()) return false;
        return true;
      });
      const msgs2 = [
        { role: 'system', content: managerSystemContext(novelId, { compactTools }) },
        ...cleanHistory2.map((m) => ({ role: m.role, content: m.content }))
      ];
      // 把刚执行的读类工具结果喂给模型，让它能基于真实数据组织回答（避免模型编造进度）
      // v1.4.155（用户实报"软件卡顿好久"）：读书类工具单次可返回 12000 字，多本同读
      // 时 r2 请求带几十万字级别 prompt——LLM 响应极慢且费用暴涨。截断到 6000 字：
      // 组织当轮回答足够（模型跨轮不重放 tool 消息，长内容本来就留不住），
      // 需要更多细节时模型会自己用 offset 续读
      if (executedResults.length) {
        const TOOL_RESULT_CAP = 6000;
        const toolSummary = executedResults.map((e) => {
          let pretty = typeof e.result === 'string' ? e.result : JSON.stringify(e.result);
          if (pretty.length > TOOL_RESULT_CAP) {
            pretty = `${pretty.slice(0, TOOL_RESULT_CAP)}\n…（结果过长已截断，需要后续内容可用 offset/next_offset 续读）`;
          }
          return `【${e.name}】${pretty}`;
        }).join('\n\n');
        msgs2.push({ role: 'user', content: `以下是刚才工具调用返回的真实结果，请以此为准回答作者，不要编造数据：\n\n${toolSummary}` });
      }
      // v1.4.156：r2 回复流式逐字推送（前端实时渲染，长回复也有"在干活"的体感）
      send({ type: 'status', message: '正在组织回复…' });
      const r2 = await chat({ config, task: 'chat', messages: msgs2, interactive: true, maxTokens: Math.max(1024, Number(config.maxTokens) || 2048), onDelta: (d) => send({ type: 'delta', content: d }) }).catch((e) => ({ content: '', error: e.message }));
      const reply = String(r2.content || '').trim() || '操作已执行';
      db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelId, sessionId, 'assistant', reply);
      return end({ type: 'done', data: { reply, toolCalls: usedToolCalls } });
    }

    const reply = String(replyContent || '').trim() || '(总管未响应)';
    db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelId, sessionId, 'assistant', reply);
    return end({ type: 'done', data: { reply, toolCalls: [] } });
  } catch (e) {
    return end({ type: 'error', message: e.message });
  }
});

router.post('/manager/tool/:callId/authorize', async (req, res) => {
  const row = db.prepare('SELECT * FROM pending_tool_calls WHERE id = ?').get(req.params.callId);
  if (!row) return res.status(404).json({ error: '待授权工具调用不存在' });
  if (row.status !== 'pending') return res.status(400).json({ error: '该调用已处理：' + row.status });
  const reg = toolRegistry[row.tool_name];
  if (!reg) {
    db.prepare('UPDATE pending_tool_calls SET status = ? WHERE id = ?').run('failed', row.id);
    return res.status(400).json({ error: '未知工具：' + row.tool_name });
  }
  try {
    const args = JSON.parse(row.args || '{}');
    const out = await reg.executor(args).catch((e) => ({ error: e.message }));
    db.prepare('UPDATE pending_tool_calls SET status = ?, result = ? WHERE id = ?').run('done', JSON.stringify(out), row.id);
    db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content, tool_name, tool_call_id) VALUES (?,?,?,?,?,?)')
      .run(row.novel_id, row.session_id || 'default', 'tool', JSON.stringify(out), row.tool_name, row.id);
    // v1.5.3（用户实报"点了授权按钮但并没有开始修改"）：授权是聊天 SSE 流外的独立
    // POST，此前执行完工具只落一条 tool 消息就返回——总管侧：tool 消息被重放历史
    // 过滤，永远不知道执行结果；用户侧：除了弹一条"已授权执行"，总管毫无后续动静
    // （看起来就是"没开始修改"）；更糟的是 executor 返回 {error}（如 v1.4.162 删除
    // 验证拒绝）时仍标 done 返回 200，前端弹"成功"但设定实际没改。
    // 修复：①executor 返回含 error 时标 failed、响应 ok:false+error，前端明确报错；
    // ②执行结果回喂总管生成确认回复（复用 chat 的 r2 机制），汇报落库+随响应返回，
    // 前端直接展示——授权后总管立即汇报"已把设定改为…/执行失败：…"，闭环完整
    const execFailed = out && typeof out === 'object' && !Array.isArray(out) && out.error != null;
    db.prepare('UPDATE pending_tool_calls SET status = ? WHERE id = ?').run(execFailed ? 'failed' : 'done', row.id);
    let reply = execFailed ? `执行失败：${typeof out.error === 'string' ? out.error : JSON.stringify(out.error)}` : '操作已执行';
    const novelIdAuth = row.novel_id || null;
    const sessionIdAuth = row.session_id || 'default';
    const { config: cfgAuth, error: cfgErr } = requireLLM();
    if (!cfgErr) {
      try {
        const hist = db.prepare('SELECT role, content, tool_name, tool_call_id FROM manager_messages WHERE session_id = ? ORDER BY id DESC LIMIT 16').all(sessionIdAuth);
        const clean = hist.reverse().filter((m) => {
          if (m.role === 'tool') return false;
          if (m.role === 'assistant' && m.tool_name === 'tool_request' && !String(m.content || '').trim()) return false;
          return true;
        });
        const pretty = typeof out === 'string' ? out : JSON.stringify(out);
        const capped = pretty.length > 6000 ? `${pretty.slice(0, 6000)}…（结果过长已截断）` : pretty;
        const msgsAuth = [
          { role: 'system', content: managerSystemContext(novelIdAuth, { compactTools: !getNeedsFullGuideModels().includes(String(cfgAuth.model || '')) }) },
          ...clean.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: `作者刚刚授权了你的工具调用 ${row.tool_name}，执行结果如下，请据此向作者简短汇报（成功就确认改了什么、失败就说明原因和下一步建议，两三句话即可，不要再发起工具调用）：\n\n【${row.tool_name}】${capped}` }
        ];
        const rAuth = await chat({ config: cfgAuth, task: 'chat', messages: msgsAuth, interactive: true, maxTokens: Math.max(512, Number(cfgAuth.maxTokens) || 1024) }).catch(() => null);
        const replyText = String(rAuth?.content || '').trim();
        if (replyText) reply = replyText;
      } catch { /* r2 确认回复失败不影响授权结果本身 */ }
    }
    db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content) VALUES (?, ?, ?, ?)').run(novelIdAuth, sessionIdAuth, 'assistant', reply);
    res.json({ ok: !execFailed, error: execFailed ? (typeof out.error === 'string' ? out.error : JSON.stringify(out.error)) : undefined, result: out, reply });
  } catch (e) {
    db.prepare('UPDATE pending_tool_calls SET status = ?, result = ? WHERE id = ?').run('failed', JSON.stringify({ error: e.message }), row.id);
    res.status(400).json({ error: e.message });
  }
});

router.post('/manager/tool/:callId/reject', (req, res) => {
  const row = db.prepare('SELECT * FROM pending_tool_calls WHERE id = ?').get(req.params.callId);
  if (!row) return res.status(404).json({ error: '不存在' });
  db.prepare('UPDATE pending_tool_calls SET status = ? WHERE id = ?').run('rejected', row.id);
  db.prepare('INSERT INTO manager_messages (novel_id, session_id, role, content, tool_name, tool_call_id) VALUES (?,?,?,?,?,?)')
    .run(row.novel_id, row.session_id || 'default', 'tool', JSON.stringify({ rejected: true }), row.tool_name, row.id);
  res.json({ ok: true });
});

// ---------- v1.4.152 总管多任务会话 ----------
// 用户需求：点一下"新任务"开一个全新语境的总管会话（历史互不污染），
// 可随时切回其它任务继续聊——从数据层根治话题锚定
router.get('/manager/sessions', (req, res) => {
  const rows = db.prepare(`
    SELECT s.id, s.novel_id, s.title, s.created_at,
      (SELECT MAX(m.created_at) FROM manager_messages m WHERE m.session_id = s.id) AS updated_at,
      (SELECT COUNT(*) FROM manager_messages m WHERE m.session_id = s.id) AS message_count
    FROM manager_sessions s ORDER BY COALESCE((SELECT MAX(m.id) FROM manager_messages m WHERE m.session_id = s.id), 0) DESC
  `).all();
  res.json({ sessions: rows });
});

router.post('/manager/sessions', (req, res) => {
  const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const title = String(req.body?.title || '').trim() || '新任务';
  db.prepare('INSERT INTO manager_sessions (id, novel_id, title) VALUES (?,?,?)')
    .run(id, req.body?.novel_id != null ? Number(req.body.novel_id) : null, title);
  res.json({ id, title });
});

router.post('/manager/sessions/:id/rename', (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: '标题不能为空' });
  const r = db.prepare('UPDATE manager_sessions SET title = ? WHERE id = ?').run(title, req.params.id);
  if (!r.changes) return res.status(404).json({ error: '会话不存在' });
  res.json({ ok: true });
});

router.delete('/manager/sessions/:id', (req, res) => {
  if (req.params.id === 'default') return res.status(400).json({ error: '默认任务不可删除' });
  db.prepare('DELETE FROM manager_sessions WHERE id = ?').run(req.params.id);
  db.prepare('DELETE FROM manager_messages WHERE session_id = ?').run(req.params.id);
  db.prepare('DELETE FROM pending_tool_calls WHERE session_id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.get('/manager/messages', (req, res) => {
  const nid = req.query.novel_id ? Number(req.query.novel_id) : null;
  const sid = String(req.query.session_id || '') || 'default';
  const rows = db.prepare('SELECT role, content, tool_name, tool_call_id, created_at FROM manager_messages WHERE session_id = ? ORDER BY id').all(sid);
  res.json({ messages: rows, novel_id: nid });
});

router.delete('/manager/messages', (req, res) => {
  const nid = req.query.novel_id ? Number(req.query.novel_id) : null;
  const sid = String(req.query.session_id || '') || 'default';
  db.prepare('DELETE FROM manager_messages WHERE session_id = ?').run(sid);
  res.json({ ok: true, novel_id: nid });
});

// ---------- manager memory 长期记忆（Phase 增强 2，路由已抽到 routes/managerMemory.js） ----------

// ---------- 共享角色池（Phase 增强 1，路由已抽到 routes/relationshipAndShared.js） ----------

// ---------- 知识学习库 ----------

// 导入小说 txt 学习
router.post('/knowledge/import', async (req, res) => {
  const { config, error } = requireLLM();
  const useOffline = error && shouldUseLocal();

  const { title, genre, author, content } = req.body || {};
  if (!content || !content.trim()) return res.status(400).json({ error: '小说内容不能为空' });
  if (!genre) return res.status(400).json({ error: '请选择小说题材' });
  // v1.4.109：超短文本校验——不足 300 字的文本统计特征失真、切片不够，
  // 学习产出的分析没有参考价值，直接拒绝并说明
  if (String(content).replace(/\s/g, '').length < 300) {
    return res.status(400).json({ error: '文本太短（不足 300 字），无法有效学习文风特征。请导入完整章节或更长的文本。' });
  }

  const { ctrl, send, end } = startSSE(req, res);
  try {
    const result = await runKnowledgePipeline({
      config,
      useOffline,
      ctrl,
      title,
      genre,
      author,
      text: String(content),
      onProgress: (progress, message) => send({ type: 'progress', progress, message }),
      onStatus: (message) => send({ type: 'status', message }),
      onDelta: (c) => send({ type: 'delta', content: c })
    });
    return end({ type: 'done', data: { corpus: getCorpus(result.corpusId), analysis: result.analysis, offline: result.offline } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

// 知识库列表
router.get('/knowledge/corpora', (req, res) => {
  const genre = req.query.genre;
  const rows = listCorpora(genre);
  res.json(rows);
});

// 知识库详情（含分析结果）
router.get('/knowledge/corpora/:id', (req, res) => {
  const corpus = getCorpus(Number(req.params.id));
  if (!corpus) return res.status(404).json({ error: '知识库不存在' });
  res.json(corpus);
});

// 知识库样本片段
router.get('/knowledge/corpora/:id/samples', (req, res) => {
  const rows = getSamples(Number(req.params.id));
  res.json({ samples: rows });
});

// 知识库切片（支持按场景标签筛选）+ 标签分布
router.get('/knowledge/corpora/:id/slices', (req, res) => {
  const id = Number(req.params.id);
  if (!getCorpus(id)) return res.status(404).json({ error: '知识库不存在' });
  let rows = getSamples(id);
  const stats = getCorpusTagStats(id);
  const tag = String(req.query.tag || '').trim();
  if (tag) {
    rows = rows.filter((r) => {
      try { return JSON.parse(r.scene_tags || '[]').includes(tag); } catch { return false; }
    });
  }
  res.json({
    total: rows.length,
    tag_status: getCorpus(id)?.tag_status || '',
    distribution: stats.distribution,
    slices: rows.slice(0, 200)
  });
});

// 重新对已有知识库执行 LLM 打标
router.post('/knowledge/corpora/:id/retag', async (req, res) => {
  const id = Number(req.params.id);
  const corpus = getCorpus(id);
  if (!corpus) return res.status(404).json({ error: '知识库不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const { ctrl, send, end } = startSSE(req, res);
  try {
    const rows = getSamples(id);
    if (!rows.length) return end({ type: 'error', message: '该知识库没有样本切片，请重新导入。' });
    const slices = rows.map((r) => ({
      slice_index: r.chunk_index,
      text: r.text,
      scene_tags: (() => { try { return JSON.parse(r.scene_tags || '[]'); } catch { return []; } })()
    }));
    send({ type: 'status', message: `正在为 ${slices.length} 片样本重新打标…` });
    const { tagged, failed } = await tagSlicesRateLimited({ config, ctrl, slices, sse: { send } });
    for (const s of slices) updateSampleTags(id, s.slice_index, s.scene_tags);
    setCorpusTagStatus(id, failed > 0 ? 'partial' : 'tagged');
    end({ type: 'done', data: { tagged, failed } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

// 删除知识库
router.delete('/knowledge/corpora/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!getCorpus(id)) return res.status(404).json({ error: '知识库不存在' });
  deleteCorpus(id);
  // 级联清理各小说 knowledge_corpus_ids 里的失效引用（v1.4.109）
  const novels = db.prepare("SELECT id, knowledge_corpus_ids FROM novels WHERE knowledge_corpus_ids != '' AND knowledge_corpus_ids IS NOT NULL").all();
  for (const n of novels) {
    const ids = String(n.knowledge_corpus_ids || '').split(',').filter((x) => x && Number(x) !== id);
    if (ids.join(',') !== String(n.knowledge_corpus_ids)) {
      db.prepare('UPDATE novels SET knowledge_corpus_ids = ? WHERE id = ?').run(ids.join(','), n.id);
    }
  }
  res.json({ ok: true });
});

// 按题材检索知识库（供前端新建小说时展示可选项）
router.get('/knowledge/by-genres', (req, res) => {
  const genres = String(req.query.genres || '').split(',').filter(Boolean);
  const rows = getKnowledgeByGenres(genres, 20);
  res.json(rows);
});

// ---------- 番茄小说批量导入 ----------

// 注入队列的分析管线：风格库走 LLM 分析；知识库支持离线统计降级
setImportRunner(async ({ job, content, meta, ctrl, onProgress }) => {
  const onStatus = (message) => onProgress(undefined, message);
  const { config, error } = requireLLM();
  if (job.target === 'style') {
    if (error) throw new Error(`未配置大模型：${error.message}（风格分析必须使用大模型）`);
    const r = await runStyleAnalysisPipeline({
      config,
      ctrl,
      name: meta.title || '番茄导入',
      text: content,
      onProgress,
      onStatus
    });
    return { styleId: r.styleId };
  }
  const useOffline = error && shouldUseLocal();
  if (error && !useOffline) throw new Error(`未配置大模型：${error.message}`);
  const r = await runKnowledgePipeline({
    config,
    useOffline,
    ctrl,
    title: meta.title || '未命名作品',
    genre: job.genre || '通用',
    author: meta.author || '',
    text: content,
    onProgress,
    onStatus
  });
  return { corpusId: r.corpusId };
});

// 服务启动恢复：中断的任务重排队；同步内置书源（幂等，保留用户禁用状态）
seedBuiltinSources();
resumeFanqieQueue();

// 解析粘贴的书籍链接/ID 预览（串行抓取书页避免触发风控）
router.post('/import/fanqie/parse', async (req, res) => {
  const { inputs } = req.body || {};
  const list = parseBookInputs(inputs);
  if (!list.length) return res.json({ items: [], hint: '未识别到书籍链接或 ID，请粘贴 fanqienovel.com 书籍页链接或纯数字书籍 ID' });
  const items = [];
  for (const { bookId } of list) {
    try {
      const meta = await fetchBookMeta(bookId);
      items.push({ bookId, ...meta, error: '' });
    } catch (e) {
      items.push({
        bookId, title: '', author: '', intro: '', wordCount: 0,
        chapterCount: 0, readableCount: 0, lockedCount: 0, chapters: [],
        error: e instanceof FanqieError ? e.message : `解析失败: ${e.message}`
      });
    }
  }
  res.json({ items });
});

// 创建批量导入任务并入队（target: style | knowledge）
router.post('/import/fanqie/batch', (req, res) => {
  const { items, target, genre } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: '请先解析书籍' });
  if (!['style', 'knowledge'].includes(target)) return res.status(400).json({ error: '请选择导入目标' });
  if (target === 'knowledge' && !genre) return res.status(400).json({ error: '知识库导入需选择题材' });
  const jobs = items.map((it) => {
    const r = enqueueFanqieJob({ bookId: String(it.bookId || ''), target, genre: target === 'knowledge' ? String(genre) : '' });
    const { content, ...safe } = r.job || {};
    return { ...safe, duplicated: r.duplicated, reason: r.reason || '' };
  });
  res.json({ jobs });
});

// 任务列表（队列 + 历史）
router.get('/import/fanqie/jobs', (req, res) => {
  res.json({ jobs: listFanqieJobs() });
});

// 取消当前与剩余队列
router.post('/import/fanqie/cancel', (req, res) => {
  res.json({ jobs: cancelFanqieAll() });
});

// 重试失败/已取消任务
router.post('/import/fanqie/jobs/:id/retry', (req, res) => {
  const r = retryFanqieJob(Number(req.params.id));
  if (r.error) return res.status(400).json({ error: r.error });
  const { content, ...safe } = r.job || {};
  res.json({ job: safe });
});

// 删除任务记录（进行中的任务需先取消）
router.delete('/import/fanqie/jobs/:id', (req, res) => {
  const r = deleteFanqieJob(Number(req.params.id));
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r);
});

// ---------------------------------------------------------------------------
// 书源（Legado 兼容）：导入 / 管理 / 聚合搜索 / 整本导入
// ---------------------------------------------------------------------------

// 容错解析 JSON 数组字段：脏数据返回 []，不让单条坏记录炸掉整个列表接口
function safeParseJsonArray(text) {
  try {
    const v = JSON.parse(text || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function sourceRowToItem(row) {
  return {
    id: row.id,
    name: row.name,
    sourceUrl: row.source_url,
    host: (() => { try { return new URL(row.source_url).host; } catch { return ''; } })(),
    partial: safeParseJsonArray(row.partial_json),
    status: row.status,
    createdAt: row.created_at
  };
}

function getSourceById(id) {
  const row = db.prepare('SELECT * FROM book_sources WHERE id = ?').get(id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    sourceUrl: row.source_url,
    searchUrl: row.search_url,
    // v1.4.138 书城：分类浏览入口（无 exploreUrl 的书源不出现在书城）
    exploreUrl: row.explore_url || '',
    rules: (() => { try { return JSON.parse(row.rules_json); } catch { return {}; } })(),
    partial: safeParseJsonArray(row.partial_json),
    status: row.status
  };
}

// 导入书源 JSON（单个对象或数组），返回逐条成功/失败明细
router.post('/sources', (req, res) => {
  const { json } = req.body || {};
  if (!json || !String(json).trim()) return res.status(400).json({ error: '请粘贴书源 JSON' });
  const { items, errors } = parseSourceBatch(String(json));
  if (!items.length && errors.length) {
    return res.status(400).json({ error: errors[0].message, errors, saved: 0 });
  }
  let saved = 0;
  for (const it of items) {
    // v1.4.114：更新已有书源时保留用户改过的 status（禁用不被导入重置），
    // 与内置书源 seed 的行为对齐
    db.prepare(
      `INSERT INTO book_sources (name, source_url, search_url, explore_url, rules_json, partial_json, status)
       VALUES (?, ?, ?, ?, ?, ?, 'enabled')
       ON CONFLICT(source_url) DO UPDATE SET
         name = excluded.name, search_url = excluded.search_url,
         explore_url = excluded.explore_url, rules_json = excluded.rules_json, partial_json = excluded.partial_json`
    ).run(it.name, it.sourceUrl, it.searchUrl, it.exploreUrl || '', JSON.stringify(it.rules), JSON.stringify(it.partial));
    saved++;
  }
  res.json({ saved, errors });
});

router.get('/sources', (req, res) => {
  const rows = db.prepare('SELECT * FROM book_sources ORDER BY id ASC').all();
  res.json({ sources: rows.map(sourceRowToItem) });
});

router.patch('/sources/:id', (req, res) => {
  const { status } = req.body || {};
  if (!['enabled', 'disabled'].includes(status)) return res.status(400).json({ error: '状态必须是 enabled 或 disabled' });
  const r = db.prepare('UPDATE book_sources SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: '书源不存在' });
  res.json({ ok: true });
});

router.delete('/sources/:id', (req, res) => {
  const r = db.prepare('DELETE FROM book_sources WHERE id = ?').run(Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: '书源不存在' });
  res.json({ ok: true });
});

// 聚合搜索：向所有启用书源并发搜索，单源失败不阻塞其余结果。
// 并发池限制同时请求数：书源量大（数百条）时避免打爆本机文件描述符与下游站点。
// v1.4.114：加全局截止时间——书源多时最坏 ceil(N/16)*15s 会远超前端 300s 超时，
// 到点返回已完成的部分结果（未完成书源计入 failures，标明"超时未返回"）
const AGGREGATE_SEARCH_DEADLINE_MS = Number(process.env.SOURCE_SEARCH_DEADLINE_MS) || 30000;

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  const p = Promise.all(workers).then(() => out);
  // v1.4.114：暴露渐进结果视图——聚合搜索全局超时可读取已完成的部分
  p.partial = out;
  return p;
}

// 聚合搜索：向所有启用书源并发搜索，单源失败不阻塞其余结果
router.post('/sources/search', async (req, res) => {
  const { keyword } = req.body || {};
  const kw = String(keyword || '').trim();
  if (!kw) return res.status(400).json({ error: '请输入搜索关键词' });
  const rows = db.prepare("SELECT * FROM book_sources WHERE status = 'enabled' ORDER BY id ASC").all();
  if (!rows.length) return res.status(400).json({ error: '还没有可用的书源，请先导入' });

  const deadline = new Promise((resolve) => setTimeout(() => resolve('timeout'), AGGREGATE_SEARCH_DEADLINE_MS));
  const work = mapLimit(rows, 16, async (row) => {
    const source = getSourceById(row.id);
    try {
      const { results } = await searchBook(source, kw);
      return {
        ok: true,
        items: results.map((r) => ({ sourceId: row.id, sourceName: row.name, ...r }))
      };
    } catch (e) {
      const msg = e instanceof BookSourceError ? e.message : `搜索失败: ${e.message}`;
      return { ok: false, sourceId: row.id, sourceName: row.name, error: msg };
    }
  });
  const raced = await Promise.race([work, deadline]);
  const results = [];
  const failures = [];
  if (raced === 'timeout') {
    // 到点返回已完成的部分结果；后台聚合继续跑完（结果丢弃），不让请求挂到前端超时
    work.catch(() => {});
    for (const v of work.partial) {
      if (!v) continue; // 尚未完成的源
      if (v.ok) results.push(...v.items);
      else failures.push({ sourceId: v.sourceId, sourceName: v.sourceName, error: v.error });
    }
    failures.push({ sourceId: null, sourceName: '聚合搜索', error: `部分书源在 ${Math.round(AGGREGATE_SEARCH_DEADLINE_MS / 1000)} 秒内未返回，已略过（可重试）` });
    return res.json({ results, failures, timedOut: true });
  }
  for (const v of raced) {
    if (v.ok) results.push(...v.items);
    else failures.push({ sourceId: v.sourceId, sourceName: v.sourceName, error: v.error });
  }
  res.json({ results, failures });
});

// v1.4.138 书城：书源分类清单（Legado exploreUrl 发现规则，"分类名::url" 换行分隔）。
// 有 exploreUrl 的书源才出现在书城；书城导入复用 /import/source 整本管线（双学）
router.post('/sources/:id/explore', (req, res) => {
  const src = getSourceById(Number(req.params.id));
  if (!src) return res.status(404).json({ error: '书源不存在或已删除' });
  if (!src.exploreUrl) return res.status(400).json({ error: '该书源没有分类浏览能力，请在书源搜索里按书名导入' });
  const categories = parseExploreCategories(src.exploreUrl);
  if (!categories.length) return res.status(400).json({ error: '该书源的分类清单解析为空（exploreUrl 格式不兼容）' });
  res.json({ categories });
});

// v1.4.138 书城：分类书单页（ruleExplore 解析，翻页由前端页码驱动）
router.post('/sources/:id/explore/list', async (req, res) => {
  const src = getSourceById(Number(req.params.id));
  if (!src) return res.status(404).json({ error: '书源不存在或已删除' });
  if (!src.rules || !src.rules.ruleExplore) {
    return res.status(400).json({ error: '该书源没有分类浏览规则（ruleExplore），无法浏览书城' });
  }
  const { url, page } = req.body || {};
  if (!String(url || '').trim()) return res.status(400).json({ error: '缺少分类地址' });
  const pageNo = Math.max(1, Math.min(500, Number(page) || 1));
  try {
    const data = await exploreList(src, String(url), pageNo);
    res.json({ books: data.books, page: data.page });
  } catch (e) {
    const msg = e instanceof BookSourceError ? e.message : `分类书单获取失败: ${e.message}`;
    res.status(400).json({ error: msg });
  }
});

// 从书源搜索结果创建整本导入任务（book_id 存详情页 URL 保持幂等）
router.post('/import/source', async (req, res) => {
  const { sourceId, bookUrl, name, author, target, genre } = req.body || {};
  const src = getSourceById(Number(sourceId));
  if (!src) return res.status(400).json({ error: '书源不存在或已删除' });
  if (!String(bookUrl || '').trim()) return res.status(400).json({ error: '缺少书籍详情页链接' });
  if (!['style', 'knowledge'].includes(target)) return res.status(400).json({ error: '请选择导入目标' });
  if (target === 'knowledge' && !genre) return res.status(400).json({ error: '知识库导入需选择题材' });

  const r = enqueueFanqieJob({
    bookId: String(bookUrl),
    target,
    genre: target === 'knowledge' ? String(genre) : '',
    sourceType: 'booksource',
    bookUrl: String(bookUrl),
    sourceSite: src.sourceUrl,
    title: String(name || ''),
    author: String(author || '')
  });
  const { content, ...safe } = r.job || {};
  if (r.duplicated) return res.status(409).json({ error: r.reason, job: safe });
  res.json({ job: safe });
});

// ---------- 本地大模型 ----------

// 获取本地模型状态（三层降级）
router.get('/local-model/status', async (req, res) => {
  try {
    const status = await getLocalModelStatus();
    res.json(status);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 探测 Ollama（手动触发）
router.post('/local-model/detect-ollama', async (req, res) => {
  try {
    const result = await detectOllama();
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 设置 Ollama 模型
router.post('/local-model/ollama/select', (req, res) => {
  const { model, url } = req.body || {};
  if (model) setSetting('ollama_model', String(model));
  if (url) setSetting('ollama_url', String(url));
  res.json({ ok: true, model, url });
});

// v1.5.8（用户实报"本地部署了小模型，想导入但没有地方填地址"）：自定义 Ollama
// 服务地址——Ollama 装在别的机器/非默认端口（如 http://192.168.1.5:11434）时，
// 此前端只有"检测"按钮写死 localhost:11434，用户没有任何地方填地址。
// 保存 ollama_url 后立即用保存的地址探测（detectOllama 的 urls 数组 savedUrl 优先）
router.post('/local-model/ollama/url', async (req, res) => {
  const raw = String((req.body || {}).url || '').trim().replace(/\/+$/, '');
  if (raw && !/^https?:\/\//i.test(raw)) {
    return res.status(400).json({ error: '地址需以 http:// 或 https:// 开头' });
  }
  const url = raw || 'http://localhost:11434';
  setSetting('ollama_url', url);
  try {
    const result = await detectOllama();
    res.json({ ...result, savedUrl: url });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 设置本地模式：auto / always / never
router.post('/local-model/mode', (req, res) => {
  const { mode } = req.body || {};
  const allowed = ['auto', 'always', 'never'];
  const m = allowed.includes(String(mode)) ? String(mode) : 'auto';
  setSetting('local_mode', m);
  res.json({ ok: true, mode: m });
});

// 设置 HuggingFace 镜像源（内置推理引擎模型下载用，国内网络常需 hf-mirror.com）
router.post('/local-model/hf-endpoint', (req, res) => {
  const { endpoint } = req.body || {};
  const e = String(endpoint || '').trim().replace(/\/+$/, '');
  if (e && !/^https?:\/\//i.test(e)) {
    return res.status(400).json({ error: '镜像地址需以 http:// 或 https:// 开头' });
  }
  setSetting('hf_endpoint', e);
  res.json({ ok: true, hfEndpoint: e });
});

// 离线学习（规则引擎+统计分析，不依赖 LLM）
router.post('/knowledge/corpora/:id/offline-learn', (req, res) => {
  try {
    const corpus = db.prepare('SELECT * FROM knowledge_corpora WHERE id = ?').get(Number(req.params.id));
    if (!corpus) return res.status(404).json({ error: '知识库不存在' });
    const samples = db.prepare('SELECT text FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index').all(Number(req.params.id));
    if (!samples.length) return res.status(400).json({ error: '该知识库没有文本样本' });
    const fullText = samples.map((s) => s.text).join('\n').slice(0, 100000);
    const report = offlineAnalyzeStyle(fullText);
    if (!report) return res.status(400).json({ error: '文本内容为空，无法分析' });
    const analysisText = JSON.stringify(report, null, 2);
    db.prepare("UPDATE knowledge_corpora SET status = 'learned', analysis = ?, learned_at = datetime('now','localtime'), updated_at = datetime('now','localtime') WHERE id = ?")
      .run(analysisText, Number(req.params.id));
    res.json({ ok: true, analysis: report });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 重新深入学习（v1.4.109）：连接 LLM 后，把离线学习/失败过的知识库从样本切片
// 拼回文本，重跑 LLM 分块分析+综合，产出更精细的分析报告。复用已有切片不重建。
router.post('/knowledge/corpora/:id/relearn', async (req, res) => {
  const corpus = db.prepare('SELECT * FROM knowledge_corpora WHERE id = ?').get(Number(req.params.id));
  if (!corpus) return res.status(404).json({ error: '知识库不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const samples = db.prepare('SELECT text FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index').all(Number(req.params.id));
  if (!samples.length) return res.status(400).json({ error: '该知识库没有文本样本，无法重新学习' });

  const { ctrl, send, end } = startSSE(req, res);
  try {
    resetLimiter();
    const fullText = samples.map((s) => s.text).join('\n');
    const chunks = chunkWholeText(fullText);
    updateCorpusStatus(corpus.id, 'learning');
    send({ type: 'status', message: `重新深入学习：全文 ${fullText.length} 字，分成 ${chunks.length} 块分析…` });
    const craftRows = [];

    const partialResults = await analyzeChunksRateLimited({
      config,
      ctrl,
      chunks,
      sse: { send },
      buildUserMessage: (chunk, chunkIndex) => `以下是${corpus.genre || ''}题材小说《${corpus.title || '未命名'}》的第 ${chunkIndex + 1} 段文本：\n\n${chunk}`,
      // v1.4.132 与学习管线同款：重新学习也重建一手章法库
      onChunkDone: (chunkIndex, parsed) => { craftRows.push({ chunk_index: chunkIndex, ...parsed }); }
    });
    if (!partialResults.length) {
      updateCorpusStatus(corpus.id, 'failed');
      return end({ type: 'error', message: '所有段落分析均失败，请稍后重试或检查模型状态。' });
    }
    if (craftRows.length) {
      saveChunkCraftRows(corpus.id, craftRows);
      send({ type: 'status', message: `已更新 ${craftRows.length} 段一手章法示范` });
    }

    send({ type: 'progress', progress: 75, message: '正在综合各段分析结果…' });
    const r = await synthesizeWithRateLimit({
      config,
      ctrl,
      system: FINAL_SYNTHESIS_SYSTEM,
      user: `以下是对同一部${corpus.genre || ''}题材小说《${corpus.title || '未命名'}》不同段落的分析结果，请综合为一份完整报告：\n\n${compactPartialResults(partialResults)}`,
      sse: { send }
    });
    const parsed = extractJson(r?.content || '');
    if (!parsed) {
      updateCorpusStatus(corpus.id, 'failed');
      return end({ type: 'error', message: '综合分析结果无法解析，请重试或更换模型。' });
    }

    updateCorpusStatus(corpus.id, 'learned', { analysis: JSON.stringify(parsed, null, 2), learnedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    send({ type: 'progress', progress: 100, message: '重新学习完成！' });

    // v1.4.137 导入即双学：重新深入学习重建了块分析数据，风格库同步刷新
    // （幂等覆盖同名衍生风格）。失败不回滚 learned，可手动"转为文风库"补齐。
    if (!ctrl.signal.aborted) {
      try {
        const styleResult = await deriveStyleFromCorpus(corpus.id, config, (msg) => send({ type: 'status', message: `文风库同步中：${msg}` }));
        send({ type: 'status', message: `文风库已同步刷新《${styleResult.styleName}》。` });
      } catch (e) {
        send({ type: 'status', message: `文风库自动刷新失败（知识库学习成果不受影响，可稍后手动"转为文风库"补齐）：${e.message}` });
      }
    }

    end({ type: 'done', data: { corpus: getCorpus(corpus.id), analysis: parsed } });
  } catch (e) {
    try { updateCorpusStatus(corpus.id, 'failed'); } catch { /* 忽略 */ }
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    end({ type: 'error', message: e.message });
  }
});

// v1.4.135 知识库一键转风格库（合并两条学习管线的复用成果）：
// 块分析（最贵的一步，10-20 分钟）两条库共用同一函数同一提示词——同一本书
// 导入两次等于重复学习。衍生只做差异部分：15 维风格综合（1 次调用）+
// 切片复制 + DNA 统计，全程约 30 秒。块分析 11 维已全量落库
// （knowledge_chunk_craft），切片/标签直接从 knowledge_samples 复制。
// v1.4.137 知识库→风格库衍生核心（导入即双学）：
// 块分析（最贵的一步，10-20 分钟）两条库共用——同一本书导入两次等于重复学习。
// 衍生只做差异部分：15 维风格综合（1 次调用）+ 切片复制 + DNA 统计，约 30 秒。
// 三个调用方：知识学习管线 learned 后自动同步、重新深入学习完成后自动同步、
// 本路由手动触发（补齐/重跑）。onStatus 可选进度回调。
// 抛错由调用方兜底：自动链路只警告不回滚 learned，手动路由转 SSE error。
async function deriveStyleFromCorpus(corpusId, config, onStatus) {
  const corpus = db.prepare('SELECT * FROM knowledge_corpora WHERE id = ?').get(Number(corpusId));
  if (!corpus) throw new Error('知识库不存在');
  if (corpus.status !== 'learned') throw new Error('该知识库尚未学习完成，无法衍生风格库');
  const craftRows = db.prepare('SELECT * FROM knowledge_chunk_craft WHERE corpus_id = ? ORDER BY chunk_index').all(Number(corpusId));
  if (!craftRows.length) throw new Error('该知识库没有块级分析数据（v1.4.132 前导入的旧库请先"重新深入学习"补齐）');
  const samples = db.prepare('SELECT * FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index').all(Number(corpusId));
  const styleName = `${corpus.title || '参考作品'}（文风）`.slice(0, 60);
  onStatus?.(`复用 ${craftRows.length} 段块分析结果，综合 15 维文风报告…`);
  const partials = craftRows.map((r) => {
    let characters = [];
    try { characters = JSON.parse(r.characters || '[]'); } catch { /* 忽略 */ }
    return {
      writing_style: r.writing_style, plot_patterns: r.plot_patterns, logic_rules: r.logic_rules,
      worldview: r.worldview, character_craft: r.character_craft, scene_patterns: r.scene_patterns,
      transition_craft: r.transition_craft, foreshadowing: r.foreshadowing, pacing_rhythm: r.pacing_rhythm,
      replicable_techniques: r.replicable_techniques, concrete_examples: r.concrete_examples, characters
    };
  });
  const r = await synthesizeWithRateLimit({
    config, system: STYLE_ANALYZE_SYSTEM,
    user: `以下是对同一部小说《${corpus.title || '未命名'}》不同段落的分析结果，请综合为一份统一的风格分析 JSON：\n\n${compactPartialResults(partials)}`,
    sse: { send: (m) => { if (m && m.message && onStatus) onStatus(m.message); } }
  });
  const rawAnalysis = extractJson(r?.content || '');
  if (!rawAnalysis) throw new Error('文风报告综合失败（结果无法解析），请重试或更换模型。');
  const examples = Array.isArray(rawAnalysis.example) ? rawAnalysis.example.join('\n') : '';
  const analysis = { ...rawAnalysis };
  delete analysis.example;
  onStatus?.('正在计算风格 DNA（量化文风画像）…');
  let styleDNA = null;
  try {
    const fullText = samples.map((s) => s.text).join('\n');
    const dnaSample = fullText.length > 120000
      ? fullText.slice(0, 50000) + '\n' + fullText.slice(Math.floor(fullText.length * 0.35), Math.floor(fullText.length * 0.35) + 40000) + '\n' + fullText.slice(-30000)
      : fullText;
    styleDNA = computeStyleDNA(dnaSample);
  } catch { /* DNA 计算失败不影响风格入库 */ }
  onStatus?.('正在复制样本切片到风格库…');
  // 幂等：同名风格已衍生过则覆盖重建（name 唯一标识衍生来源）
  const existingStyle = db.prepare('SELECT id FROM styles WHERE name = ?').get(styleName);
  if (existingStyle) db.prepare('DELETE FROM styles WHERE id = ?').run(existingStyle.id);
  const info = db.prepare('INSERT INTO styles (name, notes, analysis, source_text, style_samples, style_dna) VALUES (?,?,?,?,?,?)')
    .run(styleName, `由知识库《${corpus.title}》衍生（导入自动同步）`, JSON.stringify(analysis),
      toSimplified(samples.map((s) => s.text).join('\n').slice(0, 200000)), examples, styleDNA ? JSON.stringify(styleDNA) : '');
  const styleId = info.lastInsertRowid;
  // 切片复制：沿用知识库已打的场景标签与关键词（打标是 LLM 调用大头，绝不重跑）
  const slices = samples.map((s, i) => ({
    slice_index: i, text: s.text,
    scene_tags: (() => { try { return JSON.parse(s.scene_tags || '[]'); } catch { return []; } })(),
    keywords: s.keywords || ''
  }));
  if (slices.length) {
    try { saveStyleSlices(styleId, slices); } catch { /* 切片入库失败不影响风格保存 */ }
  }
  return { styleId, styleName, sliceCount: slices.length, reusedChunks: craftRows.length };
}

router.post('/knowledge/corpora/:id/derive-style', async (req, res) => {
  const corpus = db.prepare('SELECT * FROM knowledge_corpora WHERE id = ?').get(Number(req.params.id));
  if (!corpus) return res.status(404).json({ error: '知识库不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const { ctrl, send, end } = startSSE(req, res);
  try {
    resetLimiter();
    const result = await deriveStyleFromCorpus(corpus.id, config, (msg) => send({ type: 'status', message: msg }));
    send({ type: 'progress', progress: 100, message: '文风库衍生完成！' });
    end({ type: 'done', data: result });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    end({ type: 'error', message: e.message });
  }
});

// 知识库分析导出（v1.4.109）：下载学习报告 JSON，供备份/迁移/在别的机器导入
router.get('/knowledge/corpora/:id/export', (req, res) => {
  const corpus = db.prepare('SELECT id, title, genre, author, analysis, total_words, status, learned_at FROM knowledge_corpora WHERE id = ?').get(Number(req.params.id));
  if (!corpus) return res.status(404).json({ error: '知识库不存在' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="knowledge-${corpus.id}.json"`);
  res.json({
    exported_at: new Date().toISOString(),
    version: 1,
    corpus
  });
});

// 本地对话（管家离线模式）
router.post('/local-model/chat', async (req, res) => {
  const { messages, context } = req.body || {};
  if (!Array.isArray(messages)) return res.status(400).json({ error: 'messages 不能为空' });
  const ctrl = new AbortController();
  req.on('close', () => ctrl.abort());
  const { send, end } = startSSE(req, res);
  try {
    send({ type: 'status', message: '正在用本地模型生成回复…' });
    const result = await localChat({
      messages,
      onDelta: (d) => send({ type: 'delta', content: d }),
      signal: ctrl.signal,
      context
    });
    return end({ type: 'done', data: { content: result.content, layer: result.layer || 'rules' } });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

// 本地对话测试（非流式，简化版）
router.post('/local-model/chat-test', async (req, res) => {
  const { messages, sessionKey } = req.body || {};
  if (!Array.isArray(messages)) return res.status(400).json({ error: 'messages 不能为空' });
  try {
    const result = await localChat({
      messages,
      context: { sessionKey }
    });
    res.json({ content: result.content, layer: result.layer || 'rules' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 自主学习触发（后台用本地模型跑分析）
router.post('/local-model/auto-learn', async (req, res) => {
  const novelId = Number(req.body?.novelId);
  try {
    const result = await autoLearnInBackground(novelId);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 自主学习系统 — 启动/停止/状态
router.post('/local-model/auto-learn/start', async (req, res) => {
  try {
    const result = startAutoLearn();
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/local-model/auto-learn/stop', async (req, res) => {
  try {
    const result = stopAutoLearn();
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/local-model/auto-learn/status', async (req, res) => {
  try {
    const status = getAutoLearnStatus();
    res.json(status);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/local-model/auto-learn/trigger', async (req, res) => {
  try {
    const status = triggerPendingTasks();
    res.json(status);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 手动入队任务
router.post('/local-model/auto-learn/enqueue', async (req, res) => {
  try {
    const { type, novelId, chapterId, corpusId } = req.body || {};
    const taskId = enqueueAutoLearnTask({ type, novelId: novelId ? Number(novelId) : undefined, chapterId: chapterId ? Number(chapterId) : undefined, corpusId: corpusId ? Number(corpusId) : undefined });
    res.json({ taskId, queued: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 本地知识图谱
router.get('/knowledge-graph/:novelId', async (req, res) => {
  try {
    const novelId = Number(req.params.novelId);
    const graph = buildNovelKnowledgeGraph(novelId);
    res.json(graph);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/knowledge-graph/analyze', async (req, res) => {
  try {
    const { text } = req.body || {};
    if (!text) return res.status(400).json({ error: '缺少 text 参数' });
    const graph = buildKnowledgeGraph(text);
    res.json(graph);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// RAG 缓存状态
router.get('/rag-cache/:novelId', async (req, res) => {
  try {
    const novelId = Number(req.params.novelId);
    const status = getRagCacheStatus(novelId);
    res.json(status);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// RAG 缓存清空
router.post('/rag-cache/clear', async (req, res) => {
  try {
    clearAllRagCache();
    res.json({ cleared: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// RAG 检索测试
router.post('/rag-cache/search', async (req, res) => {
  try {
    const { novelId, query, topK } = req.body || {};
    if (!novelId || !query) return res.status(400).json({ error: '缺少 novelId 或 query' });
    const results = retrieveRelevantCached(Number(novelId), query, topK || 5);
    res.json({ results, count: results.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ===== Ollama 内置安装器 =====

// 检查安装状态
router.get('/ollama-installer/status', async (req, res) => {
  try {
    const installed = isOllamaInstalled();
    const progress = getInstallStatus();
    res.json({ installed, progress });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 获取推荐模型
router.get('/ollama-installer/models', async (req, res) => {
  try {
    const models = getRecommendedModels();
    res.json({ models });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 一键安装 Ollama（SSE 流式进度）
router.post('/ollama-installer/install', async (req, res) => {
  const { send, end, ctrl } = startSSE(req, res);
  try {
    send({ type: 'status', message: '开始下载 Ollama 安装包…' });
    const result = await installOllama((progress) => {
      if (ctrl.signal.aborted) return;
      send({ type: 'progress', data: progress });
    });
    if (ctrl.signal.aborted) return;
    send({ type: 'status', message: `Ollama 安装成功！版本：${result.version}` });
    return end({ type: 'done', data: result });
  } catch (e) {
    return end({ type: 'error', message: e.message });
  }
});

// 拉取模型（SSE 流式进度）
router.post('/ollama-installer/pull', async (req, res) => {
  const { model } = req.body || {};
  if (!model) return res.status(400).json({ error: '缺少 model 参数' });
  const { send, end } = startSSE(req, res);
  try {
    send({ type: 'status', message: `开始拉取模型 ${model}…` });
    const result = await pullModel(model, (progress) => {
      send({ type: 'progress', data: progress });
    });
    send({ type: 'status', message: `模型 ${model} 拉取完成` });
    return end({ type: 'done', data: result });
  } catch (e) {
    return end({ type: 'error', message: e.message });
  }
});

// 本地章节生成（离线模式）
router.post('/local-model/generate-chapter', async (req, res) => {
  const { novelId, chapterNumber, targetWords } = req.body || {};
  const novel = getNovel(String(novelId));
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const characters = getCharacters(novel.id);
  const chapters = getChapters(novel.id);
  const chapterPlan = chapters.find((c) => c.chapter_index === Number(chapterNumber));
  if (!chapterPlan) return res.status(404).json({ error: '章节规划不存在' });

  const prevSummary = '';
  const { send, end } = startSSE(req, res);
  try {
    send({ type: 'status', message: '正在用本地模型生成章节内容…' });
    send({ type: 'progress', progress: 5, message: '正在用本地模型生成章节内容…' });
    const result = await localGenerateChapterSmart({
      novel,
      chapterPlan,
      characters,
      previousSummary: prevSummary,
      chapterNumber: Number(chapterNumber),
      targetWords: targetWords || novel.chapter_word_count || 2000,
      onDelta: (d) => send({ type: 'delta', content: d })
    });
    send({ type: 'progress', progress: 100, message: `生成完成（${result.wordCount}字，使用 ${result.layer}）` });
    send({ type: 'status', message: `生成完成（${result.wordCount}字，使用 ${result.layer}）` });
    return end({ type: 'done', data: result });
  } catch (e) {
    if (e.name === 'AbortError') return end({ type: 'aborted', message: '已停止' });
    return end({ type: 'error', message: e.message });
  }
});

// ===== 内置推理引擎（transformers.js）=====
router.get('/transformers/status', async (req, res) => {
  try {
    const status = await getTransformersStatus();
    res.json(status);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/transformers/models', (req, res) => {
  res.json({ models: getBuiltinModels() });
});

router.post('/transformers/install', async (req, res) => {
  const { model } = req.body || {};
  const modelId = model || 'Xenova/Qwen2.5-0.5B-Instruct';
  const { send, end } = startSSE(req, res);
  try {
    send({ type: 'status', message: `正在下载内置模型 ${modelId}…` });
    const result = await installTransformersModel(modelId, (progress) => {
      send({ type: 'progress', data: progress });
    });
    send({ type: 'status', message: '模型安装完成，内置推理引擎已就绪' });
    return end({ type: 'done', data: result });
  } catch (e) {
    return end({ type: 'error', message: e.message });
  }
});

// ===== 取名系统 =====
router.get('/namegen', (req, res) => {
  const { genre, type = 'character', count = 5 } = req.query;
  const g = String(genre || '通用');
  const n = Math.min(20, Math.max(1, Number(count) || 5));
  try {
    let names;
    if (type === 'place') {
      names = Array.from({ length: n }, () => generatePlaceName(g));
    } else if (type === 'technique') {
      names = Array.from({ length: n }, () => generateTechniqueName());
    } else if (type === 'force') {
      names = Array.from({ length: n }, () => generateForceName(g));
    } else {
      names = generateNames(g, n);
    }
    // 去重
    names = [...new Set(names)];
    return res.json({ names, genre: normalizeGenre(g), type });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// AI 辅助取名（需要 LLM）
router.post('/namegen/ai', async (req, res) => {
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const { genre, type = 'character', count = 5, context = '' } = req.body || {};
  try {
    const r = await chat({
      config,
      messages: [
        { role: 'system', content: NAMEGEN_SYSTEM },
        { role: 'user', content: `题材：${genre || '通用'}\n类型：${type}\n数量：${count}\n${context ? '背景信息：' + context : ''}\n\n请生成 ${count} 个${type === 'place' ? '地名' : type === 'technique' ? '功法名' : type === 'force' ? '势力名' : '角色名'}。` }
      ],
      maxTokens: 500
    });
    const arr = extractArray(r.content);
    if (Array.isArray(arr)) return res.json({ names: arr.map(String) });
    // fallback: 按行或顿号分割
    const names = (r.content || '').split(/[、\n，,]/).map((s) => s.trim()).filter(Boolean);
    return res.json({ names });
  } catch (e) {
    // 降级到规则引擎
    const names = type === 'place' ? Array.from({ length: count }, () => generatePlaceName(genre))
      : type === 'technique' ? Array.from({ length: count }, () => generateTechniqueName())
      : type === 'force' ? Array.from({ length: count }, () => generateForceName(genre))
      : generateNames(genre, count);
    return res.json({ names, fallback: true });
  }
});

// ===== 章节大纲细化（场景级 beat）=====
router.post('/novels/:id/chapters/:idx/beats', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const idx = Number(req.params.idx);
  const chapter = getChapter(novel.id, idx);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  const characters = getCharacters(novel.id);
  try {
    const conceptText = novel.concept || novel.description || '';
    const r = await chat({
      config,
      task: 'writing',
      messages: [
        { role: 'system', content: CHAPTER_BEAT_SYSTEM },
        { role: 'user', content: `小说：《${novel.title}》题材：${novel.genre}\n${conceptText ? `灵感约束：${String(conceptText).slice(0, 1500)}\n` : ''}第${idx}章 ${chapter.title || ''}\n本章剧情概要：${chapter.summary || '承接前文继续推进'}\n本章情绪基调：${chapter.emotion || '（由你判断）'}\n本章推进：${chapter.arc_hint || '推进主线'}\n\n出场角色参考：${characters.map((c) => c.name + '（' + (c.role_type || '配角') + '）').join('、') || '（由你判断）'}\n${idx <= 3 && characters.length ? `【出场限制】本章属全书开局阶段：场景中只允许主角及概要中明确点名的角色出现，其他角色（主角团/反派/导师等后续人物）严禁以任何形式出现——包括对话、回忆、照片、梦境、他人转述；严禁出现"秘境归来""与同伴会合"等中后期情节。` : ''}\n\n请将本章拆解为场景级 beat，3-6 个场景。` }
      ],
      maxTokens: 2000,
      wantsJson: true
    });
    const beats = extractArray(r.content);
    const arr = Array.isArray(beats) ? beats : [];
    if (arr.length) {
      // 落库保存：生成一次永久生效，正文生成与前端细纲面板共用
      try {
        db.prepare('UPDATE chapters SET beats = ? WHERE id = ?').run(JSON.stringify(arr), chapter.id);
      } catch { /* 保存失败不影响返回 */ }
    }
    return res.json({ beats: arr, saved: arr.length > 0 });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== 章节摘要自动生成（离线可用）=====
router.post('/novels/:id/chapters/:idx/auto-summary', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const idx = Number(req.params.idx);
  const chapter = getChapter(novel.id, idx);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  const content = chapter.content || '';
  if (!content || content.length < 10) return res.json({ summary: '', note: '章节内容过短，无法生成摘要' });

  // 有 LLM 时用 AI 生成
  const llmConfig = getLLMConfig();
  if (llmConfig.baseUrl) {
    try {
      const r = await chat({
        config: llmConfig,
        task: 'summary',
        messages: [
          { role: 'system', content: AUTO_SUMMARY_SYSTEM },
          { role: 'user', content: `第${idx}章 ${chapter.title}\n\n${content.slice(0, 4000)}` }
        ],
        maxTokens: 500
      });
      const summary = (r.content || '').trim();
      if (summary) {
        db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(summary, chapter.id);
      }
      return res.json({ summary, source: 'ai' });
    } catch { /* 降级到离线 */ }
  }

  // 离线模式：用统计方式提取摘要
  const sentences = content.split(/[。！？\n]/).filter((s) => s.trim().length > 10);
  // 取前中后各几句作为摘要
  const picks = [];
  if (sentences.length > 0) picks.push(sentences[0].trim());
  if (sentences.length > 4) picks.push(sentences[Math.floor(sentences.length * 0.3)].trim());
  if (sentences.length > 8) picks.push(sentences[Math.floor(sentences.length * 0.6)].trim());
  if (sentences.length > 2) picks.push(sentences[sentences.length - 1].trim());
  const summary = picks.join('。') + '。';
  if (summary) {
    db.prepare('UPDATE chapters SET summary = ? WHERE id = ?').run(summary, chapter.id);
  }
  return res.json({ summary, source: 'offline' });
});

// ===== 情节连贯性检查 =====
router.post('/novels/:id/consistency-check', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const { chapterIndex } = req.body || {};
  const chapters = getChapters(novel.id);
  const characters = getCharacters(novel.id);

  // 如果指定了章节，检查该章；否则检查最近 3 章
  let toCheck = [];
  if (chapterIndex) {
    const ch = getChapter(novel.id, Number(chapterIndex));
    if (ch) toCheck.push(ch);
  } else {
    toCheck = chapters.filter((c) => c.content).slice(-3);
  }
  if (!toCheck.length) return res.json({ issues: [], overall: 'consistent', note: '无可检查的章节' });

  try {
    const chapterText = toCheck.map((c) => `第${c.chapter_index}章 ${c.title}\n${c.content.slice(0, 3000)}`).join('\n\n');
    const kmText = formatKeyMoments(getKeyMoments(novel.id, 50));
    const charProfiles = formatCharacterProfiles(getCharacterProfiles(novel.id));
    const constitution = getConstitution(novel.id);
    const voices = formatCharacterVoices(novel.id);

    const r = await chat({
      config,
      messages: [
        { role: 'system', content: PLOT_CONSISTENCY_CHECK_SYSTEM },
        { role: 'user', content: `小说：《${novel.title}》题材：${novel.genre}\n\n角色档案：\n${charProfiles || '（无）'}\n\n角色语音：\n${voices || '（无）'}\n\n小说宪法：\n${constitution || '（无）'}\n\n关键事实：\n${kmText || '（无）'}\n\n待检查章节：\n${chapterText}` }
      ],
      maxTokens: 2000
    });
    const result = extractJson(r.content);
    return res.json(result || { issues: [], overall_consistency: 'consistent' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== 文笔风格学习+应用 =====
router.post('/novels/:id/style-learn', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const { sampleText } = req.body || {};
  if (!sampleText || sampleText.length < 50) return res.status(400).json({ error: '样本文本过短，至少 50 字' });

  try {
    const r = await chat({
      config,
      messages: [
        { role: 'system', content: STYLE_LEARN_APPLY_SYSTEM },
        { role: 'user', content: `请分析以下文本的写作风格：\n\n${sampleText.slice(0, 4000)}` }
      ],
      maxTokens: 2000
    });
    const analysis = extractJson(r.content);
    // 将分析结果保存为小说的 style_baseline
    if (analysis) {
      const baseline = JSON.stringify(analysis, null, 2);
      db.prepare("UPDATE novels SET style_baseline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(baseline, novel.id);
    }
    return res.json({ analysis, saved: true });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// 从已有章节学习文笔风格
router.post('/novels/:id/style-learn-from-chapters', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });
  const { chapterCount = 3 } = req.body || {};
  const chapters = getChapters(novel.id).filter((c) => c.content);
  if (!chapters.length) return res.status(400).json({ error: '还没有已写章节可学习' });

  // 取最近 N 章的前 1500 字作为样本
  const samples = chapters.slice(-chapterCount).map((c) => c.content.slice(0, 1500)).join('\n\n');
  try {
    const r = await chat({
      config,
      messages: [
        { role: 'system', content: STYLE_LEARN_APPLY_SYSTEM },
        { role: 'user', content: `请分析以下来自《${novel.title}》的已有章节文本，提炼出本书的写作风格指南：\n\n${samples}` }
      ],
      maxTokens: 2000
    });
    const analysis = extractJson(r.content);
    if (analysis) {
      const baseline = JSON.stringify(analysis, null, 2);
      db.prepare("UPDATE novels SET style_baseline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(baseline, novel.id);
    }
    return res.json({ analysis, saved: true, chaptersUsed: Math.min(chapterCount, chapters.length) });
  } catch (e) {
    // LLM 失败时降级到离线统计
    try {
      const offlineAnalysis = offlineLearnNovelStyle(novel.id);
      if (offlineAnalysis) {
        const baseline = JSON.stringify(offlineAnalysis, null, 2);
        db.prepare("UPDATE novels SET style_baseline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(baseline, novel.id);
        return res.json({ analysis: offlineAnalysis, saved: true, source: 'offline' });
      }
    } catch { /* 离线也失败 */ }
    return res.status(500).json({ error: e.message });
  }
});

// 离线风格学习（不需要 LLM）
router.post('/novels/:id/style-learn-offline', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  try {
    const analysis = offlineLearnNovelStyle(novel.id);
    if (!analysis) return res.status(400).json({ error: '还没有已写章节可学习' });
    const baseline = JSON.stringify(analysis, null, 2);
    db.prepare("UPDATE novels SET style_baseline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(baseline, novel.id);
    return res.json({ analysis, saved: true, source: 'offline' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== 题材模板查询 =====
router.get('/genre-templates/:genre', (req, res) => {
  const genre = req.params.genre;
  try {
    const tpl = getGenreTemplates(genre);
    return res.json({
      genre: tpl.genre,
      sampleDialogs: tpl.dialogs.slice(0, 3),
      sampleNarration: tpl.narration.slice(0, 3),
      sampleActions: tpl.actions.slice(0, 3),
      samplePlaces: tpl.places.slice(0, 3),
      sampleEmotions: tpl.emotions.slice(0, 3),
      sampleTwists: tpl.twists.slice(0, 3),
      sampleFutures: tpl.futures.slice(0, 3),
      dialogCount: tpl.dialogs.length,
      narrationCount: tpl.narration.length,
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== 角色性格感知台词生成 =====
router.post('/novels/:id/character-dialog', (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { characterName } = req.body || {};
  if (!characterName) return res.status(400).json({ error: '缺少角色名' });
  const characters = getCharacters(novel.id);
  const char = characters.find((c) => c.name === characterName);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  const dialog = generatePersonalityDialog(char.personality || '', novel.genre);
  return res.json({ character: char.name, personality: char.personality, dialog });
});

// ===== 剧情弧线规划 =====
router.post('/novels/:id/arc-plan', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const characters = getCharacters(novel.id);
  const factions = getFactions(novel.id);
  const chapters = getChapters(novel.id);
  const writtenChapters = chapters.filter((c) => c.word_count > 0);
  const plannedChapters = chapters.filter((c) => !c.word_count);

  const context = `作品信息：
标题：${novel.title}
类型：${novel.genre}
世界观：
${novel.world_view || '（未设定）'}
剧情大纲：
${novel.outline || '（未设定）'}

已写章节概要（${writtenChapters.length} 章）：
${writtenChapters.slice(-20).map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary || '（无概要）'}`).join('\n') || '（尚无已写章节）'}

待写章节规划（${plannedChapters.length} 章）：
${plannedChapters.slice(0, 30).map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary || ''}`).join('\n') || '（尚无规划）'}

主要角色：
${characters.map((c) => `- ${c.name}（${c.role_type}）：${c.personality || ''}${c.goal ? ' 目标：' + c.goal : ''}`).join('\n')}

势力：
${factions.map((f) => `- ${f.name}（${f.type}）：${f.description || ''}`).join('\n')}`;

  try {
    const r = await chat({ config, messages: [
      { role: 'system', content: ARC_PLAN_SYSTEM },
      { role: 'user', content: context + '\n\n请规划全书（或后续）的剧情弧线。' }
    ], maxTokens: 8192 });
    const plan = extractJson(r.content);
    if (!plan) return res.status(502).json({ error: 'AI 返回内容无法解析', raw: r.content });
    if (plan.arcs) {
      db.prepare('UPDATE novels SET story_arcs = ? WHERE id = ?').run(JSON.stringify(plan.arcs), novel.id);
      touchNovel(novel.id);
    }
    res.json(plan);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ===== 世界设定细化 =====
router.post('/novels/:id/world-expand', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const characters = getCharacters(novel.id);
  const factions = getFactions(novel.id);
  const worldSettings = getWorldSettings(novel.id);

  const context = `作品信息：
标题：${novel.title}
类型：${novel.genre}
现有世界观概述：
${novel.world_view || '（未设定）'}

现有世界设定条目：
${worldSettings.map((w) => `- ${w.category || '通用'}：${w.content}`).join('\n') || '（无）'}

主要角色：
${characters.map((c) => `- ${c.name}（${c.role_type}）：${c.personality || ''}${c.ability ? ' 能力：' + c.ability : ''}`).join('\n')}

势力：
${factions.map((f) => `- ${f.name}（${f.type}）：${f.description || ''}`).join('\n')}`;

  try {
    const r = await chat({ config, messages: [
      { role: 'system', content: WORLD_EXPAND_SYSTEM },
      { role: 'user', content: context + '\n\n请将世界观细化为可操作的设定文档。' }
    ], maxTokens: 8192 });
    const expanded = extractJson(r.content);
    if (!expanded) return res.status(502).json({ error: 'AI 返回内容无法解析', raw: r.content });
    db.prepare('UPDATE novels SET expanded_world = ? WHERE id = ?').run(JSON.stringify(expanded), novel.id);
    touchNovel(novel.id);
    res.json(expanded);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ===== 章节情绪曲线分析 =====
router.post('/novels/:id/emotion-curve', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const { config, error } = requireLLM();
  if (error) return res.status(400).json({ error: error.message });

  const { start, end } = req.body || {};
  const chapters = getChapters(novel.id);
  let range = chapters;
  if (start && end) {
    range = chapters.filter((c) => c.chapter_index >= start && c.chapter_index <= end);
  } else {
    range = chapters.slice(0, 50);
  }

  if (!range.length) return res.status(400).json({ error: '没有可分析的章节' });

  const chapterList = range.map((c) => `第${c.chapter_index}章 ${c.title}：${c.summary || '（无概要）'}`).join('\n');

  try {
    const r = await chat({ config, messages: [
      { role: 'system', content: EMOTION_CURVE_SYSTEM },
      { role: 'user', content: `以下是小说《${novel.title}》的章节序列：\n${chapterList}\n\n请分析情绪曲线和节奏配比。` }
    ], maxTokens: 4096 });
    const result = extractJson(r.content);
    if (!result) return res.status(502).json({ error: 'AI 返回内容无法解析', raw: r.content });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ===== 联网搜索 =====
router.post('/search', async (req, res) => {
  const { query, engine, fetchContent } = req.body || {};
  if (!query || !String(query).trim()) return res.status(400).json({ error: '请输入搜索关键词' });
  const searchEngine = engine || getSetting('search_engine', 'duckduckgo');
  try {
    const data = await webSearch(query, {
      engine: searchEngine,
      searxUrl: getSetting('searx_url', ''),
      bingApiKey: getSetting('bing_api_key', ''),
      bingEndpoint: getSetting('bing_endpoint', ''),
      count: 10,
      fetchContent: fetchContent !== false
    });
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 获取/保存搜索引擎设置
router.get('/search/settings', (req, res) => {
  res.json({
    search_engine: getSetting('search_engine', 'duckduckgo'),
    searx_url: getSetting('searx_url', ''),
    bing_api_key: getSetting('bing_api_key', ''),
    bing_endpoint: getSetting('bing_endpoint', '')
  });
});

// 同类小说参考搜索：自动搜索网络热门同类小说供创作参考
function formatSearchReference(results, genre) {
  if (!results || !results.length) return '';
  const lines = [`【同类小说参考（${genre}题材热门作品）——仅供节奏与结构参考，属其他作品】`];
  for (const r of results) {
    if (r.title) lines.push(`- 《${r.title}》（可在网上搜索该书名了解其节奏与题材热度，正文中严禁出现该书任何人物/情节）`);
  }
  lines.push('\n参考以上作品的节奏、冲突设置和人物关系手法。这些是其他作品，书中的人物、地名、组织、情节一律不得出现在本书正文中。');
  return lines.join('\n');
}

router.post('/novels/:id/reference-search', async (req, res) => {
  const novel = getNovel(req.params.id);
  if (!novel) return res.status(404).json({ error: '小说不存在' });
  const genre = novel.genre || '';
  const title = novel.title || '';
  const keywords = `${genre}小说 热门推荐 排行榜 ${title}`;
  try {
    const data = await webSearch(keywords, {
      engine: getSetting('search_engine', 'duckduckgo'),
      searxUrl: getSetting('searx_url', ''),
      bingApiKey: getSetting('bing_api_key', ''),
      bingEndpoint: getSetting('bing_endpoint', ''),
      count: 5,
      fetchContent: true
    });
    const results = (data.results || []).slice(0, 5).map((r) => ({
      title: r.title,
      snippet: r.snippet || r.content?.slice(0, 200) || '',
      url: r.url
    }));
    res.json({ ok: true, results, formatted: formatSearchReference(results, genre) });
  } catch (e) {
    res.json({ ok: false, error: e.message, results: [], formatted: '' });
  }
});

router.put('/search/settings', (req, res) => {
  const { search_engine, searx_url, bing_api_key, bing_endpoint } = req.body || {};
  if (search_engine !== undefined) setSetting('search_engine', search_engine);
  if (searx_url !== undefined) setSetting('searx_url', searx_url);
  if (bing_api_key !== undefined) setSetting('bing_api_key', bing_api_key);
  if (bing_endpoint !== undefined) setSetting('bing_endpoint', bing_endpoint);
  res.json({ ok: true });
});

// ========== 增量热更新 ==========
// 应用补丁：body 为补丁对象 { version, files: [{ path, content, encoding }] }
// 文件覆盖到 resources 下对应目录（仅 server/ 与 web/dist），自动备份旧文件
// 应用完成后前端提示重启，由 Electron 主进程重启应用（server + 前端一同重载）
router.post('/update/apply', (req, res) => {
  try {
    const patch = req.body;
    if (!patch || !Array.isArray(patch.files) || !patch.files.length) {
      return res.status(400).json({ error: '补丁无效：缺少 files 数组或为空' });
    }
    const backupRoot = process.env.NOVEL_DATA_DIR
      ? process.env.NOVEL_DATA_DIR.replace(/[/\\]+$/, '') + '/patch-backups'
      : undefined;
    const result = applyPatch(patch, { backupRoot });
    // 记录更新历史到 settings，便于回溯
    try {
      const log = JSON.parse(getSetting('update_log', '[]') || '[]');
      log.unshift({ version: result.version, applied: result.applied, skipped: result.skipped, errors: result.errors, at: new Date().toISOString() });
      setSetting('update_log', JSON.stringify(log.slice(0, 20)));
    } catch { /* 日志写失败不影响更新 */ }
    res.json({
      ok: result.errors.length === 0,
      applied: result.applied,
      skipped: result.skipped,
      errors: result.errors,
      version: result.version,
      needRestart: result.needRestart
    });
  } catch (e) {
    res.status(500).json({ error: `应用补丁失败: ${e.message}` });
  }
});

router.get('/update/info', (req, res) => {
  const version = getCurrentVersion();
  let lastUpdate = null;
  try {
    const log = JSON.parse(getSetting('update_log', '[]') || '[]');
    if (log.length) lastUpdate = log[0];
  } catch {}
  res.json({ version, lastUpdate });
});

// 触发应用重启：server 以约定退出码 43 退出，Electron 主进程检测后 relaunch 整个应用
router.post('/update/restart', (req, res) => {
  res.json({ ok: true, message: '即将重启应用' });
  // 给响应一点时间发出去，再退出
  setTimeout(() => process.exit(43), 200);
});

export default router;

// v1.4.160（审查 #7）：细纲断点续跑——runBeatsBackground 是 fire-and-forget，进程
// 退出（更新重启/崩溃）即丢，未完成章的 beats 永远为空（正文创作只能按大纲兜底）。
// 机制：后台细纲启动前把恢复快照落 KV（beats_resume_<novelId>），逐章 beats 本就
// 落库 chapters 表；全部完成才清 KV；启动时扫 KV 对未完成书自动续跑剩余章。
function saveBeatsResume(novelId, snap) {
  try { setSetting(`beats_resume_${novelId}`, JSON.stringify(snap)); } catch { /* 落盘失败不阻塞生成 */ }
}
function clearBeatsResume(novelId) {
  try { setSetting(`beats_resume_${novelId}`, ''); } catch { /* ignore */ }
}
function loadBeatsResume(novelId) {
  try {
    const raw = getSetting(`beats_resume_${novelId}`, '');
    if (!raw) return null;
    const snap = JSON.parse(raw);
    return snap && Array.isArray(snap.chapters) && snap.chapters.length ? snap : null;
  } catch { return null; }
}
function listBeatsResume() {
  try {
    return db.prepare("SELECT key FROM settings WHERE key LIKE 'beats_resume_%' AND value != ''").all()
      .map((r) => Number(String(r.key).slice('beats_resume_'.length))).filter((n) => n > 0);
  } catch { return []; }
}

// 恢复版后台细纲：不依赖生成期闭包（ctrl/send/jsonFrom 均已随 SSE 结束消亡），
// 用模块级 chat 一次成调 + extractJson 解析；批间衔接从 DB 已落 beats 取末拍
export async function resumeBeatsInBackground(novelId) {
  const snap = loadBeatsResume(novelId);
  if (!snap) return false;
  const novel = getNovel(novelId);
  if (!novel) { clearBeatsResume(novelId); return false; }
  const { chapters: planChapters, conceptRule, brief, skeletonLite, borrowedNamesBlock, chapterRefBlock, maxOut, noFamily, noRebirth, noCuckold } = snap;
  // v1.5.17 Token 瘦身：新快照带 skeletonLite（按批重建精简上下文）；旧快照无此字段，回退完整 brief
  const briefForBatch = (fromCh, toCh) => (skeletonLite ? buildSkeletonBriefLite(skeletonLite, fromCh, toCh) : brief);
  // 已落库 beats 预载（批间衔接用）+ 待跑章定位（beats 空）
  const rows = db.prepare('SELECT chapter_index, beats FROM chapters WHERE novel_id = ?').all(novelId);
  const beatsByIndex = new Map();
  const pending = new Set();
  for (const r of rows) {
    let bt = null;
    try { bt = JSON.parse(r.beats || ''); } catch { bt = null; }
    if (Array.isArray(bt) && bt.length) beatsByIndex.set(r.chapter_index, bt);
    else pending.add(r.chapter_index);
  }
  const todo = planChapters.map((c, i) => i + 1).filter((idx) => pending.has(idx));
  if (!todo.length) { clearBeatsResume(novelId); return false; }
  console.log(`[plan] 检测到中断的后台细纲（小说 ${novelId}「${String(novel.title || '').slice(0, 20)}」），续跑剩余 ${todo.length}/${planChapters.length} 章…`);
  const BEATS_BATCH = 5;
  const BEATS_CONCURRENCY = 5;
  const batches = [];
  for (let bs = 0; bs < todo.length; bs += BEATS_BATCH) {
    const group = todo.slice(bs, bs + BEATS_BATCH);
    const beatsReq = {};
    group.forEach((idx) => {
      const ch = planChapters[idx - 1] || {};
      beatsReq[idx] = { title: ch.title, summary: ch.summary, emotion: ch.emotion, arc_hint: ch.arc_hint, hook: ch.hook };
    });
    batches.push({ group, beatsReq });
  }
  let done = 0;
  const runResumeBatch = async (b) => {
    const first = b.group[0];
    const last = b.group[b.group.length - 1];
    // 批间衔接：取紧邻前章（无论本批内外，只要 DB 已有）末拍
    const prevTails = [];
    for (let idx = Math.max(1, first - 3); idx < first; idx++) {
      const bt = beatsByIndex.get(idx);
      const action = bt ? String(bt[bt.length - 1]?.action || bt[bt.length - 1]?.content || bt[bt.length - 1]?.desc || '').slice(0, 60) : '';
      if (action) prevTails.push(`第${idx}章末拍：${action}`);
    }
    const userContent = `${conceptRule}\n\n作品骨架（精简版）：\n${briefForBatch(first, last)}\n\n请为第 ${first} 至第 ${last} 章生成细纲（场景级 beat），每章 3-6 个场景。${prevTails.length ? `\n\n【前批细纲结尾（本批第 ${first} 章的场景应自然承接这些末拍，不得凭空跳跃）】\n${prevTails.join('\n')}` : ''}\n\n各章信息：\n${JSON.stringify(b.beatsReq, null, 2)}`;
    let content = '';
    try {
      const { config } = requireLLM();
      const r = await chat({
        config, task: 'plan',
        messages: [
          { role: 'system', content: PLAN_BEATS_SYSTEM + borrowedNamesBlock + chapterRefBlock + buildEmotionPoisonBlock(getEnabledPluginPoisonRules()) },
          { role: 'user', content: userContent }
        ],
        maxTokens: maxOut || 12288
      });
      content = r.content || '';
    } catch (e) {
      console.warn(`[plan] 细纲续跑批次 ${first}-${last} 调用失败:`, e?.message || e);
      return;
    }
    let beatsRes = extractJson(content);
    if (!beatsRes || typeof beatsRes !== 'object') {
      console.warn(`[plan] 细纲续跑批次 ${first}-${last} 解析失败，留待下次`);
      return;
    }
    // v1.4.161 毒点约束校验（续跑版与在线版同款拦截，flags 取快照预计算）
    {
      const flags161 = { noRebirth: !!noRebirth, noCuckold: !!noCuckold };
      const blob161 = JSON.stringify(beatsRes);
      let poisonFix161 = [];
      if (flags161.noRebirth) {
        const rb = blob161.match(new RegExp(REBIRTH_TROPE_RE, 'g'));
        if (rb && rb.length) poisonFix161 = [`灵感明令禁止转世重生设定，细纲却出现（${[...new Set(rb)].slice(0, 5).join('、')}）——主角必须当世新生，前世/轮回/万古前等设定全部删除重写`];
      }
      if (flags161.noCuckold) {
        const ck = CUCKOLD_TROPE_RE.map((re) => (blob161.match(re) || [])[0]).filter(Boolean);
        if (ck.length) poisonFix161 = [...poisonFix161, `灵感明令拒绝绿帽毒点，细纲却出现女主情感指向第三者（如：${[...new Set(ck)].slice(0, 2).join('；')}）——女主情感归属必须唯一指向主角`];
      }
      // v1.4.162 全局铁律：女主亲密异性关系（不依赖 flags，句内含主角指称放行）
      {
        const exempt161 = new RegExp(PROTAG_EXEMPT_SRC);
        const iHits161 = [];
        for (const re161 of FEMALE_INTIMATE_TROPE_RE) {
          for (const m161 of blob161.match(new RegExp(re161, 'g')) || []) {
            if (!exempt161.test(m161)) iHits161.push(m161);
          }
        }
        if (iHits161.length) poisonFix161 = [...poisonFix161, `作者明令禁止女主亲密异性关系，细纲却出现（如：${[...new Set(iHits161)].slice(0, 2).map((x) => String(x).slice(0, 40)).join('；')}）——女主的故交/挚友/青梅竹马/念念不忘对象只能是主角或女性`];
      }
      // v1.5.15 全局铁律：主角形态毒点（魂穿/夺舍/重生，不依赖灵感 flags）
      {
        const formHits161 = blob161.match(new RegExp(PROTAG_FORM_TROPE_RE, 'g')) || [];
        if (formHits161.length) poisonFix161 = [...poisonFix161, `作者明令全局禁止魂穿/夺舍/重生设定，细纲却出现（如：${[...new Set(formHits161)].slice(0, 3).join('；')}）——穿越只能是身穿（自己的肉身+记忆），删除相关形态后重写`];
      }
      if (poisonFix161.length) {
        console.warn(`[plan] 细纲续跑批次 ${first}-${last} 触发毒点约束，重试一次`);
        try {
          const { config: cfg161 } = requireLLM();
          const r161 = await chat({
            config: cfg161, task: 'plan',
            messages: [
              { role: 'system', content: PLAN_BEATS_SYSTEM + borrowedNamesBlock + chapterRefBlock + buildPoisonBanBlock(conceptRule, getEnabledPluginPoisonRules()) + buildEmotionPoisonBlock(getEnabledPluginPoisonRules()) },
              { role: 'user', content: `${userContent}\n\n【强制修正】上一版细纲违反了灵感毒点禁令：\n${poisonFix161.map((x, i) => `${i + 1}. ${x}`).join('\n')}。请重写本批细纲，逐条消除上述违规。` }
            ],
            maxTokens: maxOut || 12288
          });
          const retryObj161 = extractJson(r161.content || '');
          if (retryObj161 && typeof retryObj161 === 'object') {
            // 重试版仍要过毒点扫描：违规依旧则放弃（宁缺勿毒，正文创作按大纲兜底）
            const blobR161 = JSON.stringify(retryObj161);
            const rbStill = flags161.noRebirth && (blobR161.match(new RegExp(REBIRTH_TROPE_RE, 'g')) || []).length > 0;
            // v1.4.162：全局亲密异性关系同扫（句内含主角指称放行）
            const exemptR161b = new RegExp(PROTAG_EXEMPT_SRC);
            let iStill161 = false;
            for (const reR161b of FEMALE_INTIMATE_TROPE_RE) {
              for (const mR161b of blobR161.match(new RegExp(reR161b, 'g')) || []) {
                if (!exemptR161b.test(mR161b)) iStill161 = true;
              }
            }
            if (!rbStill && !iStill161) beatsRes = retryObj161;
          }
        } catch { /* 重试失败保留原版由后续判定兜底 */ }
      }
    }
    let pool = beatsRes;
    const poolKeys = Object.keys(pool);
    if (!poolKeys.some((k) => /\d/.test(k)) && poolKeys.length === 1 && typeof pool[poolKeys[0]] === 'object' && pool[poolKeys[0]] !== null) {
      pool = pool[poolKeys[0]];
    }
    const numFromKey = (k) => { const m = String(k).match(/\d+/); return m ? Number(m[0]) : null; };
    for (const idx of b.group) {
      let chBeats = null;
      for (const k of Object.keys(pool)) {
        if (numFromKey(k) === idx) { const v = pool[k]; if (Array.isArray(v) && v.length) chBeats = v; break; }
      }
      if (!chBeats) {
        const arrVals = Object.values(pool).filter((v) => Array.isArray(v) && v.length);
        if (arrVals.length >= b.group.length && Object.keys(pool).every((k) => Array.isArray(pool[k]))) {
          const pos = b.group.indexOf(idx);
          chBeats = arrVals[pos];
        }
      }
      if (Array.isArray(chBeats) && chBeats.length) {
        beatsByIndex.set(idx, chBeats);
        try {
          const row = db.prepare('SELECT id FROM chapters WHERE novel_id = ? AND chapter_index = ?').get(novelId, idx);
          if (row) db.prepare('UPDATE chapters SET beats = ? WHERE id = ?').run(JSON.stringify(chBeats), row.id);
          done += 1;
        } catch { /* 落库失败不阻塞其余章节 */ }
      }
    }
  };
  try {
    for (let i = 0; i < batches.length; i += BEATS_CONCURRENCY) {
      await Promise.allSettled(batches.slice(i, i + BEATS_CONCURRENCY).map(runResumeBatch));
    }
  } catch (e) {
    console.warn('[plan] 细纲续跑异常（剩余章留待下次启动续跑）:', e?.message || e);
  }
  // 收尾判定：全部章有 beats 才清 KV；有遗留保留快照（下次启动继续）
  const remain = planChapters.map((c, i) => i + 1).filter((idx) => {
    const bt = beatsByIndex.get(idx);
    return !(Array.isArray(bt) && bt.length);
  }).length;
  if (remain === 0) {
    clearBeatsResume(novelId);
    console.log(`[plan] 细纲续跑完成：${planChapters.length}/${planChapters.length} 章`);
  } else {
    console.warn(`[plan] 细纲续跑后仍有 ${remain} 章缺 beats，快照保留待下次启动续跑`);
  }
  return true;
}

export { saveBeatsResume, clearBeatsResume, loadBeatsResume, listBeatsResume };

// v1.4.110：命名导出内部工具函数供测试使用
// v1.4.126：applyPlan 一并导出——方案重建的正文保留行为是丢章事故的核心防线，测试直接调用验证
export { chunkWholeText, compactPartialResults, applyPlan, savePartialDraftOnFailure, trigramSet, trigramJaccard, ideaDedupBlobOf, buildSkeletonBrief, buildSkeletonBriefLite };

// v1.5.7：FC 探测与精简工具指南供测试使用
// v1.5.11：反向探测（needs_full_guide）一并导出
export { managerSystemContext, getFCKnownModels, markFCModel, getNeedsFullGuideModels, markNeedsFullGuide, unmarkNeedsFullGuide, pickManagerTools, MANAGER_CORE_TOOLS, MANAGER_LOW_FREQ_RE, MANAGER_LOW_FREQ_TOOL_RE };
