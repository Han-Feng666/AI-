# User Instruction Memory

This file records user instructions, preferences, and teachings for reference in future interactions.

## Format

### User Instruction Entry
User instruction entries should follow this format:

[User Instruction Summary]
- Date: [YYYY-MM-DD]
- Context: [Mentioned scenario or time]
- Instructions:
  - [Content of user teaching or instruction, described line by line]

### Project Knowledge Entry
Entries discovered by the Agent during task execution should follow this format:

[Project Knowledge Summary]
- Date: [YYYY-MM-DD]
- Context: Discovered by Agent while performing [specific task description]
- Category: [Operations & Deployment|Build Methods|Testing Methods|Troubleshooting & Debugging|Workflow & Collaboration|Environment Configuration]
- Instructions:
  - [Specific knowledge points, described line by line]

## Deduplication Strategy
- Before adding a new entry, check for similar or identical instructions.
- If a duplicate is found, skip the new entry or merge it with the existing one.
- When merging, update the context or date information.
- This helps avoid redundant entries and keeps the memory file tidy.

## Entries

[Project Knowledge Summary]
- Date: 2026-08-05
- Context: Discovered by Agent while fixing the white-screen issue after installing the desktop app (Electron packaged build showed a blank window with no content)
- Category: Troubleshooting & Debugging
- Instructions:
  - White-screen root cause pattern: a Pinia options store with a `get xxx()` getter mistakenly placed inside the `actions` object (instead of `getters`) makes Pinia evaluate the getter during store setup, accessing state before initialization and throwing `TypeError: Cannot read properties of undefined`; this aborts app mount and produces a fully white window. See web/src/stores/settings.js (fixed by moving isConfigured to getters).
  - Verification flow for packaged builds in this repo: (1) build frontend with `cd web && npm run build`; (2) run `node scripts/prepare-deps.cjs` in desktop; (3) build `npx electron-builder --linux dir`; (4) run the packaged backend fork + BrowserWindow from `desktop/release/linux-unpacked/resources/server/index.js` under `xvfb-run` with `--no-sandbox`, then inspect `document.getElementById('app').innerHTML` — empty `<!---->` means Vue mount failed, non-empty `app-shell` means OK.
  - Packaged backend serves frontend from `resources/web/dist`; on Linux app data/logs live in `~/.config/ai-novel-studio-desktop/` (render.log records renderer console errors, server.log records backend).
  - Electron 37 `webContents` 'console-message' event now uses a single Event object argument (event.message / event.level / event.sourceId / event.lineNumber); the old 5-arg signature logs undefined and emits a deprecation warning.

[Project Knowledge Summary]
- Date: 2026-08-05
- Context: Discovered by Agent while rebuilding the Windows NSIS installer (electron-builder NSIS target failed with ERR_ELECTRON_BUILDER_CANNOT_EXECUTE)
- Category: Build Methods / Environment Configuration
- Instructions:
  - NSIS target on Linux requires a working 32-bit wine: electron-builder compiles a temp installer, runs it under wine to extract `__uninstaller.exe`, then embeds it. A ~143KB `Setup *.exe` in release/ means the build FAILED at uninstaller extraction (a complete installer embeds the app payload and is tens of MB).
  - On this environment the stock wine (wine-8.0) shipped without wine32. Fix: `dpkg --add-architecture i386 && apt-get update && apt-get install -y wine32:i386` (software-install class, allowed). Then `wineboot` crashed with `could not load kernel32.dll` until a fresh prefix was created: `export WINEPREFIX=/tmp/winefresh && wineboot --init` (takes 3-5 min; rundll32 setupapi stage is slow). The default `~/.wine` prefix was corrupted by the failed attempts and must be replaced.
  - electron-builder 26 `toolsets.wine: "1.0.1"` downloads a wine-11 bundle that is NOT usable on this system (only 36 DLLs; wineboot fails to load ntdll.dll/wineboot.exe c0000135). Do not use it — instead set `USE_SYSTEM_WINE=true` plus a healthy WINEPREFIX env when running `npx electron-builder --win nsis`.
  - Win NSIS build command that works here: `cd desktop && export WINEPREFIX=/tmp/winefresh USE_SYSTEM_WINE=true WINEDEBUG=-all && npx electron-builder --win nsis`. Verify by checking `release/AI小说工坊 Setup 1.0.0.exe` size (tens of MB) and that `release/win-unpacked/resources/web/dist/assets/` contains the fixed frontend hash.
  - Do NOT uninstall/upgrade the wine-11 toolset cache; simply avoid the `toolsets.wine` config.
  - Verified end-to-end with the packaged win-unpacked backend fork + BrowserWindow (renders app-shell, HTML len ~9117).

[Project Knowledge Summary]
- Date: 2026-08-05
- Context: Discovered by Agent while fixing 5 UX bugs in the AI novel studio desktop app (model auto-fetch, plan-generation param mixups, form state loss, collapsed panels unclickable, unusable AI chat)
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - "Like code tools" model picker pattern: frontend triggers a model auto-fetch on blur of Base URL / API Key (500ms debounce + dedupe) via `POST /api/settings/models`, which proxies `{baseUrl}/v1/models` and normalizes both OpenAI `data[]` and bare-array responses; the model select is dropdown-first with `filterable + allow-create` so manual entry remains a fallback. Empty API key must not send a blank `x-api-key` header.
  - Plan-generation param bug: SetupPanel form defaults must stay decoupled from the persisted novel (`planForm` ref synced from novel via watch with a `syncing` flag to prevent the auto-save watch from echoing back); auto-save drafts with a 600ms debounced deep watch calling `saveNovelSettings`; backend `/novels/:id/plan` reads body `chapterWordCount`/`targetChapters` first (`Number(x) || novel.chapter_word_count || 2000`), so the persisted values drive generation and are never overwritten by the LLM plan output.
  - extractJson (server/src/prompts.js) robustness: strips ```json fences, converts Chinese punctuation (，： “” ‘’) to ASCII, strips control chars, drops trailing commas, and falls back to single-quote→double-quote relaxation plus object/array slicing. Verified end-to-end against code-block-wrapped and mixed-quote weak-model JSON with a streamed mock LLM (SSE `/v1/chat/completions` on localhost) — pass. Bare unquoted string values (e.g. `genre: 玄幻`) are out of scope and stay unsupported.
  - Collapsed panel bug: `.left-col.collapsed`/`.right-col.collapsed` with `width:0; overflow:hidden` clips the toggle button so it becomes unclickable; keep `width:8px; overflow:visible` instead.
  - Windows packaging DNS fix: `getaddrinfo ENOTFOUND release-assets.githubusercontent.com` during electron-builder download is solved repo-side by `desktop/.npmrc` with `electron_mirror=https://npmmirror.com/mirrors/electron/` and `electron_builder_binaries_mirror=https://npmmirror.com/mirrors/electron-builder-binaries/`; rebuild happens on the user's Windows machine (F:\小说\workspace\desktop), not in this Linux env.

[Project Knowledge Summary]
- Date: 2026-08-05
- Context: Discovered by Agent while fixing "cannot auto-fetch available models" and "plan generation stuck at 构思世界观 then AI 返回格式异常" in the AI novel studio
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - Model-list endpoint bug: `POST /api/settings/models` must not blindly append `/v1/models`. Provider presets differ — openai/qwen/moonshot/ollama baseUrl already end in `/v1`, deepseek/zhipu do not. Blind append produced `https://…/v1/v1/models` → 404 → "获取可用模型列表失败". Fix: strip a trailing `/chat/completions`, then try `${root}/v1/models` and `${root}/models` in order (dedupe `/v1`), normalizing both `data[]`, bare-array, and `{models:[]}` shapes. Verify both a `/v1`-suffixed and non-suffixed baseUrl resolve.
  - Plan generation must be split into stages, because `NOVEL_PLAN_SYSTEM` asked for one JSON containing ALL chapters; with many target chapters (e.g. 446) the output exceeded maxTokens(8192) and the truncated JSON always failed `extractJson` → the "AI 返回格式异常，正在重试解析…" loop (retry truncates the same way). Fix in server/src/routes.js `/novels/:id/plan`: (1) skeleton stage via `PLAN_SKELETON_SYSTEM` (title/genre/world_view/outline/characters/relationships, no chapters), then (2) chapter batches of ≤30 via `PLAN_CHAPTERS_SYSTEM` using a `buildSkeletonBrief()` text snapshot, emitting granular `{type:'status'}` events per stage. `extractJson` (prompts.js) already tolerates code fences, Chinese punctuation, single quotes, trailing commas.
  - Frontend must surface progress: SetupPanel renders `store.busyLabel` (stage status) plus a scrollable `store.genStream` live view so users see "正在构思世界观、角色与剧情大纲…" and "正在规划章节 1-30…" instead of a frozen button; editor.js `generatePlan` forwards backend status→busyLabel and delta→genStream.
  - Settings.vue model auto-fetch triggers on both `@input` (debounced 600ms) and `@blur`; a failed/empty auto-fetch shows an inline `fetchError` banner under the model field instead of silently dropping, so users see the real HTTP reason.
  - Verification harness: mock OpenAI-compatible SSE server that branches on the user prompt ("请规划第 X 至第 Y 章" → chapter array; otherwise skeleton) proved 75 chapters = skeleton + 3 batches of 30/30/15 all parse and persist.

[Project Knowledge Summary]
- Date: 2026-08-05
- Context: Discovered by Agent while validating real LLM gateway (tokenrhythm.studio, model deepseek-v4-flash) and adding usability features ("目标章节数" ambiguity, left nav stats)
- Category: Troubleshooting & Debugging / Build Methods / Workflow
- Instructions:
  - extractJson brittle against English DOUBLE QUOTES used inside Chinese string values (e.g. `"名为"灰烬之灾"的"`): PLAN_SKELETON_SYSTEM itself contains English-quote examples (line 108 "XX之X""XXX录") that induce models to emit unescaped `"` inside string values, breaking JSON.parse. Fix: in server/src/prompts.js extractJson, drop the old `.replace(/“|”/g, '"')` and `.replace(/‘|’/g, "'")` (they turn LEGAL Chinese quotes into bare English quotes and CAUSE damage); instead normalize only `,`/`:` punctuation, then repair English quote pairs INSIDE Chinese context via a regex whose anchor/-lookahead are Chinese chars/Chinese punctuation (NOT `\s` or `,`/`:` — those match JSON structure like `"desc": "..."` and would destroy field-value quotes). Working pattern: `.replace(/([\u4e00-\u9fff。；、！？…（）“”「」])["']([^"'\n]{1,40}?)["'](?=[\u4e00-\u9fff。；、！？…（）“”「」])/g, '$1“$2”')`. Regression: 5/5 OK on real gateway; mock still 45/45.
  - tokenrhythm.studio is an OpenAI-compatible 中转站 carrying reasoning models (deepseek-v4-flash delivers a `reasoning_content` field +_SEP_ usage chunks where `choices[0].delta.content` may be empty for many chunks); llm.js consumeStream already tolerates empty-content/usage chunks with optional chaining, no change needed to support it. Each plan stage with reasoning model needs generous maxTokens (8192 default is fine), but a tiny test max_tokens=200 yields empty content (consumed by reasoning) — do not use for validation.
  - "目标章节数" is genuinely ambiguous: it means FULL-BOOK total chapter count (AI generates a complete chapter outline up to that number in the plan stage; chapters are created as "planned" then written one by one). Frontend fields renamed to "全本总章数" in both SetupPanel.vue and Home.vue create-dialog, with a tooltip explaining "AI will first plan the complete chapter outline of the whole book". Backend target_chapters semantics unchanged.
  - Left nav (NavBar.vue, 92px icon rail) anchors work via store.setWorkspace(id); added a "统计" (stats) item mapped to a new StatsPanel.vue in the center workspace-pane (Editor.vue v-else-if). Stats are computed purely from existing store state (totalWords getter, chapters, novel, characters, foreshadowings): no new backend endpoints. Editor.vue workspace dispatch must keep adding new ids in the v-else-if chain.

[Project Knowledge Summary]
- Date: 2026-08-05
- Context: Discovered by Agent while auto-compressing novel context so authors no longer need to decide when to compress manually
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - Auto-compress design (server/src/lib.js `shouldAutoCompress(novel, config, recentChars)` pure fn + routes.js `compressNovelContext(novel, config, {send,ctrl})` shared helper): trigger when `autoCompress===true` AND `context_compressed!==1` AND recent-3-chapters char count ≥ `max(4096, (contextBudget - maxTokens - 4096)) * compressThreshold * 1.5`. Default threshold 0.5 → chars budget ~15360 with ctx 32768/maxTok 8192 (~8 chapters at 2000 chars/ch, ~4 at 4000). After first compress sets `context_compressed=1` + `compressed_upto_chapter=N`; subsequent compresses use the INCREMENTAL path (every 5 new chapters), unchanged. Manual `/compress` route + Editor button coexist with the auto path.
  - The auto-compress block lives at the END of generateChapter (after summary/key-moments/foreshadowing writes), so it sees fresh `word_count`s; it calls shouldAutoCompress with recent3 chars summed from `chapters` then invokes `compressNovelContext` and emits `{type:'status',message:'上下文已自动压缩为故事简报，后续生成将更省 tokens'}` on success. Settings row: `autoCompress` switch + `compressThreshold` number (0.2–0.9) in Settings.vue; persisted via the existing `llm_config` blob (no new columns).
  - Mock LLM branch routing gotcha: when simulating multi-stage novel generation, route by the SYSTEM prompt identity (e.g. `sys.includes('中文小说作者')` for body, `sys.includes('剧情规划师')` for chapters, `sys.includes('创作主编')` for skeleton) — routing by user-prompt keywords breaks because body-stage user prompts are long (13k chars) and also contain "伏笔"/"关键剧情" bait from injected kmBlock/foresBlock, causing the wrong else-if to fire and returning a 5-char "本章梗概。" that gets persisted as chapter content. The end-to-end PASS proves context_compressed==1, compressed_upto_chapter==3, and the SSE status sequence includes "已写章节较多，正在自动压缩上下文… → 正在压缩 N 章内容… → 上下文已自动压缩为故事简报".

[Project Knowledge Summary]
- Date: 2026-08-06
- Context: Discovered by Agent while executing the spec at .monkeycode/specs/stability-and-manager-rewrite/ (multi-book parallel + plan versioning + Manager tool-use + cross-book linkage rewrite). Phase 1-4 done, Phase 5-11 pending.
- Category: Build Methods / Workflow / Troubleshooting & Debugging
- Instructions:
  - Job-ification (server/src/jobs.js): createJob(novelId, stage, params)/updateJob(id, patch {status,progress,word_count,stream_cursor,error,result_ref})/getJob/listJobsByNovel/getActiveJobByNovel/listActiveJobs/tryCreateJob (returns `{conflict:true, jobId}` if a running job for same novel+stage exists — Phase 2 routes return 409 on conflict). Memory `subscribeJobEvents(cb)` pub/sub drives GET /jobs/stream SSE (multi-book single-connection broadcast). Jobs are durable across client disconnects: client reconnecting calls `GET /novels/:id/job` → restore busy/busyLabel/genStream from `status='running'`. routes.js keeps local `runLLMStream` (defined inline at routes.js:161, NOT exported — don't try to import from llm.js).
  - Plan versioning (server/src/planVersions.js): revise route writes candidate snapshot to `plan_versions` (kind='revise', accepted=0) and DOES NOT call applyPlan; user must `POST /novels/:id/plan/versions/:vid/accept` which calls applyPlan + sets accepted=1 + appends plan_change_log. `rollback` only allows accepted=1 versions. `getLatestPending` returns most recent accepted=0; SetupPanel (Phase 7) is supposed to show a "上次有 1 个待采纳方案" banner. Plan draft form persists to `plan_drafts` via PUT/GET /novels/:id/plan/draft.
  - PLAN_REVISE_SYSTEM (prompts.js) injects an immutable anchor in revise user prompt listing current `characters[].name` and chapter titles; the system prompt says names/章节标题 MUST stay unless user feedback explicitly mentions them — kills the "AI 改着改着主角改名/主线错位" symptom. revise also removed the old `chat retry → extractJson(plan2)` infinite loop: parse-fail now returns error + raw output once, leaving old plan intact.
  - Store multi-book parallel (web/src/stores/editor.js): added internal `_slices: Map<novelId, slice>` + `_persistentFields` list + `_saveSlice/_loadSlice` + new `switchTo(id)` action (saves current top-level slice to map by novelId, loads target slice into top-level state; loadNovel still works but Editor.vue onMounted + watch(novelId) now call `switchTo` so切书时旧 novel 的 busy/genStream/chat 不被复用顶层覆盖). `syncJobState()` calls api.getActiveJob on load to restore busy state after refresh/切回. Top-level state fields (`store.novel/store.busy`…) remain as View of active slice — 190+ existing call sites kept unchanged.
  - Home.vue job badge: `activeJobs: {}` ref keyed by novel_id polled from `api.listActiveJobs()` every 4s; `.job-badge` overlay with pulse dot on `.cover` shows "正在生成方案/正在写章节…". This is the visible proof of multi-book background parallelism on the书架.
  - Phase 5-11 pending per tasklist.md: tool-use `/manager/chat` route + tools.js registry + pending_tool_calls auth gate + Manager store + ChatPanel rewrite + SetupPanel version diff UI + 图自绘 SVG (relationship_nodes coords persist) + StyleImportDropzone + length_class 短/中/长 + GENRES/PRESET_STYLES 扩展 + shared_characters upgrade/introduce + workspaceEventBus + final Windows pack.

[Project Knowledge Summary]
- Date: 2026-08-06
- Context: Discovered by Agent while building Phase 6-10 front-end (manager store / SetupPanel diff / SVG repo graph / style dnd / event bus)
- Category: Build Methods / Workflow & Collaboration / Environment Configuration
- Instructions:
  - Phase 6：前端 `stores/manager.js` 创建，独立于 editor store —— ChatPanel 不再被 `store.busy` 阻塞（REQ-04），工作区 AI 工作时仍可对话。store state {messages, pendingToolCalls, busy, replyStream, loadedNovelId} + actions {load, send, authorize, reject, clearLocal}。actions.send 走非流 API `/manager/chat` 一次返回 reply + pendingToolCalls, scene: ChatPanel `quickPrompts` 数组 + 回车/Ctrl+Enter 发送模式（`settings.managerSendBy` ∈ {enter, ctrlEnter}）后端透传存 settings 表 `manager_send_by`.
  - Phase 7：SetupPanel 增加"待采纳横幅" + "diff 对话框" + "历史版本抽屉"。editor store 接受 `pendingVersion`（id/versionNo/feedback/snapshot/createdAt）—— revise 路由现在返回 `{data: {version}}` 而非直接落库——前端 SetupPanel 显示 `diffs` (title/genre/world_view/outline 双栏对照，红/绿区域) + 角色/章节新增/移除 pills。`acceptPendingVersion()` 调 `/api/plan/versions/:vid/accept` → 后端 applyPlan 落库；`rollbackToVersion(versionId)` 调 `/api/plan/versions/:vid/rollback` 只允许 `v.accepted` 的版本回滚。
  - Phase 8：`RelationshipPanel.vue` 完全重写——抛弃 echarts（Editor.js chunk 从 1.1MB 降到 95KB，节省 900KB），改为自绘 SVG：`<svg viewBox=0 0 600 380>` + `<g transform=translate scale>` viewport 缩放 + `<circle>` 节点可拖拽 + 滚轮缩放 + 空白平移。后端新增 3 路由 `GET /novels/:id/relationship-nodes`、`PUT /novels/:id/relationship-nodes/:cid` (单点更新)、`PUT /novels/:id/relationship-nodes` (批量) —— 坐标存在 plan_versions 表的 `relationship_nodes` 子表（id/novel_id/character_id/x/y + UNIQUE constraint）。前端拖动节点 mouseup 后自动 `saveRelNode(novelId, cid, x, y)` 持久化。
  - Phase 9：`utils/format.js` 重拳调整 GENRES (50+ 选项) + PRESET_STYLES (35 选项含"老白文""二次元中二味""方言口语化"等) + 新增 LENGTH_CLASSES [{key:short/medium/long, label:短篇/中篇/长篇, chapterWordCount,targetChapters}]。SetupPanel 显示 3 个长度单选卡片（短篇/中篇/长篇连载），点击把 chapterWordCount/targetChapters 推荐值写入表单。后端 plan 路由 + saveNovels 路由 (PUT /novels/:id) 都接收 lengthClass/length_class 字段，UPDATE novels 长度列 (Phase 1 已 `ensureColumn('novels','length_class')`)。"创作风格"区改为可拖到目标区：拖动预置 tag (draggable=true, setData text/style-preset) 到 `<div class=style-target @drop>`，drop 处理 push 数组允许双击×移除；点击 tag 也可加入。
  - Phase 10：`utils/workspaceEventBus.js` ESM 单例 emitter，事件类型 'novel:planGenerated' / 'novel:planAccepted' / 'novel:outlineUpdated' / 'novel:characterUpdated' / 'novel:chapterGenerated' / 'novel:reviseRequested' / 'novel:generateChapterRequested'。editor store generatePlan/acceptPendingVersion/rollbackToVersion 各发对应事件；manager store authorize 完成时根据工具名发 outlineUpdated / characterUpdated / reviseRequested / generateChapterRequested；ChatPanel.vue onMounted 订阅 outlineUpdated/characterUpdated emit 后调 editor.refresh() — Manager 决定改大纲后 SetupPanel 自动同步不需要用户手动刷新。
  - Windows 打包：本环境 Linux 可交叉打包 Windows NSIS 安装包（见下方案，已实测成功），无需用户在本机执行。若确需在用户 Windows 本机重建（F:\小说\workspace\desktop）：(1) 同步代码 (pull repo + 把 web/dist 拷到 electron resources/app 或直接 `pnpm install && pnpm build && pnpm run dist:win`)；(2) `cd desktop && yarn install`；(3) `cd ../web && npm install && npm run build`；(4) `cd ../desktop && yarn electron:build`。(3) 必须先做完，否则 desktop packager 拿不到 dist。e2e mock-ac 在 /tmp/opencode/mock-ac.js 永久可用。


[Project Knowledge Summary]
- Date: 2026-08-06
- Context: Discovered by Agent while building Manager tool-use route (Phase 5 of stability-and-manager-rewrite spec)
- Category: Build Methods / Troubleshooting & Debugging
- Instructions:
  - llm.js `chat()` signature extended: now accepts `tools` (openai fn array) + `toolChoice`, and returns `{content, finishReason, toolCalls: [{id, name, args}]}`. Only NON-STREAM calls should pass tools — streaming tool_call delta handling is deferred (Manager uses non-stream). Trim-messages the budget normally. Same `runLLMStream` inline at routes.js:161 still does streaming + does NOT support tool_calls; Plan/revise/generateChapter continue using it.
  - tools.js exports `toolRegistry` mapping name→{needsAuth, schema, executor}; 7 tools (get_novel_progress, list_shared_characters, introduce_shared_character, update_outline, update_character, request_revise, request_generate_chapter). `getToolSchemas()` returns OpenAI-shape array. update_character executor同步回写 shared_characters 表（避免分叉）via `c.shared_id` foreign key列（Phase 1 已加 `shared_id`）.
  - /manager/chat flow: insert user → fetch recent manager_messages (filtered by current novel_id OR NULL for cross-book) → call chat(,tools) → for each tool_call: read-class executor runs directly + persisted as manager_messages role='tool' (tool_call_id intact); write-class generates randomUUID callId + INSERT INTO pending_tool_calls(status='pending') + pushes pending → IF any pending: return {reply, pendingToolCalls} (frontend shows auth bar); ELSE (all read) → second non-stream chat WITHOUT tools → LLM gives final answer → persist + return.
  - POST /manager/tool/:callId/authorize → run executor(args) → UPDATE pending_tool_calls status='done' result=JSON → INSERT manager_messages role='tool' tool_call_id=callId content=result. POST /reject → status='rejected' + manager_messages role='tool' content=`{rejected:true}`. Both paths let LLM see the outcome in next turn (history includes role='tool' rows with tool_call_id carried forward).
  - Mock LLM testing gotcha: when simulating multi-turn tool-use, the mock must read user content from `messages.findLast(role='user')` NOT `find(role==='user')` — find() returns the FIRST user message ever inserted into history, so subsequent calls match stale prompts (kept returning "查一下进度" branch when sending "改大纲"). Fixed in mock-ac.js line 26-27 via `findLast?.(...) ?? filter().pop()`. Real LLM providers don't have this gotcha (they read the latest message).
  - End-to-end PASS: read class (get_novel_progress) → manager_messages has 1 role='tool' row with title/status/chapterCount → reply "操作已执行". Write class (update_outline) → pendingToolCalls returned → authorize → novel.outline updated to "新的剧情大纲：英雄觉醒" in DB → manager_messages gets role='tool' content=`{ok:true,title}`. reject → status='rejected' + tool history shows {rejected:true}. Verified novel id=1 row outline 列真实写入.
  - Phase 6 pending: 前端 manager store + ChatPanel 行动卡片 + 解耦 store.busy 阻塞 + Enter/Ctrl+Enter send 选项. Phase 7 SetupPanel diff/采纳 UI. Phase 8 自绘 SVG 关系网. Phase 9 StyleImportDropzone + length_class + GENRES 扩展 + shared_characters upgrade path 后端 endpoints. Phase 10 workspaceEventBus. Phase 11 windows pack.

[Project Knowledge Summary]
- Date: 2026-08-07
- Context: Discovered by Agent while implementing P0-P3 long-form memory infrastructure
- Category: Build Methods / Architecture
- Instructions:
  - 7 张新表在 db.js DDL 区（shared_characters 表后）：chapter_summaries(level 0-3 分层摘要) / chapter_chunks(RAG 分块) / novel_facts(结构化事实+版本链 superseded_by) / character_timeline(角色变化) / style_drift_log(文笔漂移) / novel_timeline(故事时间线). foreshadowings 加 ensureColumn expected_recall_chapter.
  - memory.js 核心模块：saveChapterSummary / buildHierarchicalContext(近5章用L0→更远用L1节→L2卷→L3部) / compressSummaryLevel(每5章触发L1压缩/25章L2/100章L3) / saveFact+checkFactConflicts(同subject+key变更时旧值superseded) / formatFactsBlock / saveCharacterChange / formatTimelineBlock / detectStyleDrift(LLM对比早期vs最近章节文风0-1分) / saveTimelineEvent / formatTimelineSummary / buildEnhancedMemoryBlock(组合全部记忆块注入context).
  - rag.js 纯JS TF-IDF检索：tokenize(中文2-gram+单字) / buildTfIdf(IDF+归一化向量) / cosineSim / storeChunks(按段落~500字分块+提取高频2-gram关键词) / retrieveRelevant(query top-K) / formatRagBlock. 无外部embedding API依赖.
  - routes.js 章节生成路由集成点：生成前(profileBlock后)注入 enhancedMemBlock + ragBlock；生成后(character profile更新后)依次执行 P0-1 saveChapterSummary+compressSummariesIfNeeded / P0-2 storeChunks / P1-1 fact抽取+冲突检测 / P1-2 char变化抽取 / P2-1 伏笔回收预测 / P2-2 detectStyleDrift(每10章) / P3 时间线抽取. 全部 try-catch 不阻塞.
  - 新增6个查询API：GET /novels/:id/summaries /facts /character-timeline /style-drift /timeline /enhanced-memory + POST /rag-search.
  - prompts.js 新增5个提取提示词：FACT_EXTRACT_SYSTEM / CHAR_CHANGE_EXTRACT_SYSTEM / FORESHADOW_RECALL_PREDICT_SYSTEM / TIMELINE_EXTRACT_SYSTEM / HIERARCHICAL_SUMMARY_SYSTEM.
  - e2e验证：glm-5.2生成第11章718字→chapter_summaries 6条+chapter_chunks 2章+novel_facts 2条+character_timeline 9条(7条来自ch11真实抽取)+novel_timeline 3条(1条来自ch11). ch12增强记忆块1075字含分层摘要+硬事实+角色变化+故事时间线.

[Project Knowledge Summary]
- Date: 2026-08-07
- Context: Discovered by Agent while implementing quality enhancement + cross-model consistency
- Category: Build Methods / Troubleshooting & Debugging / Architecture
- Instructions:
  - glm-5.2 是思考模型，默认生成 reasoning_content（思考 token），会吞掉 max_tokens。thinking:{type:'disabled'} 和 enable_thinking:false 都无法关闭。修复：llm.js chat() 函数在非流式响应中检测 content=='' && finishReason=='length' && effectiveMax<4000 时，自动用 max(4000, effectiveMax*4) 重试一次。流式调用不受影响（streaming delta 包含 content）。
  - 质量增强架构（3层防 AI 味 + 跨模型一致性）：
    1) 生成前注入：ANTI_AI_STYLE 铁律(强化版，含具体好/坏示例) + 小说宪法(novels.constitution, 每20章重建) + 角色语音档案(character_voices表, 每章提取) + 跨模型一致性铁律("无论你是哪个模型，必须匹配本作文风基准")。buildChapterSystem 现接受 opts={constitution, characterVoices}。
    2) 强制质量门（不再依赖 config.autoPolish）：生成后先 runDetection → score>30 或黑名单命中才 iteratePolish → 达标为止。ch12=15分通过，ch13=0分满分。
    3) 生成后校验：角色语音提取(CHARACTER_VOICE_EXTRACT_SYSTEM) + 剧情一致性校验(PLOT_CONSISTENCY_CHECK_SYSTEM, 检查角色/事实/时间/伏笔/知识边界5维度)。
  - 新增表/列：character_voices(novel_id+character_name UNIQUE, speech_pattern/vocabulary/catchphrases/tone/updated_chapter) + novels.constitution(ensureColumn)。
  - 新增提示词：CHARACTER_VOICE_EXTRACT_SYSTEM / PLOT_CONSISTENCY_CHECK_SYSTEM / NOVEL_CONSTITUTION_BUILD_SYSTEM(输出角色铁律/世界铁律/剧情铁律/风格铁律4板块)。
  - memory.js 新增函数：saveCharacterVoice(ON CONFLICT upsert) / getCharacterVoices / formatCharacterVoices / getConstitution / buildConstitution(从characters+facts+keyMoments+foreshadowings+voices合成) / checkPlotConsistency(5维度校验)。
  - 角色语音跨章一致：林风 ch12="极简短/单字回应/沉默寡言" → ch13="几乎不开口/仅以单字应答/沉默寡言"（一致更新）。周老六 ch12="短句连珠/粗直老辣" → ch13="短句为主/祈使句/老江湖"（一致更新）。新角色老船夫自动提取="极简/一问一答/不寒暄"。

[Project Knowledge Summary]
- Date: 2026-08-13
- Context: Discovered by Agent while enhancing plan-generation continuity + chapter writing tone control
- Category: Build Methods / Architecture
- Instructions:
  - 方案生成批次连续性：批量规划章节时把上一批末尾 6 章的概要作为「【前情】」注入下一批 user prompt，防止批次间剧情脱节/重复。`routes.js` plan 路由 while 循环内 prevTail = allChapters.slice(-6)。
  - 章节 emotion/arc_hint 字段全链路：chapters 表 ensureColumn 加 emotion/arc_hint 列；PLAN_CHAPTERS_SYSTEM 要求 emotion 具体到开收场情绪、arc_hint 点明弧线+伏笔；applyPlan 落库时写入；章节创作时若 existing.emotion/arc_hint 存在则注入 userPrompt「本章情绪基调/本章推进的剧情线」。NOVEL_PLAN_SYSTEM 与 PLAN_REVISE_SYSTEM 的章节结构也含 emotion/arc_hint（修订时 story_arcs 字段加入输出结构防丢）。
  - 新增 AI 味检测维度（lib.js）：scanSentenceOpeners（连续≥5句同开头、全章句首同字占比>45%）与 scanTransitionOveruse（转折连词全文≥12处、于是/然后+人称≥8处），已挂入 scanAiPatterns。ANTI_AI_STYLE 新增第12/13条铁律（句首单调、转折连词堆砌），AI_DETECT_SYSTEM 检测类别扩展到 13 类。
  - 剧情逻辑修复：CHAPTER_SYSTEM 新增【剧情逻辑自洽】铁律（关系建立过程/异常反应/因果链/时空/力量体系/设定一致/信息边界）；PLOT_CONSISTENCY_CHECK_SYSTEM 从 5 维扩展到 10 维（新增因果/关系/反应/空间/力量逻辑）；新增 PLOT_FIX_SYSTEM + iteratePlotFix 修复循环，检测到 major_issues 时自动修复章节内容并复检落库。
  - 打包版本号规则：package.json 里的 version 字段（desktop/package.json 和 server/package.json），每次打包前递增。当前 1.0.0，下一个 1.0.1，满十进一（1.0.10 → 1.1.0）。两个 package.json 的版本号要同步。
  - 第三轮全面增强（写作/方案/剧情细节）：
    - 场景节拍接入章节生成：生成正文前调用 CHAPTER_BEAT_SYSTEM 拆解 3-6 个 beat（scene/location/characters/action/sensory_detail/purpose/tone），强格式化为【本章场景规划】注入 userPrompt。beats 失败 try-catch 降级不阻塞。
    - 章节 hook 字段全链路：chapters 表新增 hook 列；PLAN_CHAPTERS_SYSTEM/NOVEL_PLAN_SYSTEM/PLAN_REVISE_SYSTEM 章节结构含 hook（本章结尾钩子，具体到物/人/事件）；applyPlan 落库；章节创作 prompt 注入"本章结尾钩子"，CHAPTER_SYSTEM 第 17 条要求 hook 落实到具体画面、第 18 条要求每章至少 1 个记忆点画面。
    - cleanAiText 新增规则：相邻重复字清理（他他/了了/的的等，紧跟中文后续才收拢，避开嘿嘿/哈哈拟声）+ 中文字间多余半角空格清除。
  - 第四轮全面增强（写作去AI味 + 改编多方案）：
    - ANTI_AI_STYLE 扩到 15 条：新增"不要每一帧都写满"（省略伸手-够到-端起的中间步骤）、"句尾'了'/'着'过载"、"对话标签别花式代替（真人多用'他说''她说'）"。AI_DETECT_SYSTEM 同步扩到 15 类。
    - lib.js 新增 scanVerboseFrames：动作逐帧扫描（连续≥4个短动作句）+ 句尾"了"过载（>35%句子以"了"结尾），已挂入 scanAiPatterns。
    - 改编多方案：ADAPTATION_PLAN_SYSTEM 改为一次生成 3 个方案（minimal稳健/bold大胆/fresh焕新，各有 intent_summary/approach/global_notes/chapters）；adaptation_jobs 表新增 plans 字段（JSON 数组）；新增 POST /adaptation/select-plan 接口把选中方案写入 job.plan 供逐章改编；GET /adaptation 兼容返回。前端 AdaptDialog 加多方案卡片选择 UI；Editor.vue 支持 /novel/:id?adapt=1 自动弹窗询问是否改编；Home.vue 导入完成后跳转带 ?adapt=1。

[User Instruction Summary]
- Date: 2026-08-13
- Context: 用户提供「网文标点强制规范」，要求所有小说生成遵循
- Instructions:
  - 网文标点规范（必须强制应用到所有正文生成/润色/修复）：
    1. 连贯的同一段心理/动作/对话用逗号衔接，不得用句号切短句；只有完整语义结束、场景切换、想法彻底终止才用句号（"他抬起头，目光望向远处" 而非 "他抬起头。目光望向远处。"）
    2. 禁止连续三句以上超短独立陈述句句号连发（"他走了。她来了。天亮了。"）
    3. 对话标点：动作前置"他低声道：'xxx。'"；动作穿插"'xxx，'他笑了笑，'xxx。'"；禁止对话标签后又用句号切开动作
    4. 分号能不用就不用，一律优先逗号；省略号只用"……"
    5. 禁止大量短句一句号一行（碎片化排版）
  - 落地位置：ANTI_AI_STYLE 第16/17/18条、AI_DETECT_SYSTEM 检测维度扩到17类（第16/17类）、POLISH_SYSTEM 第6条、PLOT_FIX_SYSTEM 内嵌铁律第5条、lib.js scanAiPunctuation（句号过度切割+分号滥用检测）、cleanAiText 规则7（"动作短句。身体部位短语"改逗号衔接，保守不误伤对话/真实收尾）。

[User Instruction Summary]
- Date: 2026-08-13
- Context: 用户提供「硬性写作约束 + 人物逻辑硬性规则」，要求不可违反
- Instructions:
  - 硬性写作约束（6条）：①不凭空创造没铺垫的人物/宝物/奇遇/冲突，突发剧情须有伏笔；②角色行动符合人设/实力/处境，禁止行为前后矛盾；③禁止开辟与主线无关的新支线；④不强行造无逻辑反转，冲突循序渐进；⑤不清楚前文信息时不脑补设定，维持现状；⑥不随意结束/开启恩怨与势力斗争，重大转折循序渐进。
  - 人物逻辑硬性规则（5条）：①角色认知局限，无上帝视角，不知道的事会有疑问；②初次相遇必带生疏警惕，禁止初识就如老友；③遇到反常现象（深夜闯入等）第一反应是疑惑/警惕/主动发问；④剧情承接上一章结尾事态，重大互动须有过渡铺垫；⑤所有行动对话贴合身份处境，杜绝脱离常识的无脑反应。
   - 落地位置：CHAPTER_SYSTEM 新增【硬性写作约束】(23-27条) 与【人物逻辑硬性规则】(28-32条)，以及流程要求第8条"硬性约束执行检查"；PLOT_CONSISTENCY_CHECK_SYSTEM 检测维度扩到14类（新增 invention凭空创造/side_plot无关支线/abrupt_turn越级转折/assumption脑补设定）；PLOT_FIX_SYSTEM 修法对照表补齐这4类修法。

[Project Knowledge Summary]
- Date: 2026-09-05
- Context: 持续增强小说生成质量，让文笔更自然、逻辑更严密
- Category: Build Methods / Quality Enhancement
- Instructions:
  - 质量门加严：
    1. AI_SCORE_PASS_DEFAULT 15→10（更严格的达标阈值）
    2. AI_MAX_ROUNDS 3→4（增加润色迭代轮数）
    3. MAX_AUTO_REGENERATE 2→3（增加整章重生成次数）
  - 章节创作提示词增强：
    1. CHAPTER_SYSTEM 新增 12 条"拒绝"规则：形容词堆叠、情绪标签化、对话修饰语堆叠、心理活动长篇、句式重复、副词堆砌、空泛搭配、时间套话、场景无锚点、收尾升华
    2. CHAPTER_BEAT_SYSTEM 新增：场景地点与剧情逻辑一致、时间递进、角色行为符合常理
  - 润色系统增强：
    1. POLISH_SYSTEM 新增 6 条：心理活动克制、情绪外化、叙述留白、口语化停顿、场景锚定、收尾不升华
    2. WRITING_QUALITY_SYSTEM 新增 3 个维度：情感表达、场景构建、段落节奏
  - AI 检测系统增强：
    1. AI_DETECT_SYSTEM 新增 6 类：程度副词堆砌、空泛形容词套用、时间套话、场景元素错位、角色行为违背常理、对话修饰语堆叠
    2. ANTI_AI_STYLE 黑名单扩展至 200+ 高频词
  - 重生成优化：
    1. 因 AI 味/文笔生硬被拒时，强化首稿人味要求
    2. regenNote 区分 idx===1 的情况

[Project Knowledge Summary]
- Date: 2026-09-05
- Context: 全面审计代码并修复潜在问题 + 增强小说生成质量
- Category: Troubleshooting / Build Methods / Architecture
- Instructions:
  - 高危修复：
    1. longestCommonSubstring 完整 DP 矩阵（50000×50000 ≈ 20GB OOM）→ 改为滚动数组
    2. SSE keepalive 定时器异常循环 → 异常时调用 stopKeepalive
  - 中危修复：
    1. 新增 escapePromptInput 函数，转义用户输入中的【】──防止 prompt injection
    2. 前端 _abortHandlers Map 独立存储 abort 函数，避免 Pinia 序列化问题
    3. saveGenDraft/clearGenDraft 使用 originId 防止切书后草稿写入错误小说
    4. saveSamples/saveStyleSlices 使用事务包裹确保数据完整性
    5. tryCreateJob 时区问题：SQLite 本地时间字符串不加 Z 解析
    6. llm.js onDelta 回调异常时终止流并抛出，避免静默中断
    7. llm.js retryMax 限制为模型上下文窗口 80%，避免超限 400
    8. getKnowledgeByGenres LIKE 通配符转义防止非预期匹配
  - 质量增强：
    1. ANTI_AI_STYLE 黑名单扩展：新增动词类/神态类/修饰类共 200+ 高频词
    2. 新增 scanClauseMonotony（句式单调检测）、scanAdverbStack（副词堆叠检测）、scanEmptyAdjective（空泛形容词检测）
    3. POLISH_SYSTEM 新增 5 条改写要求：句式多样化、副词克制、空泛形容词替换、对话自然化、段落节奏
    4. 行为逻辑检测新增：普通人做出超能力行为、外行做出专业级的事、活人出现在不该出现的地方
    5. scanSceneElementMismatch 扩展：增加太平间/停尸房/火化炉等场景，增加 bridge 词
    6. regenNote 区分 idx===1 的情况：明确提示"本章是全书第一章，不得从上一章结尾续写"

[Project Knowledge Summary]
- Date: 2026-09-05
- Context: 用户反馈「风格库和知识学习库导入小说经常失败，生成创作方案有时候也会失败」
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - 风格库/知识库导入失败根因：
    1. `chunkWholeText` 分块过大（min 50K 字/块），单块 LLM 分析容易超时或返回截断
    2. `analyzeChunksRateLimited` 在 LLM 返回非 JSON 时静默丢块，导致全部块失败时抛「所有块分析均失败」
    3. `tagSlicesRateLimited` 计数逻辑错误：JSON 解析失败时既设了 fallback 又计为 failed
  - 创作方案生成失败根因：
    1. 预算裁剪 `sysContent.slice(0, ...)` 可能截断 UTF-8 多字节字符中间，导致系统提示词乱码，模型无法解析
    2. 新增的 conceptRule 增加了 userPrompt 长度，加剧了截断风险
  - 修复方案：
    1. `chunkWholeText`: minChunkSize 50K→15K，maxChunks 50→80，减少单块大小
    2. `analyzeChunksRateLimited`: JSON 解析失败时重试（最多 4 次），不再静默丢块
    3. `tagSlicesRateLimited`: 重写计数逻辑，每批结束后统一统计 tagged/failed
    4. 新增 `safeTruncateUtf8` 函数，避免截断 UTF-8 字符
    5. 预算裁剪改用 `safeTruncateUtf8` 替代 `sysContent.slice`

[Project Knowledge Summary]
- Date: 2026-08-13
- Context: Bug — 用户反馈「AI 管家显示触发重写但实际没有重写」
- Category: Troubleshooting & Debugging
- Instructions:
  - root cause：manager store authorize() 授权 request_revise/request_generate_chapter 后只 emit workspaceEventBus 事件『novel:reviseRequested』/『novel:generateChapterRequested』，但**没有任何组件监听这两个事件**（ChatPanel 只监听了 outlineUpdated/characterUpdated，仅做 editor.refresh）。后端 request_revise/request_generate_chapter 的 executor 也只返回 hint、不真正触发 Job。
  - 修复：ChatPanel.vue 新增 unsubRevise/unsubGen 两个事件监听，收到后调用 editor.revisePlan(feedback)/editor.generateChapter({mode:'next'}) 真正触发 SSE 重写任务；目标 novel 与当前打开不一致时先 ElMessageBox 确认并 editor.switchTo(target)；novel_id 缺省时回退当前书；editor.busy 时提示稍后。onBeforeUnmount 需同时注销这两个订阅。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈「切换/添加多个大模型要手动输入太麻烦」—— 多模型添加对话框原先纯手填 Base URL/模型名
- Category: Build Methods / UI
- Instructions:
  - Settings.vue 多模型对话框（showModelDialog）原有唯一入口 openAddModel/openEditModel，配置全靠手动输入 baseUrl/model。
  - 增强：在对话框顶部加「服务商预设下拉」（复用 PROVIDERS 常量：openai/deepseek/moonshot/qwen/zhipu/ollama/custom），选中自动填充 baseUrl+provider+默认 model；加「从默认主力复制」按钮（copyFromMain 把 store.llm_config 带入）；加「拉取模型」按钮 + 输入时防抖自动拉取（fetchMMModels → api.fetchModels，Ollama 免 Key 也可拉）；模型名输入框在有拉取结果时切换为 filterable el-select。新增样式 .mm-quick-bar/.mm-model-row。
  - 后端无需改动（/settings/models 已存在）。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈「设置页内容全挤左边、右边空、文字重叠」，且上下文长度上限 197K 太少
- Category: Troubleshooting & Debugging / UI
- Instructions:
  - 设置页布局根因：.settings-page 无容器样式（卡片靠左留白），.settings-card 固定 max-width:720px；.two-col 用写死 grid 1fr 1fr 在窄容器挤压文字重叠；.polish-switch/.model-row/.mm-quick-bar 等 flex 不换行；多处 el-form 内联 max-width:640px；.tips-card max-width:720px；.field-tip 负 margin -8px 上顶叠加。
  - 修复：Settings.vue 新增 .settings-page{max-width:1080px;margin:0 auto;width:100%} 居中容器；.settings-card/.tips-card 改 width:100%+box-sizing；.two-col 改 repeat(auto-fit,minmax(280px,1fr))；移除三处 el-form 的 max-width:640px；polish-switch/model-row/mm-quick-bar/mm-model-row/actions/preset-bar 加 flex-wrap；.polish-tip 加 flex:1+min-width:200px；.field-tip 负 margin 改 -2px。
  - 上下文长度选项扩到 2M：两处 el-select（单模型 + 多模型对话框）选项数组 [8192,16384,32768,65536,131072,196608,262144,393216,524288,786432,1048576,1572864,2097152]。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户希望「根据当前大模型自动获取最高的上下文长度」，避免手动选
- Category: Build Methods / UI
- Instructions:
  - 后端 /settings/models 只返回模型 id 数组，不含 context 窗口信息（各平台 /v1/models 无 context 字段）。
  - 实现：Settings.vue 新增 MODEL_CONTEXT_HINTS 前缀正则映射表（google/gemini→1M、gpt-4.1→1M、gpt-5→400K、gpt-4o/gpt-4→128K、o系列→200K、claude→200K、deepseek/qwen/glm/kimi/混元/文心/讯飞/llama/mistral/internlm→128K、doubao→256K、qwen2.5/llama3.1→128K 等）+ inferContextForModel(model) + autoFillContext(cfg)（推断到且当前值<推断值才覆盖，避免覆盖手选）。
  - 挂载点：单模型 onProviderChange / save / 模型 select @change / 手动 input @blur / fetchModels 自动选中后；多模型对话框 applyModelProvider / saveModel / 模型 select @change / input @blur / fetchMMModels 后。上下文长度下拉 label 标注"选好模型后自动填入最高支持值"。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: Bug — 生成时报错「模型 API 拒绝请求（HTTP 400）：'temperature' must be Float」
- Category: Troubleshooting & Debugging
- Instructions:
  - root cause：用户配置里的 temperature/maxTokens/contextLength 可能被存成字符串（历史数据/手输/JSON 序列化），chat() 构造 body 时原样透传字符串 → 部分服务商严格类型校验返回 400。
  - 修复（三重防线）：① llm.js chat() 构造 body 用 safeNum 规范化 temperature 与 max_tokens（null/空/非法→默认）；② lib.js 新增 normalizeLLMConfig（temperature→0.9、maxTokens→8192、contextLength→32768、max_tokens→8192、compressThreshold 夹在 0.1-0.95），getLLMConfig/saveLLMConfig 读写在净化；③ 各保存/路由入口净化：routes.js /settings(lang) 与 /settings(llm-presets 创建/更新/apply)、model_router.js saveModels/getModels/getTaskConfig 统一 normalizeLLMConfig。注意 toNum 须排除 null/空串（Number(null)=0 会误通过）。
  - 验证：字符串配置 '0.9'/'4096' 实际发出 temperature=0.9 number、max_tokens=4096 number。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈生成章节的剧情仍然莫名其妙，举了具体例子（苏怜空降知道内情、鬼魂无前因）
- Category: Build Methods / Troubleshooting & Debugging
- Instructions:
  - 根因分析：PLOT_CONSISTENCY_CHECK_SYSTEM 虽有"信息边界"和"凭空创造"维度，但 prompt 描述不够具体，LLM 把"知道内情的神秘人"当成恐怖小说惯例而放过；PLOT_FIX_SYSTEM 也缺少针对"信息渠道缺失"的修复方法；CHAPTER_SYSTEM 生成前约束未覆盖"信息角色必须有来源"。
  - 修复：① 增强 PLOT_CONSISTENCY_CHECK_SYSTEM 第9条（信息边界）与第11条（凭空创造）——加入"空降信息角色"具体示例，明确即使超自然/悬疑题材，神秘角色也必须交代信息来源（"我听我外婆说过"等），不能天然知道一切；issues.type 新增 source 类型。② 增强 PLOT_FIX_SYSTEM 修法表——新增"信息渠道缺失"修法（补一句知识来源）。③ CHAPTER_SYSTEM 硬性写作约束第28条——新增"信息角色必须有来源"规则，明确超自然题材不能豁免。人物逻辑规则编号顺延为 29-33。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈两个问题——①知识库/风格库导入一个后再导入没反应；②DeepSeek 方案生成格式异常经常失败
- Category: Troubleshooting & Debugging / UI
- Instructions:
  - 问题①根因：el-upload 组件内部保留文件状态，openImport/openCreate 未调用 clearFiles()，第二次打开对话框时旧文件残留导致无法触发新文件选择。
  - 修复：KnowledgeBase.vue 和 StyleLibrary.vue 的 script 加 uploadRef = ref(null)，template 的 el-upload 加 ref="uploadRef"，openImport/openCreate 中调用 uploadRef.value?.clearFiles()。
  - 问题②根因：DeepSeek chat 模型可能默认开启 thinking 模式，enable_thinking 只对 reasoner 模型关闭；章节批次 max_tokens=2048 可能被截断；重试未递增 max_tokens。
  - 修复：llm.js enable_thinking 匹配加上 deepseek-chat；routes.js skeletonMaxOut 改为 8192、chapterMaxOut 改为 4096；jsonFrom 重试时 mt *= 1.5 递增 max_tokens；FORMAT_REMINDER 加"不要输出 think/thinking 内容"。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈 AI 管家乱码 + 生成角色设定不遵循（苏怜设定古代女鬼却白天现代装出现）
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - 乱码根因：llm.js 非流式（non-streaming）chat() 路径未调用 unescapeUnicode，部分模型返回的 \uXXXX 序列未被转义为中文。流式路径已调 unescapeUnicode 但非流式遗漏。
  - 修复：llm.js 非流式 3 处 content 赋值（首次 + retry 2 处）均包 unescapeUnicode()。
  - 角色不遵循根因：CHAPTER_SYSTEM 的写作流程要求第8条只覆盖了"硬性约束检查"但未明确要求角色外貌/服装/活动时间严格遵循设定；PLOT_CONSISTENCY_CHECK_SYSTEM 第1条角色一致性未具体到"古代女鬼白天穿现代装"这类矛盾；PLOT_FIX_SYSTEM 缺少对应修法。
  - 修复：CHAPTER_SYSTEM 写作流程要求新增第9条"角色设定强制遵循"（外貌/服装/活动时间与设定一致）；PLOT_CONSISTENCY_CHECK_SYSTEM 第1条角色一致性加具体示例（古代鬼魂穿现代服装/白天出现）；PLOT_FIX_SYSTEM 修法表新增"角色设定矛盾"修法。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户要求内置参数预设 + 方案生成界面加男女主名字输入框
- Category: Build Methods / UI
- Instructions:
  - 参数预设：Settings.vue 温度/上下文/最大输出 Token 下方加一行预设按钮（精确/平衡/创意/长文本/快速），点击即设三个值，仍可手动微调。
  - 方案生成加男主/女主名字：SetupPanel.vue planForm 加 protagonistName/heroineName；模板加两列输入框（男主角名字/女主角名字，可选）；后端 routes.js /plan 路由注入 userPrompt；novels 表加 protagonist_name/heroine_name 列（ensureColumn）；applyPlan 落库时保留；autoSaveDraft patch 含这两个字段。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈「timeout of 60000ms exceeded」axios 超时
- Category: Troubleshooting & Debugging / UI
- Instructions:
  - 前端 axios 默认超时 60s 对 LLM 测试/导入等慢操作不够用。
  - 修复：web/src/api/index.js 默认 timeout 从 60000 改为 120000；testLLM、styleLearn、styleLearnFromChapters、importTxt、importTxtPreview、testLLMRoute、localChatTest 等 7 个接口加 per-request timeout: 180000。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈主角名字输入消失 + 生成前需参考方向 + 剧情逻辑弱
- Category: Troubleshooting & Debugging / UI / Build Methods
- Instructions:
  - 名字消失修复：SetupPanel.vue 加 nameDirty 标记，watch 只覆盖未手动输入的字段；用户输入后 watch 不再覆盖。
  - 生成前参考方向：SetupPanel.vue 加「参考方向」按钮 + refSearchOpen 对话框；调用后端 /novels/:id/reference-search（搜索同类小说+格式化）；api/index.js 加 referenceSearch；对话框底部「已了解，开始生成方案」按钮触发 startPlan。
  - 剧情逻辑10项增强：CHAPTER_SYSTEM 新增【剧情逻辑10项增强】第10-19条（因果链追踪/动机外显/节奏匹配/场景锚点/对话回应/世界观规则/战力守恒/信息节奏/悬念平衡/配比控制）；PLOT_CONSISTENCY_CHECK 检测维度扩到24类；PLOT_FIX 修法表补齐11项修法。
  - 联网参考同类小说：章节生成时 useReference 参数开启后搜索同类小说注入 prompt；LeftPanel.vue 加 checkbox「参考同类热门小说」。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户要求多本融合改编功能（同时导入多本小说，AI 分析后询问怎么融合）
- Category: Build Methods / UI
- Instructions:
  - 多本融合：AdaptDialog.vue 加 mergeMode 切换（单本改编/多本融合）；mergeFiles 数组存放多本文件；mergeFileContents 存放文本内容；onMergeFileChange 支持多文件上传（最多10本）；analyzeMerge 调用后端 /novels/:id/adaptation/analyze-merge；后端用 chat({system+user}) 分析各本特点并返回 merge_suggestions（3个融合方向）；前端展示融合分析结果 books + merge_suggestions，用户选方向后填充 intentText 并生成改编方案。
  - 后端：routes.js 新增 POST /novels/:id/adaptation/analyze-merge（接受 novels 数组，每本截取前3000字分析，返回 JSON {books, merge_suggestions}）。
  - 前端 API：api/index.js 加 analyzeMergeNovels。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 继续增强——章节阶段定位 + 类型强约束
- Category: Build Methods
- Instructions:
  - routes.js 新增 chapterStageLabel(idx, total) 按章节占比区分6阶段（开篇引入/铺展上升/中期发酵/高潮前积累/高潮收束/终局收尾），每个阶段带节奏指导。
  - 章节生成 userPrompt 注入「全书共 X 章，当前处于 Y 阶段」+「小说类型：X，本章题材基调必须严格符合该类型」；方案章节规划批次也注入当前阶段。
  - PLOT_CONSISTENCY_CHECK_SYSTEM 新增第25项类型偏题检测，issues.type 加 genre；PLOT_FIX_SYSTEM 修法表新增类型偏题修法。
  - 参考方向注入方案：SetupPanel「参考方向」对话框加 checkbox useReferenceInPlan，勾选后把参考小说列表注入 /plan 的 referenceNotes 参数，方案 prompt 借鉴同类题材套路。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈导入功能连续导入不生效，一次只能导入一个
- Category: Troubleshooting & Debugging / UI
- Instructions:
  - root cause：el-upload 配 :limit="1" + on-exceed 吞错，on-change 处理完后不清空 upload 内部 fileList，第二次选文件被 limit 阻断，必须切界面重挂组件才能再选。
  - 修复（4处+1处改编）：KnowledgeBase.vue / StyleLibrary.vue 的 onFileChange、Home.vue 与 SetupPanel.vue 的 onImportPick 处理完文件后调用 uploadRef.value?.clearFiles()；全部移除 :limit="1" 和 :on-exceed；Home/SetupPanel 加 importUploadRef，openImport/onImportPick/onImportRemove 均 clearFiles；AdaptDialog 多本融合 onMergeFileChange 也 clearFiles（mergeUploadRef 保持空，允许持续追加）。
  - 注意：el-upload 的 clearFiles 是清内部 UI fileList，不影响自己管理的数据数组（importFile/mergeFiles）。这是连续导入的根治方案。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈导入无成功反馈 + 改编多本融合导不了>5M 文件
- Category: Build Methods / UI
- Instructions:
  - 大文件限制：Home.vue / SetupPanel.vue 的 5MB 限制改为 200MB（doImport 检查 + el-upload tip 文案）；AdaptDialog 多本融合 onMergeFileChange 加 200MB 检查；后端 server/index.js express.json limit 从 50mb 提到 200mb（大 TXT 转 JSON 会膨胀，50mb 挡住 30MB+ 原文）。
  - 导入成功反馈：Home.vue confirmImport 成功 ElMessage.success(`「文件名」导入成功，共 N 章`)；doImport 解析完成提示；AdaptDialog onMergeFileChange 读取完成 ElMessage.success(`「文件名」已加入待融合列表`)。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户反馈生成 bug 清单（章节名缺失/生成中断/文笔生硬/知识库无效/破折号过度/下一章重复）
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - "下一章"重复第一章修复：routes.js generate 路由 mode='next' 时，若 firstEmpty 章节号 ≤ 已写章节最大号则改用 max+1（避免永远指向未写成功的旧占位章）。
  - 生成中断修复：续写 for 循环增加 prematureStop 判断（finishReason='stop' 但字数 < 60% 目标时不 break，继续补写），进度到目标或自然收尾才停。
  - 破折号过度修复：cleanAiText 新增规则8（"——"+陈述句起始词 → "，"，连续破折号压缩），测试通过。
  - 知识库不生效修复：SetupPanel 原本只 Home 新建可选知识库、编辑时无法改；补 availableKnowledge/knowledgeIds state + 列表加载 + autoSaveDraft 保存 knowledge_corpus_ids + 模板 checkbox + goKnowledge。
  - 章节标题清洗：title 生成后剥离引号/第X章/换行并截断15字。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用真实中转站 API（littleapi.gay，deepseek-v4-flash）端到端验证生成修复
- Category: Testing / Troubleshooting & Debugging
- Instructions:
  - 用户提供中转站 https://littleapi.gay/v1（API-key 已用于测试配置，勿外泄），模型 deepseek-v4-flash 可用。
  - 关键修复验证通过：①"下一章"连续生成 → 第1→2→3章正确推进（不重复）；②生成完成信号提前——SSE 在质量门通过后立即返回 done，不再等 15 个记忆后处理（修复前会卡 5 分钟，用户看到"中途停止"）；③章节标题全部生成，无空标题。
  - 实现方式（routes.js generate 路由）：质量门后插入 ★ 提前 done 块（send progress 100 + updateJob done + end done），原 2303 处重复 done 删除，catch 中若 job 已 done 则不再标 failed；后处理仍串行执行（send 有 writableEnded 保护静默跳过）。
  - 测试发现后台终端 stdout 不捕获问题：node -e 的 fetch SSE 脚本输出文件恒 0 字节，改用同步 node -e 直接打印事件流才看到结果。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 用户要求增强知识库对生成质量的影响——不只是分析文字，还要让剧情参考导入的小说
- Category: Build Methods
- Instructions:
  - 增强知识库注入（routes.js 章节生成+方案生成两处）：
    1. getSampleSnippets 每本从 3000→5000 字，总上限 8000→12000
    2. 新增 plotReferenceBlock：从各知识库取开头片段作为剧情参考，注入【已导入同类小说的剧情结构参考】
    3. KNOWLEDGE_SAMPLE_INTRO 强化为"参考文笔与剧情样本"，提及"剧情推进节奏、悬念设置方式、冲突制造手法"
    4. 方案生成骨架也注入知识库分析+原文片段（planSamples + planKnowledgeBlock）
  - 用真实模型测试验证：导入恐怖小说片段→生成章节→内容明显参考了知识库的风格（环境细节、声音描写、悬念推进），质量好。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: Bug — 风格库/知识学习库页面白屏（连按钮都没有、导入数据看不到）
- Category: Troubleshooting & Debugging
- Instructions:
  - root cause：编辑 KnowledgeBase.vue / StyleLibrary.vue（加 uploadRef/clearFiles 连续导入修复）时意外删除了 `load()` 函数定义，但 `onMounted(load)` 引用保留 → 浏览器报 `ReferenceError: load is not defined` → Vue 组件中断渲染 → 整个页面只剩侧边栏白屏，数据其实还在。
  - 修复：重建两个文件的 `load()`（调用 api.listKnowledge / api.listStyles，finally 置 loading=false）。用 xvfb + Electron（go2.cjs：loadURL http://127.0.0.1:3001/styles|knowledge + executeJavaScript 读 innerText + 数 button）实测两页面正常：styles 显示2卡片、knowledge 显示空态提示。
  - 排查经验：Electron 白屏定位用 `xvfb-run -a node_modules/electron/dist/electron --no-sandbox` + webContents.on('console-message') 抓 `ReferenceError`；dist 需先同步到 release/linux-unpacked/resources/web/dist。

[Project Knowledge Summary]
- Date: 2026-08-15
- Context: Bug — 生成章节出现"请把末尾节选发给我"垃圾内容 + 现代题材混入古代市井跑题（老六/铜钱/烟锅）
- Category: Troubleshooting & Debugging
- Instructions:
  - 续写占位话术 bug：buildContinuePrompt 措辞"请把【末尾节选】的实际文字发给我"让模型误以为用户要等粘贴，错误输出占位话术当正文。修复：改为明确的"你就是作者，直接继续写"，强调不得输出说明/占位/标题/总结。并在落库前检测 resumeResidue/纯占位话术（<300字含"末尾节选/粘贴/发给我"或开头"请/麻烦把"）→ 判定失败不落库。
  - 题材跑题 bug：deepseek-v4-flash 在现代/都市题材中顽固冒出"老六/烟锅/门槛/铜钱/镖局/客栈/青石板/扁担/水缸/红绳/布衫"等古代市井意象。prompt 约束压不住。修复：lib.js 新增 scanTopicDrift(text, genre)——现代题材命中 TOPIC_DRIFT_WORDS 返回 hits；routes.js 在正则清污后、落库前调用，命中则 return error「本章与现代世界观不符（老六、烟锅），未保存，请点击重写」。真实模型实测生效：第二章跑题被拦截 not 落库，第一章保持干净。
  - 验证方法：xvfb+Electron 抓 console；真实模型通过 littleapi.gay 的 deepseek-v4-flash。

[Project Knowledge Summary]
- Date: 2026-08-15
- Context: Bug — 生成当前章节时切换其它界面再返回章节丢失/空白，只能重新生成
- Category: Troubleshooting & Debugging / UI
- Instructions:
  - 后端链路验证无 bug（getChapter 返回完整 content；生成后 chapters.word_count/status 正确）。
  - 前端修复（editor.js）：
    1. selectChapter 加 try-catch，getChapter 拉取失败时用本地 chapters 兜底（避免切回后 activeChapter 空白）。
    2. syncJobState 的 running / done 两个分支都增加"刷新 getNovel → chapters"，并在当前章节无内容（word_count<=0）时自动 selectChapter 最近有内容章节。判定用 word_count 而非 content 字段缺失（getChapters 列表不带 content）。
  - 语义：切到其它界面再返回（Editor 重挂载 → switchTo → syncJobState）时，若 job 已 done，原来不会刷新章节 → 用户看到空白。现在自动刷新并选中最新有内容章节。

[Project Knowledge Summary]
- Date: 2026-08-15
- Context: Bug — 章节生成完成/跑题拦截后点击重新生成，报"该小说已有进行中的章节生成任务"
- Category: Troubleshooting & Debugging
- Instructions:
  - root cause：多处 return end(error) 分支（AI 未返回内容、续写占位话术、题材跑题拦截）没有调用 updateJob(job.id,{status:'failed'})，导致 job 残留 running。用户再次点生成时 tryCreateJob 检测到同 stage running 冲突 → 409。
  - 修复：① 三个 return error 分支前补 updateJob(job.id,{status:'failed', ...})；② generate 路由 tryCreateJob 冲突时先 abortJob(残留 running job) 再新建（用户意图明确要生成/重写）。
  - 验证：插入残留 running job → regenerate 请求 → 事件流首个是 job（新任务创建）、旧 job aborted、新 job done；无 409 冲突。

[Project Knowledge Summary]
- Date: 2026-08-14
- Context: 继续增强——多本融合 UI 完善（清除所有按钮、重复按钮修复）
- Category: Build Methods / UI
- Instructions:
  - AdaptDialog.vue 修复：单本改编的"生成改编方案"按钮外包 <template v-if="!mergeMode"> 防止多本融合模式下重复显示；加 merge-file-actions 样式和"清除所有"按钮重置 mergeFiles/mergeFileContents/mergeAnalysis。

[Project Knowledge Summary]
- Date: 2026-08-26
- Context: Bug — 用户反馈三个生成质量问题：重新生成输出思考过程、章节衔接不上、AI 味标点/分段（过量破折号/断句/一行一段）
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - 思考残留（推理型模型如 deepseek-v4-flash 把"复述任务要求"当正文开头输出，如"我们需要回答用户：重写《X》第一章正文，约2000字，直接正文"）：routes.js 新增 detectThinkingResidue（逐句扫描开头 600 字，THINK_RESIDUE_SENTENCE 正则数组）+ stripThinkingResidue（落库前剥离开头思考句段）+ isThinkingResidueSentence；cleanAiText 之后、落库前调用 strip；质检 problems 循环加 0c 检测，命中即整章重生成。剥离后为空则返回原文交质检判失败。
  - 章节衔接：prevTailLen 从 next=800/regenerate=2000 提升为 1200/2000；prevTailBlock 增加【衔接要求】（第一句必须紧接上一章结尾动作/对话/悬念）；质检新增 0a 开头跳转/脱节检测（时间过了很久/与此同时/镜头一转/另一边等开头话术→判重生成）。
  - AI 味标点/分段：lib.js scanAiPunctuation 新增破折号过密检测（≥8 处且密度 > 每 400 字 2 处）；cleanAiText 规则 8 破折号清洗的陈述起始词扩展（整间/整个/铺里/屋里/房里/店里/门外/窗外/身后/身前/脚下/头顶/眼前/街/巷/房间/屋子等）。
   - prompts.js CHAPTER_SYSTEM 写作流程新增 1b【严禁输出思考/任务复述】铁律（只输出故事正文，禁止复述/规划/解释任务）。

[Project Knowledge Summary]
- Date: 2026-09-05
- Context: 全面排查代码潜在问题并修复
- Category: Troubleshooting / Build Methods / Architecture
- Instructions:
  - 修复高危问题：
    1. longestCommonSubstring 完整 DP 矩阵改为滚动数组，避免大文本 OOM
    2. SSE keepalive 定时器异常时调用 stopKeepalive 防止循环异常
  - 修复中危问题：
    1. 新增 escapePromptInput 函数，转义用户输入中的【】──防止 prompt injection
    2. 前端 _abortHandlers Map 独立存储 abort 函数，避免 Pinia 序列化问题
    3. saveGenDraft/clearGenDraft 使用 originId 防止切书后草稿写入错误小说
    4. saveSamples/saveStyleSlices 使用事务包裹确保数据完整性
    5. tryCreateJob 时区问题：SQLite 本地时间字符串不加 Z 解析
    6. llm.js onDelta 回调异常时终止流并抛出，避免静默中断
    7. llm.js retryMax 限制为模型上下文窗口 80%，避免超限 400
    8. getKnowledgeByGenres LIKE 通配符转义防止非预期匹配
  - 修复低危问题：
    1. consumeStream idleTimeout 在 reader.read() 成功后重置
    2. buildNovelContext 所有用户输入经 escapePromptInput 处理
  - 测试：独立 node 脚本复刻上述正则逻辑验证（思考剥离 10 用例、破折号 4 用例、衔接 6 用例全过）；语法 node --check 通过。server node_modules 未装、无法起真实服务端到端，验证靠独立正则测试。

[User Instruction Summary]
- Date: 2026-08-26
- Context: 用户明确要求——以后说「打包」就默认打包成 Windows 安装包（NSIS .exe），像今天这次一样在本环境直接产出
- Instructions:
  - 用户说「打包」即指打包成 Windows 安装包（NSIS `.exe`，产物为 `desktop/release/AI小说工坊 Setup <版本号>.exe`），默认在本 Linux 环境直接交叉打包产出，无需再询问目标平台。
  - 本环境打包 Windows 安装包的完整流程（已实测通过）：
    1. 若 `server/node_modules`、`web/node_modules`、`desktop/node_modules` 缺失，分别执行 `npm install --no-audit --no-fund`（server/web/desktop）。
    2. 构建前端：`cd web && npm run build`（生成 `web/dist`）。
    3. 复制后端依赖：`cd desktop && node scripts/prepare-deps.cjs`（生成 `.build/server-deps`）。
    4. 打包：`cd desktop && export WINEPREFIX=/tmp/winefresh USE_SYSTEM_WINE=true WINEDEBUG=-all && npx electron-builder --win nsis`。
    5. 产物校验：`desktop/release/*.exe` 应为完整安装包（几十 MB 级，非 ~143KB 失败残留）；`win-unpacked/resources/web/dist/assets/` 含前端哈希产物、`resources/server/` 含完整后端代码与 node_modules。
  - 关键环境依赖：需要 wine32 + wine64（`dpkg --add-architecture i386 && apt-get install -y wine32:i386 wine64`），且必须用干净前缀 `WINEPREFIX=/tmp/winefresh`（`wineboot --init` 初始化，首次约 3-5 分钟）；必须设 `USE_SYSTEM_WINE=true`，禁用 electron-builder 自带的 toolsets.wine。桌面端镜像源在 `desktop/.npmrc`（electron 与 electron-builder-binaries 指向 npmmirror）。
   - 打包前若需递增版本：同步递增 `desktop/package.json` 与 `server/package.json` 的 version 字段（满十进一）。

[User Instruction Summary]
- Date: 2026-09-05
- Context: 用户反馈「生成创作方案有问题」——灵感明确写「主角是现代人意外死亡后身穿玄幻世界、没有家人」，但方案总是魂穿进某某身上 + 家族废物嫡子
- Instructions:
  - 根本原因：方案生成的提示词缺少「灵感忠实度」硬约束，LLM 默认套用网文常见模板（魂穿+家族废物）
  - 修复方案：
    1. prompts.js 新增 `buildConceptFidelityRule(concept)` 函数：解析灵感原文，生成「灵感优先铁律」文本块，包含身穿/魂穿区分、无家人/家族废物区分等硬约束
    2. prompts.js 新增 `detectConceptViolations(concept, plan)` 函数：检测方案是否违反灵感约束（身穿写成魂穿/没家人写成家族废物）
    3. 将 `CONCEPT_FIDELITY_CORE` 注入 NOVEL_PLAN_SYSTEM / PLAN_SKELETON_SYSTEM / PLAN_CHAPTERS_SYSTEM / PLAN_REVISE_SYSTEM 四个系统提示词
    4. routes.js 生成骨架时调用 `detectConceptViolations` 校验，若违反则自动重试一次，前端提示冲突内容
    5. userPrompt（骨架/章节/修订/细纲）统一注入 `buildConceptFidelityRule(conceptText)` 作为最高优先级约束
     6. GENRE_GUIDE_REBIRTH 新增第60b条：身穿与魂穿必须按灵感区分，严禁把身穿默认写成魂穿进世家废物

[Project Knowledge Summary]
- Date: 2026-09-16
- Context: Discovered by Agent while implementing incremental hot-update to eliminate 30-min full-installer downloads
- Category: Build Methods / Operations & Deployment
- Instructions:
  - 增量热更新机制：补丁格式为 JSON `{ version, files: [{ path, content, encoding }] }`，path 相对 resources 目录（server/ 或 web/dist），encoding 为 utf8（文本）或 base64（二进制），零依赖无需解压库。
  - 后端模块 `server/src/updater.js`：`applyPatch()`（路径沙箱限制在 server/ 和 web/dist，旧文件备份到 userData/backups/）、`getCurrentVersion()`（读 server/package.json）、`buildPatchFromFileList()`。
  - 路由（routes.js 末尾 export 前）：`POST /api/update/apply`（接收补丁 JSON，覆盖文件，记录 update_log 到 settings 表）、`GET /api/update/info`（返回当前版本+最近更新记录）、`POST /api/update/restart`（200ms 后 `process.exit(43)` 触发重启）。
  - Electron 重启（desktop/electron/main.cjs）：`serverProc.on('exit')` 检测 code===43 → `app.relaunch(); app.exit(0)`。main.cjs 在 asar 内（不可通过补丁更新），但首个含此功能的 NSIS 安装包已包含重启逻辑，后续补丁只需更新 server/ 和 web/dist。
  - 前端 UI（Settings.vue）：「软件增量更新」卡片——隐藏 file input 选 .patch.json → ElMessageBox 确认 → POST /api/update/apply → 显示结果 → 延迟调 POST /api/update/restart 触发重启。API 层（web/src/api/index.js）：`getUpdateInfo`/`applyUpdate`/`restartApp`。
  - 补丁生成器 `scripts/make-patch.cjs`：开发环境用，`node scripts/make-patch.cjs [--build] [--out <path>] [--from <ref>]`。用 `git diff --name-only` + `git status --porcelain` 收集 server/ 变动文件（含未跟踪），web/dist 因 gitignored 全量打包（walkDir 递归）。版本号读 desktop/package.json。
  - 工作流：改代码 → `cd web && npm run build` → `node scripts/make-patch.cjs` → 用户在「设置→软件增量更新」选 .patch.json → 自动应用+重启。补丁典型 1-3 MB vs 完整安装包 134 MB。

[User Instruction Summary]
- Date: 2026-09-16
- Context: 用户要求——每次修复/优化代码后，必须自动构建并生成增量补丁给用户下载，不能只改代码不产出补丁
- Instructions:
  - **修复/优化代码后必须执行**：跑 `node scripts/build-and-patch.cjs --bump` 一键生成增量补丁。此脚本自动：递增版本号 → 构建前端 → 检测改动 → 生成 .patch.json 到 `desktop/release/update-<版本号>.patch.json`。
  - `--bump` 每次必加（递增 patch 版本号，如 1.4.15→1.4.16），让用户更新历史能看到版本变化。
  - 若仅改后端（无前端改动），可加 `--no-build` 跳过前端构建加快速度。
  - 脚本会自动检测基准：有未提交改动时对比 HEAD，已全部 commit 时对比 HEAD~1。也可用 `--from <ref>` 手动指定。
  - 产出后告知用户补丁路径（`desktop/release/update-<版本号>.patch.json`），用户在已安装软件「设置→软件增量更新」选择该文件应用即可。
  - 补丁生成后再 commit + push 代码。顺序：改代码 → `build-and-patch.cjs --bump` → commit → push。
  - `scripts/build-and-patch.cjs` 与 `scripts/make-patch.cjs` 的区别：前者是面向 Agent 的一键流程（含版本递增+前端构建），后者是底层工具（仅生成补丁）。日常用前者。

[Project Knowledge Summary]
- Date: 2026-09-18
- Context: 用户反馈勾选都市/青春/校园/言情生成的创作方案仍是穿越/系统/召唤/中年内容
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - 题材一致性架构（v1.4.21-1.4.23）：三层注入点必须同步维护——①/ideas 路由 (routes.js ~1670, FANTASY/YOUTH_KEYWORDS 分轨差异化轴) ②PLAN_SKELETON_SYSTEM 边界铁律 (prompts.js ~352) ③buildPlanGenreConformity() (prompts.js, 共享函数) 注入方案生成 userPrompt+骨架系统提示词+修订端点。
  - 陷阱：PLAN_SKELETON_SYSTEM 曾把"重生/穿越"列为现实向合法元素（"穿越/重生的优势是信息差"），只禁力量体系却放行套模板开局——禁模板与禁力量体系必须分开表述。势力枚举（宗门|王朝|异族）和 ability 字段（特殊能力）都会诱导幻想向，已加现实向注记。
  - 用户勾选"穿越/重生"题材时 buildPlanGenreConformity 动态放行对应模板（仅信息差优势），禁系统/超凡力量不变。
  - e2e 测试方案生成：后台起 node server/index.js → POST /api/novels 建书 → POST /api/novels/:id/plan (SSE, 600s 内可能只完成骨架+章节占位, job 后台续跑) → 轮询 GET /api/novels/:id 看 world_view/outline + /characters /factions /chapters 检查超凡词命中。
  - LLM 配置写库（用户提供的自己的 key）：settings 表 key='llm_config'，字段必须 camelCase (apiKey/baseUrl/model)；模型名查 /models 端点确认（当前 deepseek-v4-flash 全小写）。

[Project Knowledge Summary]
- Date: 2026-09-18
- Context: 用户贴出第一章原文反馈AI味浓——品级漂移/条款改口/动作回环/节拍复读逃过全部25类检测
- Category: Build Methods / Quality Enhancement
- Instructions:
  - 章内一致性检测架构（v1.4.24）：lib.js 新增 scanRankDrift（品级漂移→problems重生成）/scanRuleDrift（系统条款降级→problems）/scanBeatEcho（意象体感词根归并计数，单组≥5或双组≥3→structureFixes润色）/scanActionLoop（掐腿/更衣/纸条掏塞×2→structureFixes）。挂入 routes.js 5a3 段，与时间线/称呼检测同级。
  - 关键陷阱：buildPolishWithIssues 此前对字符串型 issue 读 it.quote/it.problem 等对象字段渲染成空——structureFixes 全线是字符串，定向修复信号一直被静默稀释。已兼容 typeof it==='string' 直出。
  - CHAPTER_SYSTEM 铁律 22d/22e/22f（数字条款即铁律/单次动作/节拍不重复）+ 交稿自查9b（五项清单）；AI_DETECT_SYSTEM 新增 26-29 类。
  - 扫描器验证 SOP：用户原章节阳性（全命中）+ 场景化阴性（雨×2/凉×2/深吸一口气×1 必须放行，防误杀健康白描）。scanRuleDrift 的 s.length<200 门槛会拦截短测试样例，测试文本须 ≥200 字。

[Project Knowledge Summary]
- Date: 2026-09-18
- Context: 用户第五轮反馈"一个都不认识——不是不认识，是认不全"式自我改口腔漏检
- Category: Quality Enhancement
- Instructions:
  - 否定改口腔（v1.4.25，scanDenyReframe）：破折号改口"X——不是(不)X"、双重否定"不是不X，是Y"、"不是A而是B"密度、"与其说A不如说B"四类句式。触发阈值：改口+双重否定合计≥2 或 对照≥4 或 ≥2.5/千字 或 与其说≥2。只进 structureFixes 定向润色，保留 1 处有信息量改口空间，不触发重生成。
  - 提示词同步：CHAPTER_SYSTEM 铁律 22g（禁自我改口，全章≤1处）+ AI_DETECT_SYSTEM 第30类。当前检测类别共 30 类。
  - 测试陷阱（第二次踩）：scanDenyReframe 门槛 400 字，测试样例必须写足长度；bash -e 双引号内嵌反引号模板字符串会被命令替换吞掉，正则调试必须用 .mjs 测试文件。

[Project Knowledge Summary]
- Date: 2026-09-19
- Context: 第六轮——用户要求分阶段思考强度 + 继续去AI味 + 修逻辑问题
- Category: Build Methods / Quality Enhancement
- Instructions:
  - 分阶段思考强度（v1.4.26）：llm_config.thinkingTasks = {planning/writing/analysis/polishing: off|low|medium|high|xhigh}，chat() 内 resolveEffort() 按任务取档、回退全局 reasoning。润色类调用 task='polishing'（model_router 无此键，安全回退默认模型）。DeepSeek V4 思考极性 bug 已修（原 low/medium/high 注入 thinking:disabled，现 enabled+reasoning_effort）。UI 在 Settings.vue "思考功能"下拉下方四行。
  - 修辞类扫描器（scanRhetoricPileup/scanToldEmotion/scanOverBut）：全部进 structureFixes 定向润色。阈值：明喻>4/千字、升华≥3、排比≥3、程度副词>6/千字、情绪直给≥4、转折>5/千字。测试样本必须 ≥600 字符（低于门槛直接短路，已三次踩长度坑）。
  - 逻辑硬伤：铁律 22h（人物在场）/22i（物品信息来源）/22j（因果链）+ AI_DETECT 31-33 类。这类逻辑错误无法正则检测，全靠生成前铁律约束 + LLM 检测兜底。
  - 测试方法坑：bash -e 双引号内嵌反引号模板字符串会被命令替换吞掉（表现为样例变空串），Python heredoc 写中文测试文件易混入英文字符；正则/扫描器测试一律用 write 工具写 .mjs 文件或 node --input-type=module heredoc 内联。

[Project Knowledge Summary]
- Date: 2026-09-19
- Context: 第七轮体检+治理——用户要求检查前后端并继续去AI味
- Category: Quality Enhancement / Testing Methods
- Instructions:
  - 第七轮扫描器：scanOminousForeshadow（上帝视角剧透腔：他不知道的是/命运齿轮/一切才刚刚开始，≥2触发）、scanClicheGesture（俗套神态：眼神闪动/唇角/眉部/空气凝固/把玩/玩味笑，双类≥2或单类≥5触发）。铁律22k + AI_DETECT 34-35。当前共 11 个专项扫描器 + 35 检测类别。
  - 体检 SOP：`for f in server/src/*.js; do node --check` 全量语法 → background_terminal 起服务 → curl /api/settings|/api/novels|/api/novels/1/chapters/1|/api/styles 探活 → 后台终端跑 vite build 验前端可构建（约23s）。
  - 测试样本长度教训（已四次）：600 字门槛下测试阳性样本必须实测 txt.length ≥ 600；触发条件是"组合达标"（如 detail≥2 类），样本需覆盖至少两类各达下限。写完样本先 console.log(length) 再断言。

[Project Knowledge Summary]
- Date: 2026-09-19
- Context: 用户反馈设置页看不到新加的四行思考档位——排查发现 v1.4.26 补丁缺新 UI
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - 补丁打包铁律：凡改动 web/src 下任何前端源码，build-and-patch 必须跑完整构建（去掉 --no-build）；--no-build 只允许纯 server 端改动使用。v1.4.26 因此把旧 dist 打进补丁，用户设置页缺新档位。
  - 排查链路（已验证有效）：git log 查源码提交时间 → grep web/dist/assets/*.js 是否含新 UI 字符串 → python 检查补丁 json 里 Settings chunk content → 确认 index.html 引用的 chunk hash。
  - 补丁机制事实：applyPatch 按 path 覆盖文件、不校验 fromVersion、旧 chunk 不删除只换引用；全量补丁（不带 --no-build）单包自足可覆盖任意旧版本，碎片场景优先打全量。

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第八轮（v1.4.29, 15cb7a8）主角名保护+开局模板检测
- Category: Build Methods
- Instructions:
  - 第13/14扫描器 scanNameGuard/scanOpeningCliche 已挂 routes.js 5a4 段；角色表用 role_type 含"主角"筛主角，字段无 is_main
  - 名字变体检测会贪婪吞字（"陈辰安是"），已做等长前缀裁剪——改这段时保留裁剪逻辑
  - 开局模板特征要抓语序变体（"快燃尽的油灯"语序与"油灯烧尽"相反）；用户原章 test_chapter1.txt 开局也是模板（被冻醒+硬枕头+油灯），是现成阳性素材
  - 检测类别已至 37；铁律已至 22m；AI_DETECT_SYSTEM 在 prompts.js ~1255 区域

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第九轮（v1.4.30, b8d1e40）概要设定缺失检测
- Category: Build Methods
- Instructions:
  - 第15扫描器 scanPremiseDrift(plan, text) 挂 5a4 段，用 existing?.summary 做章级合同（routes.js:3487 的 existing 含 summary 字段）
  - 要素从属关系：穿越从属于系统（面板兑现即穿越成立，防每章复述穿越的误报）；系统缺席提示会检测正文纸条类物件并给定向话术（用户事故：概要写绑定系统、正文纸条替代）
  - 已有"AI套路豁免"（conceptExempt/sysExempt ~4528）管正向误报，scanPremiseDrift 管反向缺失，二者互补勿混
  - 检测类别已至 38；铁律已至 22n

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第九轮增补（v1.4.31, 39f7f95）唤醒句式开头独立判定
- Category: Build Methods
- Instructions:
  - 模型会"换皮规避"检测：概要/铁律里点名的具体例子（焦味熏醒）被换成同句式变体（公鸡打鸣吵醒）——规则必须锁句式结构（是被…醒的/唤醒动词在开头90字）而非锁唤醒源词汇；铁律 22m 已附公鸡打鸣反例
  - scanOpeningCliche 现在开头唤醒优先于组合特征判定（根因优先，else-if 结构）
  - 扫描器阈值口诀：换皮对抗 → 锁结构；组合误报 → 锁组合阈值

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第九轮增补二（v1.4.32）开局正形四步结构
- Category: Build Methods
- Instructions:
  - 用户贴的好开头样本（秋雨砸青石板+雨幕爬起+乌木笏板+葱油饼老妪）经全扫描器验证零误伤，是"健康开局"基准素材
  - 铁律 22m 改为"禁令+正形"双段：正形四步（环境动态细节/动作半途切入/物件不对劲带悬念/烟火气具体细节），正向结构与负向禁令缺一不可
  - prompts.js 中引用用户样本时要抽象成通用例子（乌木笏板→物件不对劲），避免模板化复制到其他小说

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第十轮（v1.4.33, 3f42255）灵感生成器题材修复+男频女频+生硬过渡
- Category: Build Methods
- Instructions:
  - 灵感生成器在 routes.js /ideas 路由（~1641）；题材贴合块的禁令必须动态生成（用户没选的元素才禁），写死"禁穿越系统"会跟"题材=穿越系统"自相矛盾导致模型漂移
  - GF_POOL 池子内容即模型输出倾向：池里放"前世记忆/重生"就会给青春文强推重生——池子要跟题材纯净性对齐
  - 第16扫描器 scanStiffTransition 挂 5a4；门槛 600 字；检测段首标签（时间/视角/转折），同类≥2 或总量≥4 触发
  - 阈值长度坑第 5 次确认：阴性样本也必须超门槛再验，门槛下 clean 不算真阴性
  - 男频/女频走 req.body.channel，前端 InspirationGenerator.vue radio 组；改了 web/src 必须完整 vite build（本轮 45.84s）
  - 检测类别已至 38；铁律已至 22n；9b 自查已至九项

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第十一轮（v1.4.34, 待填hash）定语堆叠+句长节奏+回溯剧透腔
- Category: Build Methods
- Instructions:
  - 第17/18扫描器 scanAdjectivePileup/scanRhythmMonotony 挂 5a4；门槛 600/1500 字
  - 句长窗口教训：先实测 AI 输出的句长分布再定窗口（实测均匀句 35-36 字，直觉定的 10-30 窗口全部漏检）
  - 长度坑第 6/7 次确认：python heredoc 改测试文件的 replace 目标串有 typo 会静默失败，改用 Edit 工具；样本 repeat 计数要算好字数
  - 检测类别已至 40；铁律 22a-22n；9b 自查十项

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第十一轮增补二（v1.4.36, 见git log）系统题材矛盾禁令全库排查
- Category: Build Methods
- Instructions:
  - 题材禁令铁律：禁单必须按用户勾选的题材动态生成——用户勾了X就严禁在禁单里出现"禁X"，否则模型收到矛盾指令会随机漂移到邻近题材（系统→血脉觉醒即此机制）
  - 同源三处已修：/ideas 的 genreConformityBlock、prompts.js buildPlanGenreConformity、buildGenreBoundaryRule + routes.js 方案骨架"题材边界强调"；关键词表有三套（FANTASY_KEYWORDS/PLAN_FANTASY_KEYWORDS/SUPERNATURAL_TAGS），"系统流"都在但裸"系统"只在 SYSTEM_KEYWORDS/SUPERNATURAL_TAGS——改动题材判定时三套表都要核对
  - 系统题材金手指纯净性：勾系统未勾玄幻时，金手指必须是纯系统载体（面板/任务/兑换/签到/模拟），血脉/灵根/传承/法宝/契约全禁

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: 第十二轮（v1.4.37）双女主题材+灵感四问+空泛描写检测
- Category: Build Methods
- Instructions:
  - 双女主/双男主：GENRES 标签 + /ideas 的 dualBlock（isDualHeroine/isDualHero）+ IDEAS_SYSTEM 的 protagonist2 字段（含 relation）+ 前端卡片第二主角块；双层主角结构走 protagonist/protagonist2 双字段
  - 灵感质量靠"优质创意四问"自检清单（金手指代价/钩子绑困境/反派自利/副线第二推动力）压在 IDEAS_SYSTEM 最高层，比加卖点多两句有效
  - 第19扫描器 scanVagueAbstraction 挂 5a4（空泛感受/难以言喻/物在诉说/气息交织密度检测）；门槛 600
  - 检测类别已至 41；测试文件拼接模板串时 add_p 常量必须定义在引用之前

[Project Knowledge Summary]
- Date: 2026-09-20
- Context: v1.4.38-39 双男主移除/双女主感情线定位
- Category: Build Methods
- Instructions:
  - 用户不要双男主题材（已从 GENRES/dualBlock/IDEAS_SYSTEM 全部移除）；双女主保留
  - 双女主感情线按用户明确要求：感情文（含百合向爱情线）与羁绊文（姐妹/知己/搭档/亦敌亦友）都允许，由创意风格决定
  - web/dist 在 gitignore 中，commit 时不要 add web/dist（会被拦截导致整个 commit 失败）；dist 由 build-and-patch 脚本打进补丁

[Project Knowledge Summary]
- Date: 2026-09-21
- Context: 第十三轮（v1.4.40）超长篇一致性三防线
- Category: Build Methods
- Instructions:
  - 长篇一致性防线分层：正则扫描器（免费，挂结构扫描段）→ LLM 复核确认真伪 → problems 重生成 / structureFixes 定向润色；LLM 校验只在 problems 空时跑（避免重复调用叠加成本）
  - scanPersonaDrift 契约：锚点=角色档案 profile+personality，未确立的特质不判漂移（防误伤）；TRAIT_GUARD_RE 转变/扮演词豁免角色弧线；门槛 800 字；只查主角+建档角色前 6 人
  - 记忆校验 checkMemoryConsistency 是独立函数（非增强 checkPlotConsistency）：章内逻辑与跨章记忆分开审，severity high→重生成、medium→structureFixes；记忆库全空（前1-2章）直接放行
  - 开篇去模板化组合拳：ch1Note 开篇铁律对 idx===1 首次生成也生效 + 6 路随机开局路线注入（动作中途/对话中途/反常细节/声音先至/物件特写/体感先行）+ scanOpeningCliche 禁止唤醒模板
  - 角色档案超长篇保护：profileBlock 主角优先排序+3500 字截断；第 1 章即建档（idx===1 || idx%10===0）；formatFactsBlock 上限待下轮补

[Project Knowledge Summary]
- Date: 2026-09-21
- Context: 第十四轮（v1.4.41）事实库预算截断
- Category: Build Methods
- Instructions:
  - formatFactsBlock(novelId, currentIdx, budget=4200)：角色组（character:）永远优先，其余按组内最新章号降序；超预算省略整组并注明"另有 N 组较早设定未逐条列出"；首组超预算时截断保留防空块
  - 测试隔离 DB 用 NOVEL_DATA_DIR 环境变量重定向到 /tmp/opencode/r14data（db.js:8 支持），测试建小说直接 db.prepare INSERT INTO novels（db.js 无 createNovel 辅助函数）
  - 截断类测试数据要按预算密度放大（4200 字预算需 ~120 条长事实才能触发截断），否则断言永不触发

[Project Knowledge Summary]
- Date: 2026-09-21
- Context: 第十五轮（v1.4.42）灵感生成解析失败自愈
- Category: Troubleshooting & Debugging
- Instructions:
  - "模型返回内容无法解析"类报错排查链：先看 tryVariants 覆盖面（尾逗号/字符串内裸换行是最常见模型坏格式）→ 端到端 curl /api/ideas 复现 → 解析最终失败时查 data/idea_parse_failures.log（头800+尾400 字符留痕）
  - extractJson 自愈层清单（改前先核对别重复加）：think 标签剥离/围栏剥离/中文逗号/单引号键/内层引号/引号配对/注释剥离/截断自愈/尾逗号(v1.4.42)/裸控制符转义(v1.4.42)
  - 解析类任务兜底策略：正则自愈失败后用 LLM 自修复（模型修自己的坏输出）比正则补丁召回率高；ideas 路由已用此模式（1 次修复调用）
  - 测试解析器用 /tmp/opencode/test_round15.mjs 的形态样本（尾逗号/多行字符串/截断+换行/转义不破坏）

[Project Knowledge Summary]
- Date: 2026-09-21
- Context: 第十六轮（v1.4.43）文笔扫描器盲区补齐
- Category: Build Methods
- Instructions:
  - 加新扫描器前先 grep '^export function scan' server/src/lib.js 盘点存量（本轮 49→53 个），避免重复造轮子
  - 章级特征（章尾钩子）扫章尾切片并按硬伤（problems）处理——章尾是下章门面；全文级套话（生理反应/伪精确）走 structureFixes 定向润色
  - 阈值定式沿用：单处可容忍（真人也有惯用语），同类 ≥3 处或跨类合计超限才报；测试要有"阴性样本也过门槛"用例（T7 多类各 1 次不报）
  - 扫描器挂载点：routes.js 5a 段（scanStiffTransition 附近），结构类进 structureFixes、硬伤进 problems

[Project Knowledge Summary]
- Date: 2026-09-21
- Context: 第十七轮（v1.4.44）灵感生成器增强
- Category: Build Methods
- Instructions:
  - 灵感生成器三层差异化机制：差异化轴（金手指+身份槽位随机分配）→ 跨批去重（historyIdeas 签名排除）→ 反套路禁令（ANTI_TROPE_POOL 每批随机 3 条，锁"套路结构"而非具体词汇）
  - 用户种子想法（seed）定位是"种子而非枷锁"：围绕它做 N 个角度展开，仍须满足彼此差异化铁律
  - 前端构建铁律执行记录：web/src 改动 → cd web && npm run build（vite，约 18s）→ build-and-patch --bump（不带 --no-build）
  - /api/ideas 为 SSE 流式端点，端到端测试用 curl -N -X POST 抓 "type":"done" 判成功

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第十八轮（v1.4.45）方案层同质化防线
- Category: Build Methods
- Instructions:
  - 反套路机制分层复用：ANTI_TROPE_POOL/buildAntiTropeBlock 抽在 prompts.js 作为单一来源，/ideas 与 /novels/:id/plan 共用（防"创意反套路、方案又套路回去"）
  - 灵感种子保真校验（detectSeedLoss）：提取灵感中引号强调短语 + "能/会/可以+动词短语"能力描述，方案中全部丢失即触发重写；命中判定用 4 字滑窗容错（模型会部分复述原短语）；灵感 <20 字跳过（不误报）；挂在 detectConceptViolations 尾部，自动获得骨架重试链路
  - 违规重试提示词必须按实际 violations 动态生成，禁止硬编码特定约束（原"必须身穿且无家人"对无此约束的灵感是错误指令）
  - AI_DETECT_SYSTEM 现为 45 类，与 lib.js 53 个扫描器对应；加扫描器后须同步补检测类别，两边不同步会导致 LLM 审查漏检
  - 测试集：/tmp/opencode/test_round17.mjs（题材分类 25 用例 + seed loss 5 用例 + 反套路块 4 用例）；round7-16 全部可回归且当前全绿

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第十九轮（v1.4.46）灵感载体跑偏修复（用户实锤：勾历史架空穿越系统，产出通感溯源/先祖残魂）
- Category: Troubleshooting & Debugging
- Instructions:
  - 题材跑偏的隐蔽形态：模型"保留功能、偷换载体"——信息溯源系统→摸物通感、任务系统→先祖残魂发任务；genre 字段照抄合规标签，标签门禁（genreAllowed）查不出内容偷换
  - 禁令分层口诀升级：锁具体词汇（血脉/灵根/法宝）→ 模型造新词绕过；锁载体结构（系统必须有面板/提示音/任务列表等界面化形态）才有效
  - 三种偷换形态实锤：①感官异能化（系统→身体感官）②残魂寄宿化（系统→亡魂/先祖充当）③器物灵性化（系统代价→草木枯荣/器物损耗灵性）；MYSTICAL_CARRIER_RE 按这五类载体特征词扫描
  - 灵感页 FANTASY_KEYWORDS 与方案层 PLAN_FANTASY_KEYWORDS 语义不同勿合并：灵感页=超凡金手指池开关（穿越/重生/系统故意排除走专门分支），方案层=现实向约束放行名单；合并会让"历史+穿越"塞血脉觉醒池
  - 门禁剔除后全空必须短路 return error：掉进"解析失败→LLM修复"路径会把刚剔除的违规创意原样解析回来
  - 校验器测试定式：实锤事故案例必须命中 + 合法系统创意（面板/签到/模拟器）不误报 + fantasyOk 跳过 + 逗号短句边界（"摸到断簪，看见"间隔集须允许逗号）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十轮（v1.4.47）灵感解析失败加固（用户实锤：生成等很久后报"内容无法解析"）
- Category: Troubleshooting & Debugging
- Instructions:
  - "模型返回内容无法解析"排查链升级：先查 data/idea_parse_failures.log 失败形态 → extractJson 盲区核对（前缀+截断组合曾漏救）→ 解析类失败现在有三层兜底：正则自愈/截断修复 → 自动重试一次主生成 → LLM 修复器（输入 16000 字符，提示词含"截断只保留完整元素"）
  - extractJson 截断修复必须先剥前缀：模型输出"以下是创意：\n[…"被截断时，含前缀修复后仍无法 parse——先 search(/[\[{]/) 定位 JSON 起点
  - 切片顺序定式：对象/数组切片按 JSON 起点类型选优先级（[ 在 { 前则数组优先）——固定顺序会让"前后缀+数组"切出单元素对象、让"前缀+骨架对象"切出内层 characters 数组
  - 截断自愈会救回"只有 title"的半成品对象：调用方须过滤关键字段双缺的残缺项（ideas 场景=hook/logline 双缺剔除）
  - maxOut 缩放定式：数组型大输出按元素数缩放（ideas=ideaCount*2200 封顶 16384），用户显式 maxTokens 原样透传；8192 下限对 6 创意不够用
  - 测试素材：/tmp/opencode/test_round19.mjs（前缀截断/围栏截断/深层截断/think 截断/切片顺序/maxOut 公式 17 用例）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十一轮（v1.4.48）方案题材矩阵精细化（用户实锤：勾历史穿越架空，产出神秘老商人超自然金手指+高学历不懂学问剧情）
- Category: Build Methods
- Instructions:
  - 题材标签分两类：真超凡（玄幻/仙侠/灵异——世界观本身超凡）vs 机制型（穿越/重生/系统——剧情机制，世界观仍现实向）；"幻想向放行"开关只认真超凡（hasTrueFantasyTag），机制型组合必须进精细约束矩阵
  - isFantasyGenre（含穿越/重生/系统）与 hasTrueFantasyTag 语义不同并存：前者保持原调用方语义，后者用于约束放行判断；"历史+穿越"整体放行会让超自然金手指漏出
  - 穿越+无系统+无玄幻的载体锁定话术：优势必须落在现代知识/技能/记忆/信息差且知识边界写实（懂什么不懂什么为什么懂）；神秘人物/残魂/器物有灵/神秘力量交换点名禁止（实锤案例写进 prompt 效果最好）
  - 设定与行为硬矛盾（高学历却不懂学问）无法正则检测：用 LLM 复核（PLAN_COHERENCE_CHECK_SYSTEM），判定纪律要写清豁免条款（穿越者对环境陌生不算矛盾、偏科生疏不算矛盾），宁放行不误伤；复核失败静默放行不阻塞主流程
  - LLM 复核接入重试链路的模式：violations（正则）+ coherenceIssues（LLM）合并成一个 allIssues 列表，重试提示词按实际问题动态生成；重试后再复核，问题数减少才采纳
  - 测试素材：/tmp/opencode/test_round20.mjs（hasTrueFantasyTag 7 用例 + 约束矩阵 9 用例 + prompt 在位 3 用例）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十二/二十三轮（v1.4.49）穿越灵感身份自由化（用户两轮实锤：底层打工+魂穿原主+遗留关系绑架）
- Category: Build Methods
- Instructions:
  - 用户明确指令（生成内容硬底线）：穿越=身穿（禁魂穿/附身/夺舍/穿成原主）；开局孤家寡人无家人朋友；身份不要固定——可白手起家随剧情发展获得地位；严禁开局给人打工；严禁现代职业直译成古代同类营生（运动员→纤夫式一一对应）
  - 槽位措辞陷阱：身份槽位写"穿越成X"会引导模型写成魂穿（实锤：槽位"穿越成纤夫"→"身体是原主的"）；预设具体身份槽位会把创意框死（底层身份槽位→清一色打工故事）——穿越分支身份已完全放开，硬底线用约束块管，差异化靠金手指轴+反套路+批内去重
  - 反套路禁令矫枉过正教训：'目标必须是具体的有限的执念（找到一个人/赎回一件东西）'被模型字面执行成"还半贯钱/送木匣/赎银簪"流水账——禁令必须加下限（执念挂大阴影或硬期限），否则模型会滑向另一个极端
  - "轻松日常"风格的看点定义要显式给出：错位与机智的喜剧张力；不给定义模型会理解成无冲突日常琐事
  - 灵感页现役约束块：genreConformityBlock（题材贴合）+ transmigrationBlock（穿越形态）+ antiTropeBlock（反套路）+ 载体门禁（!isFantasy 时扫 MYSTICAL_CARRIER_RE）
  - 测试素材：/tmp/opencode/test_round22.mjs（身份自由化 21 用例）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十四轮（v1.4.50）灵异载体词表扩充（用户实测：历史架空系统穿越仍生成阴差/风水/命格类创意）
- Category: Troubleshooting & Debugging
- Instructions:
  - 载体门禁黑名单词表永远列不全（模型会造新词），必须黑名单+白名单双轨：MYSTICAL_CARRIER_RE 扩到 60+ 词（含灵异/民俗形态：阴差/城隍/地府/出马仙/狐仙/邪祟/风水局/命格/业力等）+ prompt 层"世界观本底白名单"（世界是纯现实的，唯一超凡元素=系统本身）
  - "命格/八字"这类词在系统文里作为系统参数出现也算玄学越界（命格系统=把玄学引入世界观），词表已收；比喻性用法（"地府般的矿道"）会误报，属可接受代价（剔除+提示可重新生成）
  - 纯现实向题材（系统/穿越/都市等）统一走载体门禁（!isFantasy 条件）；勾了玄幻/灵异/修仙类则 fantasyOk 跳过
  - 测试素材：/tmp/opencode/test_round23.mjs（灵异词命中 8 + 合法系统不误报 4 + 边界 2 + 白名单断言 4 + 跳过回归 1）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十五轮（v1.4.51）梦境/预知载体词表扩充 + 系统+穿越组合注入穿越形态约束（用户实锤：勾穿越系统历史架空生成"三更判官"——梦中审案看命运走向的金手指 + 主角"清河县刑房书吏"根本没穿越）
- Category: Troubleshooting & Debugging
- Instructions:
  - 梦境/预知类是超凡载体的独立形态，词表已补：托梦/梦审/梦中(过堂|审|推演|摊开)/三更梦/预知(梦|未来|祸)/命运(走向|推演|改写)/推演(命运|死劫|祸福)；"丢记忆"作为代价不拦（可以是合法系统代价），拦梦境载体锚点
  - 重大缺口教训：transmigrationBlock 原条件是 isTransmigration（=!isSystem && !isFantasy && 穿越），勾"穿越+系统"走 isSystem 分支时穿越形态约束整块不注入 → 生成"本地人小吏被推上位"的没穿越故事；已扩展为 (isTransmigration || (isSystem && hasTrans))
  - 系统+穿越时身份槽位必须换"穿越者来历"措辞池（现代上班族/工程师/历史教师穿越者等），古代身份措辞槽位（基层小吏/市井游民）会被模型结合成"穿越成基层小吏"的魂穿语法
  - 玄幻+穿越保持豁免：transmigrationBlock 不注入（魂穿/夺舍在玄幻世界观是常见合法设定，由灵感自行声明）
  - 回归测试集按轮拆分：/tmp/opencode/test_round7.mjs ~ test_round24.mjs 逐个跑；round21/22 断言随代码演进更新过（条件表达式、池子结构）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十六轮（v1.4.52）系统题材白名单兜底+预演残影词+命名开局要求（用户实锤三条：一页万金手记具现/先知先饿脑内推演/签到见尸死者残影视角，且名字难听+开局无聊）
- Category: Troubleshooting & Debugging
- Instructions:
  - 黑名单追词永远追不全（模型造新词绕过），系统题材必须黑名单+白名单双轨：SYSTEM_FORM_TOKENS（面板/界面/任务/积分/签到/商城/兑换/弹窗/等级/属性/模拟器等）——isSystem 时金手指字段无任一形态词=载体偷换（"能力系统化"新形态④：超凡能力冠名"系统"）
  - detectIdeaCarrierDrift 加第三参 isSystem，isSystem=true 时跑白名单兜底；非系统题材（isSystem=false）不跑白名单（现代知识类金手指合法）
  - 词表收紧教训：'预演...走向'误报合法模拟器系统（"以面板预演政策走向"=系统功能），改为只匹配'预演(未来|祸|灾|死)'；"脑内推演"单独加词拦脑内形态
  - 系统奖励的超凡能力也算跑偏："签到得死者残影视角"=通灵，加'残影视角/亡者视角'词
  - 命名与开局是软质量问题：IDEAS_SYSTEM 加主角命名要求（禁土味谐音梗，实锤点名赵大勺/陆大有）+ 强事件开局要求（被迫立刻行动，禁迷茫/找吃食/安顿开场）
  - 测试素材：/tmp/opencode/test_round25.mjs（三实锤命中 3 + 合法系统不误报 4 + 非系统不跑白名单 1 + 词表/函数/调用断言 7 + 命名开局断言 4 + 回归 3）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十七轮（v1.4.53）风格库/知识库/灵感生成器三模块增强（用户要求"继续增强优化"三大核心模块）
- Category: Build Methods|Troubleshooting & Debugging
- Instructions:
  - 知识库拼写 bug 教训：offline_learn.js 的 `repliclicable_techniques`（多了 li）与 prompts.js 的 `replicable_techniques` 不一致——离线学习后"技法"维度在 formatKnowledgeBlock 注入时直接丢失（parsed.replicable_techniques 为 undefined）；同类 bug 要检查所有分析字段名在离线引擎/LLM提示词/注入函数三处是否一致
  - 分块分析与最终综合维度必须对齐：PER_CHUNK_ANALYSIS_SYSTEM 原有 6 维但 FINAL_SYNTHESIS_SYSTEM 要求 8 维，综合时 LLM 在"编"缺失维度而非"综合"已有信息——分块分析维度必须覆盖最终综合的全部字段
  - DNA 维度扩充定式：离线引擎 analyzeStyleStats 已算 19 维但 DNA_DIMS 只取了 10 维——感官词频/时间过渡词/认知词/省略号/句长方差这些直接影响文风感知的维度被浪费；DNA_DIMS 扩到 16 维后 compareDNA 偏差检测更精准
  - formatDNABlock 增强原则：从平铺数值改为分组指导（语感/对话/感官/节奏/标点），每维附带判断标准（如"感官词低于5/千字时文风偏抽象"），让模型不只看到数字还能理解含义
  - 灵感生成器联动定式：/ideas 路由已接受 styleIds 参数注入 analysis 文本——增强为同时注入 formatDNABlock(mergeDNA(dnas))；知识库用 getKnowledgeByGenres(genreList, 3) 按题材自动匹配（无需用户手动关联），只注入 plot_patterns/scene_patterns/character_craft/replicable_techniques 四维（非全量，避免 prompt 膨胀）
  - 测试素材：/tmp/opencode/test_round26.mjs（拼写修复 5 + 维度对齐 6 + DNA 扩充 6 + formatDNABlock 6 + 润色指令 5 + 灵感联动 8 + 回归 4 = 40 断言）

[Project Knowledge Summary]
- Date: 2026-09-22
- Context: 第二十八轮（v1.4.54, 9c3ce63）批量分析动态 worker pool 并发提速 + 知识样本标签写回列名存量 bug 修复
- Category: Build Methods|Troubleshooting & Debugging
- Instructions:
  - analyzeChunksRateLimited 批次屏障改动态 worker pool：原 for 循环按 concurrency 切批 + Promise.allSettled 批内并发（批间串行屏障），单块退避会拖累整批等待；改为 nextIdx 游标 + `while(nextIdx<chunks.length) { idx=nextIdx++; await processChunk(idx) }` 的 worker 函数 + `Array.from({length:Math.min(concurrency,chunks.length)},()=>worker())` 启动 pool，完成一块立即取下一块，无批次屏障。结果按原始 chunkIndex 写入 `results[chunkIndex]` 保序，最后 `results.filter(Boolean)` 过滤失败块。新增 onChunkDone(chunkIndex, parsed) 回调供管线增量落盘。
  - tagSlicesRateLimited 串行 for 改动态 worker pool：原 `for(i+=BATCH)` 串行每批，多批打标总耗时=批数×单批延迟；改为预切 batches 数组 + worker pool(5)，打标环节 4 批→1 波并发，实测同场景 4x 提速（旧 10.6s → 新 6.1s，含综合阶段固定 1.5s）。进度消息 done 计数按完成批片累加去重。
  - 列名一致性存量 bug：knowledge_samples 表（db.js DDL）的序号列名是 `chunk_index`，但 updateSampleTags（knowledge_store.js:75）SQL 写成了 `slice_index`——AI 打标升级后写回标签必崩 `no such column: slice_index`，知识库导入与 retag 路由（routes.js:7437）都踩中。两张表序号列名不同：style_slices.slice_index / knowledge_samples.chunk_index，跨表读写已在 slice_store.js:146 用别名统一，但直接写 SQL 的 updateSampleTags 漏改。修复：UPDATE 语句 slice_index→chunk_index。
  - 端到端验证 SOP（mock LLM）：写带 1.5s 延迟的 OpenAI 兼容 mock（/v1/models + /v1/chat/completions，按 system prompt 路由返回分块分析 JSON 或场景标签数组）→ PUT /api/settings 切 baseUrl 到 mock → curl -N POST /api/knowledge/import 抓 SSE → 解析 progress 序列确认分块并发、done 事件确认 corpus status=learned → 直连 SQLite 验 scene_tags 落库。计时对比用 git stash 切旧代码同 payload 复测。
  - 提速对比定式：mock 每请求固定延迟时，旧逻辑耗时=批数×延迟（批间屏障），新逻辑=ceil(批数/pool)×延迟；真实 LLM 无固定延迟，提速体现在单块退避/超时不拖累其他块。
  - 回归测试：round7-26 全绿（共 200+ 断言）；本轮无新扫描器/提示词改动，仅并发架构与列名修复。

[Project Knowledge Summary]
- Date: 2026-09-23
- Context: 第二十九轮（v1.4.55）灵感生成器题材跑偏+毫无看点修复（用户实锤：勾"系统+穿越+历史+架空"生成"九珠算兴亡·算盘梦里推演""白骨会翻供·警哨听真话"，金手指完全丢失，两案例均无系统形态）
- Category: Troubleshooting & Debugging
- Instructions:
  - 根因是算式矛盾：isTransmigration = !isSystem && !isFantasy && hasTrans——勾"穿越+系统"时 isSystem=true → isTransmigration=false，axisBlock 走 else 分支仍分配 ID_POOL 古代职业槽位，transmigrationBlock 的"禁职业直译"约束不注入，模型合出"现代商人穿越者"套话；修复为 needsFreeIdentity = isTransmigration || (isSystem && hasTrans)，该分支身份不预设职业槽位
  - 金手指载体丢失修复：gfSlotNote 强化为器物载体锁定（算盘/警哨/罗盘等自带超自然功能=偷换，器物只能是普通物件+面板另存）；MYSTICAL_CARRIER_RE 补"听出真话/真相""以X为载体/媒介""吹响→感知"等感知类词组
  - 白名单校验字段教训：detectIdeaCarrierDrift 原只查 golden_finger，扩展为合并 hook+logline 后 round25「一页万金」被 hook 里自然词"能兑换现实"误中 SYSTEM_FORM_TOKENS 的"兑换"而漏检——正确形态是分层：golden_finger 存在时只严格校验它，缺失时才回退 hook+logline 兜底（覆盖"金手指写在钩子字段"的漏字段形态）
  - IDEAS_SYSTEM 新增两条生成前铁律：禁随身物件穿越当金手指（器物只能是普通物件+面板另存）、禁死局限时开局（被迫行动不等于死局倒计时开场）；金手指载体铁律与差异化铁律并列
  - 验证 SOP：mock LLM 流式输出实锤/狡猾包装两版案例 → POST /api/ideas 确认全剔短路 error；单元测试断言词表命中+合法系统放行；全量回归 round7-27 零 fail
  - 测试素材：/tmp/opencode/test_round27.mjs（29 断言）；上游 sensenova 配额耗尽时端到端必须走本地 mock

[Project Knowledge Summary]
- Date: 2026-09-23
- Context: 第三十轮（v1.4.56）repair 路径门禁漏洞修复 + 用户定义正统系统文形态锁定 + 看点强化（用户实锤：「史官不敢写」无字卷宗显形+烧记忆案例绕过门禁，且系统文变成灵异玄幻、剧情无聊不如传统网文模板）
- Category: Troubleshooting & Debugging
- Instructions:
  - 核心漏洞：/ideas 的 LLM 修复路径（解析失败→repair 成功后）曾直接 `return end({ideas})` 原样放行——首解析失败时题材门禁/载体白名单全部跳过，「史官不敢写」就是从这个漏洞漏出的（新代码白名单单测能拦该案例，端到端却放行=修复路径没过门）。修复：门禁统一收口为 gateIdeas() 闭包，正常解析与修复两条路径都调用，修复产物全剔时同样短路 error。
  - 用户定义的正统系统文四要素（系统题材金手指硬约束，写进 gfSlotNote+GF_POOL 槽位+isSystem 块）：①可视面板——主角能看见并操作的界面；②任务闭环——开局第一个任务带明确奖惩，完成当场得奖励、失败当场受罚；③系统可交流——系统有性格，提示音/对话框与主角一来一回（催促/吐槽/讨价还价）；④金手指描述必须写出"发布任务→完成→结算"循环。GF_POOL 槽位全部改写成该形态。
  - 看点强化：IDEAS_SYSTEM 四问升级五问（⑤第一章兑现——金手指前几章必须完成一次任务→完成→奖励闭环，写不出前几章具体事件=创意没成形）；selling_point 必须具体事件/机制/反差，"智斗张力/悬疑氛围"类抽象空话视为未完成；isSystem 块加看点循环硬约束（高利害首任务/当场兑现奖励/系统人格交锋三选一，全无=废稿）。
  - 词表教训：'气运'会子串碰撞"真气运行"（武侠误报）、'飞升'碰撞"人气飞升"——修法：气运(?!行)、(?<!气)飞升；修仙体系词补 渡劫/炼气/筑基(期|境)/金丹/元婴/结丹/引气入体/御剑，刻意不收 真气/内力/法力（武侠合法词）。残页显形/烧记忆（代价灵异化）进黑名单兜底混合形态。
  - 第四种偷换形态：道具显灵/代价灵异化（卷宗自动显形被删历史、烧记忆换真相）——线索必须系统面板显示、积分结算，禁器物显灵、禁灵异代价替代系统惩罚。
  - E2E SOP（mock 三段式）：mock 按序返回 垃圾→垃圾→违规 JSON（触发 repair），repair 应答后切合法 JSON；测试服 3002+独立 NOVEL_DATA_DIR 隔离真实库，断言场景A=修复产物被剔+error、场景B=经典系统创意 done 放行（/tmp/opencode/e2e_round28.mjs，8 断言）。
  - 测试素材：/tmp/opencode/test_round28.mjs（35 断言）+ 全量 round7-28 sweep 零 fail（round27 四问断言随文案更新为五问）。

[Project Knowledge Summary]
- Date: 2026-09-23
- Context: 第三十一轮（v1.4.57）批内模板收敛修复（用户实锤：勾系统历史穿越架空生成三创意全是"无籍流民小摊起家+系统逼打工否则受罚"——四要素约束被执行成新模板）
- Category: Troubleshooting & Debugging
- Instructions:
  - 过度矫正教训：给生成前约束加硬性要素后，模型会把"合格线"当"剧情公式"逐条打钩——四要素（面板/任务闭环/可交流/结算循环）导致三个创意全是"系统发任务→不完成受罚→主角被鞭策"的同构监工文；约束措辞必须区分"合格线"与"看点公式"，并点名反模板形态（"系统是工具与杠杆，至少一个主角是主动追着奖励搞事"）。
  - "孤家寡人白手起家"这类模板化措辞会把整批创意带偏成同款开局（无籍流民×3）——自由身份分支改为枚举多样开局处境（无籍流民/有名籍小民/行脚客商/退役老卒/投亲访客/落魄书生）+ 强制批内互不相同。
  - 批内撞车门禁：identity 含同 keywords（无籍/流民/流人/死囚）的第二个创意剔除并报「开局身份撞车」——prompt 失守时生成后兜底，防整批同模板换皮。
  - 反套路池冲突 bug：ANTI_TROPE_POOL"金手指不得是面板/属性/等级形态"与系统题材四要素正面冲突，抽中即教模型拆面板——buildAntiTropeBlock(isSystemGenre) 按题材过滤冲突条目，/ideas 与方案层两处调用都要传旗标（方案层用 /系统|金手指|数据流|签到/ 判定）。
  - 六问新增⑥金手指主线咬合：主线核心冲突必须由金手指功能直接推动，金手指只当背景便利=废稿（实锤：汴京报雨人——签到随机奖励对贪墨案主线零贡献）。
  - ④ 灵异代价扩充：抹除他人记忆/让主角"从未存在"的现实改写型惩罚也算灵异代价（实锤：我在永乐开书坊——失败=被世人忘记）。
  - E2E SOP：mock 返回 3 创意（2 个无籍撞车+1 个有名籍）→ 断言撞车剔除消息+保留 2 个（/tmp/opencode/e2e_round29.mjs，4 断言）；测试素材 /tmp/opencode/test_round29.mjs（24 断言）。

[User Instruction Summary]
- Date: 2026-09-23
- Context: 第三十二轮（v1.4.58）用户明确指示精简禁令——"不要太多禁止"
- Instructions:
  - 删除枚举式开局处境列表（"开局处境必须从无籍流民、有名籍的小民…等形态中选取"）——这种枚举反过来限制了灵感，属过度约束。
  - 删除网文模板禁令清单（"禁止套用网文默认模板（如废物嫡子/退婚打脸/签到系统/新手礼包等）"）——列举具体模板名反而暗示模型避开，不如不给清单。
  - 穿越核心铁律只需记住两条：①孤家寡人（刚穿越到异世界时没有亲人朋友家人、没有任何恩情仇恨等既有关系）②身穿（肉身穿越，非魂穿/夺舍/附身）。
  - 安全网性质的 gate 门禁（投亲亲缘剔除、身份撞车、行业赛道撞车）保留——它们不约束生成方向，只兜底剔除违规产物。

[Project Knowledge Summary]
- Date: 2026-09-23
- Context: 第三十二轮（v1.4.58）精简禁令 + 行业赛道分组撞车修复
- Category: Troubleshooting & Debugging
- Instructions:
  - 过度约束教训：枚举开局处境形态（流民/客商/老卒/匠人/书生）本意是促差异化，实际反过来限制了模型想象空间，且枚举项"投亲不遇的访客"自带 bug（投亲即有亲，违反孤家寡人）——用户明确要求删枚举，只留核心铁律+安全网兜底。
  - 行业赛道撞车需按行业分组匹配：A 命中"常平仓"、C 命中"漕粮"是不同关键词但同一行业（粮政），逐词 Map 匹配会漏判——改为 SCENE_GROUPS 分组（粮政漕运/盐政/税务/驿站/河工），同组任一词命中即撞车。
  - prompt 层约束 vs gate 层安全网的分工：prompt 层只放核心铁律（身穿/孤家寡人/不打工/不直译现代职业），差异化与赛道去重交给 gate 门禁（投亲亲缘剔除+身份撞车+行业赛道撞车）——prompt 管方向，gate 管兜底。
  - E2E SOP：mock 返回 3 创意（A 无籍流民+常平仓, B 投亲不遇, C 有名籍+漕粮）→ 断言 B 亲缘剔除+C 赛道撞车剔除+保留 A（/tmp/opencode/e2e_round30.mjs，4 断言）；测试素材 /tmp/opencode/test_round30.mjs（26 断言）。

[User Instruction Summary]
- Date: 2026-09-23
- Context: 第三十三轮（v1.4.59）用户用 1.4.15 之前的旧版范例对比——"生成的灵感想法毫无看点和没有逻辑，1.4.15 之前的版本有看点多了，题材也没跑偏"
- Instructions:
  - 用户认可的标杆创意 = 陈若辰太史令爆款史书系统（穿越+系统+历史）：金手指、职业、主线三者咬合；因果链闭环零强凑；开篇钩子是完整小剧场（具体任务+两难+后果+金句"不爆更就爆毙"）。
  - 资产化处理：该范例全文写入 IDEAS_SYSTEM 作"看点标杆范例"（禁照抄、任何题材通用），三条标准（三咬合/因果链闭环/钩子小剧场）后续所有创意必须达到。

[Project Knowledge Summary]
- Date: 2026-09-23
- Context: 第三十三轮（v1.4.59）因果链第七问 + 看点标杆范例 + 共情读心异能拦截
- Category: Troubleshooting & Debugging
- Instructions:
  - 旧版本的好创意是可复用资产：用户点名 1.4.15 前的范例比新版本好——把范例原文+拆解写进 prompt 当 few-shot 标杆，比继续加负面禁令有效（负面清单只会缩小想象空间，正向标杆给出可达水准）。
  - 因果链断链是"毫无逻辑"的根因：受处分靠跑十公里撤处分、班长靠跑赢保送——利害被硬凑到与它无因果的事件上；IDEAS_SYSTEM 加第七问「必须做X才能Y的因果链成立吗」并用用户实锤例。
  - 异能泄漏新形态：「共情天赋能听到所有人情绪」混进现实校园题材——MYSTICAL_CARRIER_RE 补 '读心' / '共情(天赋|异能)' / '听(到|见)...(情绪|心声|想法|念头)'。
  - RegExp g flag + .test() 有状态（lastIndex 残留）：单测里直接 MYSTICAL_CARRIER_RE.test() 连续调用会假阴性；matchAll/match 无此问题——测试用 .match()。
  - E2E SOP：mock59(4159) 返回 3 校园创意（B 含共情异能）→ 断言载体剔除+保留 2（/tmp/opencode/e2e_round31.mjs，3 断言）；mock 创意的 genre 必须全词命中所选题材（含"言情"会被题材门禁先剔）；测试素材 /tmp/opencode/test_round31.mjs（22 断言）+ 全量 round7-31 sweep 零 fail。

[User Instruction Summary]
- Date: 2026-09-24
- Context: 第三十四轮（v1.4.60）用户要求：主内容区和右侧 AI 总管中间加一个窗口显示 AI 大模型思考过程，主内容区宽度缩小，思考过程用中文展示，继续增强优化 AI 大模型接入功能
- Instructions:
  - 「AI 思考过程」面板固定在主内容区与 AI 总管之间（think-col 300px、可折叠），主内容区 flex:1 随之收窄。
  - UI 文案全中文（思考中/已完成/调用失败/暂无思考内容）；思考正文按模型原始输出展示。
  - 思考功能提示写进「设置 → 思考功能」旁（thinking-live-tip）。

[Project Knowledge Summary]
- Date: 2026-09-24
- Context: 第三十四轮（v1.4.60）AI 思考过程面板全链路（llm reasoning 捕获 + SSE 实时流 + 前端四栏）
- Category: Build Methods
- Instructions:
  - reasoning 捕获单点在 llm.js chat() 包装器：begin/push/end 带 sid；流式吃 delta.reasoning_content/reasoning/thinking（必须 typeof string 守卫，防 bool 开关回显混入）；非流式吃 message.reasoning_content/reasoning/thinking_content；content 可能是分段数组 → textOf() 拍平防 "[object Object]"。
  - thinkingBus 并发教训：单 active 会话在并发 chat() 下互相封存/丢增量（E2E 并发跑 manager+ideas 出现空会话、reasoning 全丢）→ 改 Map(sid→会话) 按 sid 路由，已结束会话的迟到增量直接丢弃；snapshot 首帧带最近会话+历史环。
  - SSE 路由样板：GET /api/thinking/stream 仿 jobs/stream——writeHead text/event-stream + `data: JSON\n\n` + 首帧 snapshot + close 时退订。
  - 前端：stores/thinking.js（EventSource 单例订阅、跟随最新会话）+ ThinkingPanel.vue（历史下拉、底边近距才自动滚动、清空）+ Editor.vue 四栏（think-col 300px，collapse-btn.right 折叠钮）；3999 服务的是 web/dist，前端改动必须先构建才生效。
  - 构建/发版：cd /workspace && node scripts/build-and-patch.cjs --bump（递增 desktop+server 版本 → vite build → 生成 desktop/release/update-X.Y.Z.patch.json）；web/dist 与 release 补丁不入库，只提交源码。
  - 内存紧张（free < 500 MiB）时纯后端改动加 --no-build 跳过 vite build（peak 760 MiB），仅打包后端 + bump 版本号；非纯后端改动必须先杀掉 mock/测试服等非必要终端释放内存再构建。

[Project Knowledge Summary]
- Date: 2026-09-24
- Context: 第三十五轮（v1.4.61）方案生成截断自愈链路修复——chapterMaxOut 按批章数估算 + finish_reason=length 截断分流 + planRange 拆半重试 + 尾部占位补齐
- Category: Testing Methods + Troubleshooting & Debugging
- Instructions:
  - mock 端口扩展：mock61 = 4161（方案规划三模式 mock：truncate 截断首帧 / short 返回 85% 章节数 / size≥20 返回 40% 逼迫拆半）；mock56=4127、mock57=4128、mock59=4159、mock60=4160。
  - E2E SOP：mock61(4161) 三场景（truncate→截断自愈救回部分+拆半补全无占位 / short→17/20 达标接受+尾部 3 占位 / size≥20→8/10 不足→拆半各补 2 占位）→ 16 断言（/tmp/opencode/e2e_round33.mjs）；测试素材 /tmp/opencode/test_round33.mjs（19 断言）；全量 sweep round7-33 源测 + e2e 28/30/31/32/33 零 fail。
  - 既有问题（不影响交付）：e2e_round29 断言与 mock57 场景数据不同步——mock 返回"应天投亲客/临安漕粮官/汴京签王"但断言期望"临安扫货王/应天账房郎"，4 断言全 fail；ideas 链路本身正常，仅 mock 数据漂移，后续需同步 mock57 场景数据或更新断言。
  - mock 进程是 Node 常驻进程，修改 mock 源码后必须重启 mock 终端才生效（Node 不热加载）；e2e 跑完 mock 数据漂移排查首查 mock 源码版本 vs 运行进程版本。

[User Instruction Summary]
- Date: 2026-09-25
- Context: 第三十六轮（v1.4.62）用户要求：AI 大模型思考窗口的过程用中文展示（模型原始 reasoning 是英文，前端需要翻译成中文）
- Instructions:
  - 思考过程面板默认中文展示：reasoning 英文 → endSession 后异步翻译 → snapshot 推送替换前端显示。

[Project Knowledge Summary]
- Date: 2026-09-25
- Context: 第三十六轮（v1.4.62）思考过程翻译链路——thinkingBus endSession 异步翻译 + snapshot 推送 + chat skipThinking
- Category: Build Methods + Testing Methods + Troubleshooting & Debugging
- Instructions:
  - build-and-patch 代码已提交后必须用 --from <上个版本 commit> 指定基准，否则 patch 只含版本号 bump 不含功能代码（默认基准 HEAD 对比工作树，已提交的改动不在 diff 内）。
  - mock62 = 4162（翻译 E2E 双模式 mock：非翻译请求返回英文 reasoning_content + 英文 content，翻译请求返回中文）；5 断言（/tmp/opencode/e2e_thinking_translate.mjs）。
  - llm.js chatInner 流式判断 isStream = typeof onDelta === 'function'（line 306）——翻译等无 onDelta 的请求走非流式路径，mock SSE 会 JSON.parse 失败；解决：传 onDelta: () => {} 空回调触发流式路径。
  - 测试：test_round32 36 断言（thinkingBus 并发/迟到增量/幂等 end + 流式/非流式 reasoning + content 数组拍平 + 失败置 error）+ e2e_round32 12 断言（mock60:4160，并发触发 manager chat+ideas，断言 snapshot/think_start/think_delta/think_end chars>0/正文未混入思考）+ round7-32 全量 sweep 零 fail。

[Project Knowledge Summary]
- Date: 2026-09-25
- Context: 第三十七轮（v1.4.63）授权条 XML fallback 修复 + 正文去 AI 味/文笔/逻辑增强
- Category: Troubleshooting & Debugging + Testing Methods + Environment Configuration
- Instructions:
  - 授权条不弹的根因排查链：模型不返回原生 tool_calls（不支持 function calling 或不选择调用）→ 后端走无 pending 分支只回 {reply, toolCalls:[]} → 前端读不到 pendingToolCalls。修复：managerSystemContext 注入完整工具列表+XML 调用格式（<invoke name> + <parameter name>），模型在 content 里写 XML 也能被 llm.js:640 的 parseTextToolCalls 解析；行为准则加"写操作必须调工具，禁止口头回复不调工具"。前端 same 竞态是第二丢点：originId 应取 this.loadedNovelId（send 开头先与参数同步），防止 watch 异步延迟判 false 丢弃 pendingToolCalls。
  - manager 路由挂 /api 前缀：E2E/脚本必须用 /api/manager/chat、/api/manager/tool/:id/reject，裸路径 404；reject 无 status 检查可重复调用（幂等 200）。
  - mock63 = 4163（XML fallback E2E mock：忽略请求 tools，/大纲/ → content 返回 update_outline XML、/进度/ → get_novel_progress XML）；e2e_manager_tool_auth.mjs 13 断言：写类 XML → pendingToolCalls 非空 + reject 清理；读类 XML → 直接执行无 pending + r2 回合返回 toolCalls。
  - 测试实例隔离样板：PORT=3002 NOVEL_DATA_DIR=/tmp/opencode/novel-data-round37 node index.js，与 3999 生产实例互不干扰；本轮 e2e 28/30/31/32/33（8+4+3+12+16）+ thinking_translate 5 + round7-33 sweep 27 + round34 静态 32 全零 fail。
  - Write/Edit 工具参数含 XML 标签会被参数解析器截断（</parameter> 提前闭合参数）——写含 XML 内容的文件（如 mock 服务器返回 XML 工具调用）必须用 bash heredoc + String.fromCharCode(60) 拼 XML 标签，禁止在工具参数里直接写 <parameter>/<invoke> 字面量。

[Project Knowledge Summary]
- Date: 2026-09-26
- Context: 第三十八轮（v1.4.64）章节记忆链补建修复——手动粘贴章节续不上/剧情重演/未来元素提前泄漏
- Category: Troubleshooting & Debugging + Testing Methods + Build Methods
- Instructions:
  - 手动粘贴章节"续不上"根因排查链：PUT /novels/:id/chapters/:idx 只存标题/正文，未经过生成管线的记忆后处理（摘要/角色状态/关键事实/伏笔）→ 粘贴章无摘要 → 前情摘要链、脉络时间线、角色状态快照全部缺失，模型只能看到上一章末尾几百字（旧 prevTailLen=800）→ 续写重演。修复三件套：backfillChapterMemory（无摘要近期章节 ≤3 章补建摘要+角色状态；生成路由开头同步补建 + PUT 保存后台补建，幂等无害）；PUT 正文变化超 30% 作废旧摘要；prevTailLen 分级 1200（有摘要）/2000（无摘要时正文为唯一前情来源）。
  - 未来元素提前泄漏（未创办先拥有）修复：outlineDisciplineBlock 注入 userPrompt——大纲/时间线后续元素（组织/势力/物品/功法/头衔/官职/人脉）一律视为"尚未发生"，严禁以已成立状态写入正文，全章节生效（开篇另有 openingScopeBlock idx≤3 双层防护）。
  - 跨章对话复读检测（5d）：findDuplicateDialogues（lib.js 导出，引号对话 ≥8 字交集）进质量循环，≥2 处触发定向润色——长公共子串（5c）只能抓连续大段复述，短对话逐句复读由这里兜底。
  - E2E SOP：mock64=4164（全任务分流 mock：plan/骨架/细纲 SSE + 速记员摘要纯文本 + 各审查员 JSON + 默认流式返回正文散文；capture/req-N.txt 存每次请求供断言）；e2e_round38.mjs 23 断言（PUT 摘要作废→后台补建→生成上下文含补建摘要/1200 字结尾段/大纲时序纪律块）。测试粘贴正文必须逐段变化且长度 >1250 字——8+ 字重复串会触发跨章复读/固化检测进入润色循环；正文太短时 slice(-1200) 返回全文导致截断断言失真。
  - 测试素材 /tmp/opencode/test_round38.mjs（19 断言：findDuplicateDialogues 单测 + routes.js 代码存在性）；全量 sweep round7-34 静态 28/0（round7-12 无汇总行，按退出码判断——用输出 tail 判定会误报）；e2e 28/30/31/32/33 5/0（round29 mock57 数据漂移依旧不阻塞）+ manager_tool_auth 13/0（3999 补丁后验证无回归）。
  - server 入口是 /workspace/server/index.js（包根目录，src/index.js 不存在）；本环境 node 22.22.0 不支持 --no-warn 参数，直接 node index.js 启动。

[Project Knowledge Summary]
- Date: 2026-09-26
- Context: 第三十九轮（v1.4.65）规划概要衔接校准 + 记忆下探第2章 + AI味软档位 + 补建关键剧情 + 润色改写示范
- Category: Troubleshooting & Debugging + Testing Methods + Build Methods
- Instructions:
  - 规划概要与实际正文脱节根因：本章剧情概要用的是 ch2 的规划摘要，而规划摘要续接的是"规划中的 ch1"，与用户粘贴的 ch1 实际正文脱节 → 模型按规划走 → 续不上。修复：calibrateNextSummary（routes.js ~394）生成前调 LLM 判定上一章实际末尾（slice(-1200)）与本章规划概要的衔接性，脱节时改写概要并落库 + 走 summaryOverride 注入生成上下文【本章剧情概要】+ arcTimelineBlock；衔接正常返回 null 不改写。状态提示"已自动校准第 N 章概要"。校准调用 maxTokens 400，低成本自愈所有脱节来源（粘贴/手改/导入）。
  - structureFixes 清空时序陷阱：section 5（表达层结构检测）原有 `structureFixes = []` 清空，会把 section 2（AI 味检测）软档位推入的修复项一起冲掉 → 软档位修复项永远到不了 wq 循环的润色调用。修复：清空点从 section 5 移到 attempt 循环开头（`for (let attempt...) { structureFixes = [];`），section 2 和 section 5 的 push 在同一 attempt 内累加，最终一起传给 iteratePolish 的 extraIssues。
  - AI 味软档位（score 0.6×阈值~阈值）：临界分不值得整章重生成，转 structureFixes 定向润色逐条清除——regex 分支 `regexTotal > aiScorePass()*0.6 && bl.length`、LLM 分支 `total > aiScorePass()*0.6 && (det.issues.length || templateHits)`。wq 循环 needsPolish=false 但 structureFixes 非空时仍跑一轮 iteratePolish（extraIssues: structureFixes），润色后 `if (!needsPolish) structureFixes = []` 清空避免重复。
  - 记忆一致性校验门禁 idx>2 改为 idx>=2：第 2 章（粘贴 ch1 后续写）也走 checkMemoryConsistency；memory.js 内部记忆库为空时提前返回，不会误报。
  - backfillChapterMemory 扩展：补建时同时提取关键剧情事实（KEY_MOMENTS_SYSTEM → addKeyMomentUnique）和伏笔（FORESHADOW_ANALYZE_SYSTEM → insertForeshadowUnique），为后续章节提供完整记忆链。
  - POLISH_SYSTEM 改写示范：6 组"原句→改写后"示例（删情绪解释/递进句/伪深度感悟/心理旁白/模糊量词/空泛拟人），教模型"怎么改"而非照抄。
  - build-and-patch 补丁应用方式：POST /api/update/apply 期望 patch JSON 在请求体（`-d @file.patch.json`），不是 `{patchPath}`。代码已提交时需 `--from HEAD~1`（脚本自动检测：有未提交改动用 HEAD，否则 HEAD~1；但 --bump 创建未提交 package.json 会使检测误判为"有未提交改动"→ baseline=HEAD → 遗漏已提交代码）。
  - 测试素材：mock65=4165（diverge/connected 模式切换 + score-8 AI 检测 + 记忆一致性 + 关键剧情）；e2e_round39.mjs 15 断言（A:diverge 校准+落库+生成上下文含校准概要+记忆校验+关键剧情补建；B:connected 不误改+软档位润色）；test_round39.mjs 39 断言。全量回归：static sweep round7-34 28/0、e2e 28/30/31/32/33 43/0、round29 0/4（预存不阻塞）、round38 19+23/0、manager 13/0。

[Project Knowledge Summary]
- Date: 2026-09-27
- Context: 第四十轮（v1.4.66）正文优先方案（content-first-plan）——方案生成支持粘贴已有正文，既定事实锚定后续剧情
- Category: Troubleshooting & Debugging + Testing Methods + Build Methods + Environment Configuration
- Instructions:
  - 功能目标：用户在方案生成流程粘贴已写好的第一章正文（existingChapters），方案以实际正文为既定事实锚点（补建记忆 → 方案提示词既定事实块 → applyPlan 按序号恢复正文），从源头消除方案与正文脱节。
  - 核心机制：POST /plan 新增 existingChapters 参数（≥200字校验，400 拒绝过短）；已有正文落库 source=user（db.js ensureColumn chapters.source 迁移）；backfillChapterMemory 补建摘要/关键剧情/伏笔后注入方案提示词【作者已完成章节（既定事实，方案必须与之相容）】；applyPlan 按章节序号恢复 user 来源正文（优先补建摘要），AI 章节保持标题+概要匹配恢复。
  - 关键顺序陷阱：DELETE FROM foreshadowings 必须在已有正文落库+补建之前执行，否则补建写入的伏笔会被清空。
  - 章节批次提示词（请规划第 X 至第 Y 章）也需注入 existingBlock——否则批次间规划会忽略已有正文锚点。
  - applyPlan existingIndices：plan 路由显式传 existingChapters.map(e=>e.index)；无参数时自动推导 source=user 的章节按序号恢复；超额 user 章节在计划章节后追加。
  - 手动保存 PUT /chapters/:idx 正文变化时标记 source=user；AI 生成落库 source=ai（UPDATE/INSERT 均含）。
  - 前端 SetupPanel：折叠面板"已有开头正文（可选，至少 200 字）"，startPlan 校验后传 existingChapters=[{index:1,content}]。
  - 测试素材：mock66=4166（复用 mock65 全任务分流 + plan-with-existingChapters）；test_round40.mjs 46 断言；e2e_round40.mjs 25 断言（A:过短400；B:粘贴→补建→既定事实块→applyPlan保留正文+source=user；C:无existingChapters重跑→source自动保留；D:AI生成source=ai+生成上下文含ch1结尾）。
  - 全量回归：static sweep round7-34 31/0、e2e 28/30/31/32/33 5/0（round29 0/4 预存不阻塞）、round38/39/40 3/0、manager_tool_auth 13/0。
  - 环境注意：node 22.22.0 不支持 --no-warn 参数；E2E 测试服务器端口与数据目录需独立（3002/round39、3004/round40c），mock 端口按轮次递增（mock65=4165、mock66=4166）。

[Project Knowledge Summary]
- Date: 2026-09-28
- Context: 第四十一轮（v1.4.67）生成质量增强——逻辑校验全章抽样 + 重试耗尽后逻辑问题定向修复（用户反馈"降低AI味/提高质量/避免剧情没逻辑"）
- Category: Troubleshooting & Debugging + Testing Methods
- Instructions:
  - 三个具体弱点及修复：(1) checkPlotConsistency（memory.js）只截 slice(0,5000)，长章节后半段逻辑问题漏检 → 改 sampleChapterForCheck 全章抽样（头2000+中段900×2+尾800）；(2) 可读性检测（routes.js）只取前3000+后500，中段盲区 → 改四段均匀采样（前+1/4+1/2+3/4+尾600，与 AI 深检同策略）；(3) iteratePlotFix（routes.js:572）是死代码从未被调用，重试耗尽后逻辑问题只走通用润色（润色修不了因果链）→ 重试耗尽后按问题类型分流：匹配 /剧情逻辑|记忆库|因果|时间线|空间|动机|称呼与身份|设定漂移/ 的走 iteratePlotFix（预算-2，长度<50%拒采纳），其余走 iteratePolish 且 extraIssues 排除已修复逻辑问题。
  - 质量门顺序（routes.js 生成循环内）：0b 对话比例 → 0c 泄漏/思考残留 → 1 题材跑题 → 2 AI 味（regex 先行，超阈值直接 problems 不再 LLM 深检）→ 2b 可读性（仅 problems 空时）→ 3 章内逻辑校验（仅 problems 空时）→ 3b 跨章记忆校验（idx>=2 且 problems 空时）→ 4 行为逻辑正则 → 5 结构正则。前几道不过后面全部跳过，mock 正文必须过 regex 门（blacklistPenalty=0、无模板命中、对话行占比≥8%）才能测到逻辑校验。
  - 测试素材设计要点：验证采样覆盖率的 mock 正文需 >5000 字（旧逻辑校验截断 5000）且中段锚点 >3000 字（旧可读性采样前3000）；用 build_prose.mjs 生成后必须跑真实 lib.js 扫描器（scanAiPatterns/scanOpeningCliche/scanEndingHookCliche/scanTimelineContradiction）确认零命中，否则质量门拦截导致后续检测不执行；对话行需「」引号开头/结尾才算入对话比例；capture 断言排序按数字（req-10 排在 req-2 前的字典序陷阱）。
  - iteratePlotFix 复检调用 checkPlotConsistency(idx=-1)，mock 恒 fail 模式下修复仍会采纳（fixed=true），复检只决定是否提前收敛第二轮。
  - mock67=4167（normal/logicfail 模式；润色回显输入原稿模拟"局部改写"，逻辑修复返回 FIXED_PROSE 含动机铺垫句）；e2e_round41.mjs 14 断言（A:全章抽样尾部锚点+中略标记+可读性四段采样中段/尾部锚点；B:逻辑校验5次调用+逻辑修补编辑2次+落库为修复版）；test_round41.mjs 26 断言。
  - 全量回归：static sweep round7-41 全绿、e2e 28/30/31/32/33/38/39/40 全绿、manager 13/0（round40 偶发 1 fail 重跑消失，round29 预存不阻塞）。

[Project Knowledge Summary]
- Date: 2026-10-06
- Context: Discovered by Agent while hardening /ideas + plan against superpower leak / investigation-subplot flood / low-stakes isomorphism (v1.4.68)
- Category: Troubleshooting & Debugging
- Instructions:
  - 现实向引擎双轨：`buildIdeasEngineBlock(genreList,{isSystem,hasTrans})` 仅在 `!hasTrueFantasyTag` 时注入；武侠走现实向但 SUPERPOWER_RE 不拦内功/轻功。方案层同步点：`buildPlanGenreConformity` 系统注 + PLAN_SKELETON_SYSTEM 暗线/硬利害。
  - 门禁顺序：题材 → 载体（MYSTICAL_CARRIER_RE）→ 引擎（SUPERPOWER / 未勾系统扫 SYSTEM_LEAK / 未勾穿越扫 TRANS_LEAK / 非悬疑扫 INVESTIGATION / 非系统现实金手指须含 REALISTIC_TOKENS）→ 身份撞车 → 赛道撞车。词表全部非全局，禁止 `.test()` 带 `g`。
  - 槽位去超凡：GF_POOL 青春/都市改为可训练现实优势；系统槽「信息溯源/破案达标」改为「情报汇编」。知识库块加失配警示：只借技法不借悬疑/超凡/系统打卡结构。
  - 验证：`NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs`（65 断言）。纯后端改动打补丁用 `node scripts/build-and-patch.cjs --bump --no-build`。

[Project Knowledge Summary]
- Date: 2026-10-07
- Context: Discovered by Agent while fixing genre drift when only 玄幻 selected (v1.4.69)
- Category: Troubleshooting & Debugging
- Instructions:
  - 根因教训：题材动态禁令表必须按家族放行。DEFINING_KEYWORDS 平铺禁词在只勾「玄幻」时把灵气/修炼/仙侠/修仙/仙 一起禁掉，模型被迫写无灵气江湖权谋（刻符匠/接伤病/学招忘记忆三条废稿）。GENRE_FAMILIES + bannedDefiningKeywords：勾族内任一成员，同族词整体放行；跨族词照禁。
  - 反套路池也是污染源：ANTI_TROPE_POOL 的「不得发生在宗门/学院/家族」「大陆/王国/宗门宏观切入」在玄幻抽中即拆正统舞台。buildAntiTropeBlock(isSystem, genre) 第二参传题材串，isXuanhuanGenre 命中时过滤含「宗门」条目；genre→家族判定正则需先于 ANTI_TROPE 使用（isXuanhuanGenre 导出自 prompts.js）。
  - 玄幻正统门禁：XUAN_CANON_RE（灵气|灵力|灵根|修炼|境界|筑基|金丹|炼气|元婴|宗门|功法|法宝|丹药|秘境|天劫|灵田|散修|御剑|渡劫|灵兽|飞剑，非全局），gateIdeas 中 !test 即剔除；猎奇自残代价用 closure 内 XUAN_GROTESQUE_RE 精准拦截（玄幻代价口径=灵力反噬/走火入魔/境界反跌/寿元/丹毒）。buildXuanhuanCanonBlock 注入 userPrompt；GF_POOL/ID_POOL isFantasy 分轨（xuan 用灵根/功法/法宝/丹道/灵兽槽位+外门杂役/散修/药童身份）。
  - 标杆范例污染：IDEAS_SYSTEM 标杆「陈若辰」是穿越+系统+朝堂气质，须在限域段明确「勾了玄幻就写修炼世界」。
  - 验证：test_ideas_engine.mjs 扩至 99 断言（家族放行 12 项、canon 门禁 8 项、反套路 60 抽零宗门泄漏等）。

[Project Knowledge Summary]
- Date: 2026-10-07
- Context: Discovered by Agent while fixing multi-genre coverage collapse (v1.4.70)
- Category: Troubleshooting & Debugging
- Instructions:
  - 题材多选塌陷教训：勾「校园+青春+都市+言情」时模型按最省力原则三条全写校内行政争议（顶名单申诉/解散军令状/图书馆投票），舞台、冲突骨架、情感基调三重同构，言情与都市双缺席。旧门禁全部漏拦：SCENE_GROUPS 只有古代衙门组、身份撞车只看无籍流民词、引擎同构检查的机制枚举把"制度维权"算过了。
  - 修复三层：① prompts.js 新增 buildGenreCoverageBlock(genreList, ideaCount, {isMaleChannel})——校园+都市同勾强制舞台分轨（校内≤1）、言情勾选要求爱情线为至少 ceil(N*0.6) 个创意的核心引擎（男频豁免）、行政争议翻盘模板整批限一；注入 userPrompt（engineBlock 之后）。② isYouth 且勾都市时 ID_POOL 混入校门外年轻身份（毕业生/合租青年/摊主/实习生/副业青年），纯学生池是把创意摁在校内的源头。③ gateIdeas 新增校园舞台撞车门禁（校内词≥2 即算校内舞台，勾都市时整批限 1）+ SCENE_GROUPS 增「行政争议申辩翻盘」组（顶替/申诉/公示/军令状/投票/解散等）。
  - 通用教训：多选题材必须在提示词里写"覆盖分配"（哪个创意扛哪条题材线），只靠"genre 字段从所选里选"不够——模型默认全写最熟悉的组合；撞车门禁词表要跟着新事故题材走，古代衙门组词表对校园冲突零覆盖。
  - 验证：test_ideas_engine.mjs 扩至 115 断言（覆盖块 10 项 + 三条废稿门禁前提 6 项）。

[Project Knowledge Summary]
- Date: 2026-10-07
- Context: Discovered by Agent while fixing modern 灵异 genre drifting to ancient worldbuilding (v1.4.71)
- Category: Troubleshooting & Debugging
- Instructions:
  - 年代维度是整个灵感系统从未锁定过的盲区：灵异/恐怖走 isFantasy 分轨后 engineBlock 返回空、题材贴合块只管元素不管时代——模型抽到玄学就默认脑补古代算命先生世界观（用户实锤：要现代灵异恐怖，产出古代背景+"每算一卦碎一块骨头只剩七次"）。教训：题材=元素+年代两个维度，只锁元素的贴合块拦不住时代跑偏。
  - 修复：buildHorrorEraBlock(genreList)——勾灵异/恐怖且未勾穿越/架空/历史/古代/玄幻/民国时锁现代当代（手机/监控/网约车在场，舞台取老小区/地下车库/医院/出租屋）； HORROR_ANCIENT_ERA_RE（朝廷/衙门/钦天监/卦摊/长袍马褂等成建制古代政权词）做时代门禁；HORROR_BODY_COUNTER_RE 拦"每算命一次碎一块骨头"式身体自残计数器代价——恐怖代价口径=因果债/规则反噬/执念盯人/越接近真相越被盯上。
  - 灵异+历史/穿越/民国组合仍放行古代（时代由所勾时代标签决定，不做强加约束）。
  - 验证：test_ideas_engine.mjs 扩至 130 断言（时代块 7 项 + 代价/时代正则含误伤负例 7 项）。

[Project Knowledge Summary]
- Date: 2026-10-07
- Context: Discovered by Agent while restructuring /ideas from prohibition-stacking to positive guidance (v1.4.72, response to 4th consecutive quality complaint)
- Category: Troubleshooting & Debugging + Environment Configuration
- Instructions:
  - 连续四轮「加禁令+门禁」后质量仍被差评的根因是架构级的两条：① /ideas 生成调用从不传 temperature，被 llm.js chatDefaults 的 wantsJson=0.4 默认值锁死在最低创意温度——模型物理上只能输出统计学最安全的平庸开局；② 提示词只有限制没有正向引导：多个禁令块+唯一范例范例（古代系统文气质），模型注意力全花在合规，范例又只示范一种气质。教训：创意类生成任务温度至少 0.9+，且 prompt 里正例的示范作用大于禁令。
  - v1.4.72 方案（减法+正向，未再新增任何禁令）：runLLMStream 透传 temperature + ideas 传 0.95；IDEAS_SYSTEM 头部加「先有趣再合规」第一原则；buildFunEngineBlock 趣味引擎槽位（FUN_ENGINE_POOL 16 种看点发动机按创意分配，与题材硬约束冲突时以题材为底线）；buildIdeaExamplesBlock 按题材家族配多标杆（现代灵异/都市言情/校园青春/玄幻，严禁复用人名情节）；清理所有提示词字符串内的"实锤vX"事故复盘叙事（只留在代码注释）。
  - llm.js 温度解析：chat opts.temperature 优先 → wantsJson ? 0.4 : cfg.temperature || 0.9。任何 JSON 输出但需要创造性的调用都必须显式传 temperature，否则吃隐性降级（全文件搜 temperature 可盘点已显式传参位置，ideas 路径为 routes.js 两个调用点 + runLLMStream 三处透传）。
  - 验证：test_ideas_engine.mjs 扩至 143 断言（趣味槽位不重复/标杆按家族命中/新增块零复盘词/IDEAS_SYSTEM 含第一原则）。

[Project Knowledge Summary]
- Date: 2026-10-07
- Context: Discovered by Agent after user rejected "make every idea fun" (v1.4.73)
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户口径：灵感生成器只按勾选的题材和风格写，不要额外加「必须有趣/必须燃/必须翻盘」。伤感言情被爽点引擎绑架是 v1.4.72 的过纠。
  - v1.4.73：IDEAS_SYSTEM 第一原则改为「只按用户勾选的题材和风格写」；六问②钩子形态跟风格走；presetBlock 升为【创作风格硬约束】；userPrompt 不再注入 funBlock（buildFunEngineBlock 退出生成路径）。
  - 风格未勾选时 presetBlock 为空，不臆造基调。

[Project Knowledge Summary]
- Date: 2026-10-08
- Context: Discovered by Agent while fixing romance ideas drifting to labor/demolition/sports plots (v1.4.74)
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户勾「都市+校园+青春+言情」仍产出讨薪/拆迁/冲线三条：根因是硬利害下限把「限期之约/当众冲突」当合格线，模型用外部事件交差，感情当配菜。覆盖块只写比例，没按创意锁槽位。
  - v1.4.74：言情走单独硬利害（代价落在两人关系上，讨薪/拆迁/冲线只能当背景）；校园+都市+言情按创意发舞台槽位；外部事件翻盘模板整批限一。
  - ideas 温度不再写死 0.95：用 config.temperature（用户开到最高时生效），缺省 0.9。写死温度会盖掉用户设置。

[Project Knowledge Summary]
- Date: 2026-10-08
- Context: Discovered by Agent while reducing AI flavor in generated prose (v1.4.75)
- Category: Troubleshooting & Debugging
- Instructions:
  - 正文去AI味不要再往 CHAPTER_SYSTEM 堆禁令清单。漏拦的是影视分镜腔（这一幕/目光落在/声音响起）、解释旁白（这意味着/这代表着）、简历式出场（约莫二十五岁、身材修长五官立体）。这三类旧扫描器全漏。
  - v1.4.75：lib.js 新增 scanCinematicNarration / scanExplainAside / scanResumeIntro，挂入 scanAiPatterns + 质量门 structureFixes；ANTI_AI_STYLE / POLISH_SYSTEM / AI_DETECT 只加对应短正例与 52-54 类。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node --test server/test/scan_ai_patterns.test.js（13 断言）。纯后端改动打补丁用 `node scripts/build-and-patch.cjs --bump --no-build`。

[Project Knowledge Summary]
- Date: 2026-10-08
- Context: Discovered by Agent while slimming /ideas prompts (v1.4.76)
- Category: Troubleshooting & Debugging
- Instructions:
  - 禁令块会抢注意力：IDEAS_SYSTEM 把穿越器物/死局限时/系统载体细则写进全题材后，都市言情也会先交差合规。穿越/系统细则只留给 transmigrationBlock 与 isSystem 题材贴合块；门禁正则仍拦泄漏。
  - v1.4.76：IDEAS_SYSTEM 压到约 1700 字；砍「违反即废稿/最高优先级」叠床；buildAntiTropeBlock 退出 /ideas 与 /plan 生成路径（函数与测试池保留）。都市+校园+青春+言情静态块约 3161 字。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs（151 断言）。纯后端改动打补丁用 `node scripts/build-and-patch.cjs --bump --no-build`。

[Project Knowledge Summary]
- Date: 2026-10-09
- Context: Discovered by Agent while fixing idea-card → plan handoff (v1.4.77)
- Category: Troubleshooting & Debugging
- Instructions:
  - 灵感卡片质量低、选完后大纲也低的根因是交接断链：前端 `createFromIdea` 只把 logline+hook 写入 novels.concept；方案层 `CONCEPT_FIDELITY_CORE` +「未提及严禁添加」把金手指/身份/H5 当禁补项丢掉。
  - v1.4.77：`formatIdeaAsConcept`（prompts.js 与 web/src/utils/format.js 各一份）把主角身份/金手指/卖点/前五章拼进 concept；`POST /novels` 收 `idea` 对象并落 `protagonist_name`；方案层改为「种子锁定+允许展开」；命名隔离不再把灵感主角名当样本禁掉。改前端必须去掉 `--no-build`。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs（167 断言）。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while fixing plan quality complaints: genre mismatch / no selling points / duplicate regenerations (v1.4.78)
- Category: Troubleshooting & Debugging
- Instructions:
  - 方案与勾选题材不符的根因：`buildNovelFromIdea` 只传卡片单一题材，勾选全集在建书时丢失。v1.4.78：前端传 `checkedGenres`，`POST /novels` 落 `novels.checked_genres`（ensureColumn），方案 prompt 注入【勾选题材全集】块（主题材定基调，其余以副线/舞台/关系线融入）。
  - 方案重复生成雷同的根因：方案层 LLM 调用没传 temperature，被 llm.js `wantsJson` 默认 0.4 锁死（近乎确定性输出）。v1.4.78：`planTemp = Number(config.temperature) || 0.7` 传入 streamCollect 两路 + jsonFrom 两路降级重试。
  - 方案没看点的机器校验盲区：`detectSeedLoss` 只认引号短语/能力句，解析不到 `formatIdeaAsConcept` 的结构化行。v1.4.78：解析「核心卖点：1.」与「前五章方向：第N章」条目，全组零命中即报 violation 进重试；PLAN_SKELETON_SYSTEM 加「核心卖点逐条落位」铁律。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs（183 断言）+ server/test/scan_ai_patterns.test.js（13）。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while raising idea quality to top-10 web-novel level and hardening genre conformity (v1.4.79)
- Category: Troubleshooting & Debugging
- Instructions:
  - 灵感质量低的根因：创意只有开局钩子没有长线发动机；玄幻作为真超凡题材引擎块为空（反套路压力全在现实向）；槽位池 10×10 全用户共享；玄幻标杆库只有 1 条固定。
  - v1.4.79 四件套：①IDEAS_SYSTEM 自检⑦全书发动机（收集/攀登/经营/约战夺还/规则探索五选一钉进 logline，金手指须可反复用+升级路径，personality 须是性格武器）；②玄幻引擎块（反模板开局：禁退婚/老爷爷/废柴当众打脸/悬崖秘籍；金手指规则化；批内机制差异）；③玄幻槽位池 10→16（撤「秘境机缘」）；④标杆库玄幻 3 条+历史/穿越 1 条（EXAMPLE_BANK 已导出）。
  - 跑题门禁收紧：玄幻金手指必须含修炼语汇（XUAN_CANON_RE 只测 blob 挡不住"挂玄幻皮的现代异能文"）；XUAN_TEMPLATE_RE 拦模板开局；多题材覆盖检查 checkCoverage + 带反馈补救轮 rescueRound（全灭或覆盖缺口时把违规原因追加进提示词自动重试一轮，生成收口为 runIdeaGen）。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs（210 断言）。注意：历史家族现在有标杆，"无匹配家族不硬塞标杆"断言须用科幻等真正无标杆题材。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while fixing campus-genre off-topic report: checked 校园言情, got "报社主编给校园女生写情书" (v1.4.80)
- Category: Troubleshooting & Debugging
- Instructions:
  - 校园跑题+变态的根因：校园题材只有零散约束（分轨/硬利害），身份无硬边界、恋爱无年龄边界。
  - v1.4.80：buildYouthEngineBlock（身份锁学生/刚毕业年轻人、恋爱双方必须同龄、长线发动机五选一、反模板、青春质感）；身份双闸 YOUTH_ADULT_RE（黑名单：主编/经理/老师/班主任/校长/家长等）+ YOUTH_OK_RE 白名单（含都市青年池：主理人/摆摊/裸辞/副业/合租，防误伤）；YOUTH_CREEP_RE 拦成年人情感线（间隔类必须允许逗号——「报社主编，他的工作是……写情书」跨逗号命中）。
  - 门禁位置：gateIdeas 内玄幻门禁之后、灵异时代锁之前；正则与引擎块都放 prompts.js 导出（与 IDEAS_*_RE 同模式），routes.js 只导入使用。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs（224 断言）。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while进一步去跑题/去雷同、拉高灵感质量 (v1.4.81)
- Category: Troubleshooting & Debugging
- Instructions:
  - 跑题两类根因：①题材覆盖靠 genre 字段合规，不保证正文有该题材核心内容（贴错标签式跑题：科幻标签写都市恋爱）；②雷同根因是固定 GF_POOL×ID_POOL 槽位，同题材用户跨批次必撞。
  - v1.4.81 三件套：①GENRE_CONTENT_TAGS 正向题材内容门禁（prompts.js 导出；genreRe 认领家族+contentRe 校验正文+notGenreRe 真超凡豁免），挂在 gateIdeas 的 genreAllowed 之后；②第三差异化轴 conflictSlots（通用/言情关系型两池，shuffle 后按 creative 注入「核心冲突机制必须围绕…展开」）；③句式反同构（IDEAS_SYSTEM 差异化加禁令 + 标杆块加「严禁套用范例句式模板」）。
  - 跨批次去重 excludeBlock 增强：字段加 hook、上限 12→20。
  - 门禁正则禁带 g 标志；IDEAS_SYSTEM 须 <2400 字（加句式禁令后仍达标）。
  - 验证：NOVEL_DATA_DIR=/tmp/novel-test-data node /tmp/opencode/test_ideas_engine.mjs（236 断言）+ node --test server/test/scan_ai_patterns.test.js（13）。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while用户实报只勾玄幻时整批创意开局同构、文笔有病句 (v1.4.82)
- Category: Troubleshooting & Debugging
- Instructions:
  - 实报样本：残丹追魂录 与 三年因果符 都是"亡故长辈留遗物/遗言 → 低阶少年凭感知/手绘能力收集或交付"同一骨架，且 hook 有病句（"嗅到亡父的控火手法"手法不可嗅、收集药材与线索混用）。
  - 根因：前几轴只管"能力/身份/冲突"，管不到"故事为什么从这一刻开始"，缺开场驱动轴；软性"要差异化"规则弱模型会忽略。
  - v1.4.82 三件套：①第四差异化轴 OPENING_DRIVES（7 型非遗志驱动：当场利害/意外卷入/野心求取/关系守护/契约交易/错位误会/立足求生），shuffle 按创意分配，遗志继承默认不派发；axisBlock 追加"严禁把亡故长辈遗物/遗言/托付当默认开场"；②开场驱动收敛闸（LEGACY_OPEN_RE 命中"临终/咽气/遗言/遗物/亡父/亡母/师父给塞留托"式开局，整批>1 剔重）；③IDEAS_SYSTEM 加"文笔底线"（禁名词堆叠/语义乱搭/病句，给反例）。
  - 位置：OPENING_DRIVES/driveSlots 在 routes.js conflictSlots 之后；收敛闸在 gateIdeas 正向题材门禁之后。
  - 验证：test_ideas_engine.mjs（242 断言）+ scan_ai_patterns.test.js（13）。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while用户实报"故事撑不起一部小说/勾玄幻仍跑题/题材间都相似" (v1.4.83)
- Category: Troubleshooting & Debugging
- Instructions:
  - "撑不起小说"根因：创意 JSON 没有对抗轴/中心问题/内在弧光，种子是"差事"（收集/交付），方案层受"不得另换主冲突"约束也长不出小说。
  - v1.4.83 故事引擎：创意 schema 加 story_engine 四字段（central_question/antagonist/escalation/inner_need）；IDEAS_SYSTEM ⑦ 改写为"故事引擎不是差事"；formatIdeaAsConcept 渲染进 concept 传给方案层；方案层种子锁定同步把故事引擎列为主心骨（world_view 对抗格局/outline 主线主题/人物弧光）。
  - 引擎补全轮 ensureStoryEngine：不硬剔除（弱模型整批产不出会全灭短路），带反馈补一轮，引擎更全的批次才采用。
  - "勾玄幻仍跑题"根因实锤：XUAN_CANON_RE 只要有 1 个修炼词就放行——「开着货车送货，梦里修炼过一次」能过门。新增 XUAN_MODERN_LEAK_RE（现代专有语汇黑名单，营生词"摆摊/打工"不收防误伤）+ XUAN_NON_CULTIVATION_RE（武侠词：内功/镖局/衙门等，侠不等于仙），挂玄幻门禁内，扫全 blob 含 story_engine。
  - 开场驱动轴玄幻换题材内味池 OPENING_DRIVES_FANTASY：通用措辞「契约交易/立足求生」曾被弱模型带出现代契约剧味，驱动措辞必须落在题材世界观内。
  - IDEAS_SYSTEM 2400 上限：加 story_engine 后曾到 2459，靠压缩 ⑦ 尾句/文笔底线反例/必满足行压回 2377。
  - 测试注意：玄幻标杆 3 条随机抽 2，断言"标杆块含断剑"会翻车，须断言 EXAMPLE_BANK 库级。
  - 验证：test_ideas_engine.mjs（252 断言）+ scan_ai_patterns.test.js（13）。

[Project Knowledge Summary]
- Date: 2026-10-10
- Context: Discovered by Agent while用户反馈换模型（deepseek→glm5.3）仍雷同无看点 (v1.4.84)
- Category: Troubleshooting & Debugging
- Instructions:
  - 关键结论：换模型无效说明问题在生成框架本身——四轴硬槽位让模型做"填表"，每创意=同一公式换词，反差感被槽位憋死，任何模型都产不出爆款。
  - v1.4.84 改"先反差核后展开"：IDEAS_SYSTEM 加创意工作法（core_contrast=这个设定最反常识的一点，整批先想 6 个机制互异的反差核挑 3 个最强展开；槽位是骨架反差核是灵魂）；schema 加 core_contrast 字段（放 hook 前，先想核再写壳）；差异化加"批内 core_contrast 机制互不相同"；selling_point 事件化（能画面的场景，禁机制罗列）。
  - 配套机器检查：gateIdeas 保留 core_contrast；批内查重签名加反差核前 20 字；ensureStoryEngine 一并检查 core_contrast（<8 字算缺）；formatIdeaAsConcept 把反差内核渲染进 concept（书名/题材后、梗概前）。
  - IDEAS_SYSTEM 2400 上限靠逐段压缩达标（2399）：①②④⑤⑥⑦/工作法/标杆段/命名段/差异化/文笔底线/schema 说明全部瘦身；旧断言按新措辞对齐（副线去谜团→'副线严禁做成身份谜团'、标杆限域→'只学结构'、禁仿系统文→'不得写成系统文'、额外加→'不额外加'、文笔底线→'禁名词堆叠与病句'）。
  - 验证：test_ideas_engine.mjs（261 断言）+ scan_ai_patterns.test.js（13）。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while用户实报勾 3 出 2/风格基调对不上/要求爬热门榜 (v1.4.85)
- Category: Troubleshooting & Debugging
- Instructions:
  - "勾 3 出 2/出 1"根因：rescueRound 只在全灭或覆盖缺口触发，门禁部分剔除后剩余数量不补。v1.4.85 加数量补齐轮（ensureStoryEngine 之前）：finalIdeas.length < ideaCount 时带反馈重生一轮，新批更多才采用。
  - 风格基调对不上：presetBlock 原来只有一句泛约束。v1.4.85 写"常见基调硬落点"（快节奏爽文=开篇钩子内完成一次当众扬眉吐气/反杀、爽点前置；热血燃向=硬碰硬燃点写具体动作；伤感=错过撕裂；悬疑=未兑现利害），要求 hook 一眼见基调。
  - 爬热门榜功能合规落地：直接爬第三方平台属未授权抓取（guardrail 禁），做"粘贴榜单"版——前端 InspirationGenerator.vue 加"市场风向参考（可选）"textarea（2000 字），随 /ideas 传 marketList；后端 trendBlock 只借题材方向与看点形态，严禁复用书名/人名/情节（"借风向，不借内容"）。服务端不做任何抓取。
  - 前端改动后 bump 须去掉 --no-build（build-and-patch 自带 vite build）；web/dist 与 release/*.patch.json 不入库。
  - 验证：test_ideas_engine.mjs（266 断言）+ scan_ai_patterns.test.js（13）+ npx vite build 通过。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while用户点破"无论什么题材都写成调查，调查的还是小事" (v1.4.86)
- Category: Troubleshooting & Debugging
- Instructions:
  - "全题材都变调查戏"根因：①IDEAS_INVESTIGATION_RE 只有 6 个刑侦具象词（破案/验尸/追凶/连环杀手/命案现场/法医鉴定），"追查/查明/线索/谜团/真相"全放行；②LLM 偷懒路径——给主角一个谜团就有推进力，任何题材都会滑向调查框架。
  - v1.4.86 三层修：①词表扩到调查/追查/查明/查清/排查/走访/打探/侦查/缉凶/断案/线索/谜团/真相/身世之谜/悬案/真凶/揭开秘密/水落石出（"查探经脉"类弱词不收防误伤）；②门禁两段判定：hook/logline 命中即剔，outline_H5 ≥2 章命中即剔（单章提及不剔）；③IDEAS_SYSTEM ④升级：主线从对抗夺还/竞技比拼/经营扩张/生存危机/关系拉扯/规则博弈/势力争锋/身份翻转里选，核心利害须大到影响主角根本命运或一方生态（治"调查小事"）。
  - 玄幻引擎块同步加"主线推进方式"块（引擎块不受 IDEAS_SYSTEM 2400 限制，长约束优先放引擎块）。
  - 2400 字上限靠等量置换守住（2398）：schema 说明/工作法/差异化/⑤ 逐段压缩；"调查市场行情"现在命中词表是有意收紧，旧断言已对齐。
  - 验证：test_ideas_engine.mjs（276 断言）+ scan_ai_patterns.test.js（13）。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while用户点破"灵感/方案不符合题材正常逻辑，撑不起小说"——玄幻在调查找物、穿越历史在守护全镇盐醋、校园除比赛就是无聊 (v1.4.87)
- Category: Troubleshooting & Debugging
- Instructions:
  - 病灶定性：反套路禁令多、题材主流骨架正向锚缺失，模型捡边角料骨架（任务戏/守成小事/比赛）当主线。v1.4.87 新增 buildGenreSpineBlock（prompts.js，按勾选题材家族注入）：玄幻=修炼登顶之路（境界刻度逐段升级，找回/守护只当支线）、穿越历史=崛起之路（封侯拜相/现代知识开创产业格局）、校园言情=恋爱本身（比赛只当场景）、都市=逆袭攀升、科幻=大命题；通用铁律"反套路只反开局模板，长线格局向大盘骨架看齐，严禁主线缩成找回某物/守护某地/打赢某场比赛"。
  - "校园除了比赛就是无聊"根因：buildYouthEngineBlock 长线发动机五选一里"竞赛名次"排第一，模型全写比赛。修：勾言情时改为"一段关系的明确目标与期限"首选、感情线就是主线本身；纯校园保留五选一。
  - 玄幻登顶门禁 XUAN_SPINE_GROWTH_RE/XUAN_SPINE_TASK_RE（prompts.js 导出、routes.js gateIdeas 玄幻段末尾使用）：logline+central_question 无成长语汇（登顶/巅峰/境界/变强/宗门大比…词表从宽防误伤）且命中任务语汇（找回/寻回/夺回/守护/追查/查清/查明/调查/寻访/寻找）= 主线任务戏即剔。
  - git push -o merge_request.* 触发远端 HTTP 500（GitHub 不支持 push options）；纯 git push 正常，MR 选项改走平台界面。
  - 验证：test_ideas_engine.mjs（290 断言）+ scan_ai_patterns.test.js（13）；纯后端 bump --no-build，补丁 update-1.4.87.patch.json。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while用户实报勾"历史 架空 穿越 系统"整批都是"市井小民到权臣"、勾 3 出 2 且一条跑题漏题材 (v1.4.88)
- Category: Troubleshooting & Debugging
- Instructions:
  - 骨架锚单路径是新的雷同源：v1.4.87 历史只写"封侯拜相"一条主流线，弱模型全收敛到"市井小民→权臣"。v1.4.88 改五路径（庙堂权谋/产业经商/军事征战/种田技术/文坛思想）+批内分散硬要求；玄幻同步加"登顶路径必须多样"。教训：给 LLM 正向锚时必须同时给"多条平行选项+批内分散禁令"，单锚必收敛。
  - "漏了勾选的题材"根因①：GENRE_CONTENT_TAGS 原来只有科幻/西幻/历史三家族，"系统/穿越"勾了无人管；且校验按创意自认领 genre——模型漏写标签就漏网。修：补系统流（面板/签到/任务奖励/属性点…）+穿越（现代记忆/穿越者…）两家族，校验改按用户勾选题材驱动（notGenreRe 看勾选组合）。
  - "勾 3 出 2 且有跑题"根因：数量补齐轮/覆盖补救轮/全灭补救轮的产物都没有重新过 gateIdeas——门禁外产出直接采用，跑题创意从补救路径溜进结果集。修：三处补救全部 gateIdeas 复检；数量补齐循环至多 2 轮，反馈语带路径分散要求。
  - 历史批内崛起路径查重 HIST_PATH_CATS（prompts.js 导出五类特征词，routes.js gateIdeas 使用）：同主路径批内最多 1 条，超出剔除触发补齐。
  - git push -o merge_request.* 对 GitHub 远端恒 500，只能纯 push（MR 走平台界面）。
  - 验证：test_ideas_engine.mjs（304 断言）+ scan_ai_patterns.test.js（13）；纯后端 bump --no-build，补丁 update-1.4.88.patch.json。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while用户连续点破"金手指只该出现在玄幻/系统题材""主角全是观察力且都付出代价""勾校园主角都是在工作的" (v1.4.89)
- Category: Troubleshooting & Debugging
- Instructions:
  - "全员观察力+付出代价"根因是三层机器强制叠加：schema 字段明令"写明代价或限制"+IDEAS_SYSTEM 限定 token 清单+gateIdeas 强制 golden_finger 命中 IDEAS_REALISTIC_TOKENS 否则剔——弱模型全收敛到清单最短路径"观察力"。教训：机器门禁的"必须命中清单"会把模型逼向清单里最容易写的词，扩清单+允许"无特殊优势"+归一化查重三管齐下才有效。
  - v1.4.89 现实向去金手指化：IDEAS_SYSTEM 明令"未勾超凡题材时无金手指概念"，最大优势=现实特长/资源/处境或"无特殊优势"，"金手指"字样仅存超凡语境（①⑤⑦/schema/渲染层全改写）；现实向引擎块加"优势代价边界"（禁超自然代价）+"优势批内差异"；formatIdeaAsConcept 渲染"优势："。
  - 校园学生主体门禁：YOUTH_STUDENT_RE/YOUTH_OFFICE_RE（prompts.js 导出），勾校园/青春时批内上班族主角至多 1 条（学生占比≥2/3）——YOUTH_OK_RE 的"实习/打工/摆摊"通道曾被整批滥用成职场主角。
  - 批内查重升级：现实向 golden_finger 按"命中 token 集合排序拼接"归一签名，"观察力过人/观察习惯惊人"同签名被剔。
  - IDEAS_SYSTEM 2400 字限：等量置换原则——加约束必须同步在别处压字数，改完必跑 node -e 检查 length<2400。
  - 验证：test_ideas_engine.mjs（329 断言）+ scan_ai_patterns.test.js（13）；纯后端 bump --no-build，补丁 update-1.4.89.patch.json。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while正文去 AI 味：提示词已禁递进/对仗/顿悟旁白，扫描器未挂、质量门抓不到 (v1.4.90)
- Category: Troubleshooting & Debugging
- Instructions:
  - 漏拦三类：`scanProgressiveCouple`（不仅而且/既又/一方面/越是越是≥3）、`scanForcedAntithesis`（左右/前后/上下≥2）、`scanInsightAside`（顿悟/嘴上心里却/话音刚落 同类≥2）。挂入 `scanAiPatterns` + 质量门 `structureFixes`。
  - `ANTI_AI_STYLE`/`POLISH_SYSTEM`/`AI_DETECT` 只加对应短正例，不堆 CHAPTER_SYSTEM。
  - 验证：scan_ai_patterns.test.js（16）；纯后端 bump --no-build，补丁 update-1.4.90.patch.json。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while正文去 AI 味：提示词已禁应付套话/精确时钟/果然腔，扫描器未挂 (v1.4.91)
- Category: Troubleshooting & Debugging
- Instructions:
  - 漏拦三类：`scanHedgeFiller`（没多想/犹豫了一下/试探性地/下意识地/本能地 合计≥4 或单词≥2）、`scanClockPrecision`（X点Y分/电量百分比/尺寸仪器口径≥2）、`scanPredictConfirm`（果然/不出所料 或 不知过了多久 同类≥2）。挂入 `scanAiPatterns` + 质量门 `structureFixes`。
  - `ANTI_AI_STYLE` 已有红线，`POLISH_SYSTEM`/`AI_DETECT` 只加短正例。
  - 验证：scan_ai_patterns.test.js（19）；纯后端 bump --no-build，补丁 update-1.4.91.patch.json。

[User Instruction Summary]
- Date: 2026-10-11
- Context: 用户纠正去 AI 味方向：禁词清单误伤真人写法
- Instructions:
  - 真人作者也会写「果然/犹豫/下意识」等，禁止拦截单个常见词。
  - AI 特征是：没有逻辑或过于幼稚、一章/一段内重复多次使用同一个词、词藻堆砌过多。按密度和逻辑改扫描器，不堆禁词清单。

[Project Knowledge Summary]
- Date: 2026-10-11
- Context: Discovered by Agent while按用户口径把去 AI 味从禁词改成密度/逻辑 (v1.4.92)
- Category: Troubleshooting & Debugging
- Instructions:
  - 阈值放宽：`scanHedgeFiller` 合计≥5 或单词≥3；`scanPredictConfirm` 同类≥3。偶用果然/犹豫不报。
  - 新增密度扫描器：`scanParagraphWordRepeat`（同一段同一实词≥3 且多段如此）、`scanIdiomStack`（只认顿号连排四字，逗号白描不误伤）、`scanNaiveNarration`（贴标签/童话收束/说教/因为所以/大家都说）。
  - `ANTI_AI_STYLE` 开篇改成「AI 味在密度和逻辑」。
  - 验证：scan_ai_patterns.test.js（23）；纯后端 bump --no-build，补丁 update-1.4.92.patch.json。

[Project Knowledge Summary]
- Date: 2026-10-12
- Context: Discovered by Agent while修创意解析失败 + 校园言情滑向比赛/保送 (v1.4.93)
- Category: Troubleshooting & Debugging
- Instructions:
  - 「输出内容解析失败」根因：`extractJson` 的扁平 `{…}` 正则会先命中 `story_engine`/`protagonist` 内层；未闭合 ```json 围栏剥不掉；并列对象不包数组时 `extractArray` 拿不到列表。修：跳过内层字段对象、剥未闭合围栏、`collectAdjacentIdeaObjects` 捞回并列创意。
  - 校园言情整批竞赛/保送：`IDEAS_SYSTEM` ④ 曾把「竞技比拼」当合法主线；青年优势池含「竞技特长」；开场驱动「争名额」；言情无机器门禁。修：比赛降为场景；言情校园去竞技特长；`OPENING_DRIVES_ROMANCE`；`YOUTH_CONTEST_RE` 命中且无 `ROMANCE_SPINE_RE` 才剔（竞赛当场景+感情线放行）。
  - 验证：extract_json.test.js（7）+ test_ideas_engine.mjs（340）+ scan_ai_patterns.test.js（23）；纯后端 bump --no-build，补丁 update-1.4.93.patch.json。

[User Instruction Summary]
- Date: 2026-10-12
- Context: 用户疑问——灵感雷同没看点是不是门禁条框太多；只按题材风格生成会不会更好
- Instructions:
  - 用户倾向减少前置约束、把创作空间还给模型。方向确认：砍生成前的"填表槽位"与禁令堆，保留题材骨架正向锚 + 生成后门禁。

[Project Knowledge Summary]
- Date: 2026-10-12
- Context: Discovered by Agent while按用户口径给灵感生成去填表化 (v1.4.94)
- Category: Troubleshooting & Debugging
- Instructions:
  - 雷同根因：`axisBlock` 逐条硬钉死四轴（优势/身份/冲突/开场"必须严格采用对应槽位"）→ 每条创意=同一公式换词，反差核被槽位憋死（v1.4.84 已定性，v1.4.94 落地拆除）。
  - 改法：四轴逐条强制 → "批内硬差异下限（四项至少三项彼此不同）+ 候选方向池自由取舍"；防雷同改由差异下限 + 生成后批次查重门（sigs）兜底。保留题材骨架锚与全部生成后门禁不动。
  - 教训固化：正向锚给"多条平行候选"而非"逐条钉死"；约束该做防雷同下限，不该做创作上限。
  - 验证：test_ideas_engine.mjs（348）+ extract_json.test.js（7）+ scan_ai_patterns.test.js（23）；纯后端 bump --no-build，补丁 update-1.4.94.patch.json。

[Project Knowledge Summary]
- Date: 2026-10-14
- Context: Discovered by Agent while按用户口径补"一章内反复用同一词"扫描盲区 (v1.4.95)
- Category: Troubleshooting & Debugging
- Instructions:
  - 盲区：`scanNearbyRepeat`（300 字窗口）与 `scanParagraphWordRepeat`（段内）都抓不到"同一套填空式微动作撒满全章"（笑了笑/点了点头/叹了口气/皱眉/抿嘴/挑眉/耸肩/摊手/摇头/抱臂）。
  - 改法：新增 `scanMicroActionRepeat`（lib.js，挂 scanAiPatterns + routes.js structureFixes），按章级密度拦：单组 ≥6 或 ≥4 组各 ≥3；<400 字跳过；偶用不拦，返回 `{word,count,template}`。
  - 教训：去 AI 味继续走"扫描器 + 密度阈值"，不加禁词、不堆 CHAPTER_SYSTEM；阈值用同批扫描器一致的 400 字门槛。
  - 验证：scan_ai_patterns.test.js（26）；纯后端 bump --no-build，补丁 update-1.4.95.patch.json（纯后端改动，前端未动）。

[Project Knowledge Summary]
- Date: 2026-10-14
- Context: Discovered by Agent while按用户实测样章（砂纸喻体/否定短句排比/的像）继续补去 AI 味盲区 (v1.4.96)
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户实测 AI 特征：「像有人拿铁锤隔着棉被敲了一下」制造作喻体、「干得像砂纸」与「像砂纸刮锅底」同喻体复用、「没动。狼也没动。谁也没先动」否定短句排比、「干的像砂纸」的地得误用。
  - 新增 4 扫描器（lib.js，均挂 scanAiPatterns + routes.js structureFixes）：`scanSimileEcho`（抽明喻后 2 字核心，同核心 ≥2 处喻体复读，停用功能字）、`scanLaboredSimile`（"像…隔着/透过…动作""像…拿/用…工具…动作"≥2 处造作喻体）、`scanNegationParallel`（切逗号分句，短分句 ≤12 字且以否定谓语收尾，3 句落在 180 字内同末字/同谓语才报）、`scanDeParticleMisuse`（"X的像"误用，排除代词"他的像/她的像"）。
  - 关键坑：否定排比必须【短分句 + 窗口聚集】。按全章计数会把分散的"头也没抬"（重复段落）误判；改逗号分句 + 180 字窗口后解决。
  - AI_DETECT_SYSTEM 同步补 64-68 类（章级动作复读/喻体复读/否定短句排比/的地得误用/造作喻体），与 lib.js 扫描器一一对应（现 68 类）。
  - 去 AI 味链路不变：扫描器只进 structureFixes 定向润色，不堆 CHAPTER_SYSTEM、不加禁词。
  - 验证：scan_ai_patterns.test.js（34）；纯后端 bump --no-build，补丁 update-1.4.96.patch.json（纯后端）。

[Project Knowledge Summary]
- Date: 2026-10-14
- Context: Discovered by Agent while按用户总结的 AI 味全景清单（文字/对话/人设/情节/设定/高阶）批量补可正则化盲区 (v1.4.97)
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户给的 AI 味清单里，可用于确定性正则扫描的核心缺口：老套比喻公共库、情绪台词模板句、身体感官模板、突发副词过载。
  - 新增 4 扫描器（lib.js，挂 scanAiPatterns + routes.js structureFixes）：`scanClicheSimile`（老套比喻库：眼神像寒潭/时间如流水/命运像大网/心如刀割/如坠冰窟/笑容像春风/声音如天籁/泪如断线珍珠/眼睛像星星，命中合计 ≥2 处）、`scanStockDialogueLine`（引号内现成情绪台词"你可知你在说什么/与我无关/怎么会这样/这不科学/你疯了吗/别怪我没提醒你"等 ≥2 句）、`scanBodySensoryTemplate`（部位+一阵/一股+体感名词 ≥3 处）、`scanSuddenAdverb`（猛地/陡然/骤然/蓦地/忽地/冷不丁 ≥3 且 >3/千字）。
  - 同步：AI_DETECT_SYSTEM 补 69-72 类（现 72 类）；ANTI_AI_STYLE 加 2 条短正例（比喻用自己的眼睛找、对话给每个角色自己的声音），仍走"短正例"不堆禁令。
  - 门限坑：PAD 测试常量仅 376 字，新扫描器门槛 400/600 会导致测试素材不足漏命中——测试输入须叠加到阈值以上；`scanSuddenAdverb` 门槛与其他扫描器统一到 400。
  - 用户清单中暂不可正则化的部分（保留人工/LLM 判定）：视角飘移、伏笔收不回、代价感弱、缺少无效剧情、作者执念缺失、剧情安全中庸——这些属结构/内核层，靠生成后 LLM 复核与 prompt 方向，不加正则。
  - 验证：scan_ai_patterns.test.js（40）；纯后端 bump --no-build，补丁 update-1.4.97.patch.json（纯后端）。

[Project Knowledge Summary]
- Date: 2026-10-15
- Context: Discovered by Agent while修复断网/额度用尽丢数据 + 灵感断线续跑 (v1.4.98)
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户实报两处丢失：① /plan 生成前就 DELETE foreshadowings，中途失败（额度断/报错）旧伏笔已被清且新方案未应用=数据丢失；② /ideas 纯 SSE 无 Job 化，断线即 ctrl.abort() 产物不落盘。
  - 修复模式（v1.4.98）：破坏性删除前先快照、catch 里 restoreForeshadows 原样恢复（保留旧数据+可重试）；/ideas 加 requestId（前端 localStorage 持久化）+ idea_runs 表落盘终态 + SSE detachOnClose（有 requestId 才解耦）+ GET /ideas/result/:requestId 轮询恢复。
  - SSE 复用要点：startSSE 已支持 opts.detachOnClose；长任务解耦模式=断线不中止任务，用户显式停止仍走 /job/abort。/ideas 未 Job 化（无 tryCreateJob），只做了 requestId 落盘恢复。
  - 新测试：server/test/idea_runs.test.js（5 断言，node --test 直跑）。前端构建产物必须随补丁：改了 .vue/.js 前端文件时 build-and-patch 不能带 --no-build。
  - 验证：全量 109+5 通过（3 失败为环境缺 cheerio）；test_ideas_engine.mjs 348 绿；补丁 update-1.4.98.patch.json（含 web/dist）。

[Project Knowledge Summary]
- Date: 2026-10-15
- Context: Discovered by Agent while修复千章级连载的上下文预算爆炸与剧情漂移隐性来源 (v1.4.99)
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - 千章级连载防御（三文件，纯后端）：
    1. memory.js `getActiveFacts(novelId, currentIdx, limit)`：limit 存在时按"最近优先"（chapter_index DESC）取，防止数千条事实全量加载挤爆内存与输入；无 limit 保持原按章升序（老调用不破坏）。`formatFactsBlock` limit=3000、`buildConstitution`/`checkPlotConsistency` limit=1500。
    2. rag.js `storeChunks` 增量索引：仅"新章追加"（chapterIdx > 现存最大章）时复用已构建索引（appendChunkToIndex 自增 chunkCount + chapterOf 映射追加），重写已有章节才 invalidateIndex——避免每章生成全量重建 TF-IDF（O(N) 全表加载）。`getCachedIndex` 构建 chunkId→chapter_index 映射。
    3. rag.js `retrieveRelevantCached(novelId, query, topK, beforeIndex)`：生成第 N 章时传 beforeIndex=N，只检索 chapter_index < N 的片段，杜绝 RAG 从"尚未发生的后续章节"取回内容（剧情漂移隐性来源）。routes.js 章节生成与 /rag-search 已切换。
    4. routes.js `updateCharacterStates` 去掉 slice(0,20)：全书角色状态链全量保留（第 21 个角色起状态曾永久断裂——配角丢失是性格漂移来源）；注入端 charStateBlock 按需截总长（>60 人折叠、body>3000 字截断注明）。
    5. routes.js `trimUserPromptToBudget(userPrompt, budget)` 整体预算封顶：各记忆块独立上限叠加仍可能超窗。优先剥离记忆/参考类大块（故事状态简报/前情阶段摘要/关键剧情事实/待回收伏笔/全书脉络时间线/参考范文/已导入同类小说/分层摘要树），保留创作铁律与本章信息（角色隔离/记忆铁律、本章信息、开篇铁律、关键衔接、上一章结尾、下一章预告、大纲时序纪律、灵感设定）；仍超限按字符硬切兜底。挂在章节生成 userPrompt 组装后、attemptPrompt 前，promptBudget = contextBudget*0.5。
    6. routes.js 千章时间线：每 5 章一行的详细脉络只保留"最近 120 章 + 本章前后"，更早章节压成一行总量提示（引分层摘要树/剧情日志），"后续严禁提前写"约束仍覆盖全书。
    7. routes.js `compressNovelContext`：先注入 `buildHierarchicalContext`（分层摘要树 L1-L5 覆盖全书）再注入章节明细，防止早期章节被 60000 字上限挤出压缩简报（后期生成彻底遗忘开篇设定的根因）；省略提示改口"已由分层摘要树兜底"。
    8. memory.js `buildEnhancedMemoryBlock` 逾期伏笔字段名修复：`foreshadowings` 表列是 chapter_index/content（非 chapter_planted/description），原代码渲染"第undefined章埋下：undefined"。
  - 验证：node --check 三文件全过；verify_rag_new.mjs 6 断言（索引复用/增量追加/重写失效/重建后 beforeIndex 仍过滤）；test_budget.mjs（低优先级块剥离、铁律保留）；全量 114/117 通过（3 失败为环境缺 cheerio）；补丁 update-1.4.99.patch.json（纯后端 --no-build）。

[Project Knowledge Summary]
- Date: 2026-10-19
- Context: Discovered by Agent while实施上下文压缩与超长篇质量保障 (v1.4.112)
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - node:sqlite (DatabaseSync) 没有 better-sqlite3 的 db.transaction API——批量写用 db.exec('BEGIN')/'COMMIT'/'ROLLBACK' 显式事务（memory.js prune/archive 已改此模式）。
  - trimUserPromptToBudget 的 DROP 名单是"新增记忆块的隐性陷阱"：每次在 userPrompt 里新增【块】时必须同步审计该名单，否则超预算时新块会被整块裁掉（v1.4.112 修复简报被裁 bug）。现分两级（TRIM_DROP_TIER1_RE 参考类先裁 / TRIM_DROP_TIER2_RE 记忆类后裁 / TRIM_KEEP_RE 永保简报与状态卡），返回 { text, dropped }。
  - 压缩简报三要素锚点：COMPRESS_SYSTEM/COMPRESS_UPDATE_SYSTEM 强制末尾【当前状态卡】（主角境界/位置/随身物/活跃悬念/方向）；增量更新用 lib.validateBriefContinuity 校验实体留存率 <0.7 重试、仍低回滚保旧简报（旧简报+buildContinuityBlock 滞后摘要兜底衔接）。
  - 简报实体提取 lib.extractBriefEntities：滑动 2 字窗(频次>=3)+3 字窗(频次>=2)+书名号内容+包含归属去重；贪婪 {2,4} 正则会把"林渊得到"并成一个词导致专名漏检——必须用定长窗口。
  - 超长篇预算全部随总章数自适应（memory.js/lib.js）：facts min(10000,4200+4n)、timeline 30+0.1n、keyMoments min(200,80+0.1n)+锚点采样(每50章)、stageMemories min(8,3+n/200)、伏笔 min(150,60+n/20)、角色档案 3500+min(2000,n)、world 6000 按类目优先级截断、分层树 MAX_L2 8/L3 5/L4 4/L5 2(2000章块)+总预算 12000 裁剪。
  - 千章记忆归档：memory_archive 表；pruneMemoryTables（废弃事实>5000 归档 2000/角色时间线每角色留 40/故事时间线>3000 归档最老 1000），生成后每 50 章触发。
  - shouldAutoCompress 触发输入改实际注入量（memory.txt+最近3章+摘要链），不再只看最近 3 章。
  - 润色/按要求修改路由注入 factsBlockShort（formatFactsBlock(novel.id, idx+1, 2000)，含本章确立的），buildPolishSystem/buildReviseSystem 支持 opts.factsBlock；buildPolishWithIssues 转发 opts 到 buildPolishSystem。
  - 监控端点 GET /novels/:id/context-report：块体量明细/预算占用/简报健康度/滞后状态/建议清单。
  - 测试注意：routes.js 内部函数（trimUserPromptToBudget）用源码正则提取+new Function('estimateTokens',...) 注入依赖测试；node:test 直跑 SQLite 批量插入用普通循环（无 db.transaction）。

[Project Knowledge Summary]
- Date: 2026-10-19
- Context: Discovered by Agent while进行全面前后端体检 (v1.4.113)
- Category: Troubleshooting & Debugging / Environment Configuration
- Instructions:
  - db.js 新表迁移铁律：新列的 CREATE INDEX 必须放在 ensureColumn 之后——schema exec 阶段对新列建索引，在旧库（表已存在无新列）上直接抛 "no such column" 导致应用启动崩溃（v1.4.113 修复 memory_archive novel_id 索引即此坑；/tmp/novel-test-data* 共享目录留有旧 schema，全量测试会暴露此问题）。
  - chapters.status 枚举只有 planned/draft/done——写涉及章节状态的 SQL 时严禁臆造 'completed' 之类值（v1.4.113 前知识图谱与自动学习摘要队列因错误状态值整体失效）。
  - 前端 api/index.js streamRequest 契约：服务端 SSE 的 error 事件始终记录，流结束无 done 时 Promise 以真实错误消息 reject（本地生成/聊天/生成统一走 catch 弹错）；调用方按需传 onError 仅做即时提示。
  - 本机 smoke 端口：上一会话可能遗留服务占用 39999 端口（ss -tlnp | grep 端口 查 pid），每次 smoke 换新端口（如 39998）并先 curl /api/health 确认新实例生效。
  - 前端 store 契约：editor.js 多书状态切片用 _commit(originId, {...})/_fieldOf(originId, key)，finally 清理时必须用 _fieldOf 读回（直接读 this.busyLabel 会把 A 书状态写进 B 书切片）。

[Project Knowledge Summary]
- Date: 2026-10-19
- Context: Discovered by Agent while进行全面体检第二轮（v1.4.114，安全+事务+书源编码+全局搜索）
- Category: Troubleshooting & Debugging / Environment Configuration
- Instructions:
  - apiKey 脱敏契约：GET /settings 系列全部掩码回传（sk-********+尾4位）；保存端点用 mergeMaskedLLMConfig 还原（优先同实体旧值，其次匹配当前全局配置），新增含 apiKey 的接口必须走 maskLLMConfig/mergeMaskedLLMConfig，严禁裸回传或原样入库。
  - CORS 已收紧：express 不再用 cors() 通配；跨域需求用 CORS_ORIGIN 环境变量；桌面模式经 main.cjs 传 HOST=127.0.0.1 只监听回环。
  - node:sqlite 事务模式：删除+重建类路由用 db.exec('BEGIN')/COMMIT/ROLLBACK 包裹；异步 LLM 调用必须在事务外、删除之前完成（采纳方案 fixHonorificNames 的教训）。
  - 书源抓取编码：requestPage 第三参传 { sniff: true, hint } 走嗅探（响应头>meta>searchUrl 模板声明>utf-8）；GBK 站点 gb2312/gb18030 统一按 gbk 解码，TextDecoder 失败回退 iconv-lite。
  - 测试 fetchImpl 桩可能没有 headers 字段：读 res.headers?.get?.(...) 防御（booksource_api/rule 测试曾因此挂）。
  - 前端草稿防抖模式：定时器回调里用的 key/content 必须在输入时捕获进闭包；切章用 flush:'sync' watcher 同步落盘旧章键（ChapterArea.vue pendingDraft 模式）。
  - smoke 端口沿用教训：每次换新端口（39997/39998...），先 curl /api/health 确认新实例。

[Project Knowledge Summary]
- Date: 2026-10-24
- Context: Discovered by Agent while修复用户实测报告的 4 个 bug（v1.4.115：想法约束/双女主/超长篇方案/知识库勾选/AI 味）
- Category: Troubleshooting & Debugging / Workflow & Collaboration
- Instructions:
  - 灵感约束保真链路：创意卡片是 LLM 结构化输出，formatIdeaAsConcept 只序列化固定字段——用户写在种子原文里的自由约束（"不要叛徒""双女主"）结构化时可能被丢。建书时前端并入种子原文块（InspirationGenerator seedSuffix），服务端 buildConceptFidelityRule 用 extractHardConstraints 做通用禁止/必须措辞句抽取（编号重述+废稿红线声明）。新增结构化字段时同步审视这条链路。
  - 方案生成 deadline 按章节数扩容：PLAN_DEADLINE_MS = min(120min + max(0, target-200)×0.5min, 600min)；固定时限对超长篇必然"规划到一半占位补齐却提示完毕"。停滞检测用 planLastProgressAt（jsonFrom 每次流式取回刷新，声明必须在 jsonFrom 同级作用域——jsonFrom 定义在 try 块外，try 内声明的变量它看不见）。
  - SetupPanel 自动保存 watch 数组陷阱：新增草稿字段必须同时加进 watch 数组，否则改动从不落库，novel 刷新后视觉回滚（v1.4.115 knowledgeIds/lengthClass 即此坑）。生成类动作（startPlan）里对关键字段做生成前强制落库兜底。
  - buildChapterSystem/buildPolishSystem/buildReviseSystem 风格注入必须对齐：v1.4.115 前 buildChapterSystem 不处理 opts.styleDNA/styleSnippets 且 styles 参数从未使用——首稿链路风格库注入整体失效而润色链路正常，表现为"勾了风格库正文照样 AI 味浓"。改 system prompt 构建器时三个都要看。
  - explore/general 子任务 token 额度耗尽（Payment Required）时：改用 bash/read/grep 自查，routes.js 大文件用 sed -n 分段读 + grep -n 定位，不再依赖子代理。
  - 三处 package.json（server/web/desktop）版本号需同步升级；补丁基线取上一个交付 commit（本次 2e1c44e），产物 update-1.4.115.patch.json 27 文件 3.1MB。

[Project Knowledge Summary]
- Date: 2026-10-24
- Context: Discovered by Agent while做 AI 味源头治理 (v1.4.116)
- Category: Troubleshooting & Debugging / Build Methods
- Instructions:
  - AI 味治理杠杆排序：few-shot 改写对照（同剧情 AI 腔 vs 人味并置）> 生成后定向手术 > 抽象规则堆叠。检测器已 70+ 个，继续加检测器边际收益递减；改提示词时加"对照示范"比加规则有效。
  - 整章重生成是 AI 味放大器：每轮整章 LLM 改写都会把文字向模型默认文风收敛（llmRewriteBudget=5 硬顶的原因）。章尾模板/开局模板这类"指纹在头尾"的问题，先走定向重写（TAIL_REWRITE_SYSTEM/OPENING_REWRITE_SYSTEM，只换 2-3 段并复检），失败才升级整章重生成；手术扣同一 llmRewriteBudget 池。
  - enforceSysBudget 截断方向：从尾部硬切（参考范文/角色语音/小说宪法三块优先剥离），要保活的指令块放 ANTI_AI_STYLE/CHAPTER_SYSTEM 基座内或 system 前段，严禁放 system 最尾。
  - 检测器测试样本长度坑：scanOpeningCliche 前 450 字且 ≥150 字才生效、scanChapterEndHook 要求 ≥1200 字——测试样本必须先满足长度阈值再验证判定（repeat 次数按 35 字/句估算）。
  - 版本号回归断言写向后兼容（≥ 期望版本），否则每次升版都会打破上一个版本的测试文件。

[Project Knowledge Summary]
- Date: 2026-10-24
- Context: Discovered by Agent while做 AI 味全链路同源教学 (v1.4.117)
- Category: Troubleshooting & Debugging
- Instructions:
  - 风格教学材料必须三链路同源：STYLE_EXEMPLARS（AI 腔 vs 人味 few-shot 对照）被 CHAPTER_SYSTEM（首稿，经 ANTI_AI_STYLE 插值）、buildPolishSystem（润色）、buildReviseSystem（按要求修改）共同引用。新增改写类链路时必须检查是否注入了 STYLE_EXEMPLARS，否则该链路会按自己的"自然文风"理解漂移。
  - 章尾问题两类都走 tailSurgery 助手：scanEndingHookCliche（模板收尾）与 scanChapterEndHook（无钩子）共用 tailSurgery(text, reason, recheck)，recheck 传各自检测函数复检；手术扣 llmRewriteBudget 与衔接/开局手术同池；无预算时无钩子降级 structureFixes、模板收尾升级整章重生成硬伤。
  - 运行时断言陷阱：模板字符串插值（${X}）在 import 后的常量里已被求值，断言"插值存在"必须读源码文本（promptsSrc）而非运行时值。
  - 版本号回归断言一律写向后兼容（≥ 期望版本），避免每次升版打破上一版测试。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while修复用户实测的正文缺逻辑与唤醒模板漏网 (v1.4.118)
- Category: Troubleshooting & Debugging
- Instructions:
  - 质量门结构扫描全貌（routes.js 生成循环）：AI 味正则+LLM 深检 → 可读性 → checkPlotConsistency（章内 31 维）→ checkMemoryConsistency（idx≥2）→ 行为逻辑/概念忠实度正则 → 5a/5b 结构扫描（含首尾手术，仅 problems 为空时手术否则进 problems）→ 章间衔接 → break/重生成/耗尽分流。改门控时先 grep "if (problems.length === 0) break" 定位循环出口再动手。
  - 逻辑类问题分流原则：整章重生成对逻辑洞是掷硬币（新版本换一批逻辑洞），定向修复 iteratePlotFix 才有效。LOGIC_PROBLEM_RE 公共常量（剧情逻辑/记忆库/行为逻辑/因果/时间线/空间/动机/称呼与身份/设定漂移）两处分流共用；纯逻辑问题 attempt>=1 提前转定向，避免烧掉 3 轮盲重生成与共享预算。
  - 逻辑预防的杠杆在动笔前：SCENE_LOGIC_PRECHECK 四清单（在场人物/时刻推进/对话目的/因果链表）随首稿 system 注入，因果三问（前因有铺垫/行为有动机/后果有可见变化）比事后检测省 token 且命中率高。
  - 检测正则扩网三查：句式变体（换唤醒动词规避）、句尾虚词依赖（"的"可有可无）、窗口截断（首句带场景铺垫超 90 字就漏）；scanOpeningCliche head 已扩到 150。
  - make-patch 的 fromVersion 字段记录的是产物构建 commit（HEAD），--from 只控制文件 diff 基线，两者语义不同均正常。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while治理穿越者全知事故 (v1.4.119)
- Category: Troubleshooting & Debugging
- Instructions:
  - 穿越/重生题材最高频逻辑事故是"主角全知"：第一次到异世界就熟悉地名/方位/物价/人物关系，像土生土长。治理双头：生成侧 SCENE_LOGIC_PRECHECK 清单五【知识边界表】（四类信息获取须有过程：问路/打听/问价/看告示，白名单条件化：前世记忆/原身记忆/系统金手指仅灵感明确写了才有）+ 判官侧 PLOT_CONSISTENCY_CHECK_SYSTEM 维度 32（报 high）。
  - 判官需要灵感原文做穿越/重生判定：checkPlotConsistency 已注入 novel.concept（400 字截选）——新增"题材条件化"审查维度时，确认判官输入里有判定依据，否则维度形同虚设。
  - 逐条升级版本号断言陷阱：上一版遗留精确等值断言（assert.equal(version,'1.4.117')）会在下一次升版时破——每轮交付后全量回归要在版本号 bump 之后再跑一次。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while治理灵感生成器金手指强制代价 (v1.4.120)
- Category: Troubleshooting & Debugging
- Instructions:
  - 金手指"强制代价"根因是提示词多链路同时施压：IDEAS_SYSTEM 自检①（代价写反噬/入魔）+ ⑧（要有代价）+ JSON schema 字段描述（金手指及代价）+ buildXuanhuanCanonBlock（代价必须是修炼资源含寿元）四处叠加，模型必然每次编代价。治理时必须 grep "代价"全量排查灵感→方案→正文三层，只改一处会被其余处拉回去。
  - 金手指设计导向：限制走成长线（等级/次数/冷却/解锁条件/升级资源），代价型（燃烧寿命/失去记忆/献祭情感）是过时模板——用户灵感明确要求才写。评审弱创意重写流可借力：IDEAS_QUALITY_REVIEW_SYSTEM 某维度加降分条款即自动触发定向重写，零新管线。
  - 提示词"体系要有上限和代价"这类世界构建层措辞与金手指使用代价是两回事，前者保留，后者清除，避免一刀切误伤。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while做灵感生成器反模板二轮 (v1.4.121，用户实报 v1.4.120 无效)
- Category: Troubleshooting & Debugging
- Instructions:
  - 提示词枚举负面词汇（"严禁写燃烧寿命/失去记忆"）是大象效应：禁令里的具体词汇本身教模型用词，v1.4.120 加了负面清单后用户实报依旧全批代价。正确做法：提示词只写正向导向（成长线/可再生资源/保持完整），具体坏词留给检测正则。
  - 提示词拦不住的模板必须检测侧确定性硬拦：弱创意重写管线（reviewAndRewrite）开头加正则预扫——零 LLM 成本、不受时间预算跳过限制、命中直接进定向重写并给可操作原因。正则预扫 > LLM 评审（评审 payload 曾漏 golden_finger 字段导致评审根本看不到金手指问题——给评审加审查维度时必须同步检查 payload 字段）。
  - "惨案→查案"骨架的源头之一是通用冲突池的"旧案重启"槽位：差异化轴候选池必须按题材分轨（玄幻用资源争夺/大比/宗门博弈池），否则槽位本身在喂模板。
  - 灵感层改提示词后，定向重写提示词（rewritePrompt）要同步——重写走的是 userPrompt+重写要求，两边不一致会让重写产物回到老模板。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while做正文质量达标提优 (v1.4.122，用户广泛授权"正文质量更高")
- Category: Troubleshooting & Debugging
- Instructions:
  - 正文质量管线在"门全过"后有一道静默缺口：可读性 6-7 分（verdict=pass 不触发重写）+ 正则扫描零命中的章节会零提优直接落库——"及格但平庸"是最常见的交付形态，却没有任何提升环节。达标提优（elevate）的触发条件不能只看正则扫描命中，要加可读性平庸档（pass 且 average≤7）。
  - elevate（WRITING_ELEVATE_SYSTEM 加法增强）是独立预算不占 llmRewriteBudget，触发前提是"减法层全部完成"（aiClean）——对未达标原稿做加法是先补营养后治病，顺序不能反。
  - LLM 增强/重写产物落库前必须过确定性守卫：长度上下限（0.7~1.3，防漏改/截断/注水）+ scanAiPatterns 正则命中不反弹（增强引病即回滚）。守卫零成本，比事后 LLM 复检可靠。
  - 正文检测分工已明确：AI_DETECT_SYSTEM 深检是"AI 味"专属评分器（逻辑条目折进 AI 味分），真正的章内逻辑闸是 checkPlotConsistency 判官——找逻辑治理点时去判官维度，别在深检里加逻辑条目。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while修复工作台侧边栏面板数据填充 (v1.4.123，用户报告生成方案/正文后面板仍空)
- Category: Troubleshooting & Debugging
- Instructions:
  - "面板空"问题先分清两条建书路径：灵感方案采纳（POST /novels 带 idea）此前只写 novels 表 concept 文本，角色/章节/设定/关系网面板全空；创作方案（applyPlan）链路本身完整（角色/关系/势力/分章/世界观/大纲都落库，seedWorldSettingsFromPlan 同步设定面板）。灵感建书是盲区，修复靠结构化分发：protagonist/protagonist2→characters、outline_H5→planned 章节、world_stage/卖点→world_settings（source=auto）、双主角 relation→relationships。
  - 方案伏笔台账（foreshadow_ledger）此前只落 plan_extras JSON，伏笔面板要等正文生成后 LLM 恰好提取才有数据——台账是全书欠账清单，方案定了就该入 foreshadowings 表（含 sharedSubstring>=4 去重，防重复采纳/正文提取重复）。
  - 验证面板数据链路用真实外键链路端到端 SQL（SQLite 启用了 foreign_keys，不能拿不存在的 novel_id 裸测 relationships）+ smoke curl 建书带 idea 后逐面板 GET 验证。
  - 排查面板数据问题时按"POST 建书 → plan 路由 applyPlan → GET /novels/:id → store loadNovel/switchTo → 面板组件"全链路审，前端 store 刷新逻辑（job 结束 refetch、_commit originId 机制）排查后确认健全。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while优化灵感生成器定制建议质量 (v1.4.124，用户报告 AI 建议质量太低)
- Category: Troubleshooting & Debugging
- Instructions:
  - 候选建议类提示词里写枚举词表（"从守约背约/身份冒充/……中选取"）会诱发模型直接抄词交付——建议是"背叛""意外卷入"这类 4 字空壳。修复模式：枚举降级为"方向轴"，交付必须是展开句（谁+顶着什么+撞上什么对撞），并给正反对照示例（"写'他顶替的身份是全城通缉的要犯……'，不要写'身份冒充'"）。与 v1.4.121 大象效应同源：词表本身在教模型用词。
  - 质量兜底放检测侧：分字段最小长度（MIN_LEN）过滤过短候选——提示词拦不住的退化形态用确定性过滤兜住，宁缺毋滥（前端对空候选字段容忍，用户自行输入不受影响）。
  - 改灵感建议提示词时同步检查金手指风向（v1.4.120 成长线限制，禁牺牲型代价）——多处提示词描述同一概念（金手指/代价）时必须 grep 全量对齐，只改一处会被其余处拉回旧模板。

[Project Knowledge Summary]
- Date: 2026-10-26
- Context: Discovered by Agent while治理灵感同质化与越权光环 (v1.4.125，用户实报"什么题材都生成追查旧事/低地位主角动用全行业资源")
- Category: Troubleshooting & Debugging
- Instructions:
  - 差异化轴池本身会决定产出骨架的分布：抽象冲突轴（"旧案重启/被公开的秘密"）+ 模型自由发挥的收敛惯性 = 大面积滑向训练数据主流套路（追查旧事/翻旧账）。修法：轴措辞带具体场景暗示（"手艺与传承之争（老师傅的规矩与新做法对撞）"），砍掉直接引导单一骨架的轴，把自由发挥引向"正在进行的利害"。
  - 骨架拦截正则必须覆盖语义级变体："追查旧事"骨架不止查案措辞，还有遗愿执行/替人带话/多年前的约定/尘封往事/把没说完的话说出口——正则写好后用插词变体（"完成师父遗愿""追查多年前旧事"）验证，连续词正则会漏。同时保留合法表述不误伤（"长辈留下一件遗物"放行）。
  - 评审判"主角权限与身份匹配"必须能看到身份：评审 payload 从 golden_finger 平铺升级为 protagonist 对象（identity + golden_finger）——新增审查维度时先查 payload 有没有判定依据字段，这是 v1.4.121 golden_finger 漏字段的第二次重演。
  - "低地位主角大能量"（越权光环）双保险：生成侧 IDEAS_SYSTEM 三问常理加权限匹配白名单（人情/交换/职权三种具体来路），评审侧 logic 维 ≤3 触发定向重写。

[Project Knowledge Summary]
- Date: 2026-10-27
- Context: Discovered by Agent while修复"生成方案途中停止失败+前十几章丢失+第一章变成第十六章"（v1.4.126，用户实报）
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户报"生成成功一半失败"类症状时，先查任务收尾路径的运行时错误（作用域越界/未定义变量），再查 LLM 层：本例 applyPlan 的 COMMIT 已落库但最后一步 ReferenceError，数据实际成功、job 却报 failed——表现即"途中停止消失"。逐行花括号深度扫描器（字符串/模板/注释感知）可以机器定位"try 块内声明、块外使用"的词法作用域越界，node --check 查不出这类 bug。
  - "数据重建+快照恢复"类代码的恢复条件必须用端到端测试驱动验证，不能只读代码判断"有恢复逻辑"：本例 AI 章节恢复条件是"标题+概要逐字相同"，重新生成方案必然重写概要——恢复条件形同虚设，读代码时觉得"有兜底"，实际永 false。凡"精确匹配才能恢复"都要问：匹配的自然概率是多少？方案重生成/修订场景下标题概要必然变，按序号恢复（正文是既成事实）才是正解。
  - 不可逆数据操作（DELETE 重建/覆盖）三重防线：事前备份（chapter_backups）+恢复条件放宽（按序号）+事后兜底（txt 文件副本回填）。本项目每章落库时同步写「小说名/第N章-标题.txt」，applyPlan 不删文件——txt 是最后找回网，新加 recoverChaptersFromFiles 从空章节回填。
  - 内部函数导出供测试：routes.js 尾部命名导出区（export { ... }）可按需追加（本次加 applyPlan），端到端测试直接调用内部函数比纯源码正则断言强一个数量级（本例正是端到端跑 applyPlan 才暴露 ReferenceError）。
  - 测试 INSERT 语句的列数与占位符参数个数要逐条核对（'7 values for 8 columns'/'column index out of range' 都是参数个数错位），写完先单跑测试文件再全量回归。

[Project Knowledge Summary]
- Date: 2026-11-04
- Context: Discovered by Agent while修复"生成正文时停止、内容区域一个字都没有"（v1.4.127，用户实报）
- Category: Troubleshooting & Debugging
- Instructions:
  - 长流程产物（LLM 整章正文）的失败兜底优先级高于流程本身：生成中断（网络/额度/超时/管线异常）时，已累积的部分必须落库为草稿（savePartialDraftOnFailure，>=300 字阈值），"数据已生成但没保存"是事故，"保存了半章"是正常降级。
  - 变量声明作用域服务于失败兜底：凡是 catch 里可能需要的数据（full/title），声明提到 try 外，catch 才能访问——node --check 查不出这类"try 内声明块外使用"的词法作用域错（v1.4.126 的 applyPlan ReferenceError 同源，本次主动前置规避）。
  - 覆盖类写操作永远先判断"目标是否已有内容"：regenerate 模式中断绝不覆盖原正文；next 模式目标章节异常有正文也跳过——兜底代码本身不能成为新的数据破坏源。
  - 测试里用注释标记定位路由范围时，标记必须唯一（'// ===== P0-P3' 在正文生成路由内外各出现一次，截断了 body 导致断言漏调用），用更长的精确字符串定位。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while修复"灵感创意同一剧情只改名字、重生成多少次都一样、勾校园青春言情却出中年职场创意"（v1.4.128，用户实报）
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户报"生成的都是 XXX 模板"时，先分清诉求是"禁这个模板"还是"治多样性失效"：本轮用户明确澄清吞噬/献祭/盲区模板本身合法，问题是批内换皮+跨批次重复+题材错配。检测器要针对"结构相同"（换皮查重），不能针对"题材内容"（禁模板）——禁模板一刀切会误伤合法题材，用户要的是每条创意互不相同。
  - 提示词"优先在候选方向之外自创"是收敛许可证：槽位从强制降为纯参考（v1.4.94 修填表感）后，模型自由发挥会收敛到训练数据主流套路（用户实报同质化复现）。平衡点=只硬分配雷同最大来源的轴（冲突骨架按序分配），其余轴保持自由+批内互异底线——v1.4.94 全钉死的填表感与全放开的收敛感都要避开。
  - 文本相似度检测器分层校准法：构造同文换名/中度换词/语义换皮/完全不同四档合成样本实测 trigram Jaccard（0.85/0.35/0.02/0.00），阈值定在无人区中央（0.25）。确定性正则层抓文本级换皮，语义换皮（骨架同措辞全换）归 LLM 评审 distinctiveness 维——两层互补而非替代，单层都各有漏网。
  - 槽位/模板措辞要先剔除再比相似度：机制设计允许不同创意合法引用同一槽位文本，不剔除会把"用同一槽位"误判成"换皮"（ideaDedupBlobOf 传 slotsToStrip）。
  - 正则补漏：用户报的漏网原话逐字进测试再修（本例"多少年前没说完的话"——旧正则 未(说出口|说完)的话|没说出口的话 两分支各漏一半，合并为 (没|未)(说出口|说完) 一步覆盖）。
  - 题材错配门防误伤设计：身份字段查全量错配词（主角是谁一目了然），叙事文本只查强错配词——校园文的"母亲是总监/单亲家庭"是合法设定与配角，全量词表会误伤；正则分两档（YOUTH_ID_MISMATCH_RE/YOUTH_MAIN_MISMATCH_RE）。
  - 评审加维度必须同步三处：prompts.js 评审系统（维度定义+示例 JSON+总分阈值）、routes.js 消费端（total 阈值）、rewritePrompt（重写要求）；只改提示词不改消费端，新维度的分数不参与判定等于白加。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while修复"灵感生成器生成速度很慢很慢"（v1.4.129，用户实报）
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户报"慢"先分清是耗时还是体感：/ideas 链路典型 3-6 分钟（生成 60-150s 流式 → 评审 30-90s 非流式静默 → 弱条目重写 60-150s，最坏 5 次串行 LLM 大调用）。实锤本例主因是体感黑洞——前端 InspirationGenerator.vue 只注册 onStatus 不注册 onDelta（runIdeaGen 推的 delta 全被丢弃），生成开始到解析完成 statusText 全程为空，评审段零反馈，用户全程盯空白。
  - SSE 任务的体感三板斧：起点 status（任务开始即告知）+ 进度节流 status（onDelta 每累积 N 字推一条"已输出 N 字"）+ 各阶段语义化 status（评审/重写/补救轮分开发）。前端 statusText 模板已在渲染（653/658 行），后端加 status 即生效，无需改前端。
  - 评审与重写合并成单次 LLM 调用可省 60-120 秒，但重写需要 userPrompt 全量上下文（axisBlock 槽位分配/题材硬约束）保证重写产物守规矩——合并会让重写在评审 payload 的贫瘠上下文里进行，质量回退风险大于提速收益，用户质量敏感史（v120-v128 连续 9 轮质量投诉）下不做此合并。
  - 生成输出字段瘦身要查前端真实使用再决定：outline_H5 在创意卡片详情里逐条展示（InspirationGenerator.vue 735-737），砍字段=砍功能。输出体积优化前先 grep 前端。
  - 测试里的节流/计数预期要手算核对边界（本例 30 次×30 字=900 字，600 处触发后 lastMark=600，余 300 < 600 不再触发——第一版预期写成 [600, 900] 翻车）。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while修复"学习库/风格库导入学习很慢 + 感觉并没有真正学习"（v1.4.130，用户实报）
- Category: Troubleshooting & Debugging
- Instructions:
  - 报"学习很慢"先算 LLM 调用账再动限速器：导入管线=分块分析（48-60 块×8 并发）+综合（1 次）+切片打标（旧参数 2000 片/批 5 片=400 次调用÷5 并发=80 波，20-50 分钟）——打标才是主源，限速器 60 RPM 反而远未打满（8 并发×每块 30-90s ≈ 5-16 RPM）。精标上限+批量放大是正解，砍 RPM 上限是误诊。
  - "没学到"三连问：①产物存了吗（status 是否真到 learned）②产物被注入了吗（下游 WHERE status='learned' 静默过滤，勾了失败库=零注入零提示）③注入的是不是有效样本（getSampleSnippets 无 query 按序装满即停=200 章的书永远只参考第 1 章）。三问逐一可审计，静默失败链每一环都要变成显式提示。
  - 采样/检索函数无 query 分支的默认行为要审计：按序取开头是最常见的隐性静默失败（合理默认应是均匀散布）；改散布时每采样点均分 maxChars 预算，避免装填循环"装满即停"让散布失效。
  - LLM 学习类产物的"空壳检测"门槛：核心 8 维每维 <40 字即空话（"文笔流畅"4 字 vs 实质描述 40+ 字），过半维度空壳时警告用户重学——静默标 learned 是假成功，用户体感"学了个寂寞"。
  - 打标/AI 升级类兜底链的裁剪原则：规则标签（preClassify）是合法兜底而非缺失，LLM 只需精标高频使用区（检索按 keywords 命中排序，前 600 片精标密度够 topK 场景）。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while修复"知识学习库/风格库学不透参考书"（v1.4.131，用户实报质疑）
- Category: Troubleshooting & Debugging
- Instructions:
  - "学不透"先量压缩比再看 schema 供需：块分析 2 万字输入 → 1200 token 输出 = 40:1 压缩，一整本书最终汇成几千字书评卡；一条链路上有两个信息瓶颈（逐块分析、综合再压），扩深度要同时抬两处的预算（maxTokens 与 compactPartialResults 截断长度），只抬一处等于白抬。
  - 多级分析管线要查"综合阶段 schema 与块分析 schema 的供需对齐"：风格库综合要 15 维（含章节开篇/伏笔节奏/多线叙事），块分析只产 8 维——大半维度从未被提取，综合 LLM 只能从浅描述里编造。综合提示词要求的每个维度，块分析 schema 里必须有对应字段供米（本例补过渡/伏笔/节奏三维后才闭环）。
  - 结构技法维度必须要求"引用原句"（过渡处/伏笔埋设与回收处），否则产出仍是"擅长悬念"式标签；同时允许"本段无"的如实出口，防编造。可操作描述的判据：写清"用什么手法、怎么衔接、埋在哪句话"。
  - 块分析输出预算与维度数联动：8 维 1-2 句 1200 token 够，11 维 2-4 句装不进会被截断成非法 JSON 反而触发重试循环；扩维后 3000 token（压缩比 40:1→16:1）。导入耗时代价：每块多 ~1800 输出 token，全书多 3-6 分钟——深度换时间，用户诉求是深度。
  - 加维度的下游同步清单（本例全链 6 处）：块分析 schema（prompts.js）→综合 schema（prompts.js）→注入渲染（knowledge_store.js formatKnowledgeBlock parts.push）→体检字段（routes.js SE_QUALITY_FIELDS）→空壳阈值分母（硬编码 <4 改自适应 Math.ceil(len/2)）→历史测试断言（v110 截断长度/v130 体检数组与阈值正则）。渲染层是可选渲染（if 字段存在），旧 8 维库存量数据天然兼容。
  - 用户问"能不能学会 XXX"类能力质疑，先答现状真实边界再动手：诚实告知"概括性标签 vs 可操作结构知识"的差距，比直接改代码更能建立信任；改完后同类能力问题可量化对比（11 维/3000 token/16:1）。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while建设"一手章法示范通道"（v1.4.132，用户疑问"生成质量低是否因为没学会参考书怎么创作"引出）
- Category: Build Methods | Troubleshooting & Debugging
- Instructions:
  - 生成质量三因素框架（用户疑问的诊断口径）：①底座模型能力 ②软件约束引导 ③学习链路参考价值。v1.4.131 前的③有两层缺口——分析深度不够（40:1 压缩+概括标签）+ 块级一手数据全部丢弃（综合报告是全书平均的二手概括）。用户怀疑"没学会参考书怎么创作"时按此分层回答，比笼统说"是模型问题"准确。
  - 中间产物落库前先查"用完即弃"浪费：块分析 11 维 3000 token 的产物只用来综合一份报告就丢弃。管线里每一段 LLM 输出都要问"除了喂下游还有没有独立价值"——块级章法正是被丢的一手示范。经已有钩子（onChunkDone）入库=零新增调用零新增耗时。
  - 一手示范 vs 二手概括的注入分轨：综合报告回答"这本书整体是什么路数"（方案阶段，均匀采样），块级章法回答"这个场景人家实际怎么写"（正文阶段，按章节标题/概要/钩子关键词检索）。同一份学习产物两个粒度两条检索通道。
  - 含原文引用的注入块要挂进"照抄降级"路径：regen 时若上版被拒因是照抄参考作品，剔除样本原文的同时必须剔除章法块（它含原句引用，同属照抄诱因）——降级路径显式覆盖 chapterSysOpts.knowledgeBlock 即自然剔除，但要核对不遗漏。
  - 章法块渲染的空壳过滤与入库过滤同源同规则（"本段无/无/暂无/没有"前缀跳过，字段 <10 字跳过）；入库过滤全维度皆空才丢行，渲染过滤单字段跳过——两级过滤粒度不同是刻意设计。
  - 测试人名清洗断言的前提：人名必须真实出现在被渲染的字段文本里，characters 数组本身不渲染——只在数组里放名字测不到清洗链路（v131/v132 连续两次踩同一坑）。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while治理"章法通道照抄风险"（v1.4.133，用户主动质疑照搬照抄）
- Category: Troubleshooting & Debugging | Workflow & Collaboration
- Instructions:
  - 注入含原文引用的通道，照抄防线要五层全查再答"会不会照抄"：输入侧人名清洗、引导语禁令、regen 降级剔除（含原句引用的都剔）、输出侧人名硬门、输出侧文本重合检测。用户问能力质疑时先查已有防线再答，别急着写代码——v132 建 regen 降级时就预留了章法块的剔除路径，正是本轮闭环的挂点。
  - "学手法"与"抄文本"的判据是连续重合长度：同场景同结构全部换词的原创表达 LCS 只有 3 字，整句搬用 17 字——12 字门槛（v128 换皮查重同标定）精确切分两者。通道的意图边界（学"怎么衔接"而非抄"写了什么"）由确定性门槛刻画，比提示词禁令可靠。
  - LCS 重合检测的适用范围要区分通道性质：few-shot 范文切片是文风模仿通道，句式相似属正常学习，重合门槛会误伤（不能上）；章法块是"描述+原句引用"结构，描述文本与正文连续重合概率近零，命中即真搬用（能上）。同一把尺子不同通道适用性不同，范围边界要写进代码注释。
  - 命中即拒类确定性检测要加入 skipDeepDetect 联动：章节已注定重生成时省一次 LLM 深度检测调用。
  - 拒绝原因文案要主动命中 regen 降级正则（/照抄|参考作品|英文话术|内部指令|跑飞/）——"照抄参考作品章法原句"双词命中，降级剔除注入块的动作由文案驱动，文案是机制的一部分。
  - 测试正则 lazy 窗口的教训三犯：match 段落断言优先把 includes 内容改成对全文件 grep 断言，别依赖窗口能覆盖到循环 break 之后的代码（v131 测试'已保存'、v133'照抄参考作品'连续踩坑）。

[User Instruction Summary]
- Date: 2026-11-05
- Context: 用户定义参考作品复用边界（v1.4.134 落地）
- Instructions:
  - 参考作品（知识库/风格库）复用口径，用户明确定义：①人名/专属称谓不能照搬（检测硬门）②地名可以复用（放开）③情节可以借鉴，但必须改编（换场景/换因果/换人物关系），事件组合不能完全一样。后续所有注入文案、检测门、拒绝原因都要按此三分法对齐，勿再回退到"人物/情节/地名一律禁"的粗口径。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while校准复用边界口径（v1.4.134）
- Category: Workflow & Collaboration
- Instructions:
  - 注入禁令文案要和检测层能力对齐再写：检测层只查人名（characters 黑名单）时，文案却禁"人物/情节/地名"三个类目——模型会白白放弃合法借鉴空间，且禁了也测不到。写禁令前先问：这条禁令有没有对应的确定性检测或 LLM 评审维度？没有的禁令要么补检测要么放宽到可执行粒度。
  - 用户改口径后要全链路 grep 类目词扫一遍：同一句禁令文案散布在多处注入块（本轮四处：章法块/方案剧情参考/正文剧情参考/范文引导语），只改一处会出现同一提示词里新旧口径打架。grep 关键词如"人物/地名/情节""一律不得""禁止使用其中"。
  - "可借鉴但须改编"类软边界要给出改编的具体操作（换场景载体/换因果链/换人物关系组合），只说"要改编"模型不知道改什么，产出仍是原样照搬的近似物。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while合并知识库/风格库学习管线（v1.4.135，用户要求导入一次学习一次）
- Category: Build Methods | Troubleshooting & Debugging
- Instructions:
  - "两条管线能不能合并"类需求，先量管线重叠度再选方案：块分析（成本 90%）共用同一函数同一提示词时，物理合并表结构（大迁移高风险）不如"共享最贵产物+一键衍生"（增量零迁移）——衍生只跑差异部分（综合 1 次+统计），30 秒替代 20-50 分钟重复学习。方案选型依据是成本结构，不是概念洁癖。
  - 中间产物要在产出时就落库，不要等到要用时才补：v1.4.132 建章法表只存了 5 个结构维度（当时够用），v1.4.135 衍生需要全 11 维只好扩列迁移。教训：凡是花了 LLM 成本产出的数据（块分析 3000 token/块），默认全量持久化，存储便宜得多。
  - 一键衍生类 API 的幂等设计：按衍生来源命名（"书名（文风）"），同名先删后建——用户重复点按钮不产生垃圾条目。前置校验要区分"未学完"（拒绝）和"旧库无数据"（提示先重学补齐），两者错误文案不同。
  - 衍生/转换类路由要在测试里锁死"不重跑昂贵步骤"：断言路由源码内禁出现 analyzeChunksRateLimited/tagSlicesRateLimited——这是功能的核心价值承诺，将来重构不小心引入重跑会被测试拦住。
  - 切片/标签类数据跨库复制优于重算：知识库打标（600 片精标）是 LLM 成本大头，衍生时连 scene_tags/keywords 一起复制；saveStyleSlices 本地重提 keywords 零成本无妨。
  - 前端复制现有代码块时逐字核对：本轮 window.open(url, '_blank') 复制时引入 '/_blank' typo——写完 edit 立即回读核对一遍字符。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while诊断灵感质量（v1.4.136，用户实报三条创意同一配方换皮+生成残留物放行）
- Category: Troubleshooting & Debugging
- Instructions:
  - "同质化"投诉先做配方指纹分析再动手：把批内创意按 主角身份档位/金手指成长模式/主线骨架/冲突形态/开局路径 逐项列表对比——措辞层 trigram 查重拦不住"结构同构措辞全换"的换皮（v128 机制只覆盖冲突轴+文本层，身份档与成长模式是盲区），评审"三项中两项"清单外维度全同也会"按规则正确放行"。
  - LLM 评审放行不等于评审失效：先核对评审提示词的判定清单是否覆盖用户抱怨的维度，漏维就扩清单+给具体判例（"具体能力不同但成长模式相同也计一项相同"），判例比抽象规则判别力强。
  - 一次 LLM 调用生成整批创意 = 批内共享上下文，设定词跨条渗透（王朝名复用）与配方收敛是结构必然，对抗手段只能是槽位硬分配+确定性检测，提示词"请保持差异"类软约束挡不住。
  - 确定性检测正则上线前先跑误伤测试：自我改口检测「？不——」要验证"不是X，是Y"修辞/反问句/不对劲类词语不命中；标点归一化要设中文语境阈值（≥8 中文字符）保护纯英文/数字字段。
  - 硬分配轴从 1 个扩到 3 个的平衡：v1.4.94 全轴钉死产出填表感，v1.4.128 只钉冲突轴漏掉身份档/成长模式，v1.4.136 折中为"故事配方三要素硬分配（冲突/成长模式/身份档）+开场自由"——硬分配范围跟着"雷同最大来源"的实锤走，逐步扩展。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while合并风格库/知识库为参考库单页（v1.4.137，用户反馈两窗口无必要）
- Category: Workflow & Collaboration
- Instructions:
  - 数据层合一后 UI 分裂的收尾：v1.4.136 导入即双学后两页面只剩入口分裂——合并形态选"单页双 tab + 旧地址 redirect"（入口合一、数据/勾选逻辑零改动、书签不 404），优于统一条目形态（按《书名》（文风）命名约定配对脆弱，手动风格/旧库/衍生库混杂时条目对不上）。
  - 页面组件复用嵌入：defineProps({ embedded }) 隐藏自身页头、操作按钮保留，el-tabs 直接引用现有 view 组件——页面级组件不做大拆分，加一个 prop 就能当 tab 内容用。
  - 路由合并必须留 redirect：站内 push 改新地址的同时，旧 path 变 redirect 函数（透传 query 到新 tab 参数），外部书签/历史链接/用户肌肉记忆全部兼容。

[Project Knowledge Summary]
- Date: 2026-11-05
- Context: Discovered by Agent while实现书城分类浏览（v1.4.138，用户要求加书源即可分类挑书导入）
- Category: Build Methods | Troubleshooting & Debugging
- Instructions:
  - 书城（分类浏览）不要造新协议：直接支持 Legado 书源 exploreUrl（"分类名::url" 换行清单）+ ruleExplore（与 ruleSearch 字段同构）——社区书源包即插即用，ruleExplore 复用搜索解析核心（evalList/evalField/resolveUrl）零新解析器。
  - 书源可选能力的处理模式：exploreUrl/ruleExplore 缺省不报错（旧源继续可搜索导入），sourceRowToItem 回显 exploreUrl、前端下拉只列有 explore 的源、无源时 alert 给"去管理书源导入带分类的源"的明确指引——能力降级链不断。
  - 书源结构变更用"加列 + ON CONFLICT 更新"：book_sources 加 explore_url 列（ensureColumn 迁移），导入书源时 ON CONFLICT(source_url) 同步刷新——用户重新导入书源包即可升级旧源，无需删库。
  - 需要弹窗的内容对象不要直接当 el-dialog 的 v-model（对象非 boolean 语义混乱）：用独立 visible ref + 数据 ref 分离。

[Project Knowledge Summary]
- Date: 2026-11-07
- Context: Discovered by Agent while治理吞噬掠夺流模板泛滥（v1.4.139，用户实报玄幻创意全是吞噬流+加"不要这种设定"被无视+重新生成只换人名）
- Category: Troubleshooting & Debugging
- Instructions:
  - 用户负向约束（想法框写"不要X"）必须三层落地，只进生成提示词挡不住：LLM 对否定句遵循弱（大象效应，"不要吞噬"反而激活吞噬表征）——(1) 生成层 axisBlock 加"用户排除要求最高优先级"行，(2) 确定性预扫层对点名模板做正则拦截，(3) LLM 评审层把用户想法框原文注入评审消息、违反即 logic ≤3 且 reason 引用原句。
  - 模式轴池的措辞本身就是引导：v1.4.136 GF_PATTERNS"转化汲取型（能力从对象夺取/炼化）"按序硬分配反而把模型推向吞噬流——轴池替换要连动三处（生成池/评审提示词清单/rewritePrompt 清单），测试断言也要同步（v136 断言更新先例）。
  - 模板拦截正则用"动词+宾语"双词共现而非单词黑名单：吞噬流正则 =（吞噬/掠夺/炼化/吸收/汲取）+（修为/记忆/神魂/血脉/气运）同句才命中，"吞兵器/炼化妖丹/吸收灵气"等以物为源合法设定不误伤；反向语序（宾语在前）也要覆盖。

[Project Knowledge Summary]
- Date: 2026-11-07
- Context: Discovered by Agent while v1.4.139 全量回归挂起排查（单文件测试 51ms 全过但进程不退出）
- Category: Troubleshooting & Debugging | Build Methods
- Instructions:
  - node --test 全量挂起排查链：单跑各文件定位挂点文件 → stash 改动跑基线对照 → 查 free -m 与 ps（内存/CPU/线程/fd）——本例根因是环境内存被气球抽到仅剩 400MB，node 测试进程退出清理阶段卡死（CPU 0%、fd 已清空、测试全过但不退），与代码改动无关。
  - 低内存环境的测试策略：分批跑（每批 ≤10 个文件、timeout 60s/文件、批间看 free），批跑全过后内存回升再跑一次全量拿汇总数字；不要在内存 <500MB 可用时下"代码引入挂起"的结论——先看 free，"基线过改动挂"可能是内存紧张度的时间巧合。
  - 挂起进程鉴别特征：RSS 只有几 MB 的 pgrep 命中是 timeout/sh 包装进程；真正的 node 卡死看 /proc/PID/status 的 Threads/VmRSS 与 fd 列表——fd 全空 + CPU 0% = 退出清理等待，不是正则回溯（那会 CPU 100%）。

[Project Knowledge Summary]
- Date: 2026-11-07
- Context: Discovered by Agent while治理隐忍爆发钩子泛滥（v1.4.140，用户实报"无论什么题材全是查案/吞噬掠夺/把多少年的话说出来"）
- Category: Troubleshooting & Debugging
- Instructions:
  - "把没说出口的话说出口"类禁令在生成提示词里躺了几个版本用户仍在遇到——生成层禁令对 LLM 是弱约束，新增模板投诉的落地动作永远是三层（生成禁令+确定性预扫+评审判定），只改提示词等于没改。
  - 模板正则扩词表复用既有检测分支优于新建检测块：隐忍爆发句式并入 CASE_MAIN_RE（查案回望骨架同族——都是"过去的事的回响"），reason 文案双关覆盖，零新结构。
  - 钩子类模板检测的字段范围收窄到钩子层（title/hook/logline/core_contrast/selling_point）：隐忍写进世界观/outline 是合法背景，写进钩子才是偷懒骨架——检测范围宽了会误伤正常叙事。
  - 用户对"看点"的参照系是传统网文（斗破苍穹/万古神帝）：具体的成长线（收集/升级/大比）+画面感事件，对抗情绪宣泄与解谜回望——评审与重写提示词里的方向指引要往"正在进行的利害+可反复使用的成长线"引。

[Project Knowledge Summary]
- Date: 2026-11-07
- Context: Discovered by Agent while治理预知流与写滥身份（v1.4.141，用户实报"主角不是杂役就是奴隶""全都有预知未来的能力"）
- Category: Troubleshooting & Debugging
- Instructions:
  - 轴池判例措辞本身就是引导源：底层蛰伏档判例写"杂役/学徒"、推演复盘轴写"预演/窥探因果"，模型落地时照抄判例并滑向最典型具象化（预演→预知未来）——新增/修改硬分配轴时判例要用"方向描述+禁止写滥落点"双段式，判例词表定期按用户实报清洗。
  - 检测字段要选对作用域：预知流查金手指字段（gfBlobOf）、杂役身份查身份字段（idBlobOf），跟查案查主线字段（mainBlobOf）同构——每类模板命中它语义所在的字段族，宽了误伤窄了漏。
  - 用户 seed 点名要的设定必须放行（seedAllows 模式第三次复用：代价→预知→杂役）：seed/locked 字段命中模板词族即跳过对应检测——确定性拦截与用户自主权不冲突。
  - 拦截 reason 里给替代判例（"当铺朝奉的鉴宝眼力/镖局趟子手的押镖路线/暗桩消息贩子的线人网络"）比只说"禁止X"有效——模型需要可模仿的正例落点。

[Project Knowledge Summary]
- Date: 2026-11-07
- Context: Discovered by Agent while题材质量增强（v1.4.142，用户实报"校园言情生成的全是比赛"并要求参考番茄/七猫/起点的真实题材库）
- Category: Troubleshooting & Debugging
- Instructions:
  - 同一模板反复出现要查"题材分支漏网"：校园比赛禁令 v1.4.87 只写进 buildYouthEngineBlock 的 hasRomance 分支，无言情分支反而把"竞赛名次"列为长线标的首选——多分支提示词块要逐分支核对同一禁令是否存在，漏网分支就是收敛出口。
  - 题材专属冲突池优于通用池+禁令：CONFLICT_YOUTH（12 项零比赛骨架）直接替换青春题材的 conflictPool 引用，模型拿到的候选全是可用的正向骨架——给正向候选比"禁止 X"更能对抗收敛。
  - 平台题材库是骨架参照系：用户点名番茄/七猫/起点——校园青春骨架=关系拉扯/家庭阻力/梦想撕扯/成长同盟/流言风波，玄幻骨架=资源争夺/大比/宗门博弈/势力攻防，按题材建池时先查该分类在真实平台的在售骨架清单。
  - "看点"的两个可检测特征：金手指有可反复使用的成长线（收集/升级/解锁），钩子里有可见的预期爽点（扬眉吐气/反杀/翻盘时刻）——缺任一项即打回，评审维度分别挂 logic 与 hook_power。

[Project Knowledge Summary]
- Date: 2026-11-07
- Context: Discovered by Agent while推广全题材骨架池（v1.4.143，用户主诉"AI 自由发挥质量太低，所有题材都要参考番茄/七猫/起点"）
- Category: Workflow & Collaboration
- Instructions:
  - 骨架池模式的推广原则：给"参考平台在售结构的正向骨架候选+按序硬分配"优于"禁令清单"——禁令治已知收敛方向（吞噬/预知/比赛），骨架池从源头限定候选空间，两者配合（池内正向+池外禁令）。
  - pickSpinePool 路由顺序即优先级：玄幻(hasTrueFantasyTag)→青春(isYouth)→古言→言情(isRomance)→历史(+种田)→科幻→悬疑灵异→游戏电竞→都市→通用；新题材池插入路由时同步测试的 indexOf 顺序断言与正则字面串（字面串改动会让 indexOf 返回 -1 假失败）。
  - 骨架条目必须是展开句（对抗双方+升级路径+终局指向）且入池前跑烂模板过滤（吞噬/预知/憋年/杂役/查案零条目断言）——池子本身是引导源，条目写滥了整个池变成收敛放大器。
  - 封装判断（isYouth/isRomance/hasTrueFantasyTag）内的题材关键词不出现在路由块字面里——测试断言分"字面关键词"与"封装调用"两类分开断言，避免假失败。

[Project Knowledge Summary]
- Date: 2026-11-11
- Context: Discovered by Agent while 补全骨架池覆盖度（v1.4.144，pickSpinePool 路由静态模拟发现 135/232 题材落通用池）
- Category: Troubleshooting & Debugging
- Instructions:
  - 路由覆盖度验证法：从 web/src/utils/format.js 的 GENRES 全清单逐项模拟 pickSpinePool（模拟脚本放 /tmp/opencode/route-sim.mjs，从 routes.js 源码动态 eval 提取正则保证与源码同步），统计池命中分布+落通用池清单——比凭记忆列关键词可靠。
  - 正则改写的回归陷阱：重写长正则时逐词 diff 新旧词表（v144 重写 URBAN 正则漏抄"豪门"）；跨池同名词（"争霸"在历史/玄幻/星际语义冲突）按最强语义词建特判行放最前。
  - 测试断言同步点：改路由分支行后必须同步所有 indexOf/includes 字面断言的历史测试文件（本轮 v121/v143 均需同步），正则字面串任何增删都会让 indexOf 返回 -1 假失败。
  - 落通用池是合理设计的词类：机制标签（重生/穿越/系统流）、爽点标签（打脸/逆袭/扮猪吃虎）、氛围/载体标签（治愈/日常/同人/轻小说）——单勾时无题材语义，通用池+主题材组合勾选是正确行为，勿强行路由。

[Project Knowledge Summary]
- Date: 2026-11-12
- Context: Discovered by Agent while fixing idea golden-finger gates and adaptation garbled output (v1.4.145)
- Category: Testing Methods
- Instructions:
  - 后端全量测试命令：`cd /workspace/server && npm test`（即 node --experimental-test-module-mocks --test test/*.test.js），约 570 个测试、耗时约 100 秒；单跑某文件用 `node --test test/quality_vNNN.test.js`。
  - quality_vNNN.test.js 是源码结构断言测试（readFileSync routes.js/prompts.js 后 indexOf/match/eval 正则），重构 routes.js 内部结构（函数签名、代码块位置、正则定义形态）必须同步更新对应历史测试，否则会假失败；eval 提取正则/函数实体的写法可用于单测路由内部门禁逻辑。

[Project Knowledge Summary]
- Date: 2026-11-25
- Context: Discovered by Agent while packaging the v1.5.3 recovery zip (cp of the whole server dir timed out at 609M)
- Category: Operations & Deployment
- Instructions:
  - Recovery zip packing must exclude server/node_modules, server/data, server/.web-cache and *.log; copying the full server dir (with node_modules) is 600M+ and times out. Working flow: mkdir /tmp/opencode/recoveryXXX/out/web; first create an intermediate tar FILE (NOT a pipe): `tar -C /workspace -cf /tmp/opencode/op.tar --exclude=... server`, verify with `tar -tf op.tar | grep -c node_modules` = 0, then `cd out && tar -xf /tmp/opencode/op.tar`; then `tar -C /workspace/web -cf - dist | tar -C web -xf -` (extract straight into web/ with the -C option on the extracting tar; do NOT extract to CWD then `mv dist web/dist` — if web/dist already exists the mv nests dist as web/dist/dist); zip -rq ../ai-novel-studio-X.Y.Z-recovery.zip server web (final size ~2M; verify with `unzip -l | grep -c node_modules` = 0). CAUTION: the piped form (`tar -cf - ... | tar -xf -`) is NOT reliable for --exclude in this environment (node_modules leaked in twice); also never reuse an out/ dir that once contained node_modules — leftover files pollute the final zip. Do NOT assume a path like /tmp/opencode/recoveryXXX is fresh (it may collide with a dir from an older round days ago holding node_modules leftovers; mkdir -p silently accepts it). Always use a unique dir name, e.g. /tmp/opencode/rXXX-$(date +%s).

[User Instruction Summary]
- Date: 2026-12-04
- Context: 用户明令全局创作铁律（v1.5.15 起）
- Instructions:
  - 用户明令的全局创作铁律固化在 server/src/prompts.js：EMOTION_POISON_CORE（女主情感唯一指向主角+无感情污点）、PROTAG_FORM_CORE（主角禁魂穿/夺舍/重生，穿越只能身穿）；检测正则 PROTAG_FORM_TROPE_RE/FEMALE_INTIMATE_TROPE_RE；细纲/正文/总管三层拦截在 routes.js。用户后续提新禁令时在同一体系扩展，勿另起炉灶。

[User Instruction Summary]
- Date: 2026-12-13
- Context: 用户第二次实报灵感质量（"之前已经说过了"）——灵感主角是"行脚药贩"这类小商贩，金手指是"炼化无主残灵/废矿/枯药、以己身为炉炼枯血为薪"这类炼化废料型
- Instructions:
  - 新增两条全局创作铁律并纳入既有"全局创作铁律体系"（延续 line 1800 的扩展原则，勿另起炉灶）：①主角身份禁低微——禁小商贩（药贩/货郎/行脚商贩/挑夫/脚夫/摊主/小贩/行商/游商）、禁商铺打工（伙计/跑堂/店小二/药童）、禁下人/奴隶/奴仆（杂役/婢女/丫鬟/小厮/家丁/下人/仆役/苦力/长工/佃户）；②金手指禁收破烂——禁"炼化/吞噬残灵/废矿/枯药/废料/垃圾/破烂/古封印升级"及"以己身/人身为炉炼废料"。
  - 落地严格三层（缺一不可，prompt 管方向 + gate 管兜底 + 池子从源头清洗）：①prompt 红线——axisBlock 内【身份低微红线】【金手指收破烂红线】；②生成后确定性门禁——gateIdeas 内 LOWLY_ID_RE（扫 protagonist.identity）+ WASTE_GF_RE（扫 golden_finger/core_contrast），用户显式锁定时豁免；③源头池清洗——玄幻 ID_POOL 移除杂役/药童/农户/学徒/伙计/守夜等低微槽位，换名门真传/世家子弟/守剑人/剑修等高身份或独立手艺位置。
  - 通用原则（可复用）：用户点名"不要某类身份/金手指"时，必须三处同步——池子移除该槽位（否则模型照槽位生成）、prompt 加红线、gate 加确定性剔除正则；只改 prompt 不改池子和 gate 会复发（本轮"之前已经说过了"即因只有软性 prompt 禁令、无池子清洗与 gate 兜底）。

[Project Knowledge Summary]
- Date: 2026-12-13
- Context: Discovered by Agent during v1.5.24 full-software audit of server/src/rag.js
- Category: Troubleshooting & Debugging
- Instructions:
  - RAG 增量索引（rag.js appendChunkToIndex）维护一个跨文档共享的 idf Map。注意：idf 是 DF 的派生物，增量追加新文档时只能用真实 DF 表（buildTfIdf 现在一并返回 df Map）递增再推导新词的 idf，禁止把 idf 当 DF 反推（旧实现会污染共享 idf、使新旧向量口径不一致、检索度随每次追加持续劣化）。改动此函数后应用 quality_v186_integrity.test.js 的 v186-4/5/6 回归（df 存在性、无 idf→df 反推、增量后 idf 快照不变且向量无 NaN、检索仍命中）。
  - 涉及 db/routes/lib 的测试必须在动态 import 前设置 process.env.NOVEL_DATA_DIR=mkdtemp，否则会污染真实库；buildTfIdf 从 rag.js 导出（不经 lib.js 转出）。

[User Instruction Summary]
- Date: 2026-12-16
- Context: 用户实报云端模型"显示格式返回错误或其它错误后自动停止；网关侧对话状态为停止、上下文仅消耗 2%"
- Instructions:
  - 定性：上下文仅 2% 说明请求未超限即中断——瞬时故障（网关超时/过载/网络瞬断/429）而非容量问题；此前 streamJsonWithRetry（小说改编/歌词改编/灵感修复）只重试 JSON 解析失败，传输类异常直接上抛终止整条生成链（正文与批量方案路径 v1.4.152 起已有传输重试，此入口是遗漏点）。v1.5.25 已对齐：瞬时错误同等重试、4xx(429 除外)快速失败、断流残卷 extractJson 救回、传输全断时抛真实原因。
  - 坏输出样本日志在 {NOVEL_DATA_DIR}/bad_json_samples.log（最近 20 条，len/err/head 字段）——排查用户"格式错误"时优先读该文件看真实输出形态；生产环境在用户装机目录 desktop/resources/server/data 下，工作区看不到。
  - 排查同类"中途停止"问题的分层：前端 streamRequest idle 超时(5min，后端 15s :keepalive 心跳防误杀) → 后端 consumeStream 空闲/总超时 → llm.js 429/过载/连接重试 → 路由层重试(streamJsonWithRetry/jsonFrom/netTry) → 任务层 job 状态。逐层确认哪层吞了错误。

[Project Knowledge Summary]
- Date: 2026-12-16
- Context: Discovered by Agent while fixing user-reported "云端模型方案输出格式错误"（1484 章骨架三次同点位截断，样本断在 story_arcs 的 {"n，恰好 8192 tokens=DEFAULT maxTokens）
- Category: Troubleshooting & Debugging
- Instructions:
  - llm.js 请求体的 effectiveMax 语义是"调用方显式 maxTokens 优先，cfg.maxTokens 仅作未传时的默认值，上限保护= contextLength×0.8"。旧实现 Math.min(maxTokens, cfg.maxTokens) 把路由精心算出的输出预算（骨架 skeletonMaxOut=12288、章节批 chapterMaxOut、截断重试递增 mt*1.5、修订递增 maxOut*(1+attempt)）静默封回用户配置值——路由层怎么加预算都无效，三层全封死。改 llm.js 的 max_tokens 相关逻辑时必须保留此语义并用 quality_v188 回归。
  - 用户实报"格式错误/输出截断"类问题：先算输出字数是否≈maxTokens 折算值（中文≈1.5 token/字，8192 tokens≈5500 字），命中即 max_tokens 截断而非模型能力问题；再查调用链上有没有第二层封顶（本轮 llm.js min() 就是隐藏封顶点）。
  - extractJson（prompts.js）内置截断自愈 tryRepairTruncated：安全点=字符串外逗号+嵌套闭合括号后，截到最后安全点补闭合符；入口无结尾字符门控（截断落在嵌套 } 后也要修）；字符串尾部奇数反斜杠先去掉一个再补引号。完整 JSON 靠内部平衡检查穿透不受影响。排障时勿重复造轮子，直接喂 bad_json_samples.log 的 head 样本验证。

[User Instruction Summary]
- Date: 2026-12-17
- Context: 用户提供系统的"AI 味特征"研究清单（词汇安全化/论文腔连接词/虚假范围/否定式煽情/嗅觉过载/意义膨胀/环境=心境映射等）
- Instructions:
  - 用户的 AI 味资料按"prompt 红线（ANTI_AI_STYLE）+ gate 正则（lib.js scanAiPatterns 挂载）"双层落地；正文生成/质量分/重写对比全部经 scanAiPatterns，新检测器挂进去即全链生效。
  - 既有体系已覆盖大量特征（伪精确/破折号限额/"不是A而是B"/顿悟收尾/感官并列/软副词堆砌），新资料先对照 lib.js 现有 40+ 扫描器查重再补缺，勿重复造轮子。
  - 检测器防误伤原则：阈值宁松勿紧（论文腔≥2、虚假范围≥2 且排除真实时间/位移、意义膨胀≥2、否定煽情≥1 出现即判）；守卫阈值 s.length<300/400，测试文本必须垫长到阈值以上再断言。
