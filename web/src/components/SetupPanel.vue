<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus';
import { useRouter } from 'vue-router';
import { useEditorStore } from '../stores/editor';
import api from '../api';
import { GENRES, HOT_GENRES, filterGenres, PRESET_STYLES, LENGTH_CLASSES, splitGenres, planStreamPreview, readTxtFile } from '../utils/format';
import { diffLines } from 'diff';

const store = useEditorStore();
const router = useRouter();

// Phase 7：版本历史抽屉
const versionDrawer = ref(false);
const versions = ref([]);
const versionsLoading = ref(false);
const diffKey = ref('outline');
const diffVisible = ref(false);

const diffKeys = [
  { key: 'title', label: '书名' },
  { key: 'genre', label: '类型' },
  { key: 'world_view', label: '世界观' },
  { key: 'outline', label: '剧情大纲' }
];

const pending = computed(() => store.pendingVersion);
const pendingSnap = computed(() => pending.value?.snapshot || {});
const oldNovel = computed(() => store.novel || {});
// 方案生成中：把流式 JSON 提炼成中文预览，避免把英文键名的原始 JSON 透传给用户。
// genStream 每帧增长，planStreamPreview 会对累积全文做正则提取（单次 O(n)），
// 因此节流到 ~200ms 重算一次，避免叠加生成流造成卡顿。
const planPreviewText = ref('');
let _planPreviewTimer = null;
watch(
  () => store.genStream,
  () => {
    if (_planPreviewTimer) return;
    _planPreviewTimer = setTimeout(() => {
      _planPreviewTimer = null;
      planPreviewText.value = planStreamPreview(store.genStream);
    }, 200);
  },
  { immediate: true }
);
onUnmounted(() => {
  if (_planPreviewTimer) { clearTimeout(_planPreviewTimer); _planPreviewTimer = null; }
  // v1.4.160（审查 #12 跨书污染路径二）：saveTimer 未清理——卸载后防抖回调仍会拿
  // 旧表单值 PUT 进已切换的新书
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
});

// diff 计算：逐字段比 current novel 和 pending snapshot
const diffs = computed(() => {
  const cur = oldNovel.value || {};
  const next = pendingSnap.value || {};
  return diffKeys.map(({ key, label }) => {
    const a = String(cur[key] || '').trim();
    const b = String(next[key] || '').trim();
    if (a === b) return { key, label, changed: false };
    const hunks = diffLines(a || '', b || '');
    return { key, label, changed: true, hunks };
  });
});

const changedChars = computed(() => {
  const cur = store.characters || [];
  const next = pendingSnap.value?.characters || [];
  const curNames = cur.map((c) => c.name);
  const nextNames = next.map((c) => c.name);
  const added = next.filter((c) => !curNames.includes(c.name));
  const removed = cur.filter((c) => !nextNames.includes(c.name));
  return { added, removed, diff: added.length || removed.length || nextNames.length !== curNames.length };
});

const changedChapters = computed(() => {
  const cur = store.chapters || [];
  const next = pendingSnap.value?.chapters || [];
  const curTitles = cur.map((c) => c.title);
  const nextTitles = next.map((c) => c.title);
  const added = next.filter((c) => !curTitles.includes(c.title));
  const removed = cur.filter((c) => !nextTitles.includes(c.title));
  return { added, removed, diff: added.length || removed.length || nextTitles.length !== curTitles.length };
});

async function openVersions() {
  versionDrawer.value = true;
  versionsLoading.value = true;
  try {
    const r = await api.listPlanVersions(store.novelId);
    versions.value = r.versions || [];
  } catch { versions.value = []; }
  versionsLoading.value = false;
}

async function rollbackTo(v) {
  try {
    await store.rollbackToVersion(v.id);
    ElMessage.success(`已回滚到 v${v.version_no}`);
    versionDrawer.value = false;
  } catch (e) { ElMessage.error(e.message); }
}

async function acceptPending() {
  try {
    await store.acceptPendingVersion();
    ElMessage.success('已采纳新方案，方案已落库生效');
  } catch (e) { ElMessage.error(e.message); }
}

async function dismissPending() {
  await store.rollbackPendingVersion();
  ElMessage.info('已弃用候选版本');
}

// 草稿与已保存值解耦：避免输入回写 store 引发 watch 死循环
const planForm = ref({
  concept: '',
  genre: ['玄幻'],
  chapterWordCount: 2000,
  targetChapters: 20,
  protagonistName: '',
  heroineName: '',
  existingChapterContent: ''
});

// 题材搜索与热门快捷（v1.4.108）
const genreSearch = ref('');
const shownGenres = computed(() => filterGenres(genreSearch.value));
const hotGenreList = computed(() => HOT_GENRES.filter((g) => GENRES.includes(g)));
function toggleGenre(g) {
  const cur = planForm.value.genre;
  planForm.value.genre = cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g];
}
const EXISTING_MIN_LEN = 200;
const showExistingInput = ref(false);
const styleIds = ref([]);
const stylePresets = ref([]);
const knowledgeIds = ref([]);
const availableKnowledge = ref([]);
const planGenerating = ref(false);
const planDialog = ref(false);
const feedback = ref('');
const revHistory = ref([]);
const searchLoading = ref(false);
const searchOpen = ref(false);
const searchResults = ref([]);
const refSearchOpen = ref(false);
const refSearchResults = ref([]);
const refSearching = ref(false);
const referenceNotesDirty = ref(false);
const useReferenceInPlan = ref(false);

const importOpen = ref(false);
const importing = ref(false);
const importTitle = ref('');
const importFile = ref(null);
const importPreview = ref(null);
const importTxtContent = ref('');
const importUploadRef = ref(null);

function openImport() {
  importOpen.value = true;
  importPreview.value = null;
  importTxtContent.value = '';
  importFile.value = null;
  importUploadRef.value?.clearFiles();
}

function onImportPick(file) {
  const raw = file && (file.raw || file);
  if (!raw || typeof raw.arrayBuffer !== 'function') return;
  importFile.value = raw;
  if (!importTitle.value) {
    importTitle.value = (raw.name || '').replace(/\.txt$/i, '');
  }
  importUploadRef.value?.clearFiles();
}

function onImportRemove() {
  importFile.value = null;
  importPreview.value = null;
  importTxtContent.value = '';
  importUploadRef.value?.clearFiles();
}

async function doImport() {
  if (!importFile.value) { ElMessage.warning('请选择 TXT 文件'); return; }
  if (!importTitle.value.trim()) { ElMessage.warning('请填写作品标题'); return; }
  if (importFile.value.size > 200 * 1024 * 1024) { ElMessage.warning('文件过大，请控制在 200MB 以内'); return; }
  importing.value = true;
  try {
    const text = await readTxtFile(importFile.value);
    importTxtContent.value = text;
    const data = await api.importTxtPreview({ content: text });
    importPreview.value = data;
  } catch (e) {
    importPreview.value = null;
    ElMessage.error(e.message || '解析失败');
  } finally {
    importing.value = false;
  }
}

async function confirmImport() {
  if (!importTxtContent.value) return;
  importing.value = true;
  try {
    const data = await store.importTxt(importTitle.value.trim(), importTxtContent.value);
    if (data?.novel) {
      importOpen.value = false;
      importFile.value = null;
      importTitle.value = '';
      importPreview.value = null;
      ElMessage.success(`已导入《${data.novel.title}》，共 ${data.imported || 0} 章`);
    }
  } catch (e) {
    ElMessage.error(e.message || '导入失败');
  } finally {
    importing.value = false;
  }
}

function backToPreview() {
  importPreview.value = null;
  importTxtContent.value = '';
}

async function searchRef() {
  const kw = planForm.value.concept.trim().slice(0, 50);
  if (!kw) {
    ElMessage.warning('请先输入灵感想法，再搜索参考资料');
    return;
  }
  searchLoading.value = true;
  searchOpen.value = true;
  searchResults.value = [];
  try {
    const data = await api.search(kw, { fetchContent: true });
    searchResults.value = data.results || [];
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    searchLoading.value = false;
  }
}

async function searchReference() {
  if (!planForm.value.concept.trim() && !planForm.value.genre.length) {
    ElMessage.warning('请先输入灵感想法或选择类型');
    return;
  }
  refSearching.value = true;
  refSearchOpen.value = true;
  refSearchResults.value = [];
  try {
    const data = await api.referenceSearch(store.novelId);
    refSearchResults.value = data.results || [];
    referenceNotesDirty.value = true; // 新结果会覆盖旧参考记录
    if (!refSearchResults.value.length) {
      ElMessage.info('暂未搜索到相关参考，可直接生成创作方案');
    }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    refSearching.value = false;
  }
}

// Phase 9：篇幅分级
const lengthClass = ref('medium');
function applyLengthClass(c) {
  lengthClass.value = c.key;
  planForm.value.chapterWordCount = c.chapterWordCount;
  planForm.value.targetChapters = c.targetChapters;
}
watch(lengthClass, (k) => {
  const c = LENGTH_CLASSES.find(x => x.key === k);
  if (!c) return;
  // 仅在用户确实切换时把推荐值写回（若 user 已手动改且与推荐一致则不打架）
  if (planForm.value.chapterWordCount === c.chapterWordCount && planForm.value.targetChapters === c.targetChapters) return;
}, { immediate: false });

// Phase 9：风格 tag 拖拽到 list
function onStyleDrop(e) {
  e.preventDefault();
  const name = e.dataTransfer.getData('text/style-preset');
  if (name && !stylePresets.value.includes(name)) {
    stylePresets.value.push(name);
    ElMessage.success(`已加入风格：${name}`);
  }
}
function onStyleDragEnter(e) { e.preventDefault(); }
function onStyleDragOver(e) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
function onPresetDragStart(e, name) {
  e.dataTransfer.setData('text/style-preset', name);
  e.dataTransfer.effectAllowed = 'copy';
}
// 标记是否正在同步 novel→表单，避免自动保存触发回环
let syncing = false;

function goStyles() {
  router.push({ path: '/library', query: { tab: 'style' } });
}

function goKnowledge() {
  router.push({ path: '/library', query: { tab: 'knowledge' } });
}

onMounted(() => {
  store.loadStyles();
  loadKnowledgeList();
  // v1.4.151 聊天→生成闭环：总管授权建书后自动开始方案生成（作者在聊天里同意过一次，
  // 这里直接开跑不再二次确认）。等 novel→表单同步 watcher 先跑一轮（nextTick），
  // startPlan 内部开跑前还会强制保存草稿，双保险拿到刚建书的全部字段
  if (store.autoPlanPending) {
    store.autoPlanPending = false;
    nextTick(() => { startPlan(); });
  }
});

// v1.4.152（用户实报"点了确认没生成"第二根因）：总管建书时若用户已停留在 setup 工作区，
// SetupPanel 不会重新 mount（onMounted 不再跑）——autoPlanPending 只能靠 onMounted 消费，
// 标记永远挂着。加 watch 兜底：组件已挂载时标记置位同样触发开跑。
// 同时监听 workspace：ChatPanel 置位时用户可能停在别的标签（此时条件不满足不消费），
// 随后 setWorkspace('setup') 才满足——单监听 pending 会错过这个时机
// v1.4.160（审查 #11）：busy/planGenerating 时不消费标记（静默消费后 startPlan 会
// 因 busy 直接 return，粘性待办被吞、方案永不生成）——保持挂起，busy 解除后本
// watch 再次触发（busy 加入监听数组）
watch(
  [() => store.autoPlanPending, () => store.workspace, () => store.busy, planGenerating],
  ([pending, ws, busy, generating]) => {
    if (!pending || ws !== 'setup') return;
    if (busy || generating) return;
    store.autoPlanPending = false;
    nextTick(() => { startPlan(); });
  }
);

async function loadKnowledgeList() {
  try {
    const list = await api.listKnowledge();
    availableKnowledge.value = list || [];
  } catch { /* 加载失败不阻塞 */ }
}

// 监听 novel 变化，把已保存值同步到草稿（仅在没有进行中的编辑时，且不覆盖用户已手动输入的值）
let nameDirty = false;
watch(
  () => store.novel,
  (n, oldN) => {
    if (!n) return;
    // v1.4.160（审查 #1 跨书污染）：切书时重置 nameDirty——旧书的 dirty 保护不适用新书，
    // 否则新书的表单名永不同步、autosave 把旧书主角名写进新书
    if (oldN && String(oldN.id) !== String(n.id)) nameDirty = false;
    syncing = true;
    planForm.value.concept = n.concept || '';
    planForm.value.genre = n.genre ? splitGenres(n.genre) : ['玄幻'];
    planForm.value.chapterWordCount = Number(n.chapter_word_count) || 2000;
    planForm.value.targetChapters = Number(n.target_chapters) || 20;
    styleIds.value = (n.style_ids || []).slice();
    stylePresets.value = (n.style_presets || []).slice();
    knowledgeIds.value = n.knowledge_corpus_ids ? String(n.knowledge_corpus_ids).split(',').filter(Boolean).map(Number) : [];
    lengthClass.value = n.length_class || 'medium';
    if (!nameDirty) {
      planForm.value.protagonistName = n.protagonist_name || '';
      planForm.value.heroineName = n.heroine_name || '';
    }
    syncing = false;
  },
  { immediate: true }
);

// 用户手动输入名字时标记 dirty，防止 watch 覆盖。
// v1.4.160（审查 #1 跨书污染）：程序化同步（novel watcher 写入表单）也走这两个
// watcher——值与 novel 字段一致时是程序化同步，不算用户输入；仅当值偏离 novel
// 当前值才算真正的手动编辑
watch(() => planForm.value.protagonistName, (v) => {
  if (!v) return;
  if (String(v) === String(store.novel?.protagonist_name || '')) return;
  nameDirty = true;
});
watch(() => planForm.value.heroineName, (v) => {
  if (!v) return;
  if (String(v) === String(store.novel?.heroine_name || '')) return;
  nameDirty = true;
});

// 草稿自动保存：任一字段变化且与已保存值不同就写回后端
// v1.4.115 修复"知识库勾选点生成方案后被自动取消"：watch 数组此前漏掉 knowledgeIds 与 lengthClass，
// 勾选变更从不落库；生成方案完成后 novel 刷新，watch(store.novel) 用数据库旧值回填 → 勾选视觉上被重置
let saveTimer = null;
watch(
  [planForm, styleIds, stylePresets, knowledgeIds, lengthClass],
  () => {
    if (syncing || !store.novel) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(autoSaveDraft, 600);
  },
  { deep: true }
);

async function autoSaveDraft() {
  const n = store.novel;
  if (!n) return;
  const patch = {
    concept: planForm.value.concept,
    genre: planForm.value.genre.join(','),
    chapter_word_count: Number(planForm.value.chapterWordCount) || 2000,
    target_chapters: Number(planForm.value.targetChapters) || 20,
    style_ids: styleIds.value,
    style_presets: stylePresets.value,
    knowledge_corpus_ids: knowledgeIds.value,
    length_class: lengthClass.value,
    protagonist_name: planForm.value.protagonistName,
    heroine_name: planForm.value.heroineName
  };
  // 与已存值不同才保存
  if (
    patch.concept === (n.concept || '') &&
    patch.genre === (n.genre || '') &&
    patch.chapter_word_count === (Number(n.chapter_word_count) || 2000) &&
    patch.target_chapters === (Number(n.target_chapters) || 20) &&
    JSON.stringify(patch.style_ids) === JSON.stringify(n.style_ids || []) &&
    JSON.stringify(patch.style_presets) === JSON.stringify(n.style_presets || []) &&
    JSON.stringify(patch.knowledge_corpus_ids || []) === JSON.stringify(n.knowledge_corpus_ids ? String(n.knowledge_corpus_ids).split(',').filter(Boolean).map(Number) : []) &&
    patch.length_class === (n.length_class || 'medium') &&
    patch.protagonist_name === (n.protagonist_name || '') &&
    patch.heroine_name === (n.heroine_name || '')
  ) return;
  try {
    await store.saveNovelSettings(patch);
  } catch (e) {
    // 自动保存失败不打扰，前台会在手动保存/生成时报错
  }
}

async function startPlan() {
  if (planGenerating.value || store.busy) return;
  if (!planForm.value.concept.trim()) {
    ElMessage.warning('请先输入你的灵感想法');
    return;
  }
  const existingContent = planForm.value.existingChapterContent.trim();
  if (existingContent && existingContent.length < EXISTING_MIN_LEN) {
    ElMessage.warning(`已有正文过短（至少 ${EXISTING_MIN_LEN} 字），当前 ${existingContent.length} 字`);
    return;
  }
  const referenceNotes = useReferenceInPlan.value && refSearchResults.value.length
    ? refSearchResults.value.map((r) => `《${r.title}》：${r.snippet || ''}`).join('\n')
    : '';
  planGenerating.value = true;
  // v1.4.150 断点续跑：上次生成中断且进度仍在（200+ 章长任务 20-50 分钟，
  // 中断全部白跑的根因修复）——先问用户"继续 or 重来"，再带 resume 标志生成
  let resumeFlag = false;
  try {
    const prog = await api.getPlanProgress(store.novelId);
    if (prog && prog.planned && prog.target && prog.planned < prog.target) {
      // v1.4.152：作者已改目标章数（与上次中断时的目标不一致）时，"从中断处继续"
      // 在后端也走不了 resume（进度按旧目标存档）——弹窗直接告知按新章数从头生成，防误选
      const newTarget = Number(planForm.value.targetChapters) || 20;
      if (Number(prog.target) !== newTarget) {
        ElMessage.info(`目标章数已从 ${prog.target} 改为 ${newTarget}，将按新章数从头生成完整方案`);
      } else {
        try {
          await ElMessageBox.confirm(
            `上次方案生成到 ${prog.planned}/${prog.target} 章（${Math.round((prog.planned / prog.target) * 100)}%）中断了。选择"继续"将从中断的那一批接着往下生成；选择"重新生成"则丢弃进度、从头再来。`,
            '继续上次的方案生成？',
            { type: 'info', confirmButtonText: '从中断处继续', cancelButtonText: '放弃进度，重新生成' }
          );
          resumeFlag = true;
        } catch { resumeFlag = false; }
      }
    }
  } catch { /* 进度查询失败不阻塞正常生成 */ }
  try {
    await store.saveStyles(styleIds.value);
    // 知识库勾选、篇幅档与目标章数在生成前强制落库：方案生成的知识库注入读的是数据库里的
    // knowledge_corpus_ids，若只靠自动保存（600ms 防抖）可能还没写完就开跑；target_chapters
    // 一并强制保存（v1.4.152 用户实报"改了章数重新生成只出一小截"——防表单值与库值分裂，
    // 断点续跑/进度记录读的都是库里的目标章数）
    await store.saveNovelSettings({ knowledge_corpus_ids: knowledgeIds.value, length_class: lengthClass.value, target_chapters: Number(planForm.value.targetChapters) || 20 });
    const data = await store.generatePlan({
      ...planForm.value,
      genre: planForm.value.genre.join(','),
      stylePresets: stylePresets.value,
      lengthClass: lengthClass.value,
      referenceNotes,
      resume: resumeFlag,
      existingChapters: existingContent ? [{ index: 1, content: existingContent }] : []
    });
    if (!data) return;
    planDialog.value = true;
    // v1.4.152：占位章强提示——数量对了但概要是降级占位时必须说清（用户实报"以为没生成"）
    const ph = Number(data.placeholderCount) || 0;
    if (ph > 0) {
      ElNotification({
        title: '创作方案已生成（含占位章）',
        message: `本次共 ${Number(data.totalChapters) || planForm.value.targetChapters} 章，其中 ${ph} 章概要为自动占位（该批次 AI 生成失败降级）。占位章不影响大纲结构，但建议用「修改方案」让 AI 重新规划这些章节的剧情概要。`,
        type: 'warning', duration: 10000
      });
    } else {
      ElMessage.success('创作方案已生成，可以查看方案或提出修改意见');
    }
  } catch (e) {
    // v1.4.150：方案生成失败改用持续 8 秒的通知框（用户实报：失败提示 3 秒消失，
    // 长任务 20 分钟后回来只看到按钮复位，以为"无声停止"）——失败原因必须停留够久
    ElNotification({ title: '方案生成失败', message: String(e.message || '未知错误'), type: 'error', duration: 8000 });
  } finally {
    planGenerating.value = false;
  }
}

async function submitRevise() {
  const f = feedback.value.trim();
  if (!f) {
    ElMessage.warning('请先填写修改意见');
    return;
  }
  if (store.busy) return;
  try {
    const r = await store.revisePlan(f);
    if (!r) return;
    revHistory.value.push({ feedback: f, at: new Date().toLocaleTimeString() });
    feedback.value = '';
    ElMessage.success('方案已按你的意见更新');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

function confirmPlan() {
  store.setWorkspace('chapters');
  planDialog.value = false;
}

function closePlanDialog() {
  planDialog.value = false;
  // 方案已生成时回到章节工作区，避免留在创作设置页且左侧导航无对应入口
  if (store.hasPlanned) store.setWorkspace('chapters');
}
</script>

<template>
  <div class="setup-panel">
    <div class="setup-title">创作设置</div>
    <el-form label-position="top" class="setup-form">
      <el-form-item label="灵感想法" required>
        <el-input
          v-model="planForm.concept"
          type="textarea"
          :rows="6"
          placeholder="描述你的想法：世界观、主角、核心冲突…"
        />
      </el-form-item>
      <div class="existing-section">
        <button type="button" class="existing-toggle" @click="showExistingInput = !showExistingInput">
          <span class="existing-arrow">{{ showExistingInput ? '▾' : '▸' }}</span>
          已有开头正文（可选，至少 {{ EXISTING_MIN_LEN }} 字）
          <span v-if="planForm.existingChapterContent.trim().length" class="existing-count">
            已填 {{ planForm.existingChapterContent.trim().length }} 字
          </span>
        </button>
        <el-input
          v-if="showExistingInput"
          v-model="planForm.existingChapterContent"
          type="textarea"
          :rows="10"
          class="existing-textarea"
          placeholder="把你已经写好的第一章正文粘贴到这里。方案会以这段实际内容为既定事实锚定后续剧情，避免生成的第2章与你的正文脱节。"
        />
        <div v-if="showExistingInput" class="existing-hint">
          填写后方案中的第1章概要将直接采用实际内容概括，人物与设定将以你的正文为准。
        </div>
      </div>
      <div class="two-col">
        <el-form-item label="男主角名字（可选）">
          <el-input v-model="planForm.protagonistName" placeholder="如：林风 / 陈若辰" maxlength="10" />
        </el-form-item>
        <el-form-item label="女主角名字（可选）">
          <el-input v-model="planForm.heroineName" placeholder="如：苏怜 / 柳如烟" maxlength="10" />
        </el-form-item>
      </div>
      <el-form-item label="小说类型（可多选）">
        <div class="genre-hot">
          <span class="genre-hot-label">热门：</span>
          <el-checkbox
            v-for="g in hotGenreList"
            :key="'hot-' + g"
            :value="g"
            :model-value="planForm.genre.includes(g)"
            class="hot-genre-item"
            @change="toggleGenre(g)"
          >{{ g }}</el-checkbox>
        </div>
        <el-input
          v-model="genreSearch"
          size="small"
          clearable
          placeholder="搜索题材（如：年代 / 直播 / 御兽 / 赶海）"
          class="genre-search"
        />
        <el-checkbox-group v-model="planForm.genre" class="check-grid">
          <el-checkbox v-for="g in shownGenres" :key="g" :value="g" class="check-item">{{ g }}</el-checkbox>
        </el-checkbox-group>
      </el-form-item>
      <el-form-item label="篇幅分级">
        <el-radio-group v-model="lengthClass" class="length-group">
          <el-radio v-for="c in LENGTH_CLASSES" :key="c.key" :value="c.key" class="length-radio" @change="applyLengthClass(c)">
            <div class="length-card">
              <div class="lc-title">{{ c.label }}</div>
              <div class="lc-desc">{{ c.desc }}</div>
            </div>
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="创作风格（可选，可多选）">
        <div class="style-target" @drop="onStyleDrop" @dragenter="onStyleDragEnter" @dragover="onStyleDragOver">
          <div v-if="!stylePresets.length" class="style-target-empty">将下方风格标签拖到这里，或直接点击</div>
          <span v-for="s in stylePresets" :key="s" class="style-pill">{{ s }}<i class="x" @click.stop="stylePresets = stylePresets.filter(x=>x!==s)">×</i></span>
        </div>
        <div class="style-source">
          <span
            v-for="s in PRESET_STYLES"
            :key="s"
            class="style-tag"
            draggable="true"
            @dragstart="onPresetDragStart($event, s)"
            @click="stylePresets.includes(s) || (stylePresets.push(s), ElMessage.success(`已加入风格：${s}`))"
          >{{ s }}</span>
        </div>
      </el-form-item>
      <el-form-item label="每章字数">
        <el-slider v-model="planForm.chapterWordCount" :min="500" :max="8000" :step="500" show-input :format-tooltip="(v) => v + ' 字'" />
        <div class="field-tip">AI 生成每一章正文时大致的字数目标</div>
      </el-form-item>
      <el-form-item>
        <template #label>
          全本总章数
          <el-tooltip content="决定全书共多少章，AI 会一次性规划完整的分章大纲（含每章标题与梗概），之后逐章生成正文。如需中途调整，可在生成后重新生成方案。" placement="top">
            <el-icon class="field-help"><QuestionFilled /></el-icon>
          </el-tooltip>
        </template>
        <el-input-number v-model="planForm.targetChapters" :min="1" :max="2000" />
        <div class="field-tip">这是<strong>整部小说</strong>的章节数，AI 会先规划好全本分章大纲，再逐章创作正文；例如设为 100 就是全书 100 章</div>
      </el-form-item>
      <el-form-item label="写作风格（可选，来自风格库，可多选）">
        <el-checkbox-group v-model="styleIds" class="check-grid">
          <el-checkbox v-for="s in store.allStyles" :key="s.id" :value="s.id" class="check-item">{{ s.name }}</el-checkbox>
        </el-checkbox-group>
        <div v-if="!store.allStyles.length" class="style-empty-tip">
          风格库为空，可前往
          <el-link type="primary" :underline="false" @click="goStyles">风格库</el-link>
          导入文本并提取文风
        </div>
      </el-form-item>
      <el-form-item label="知识学习库（可选，可多选）">
        <el-checkbox-group v-model="knowledgeIds" class="check-grid">
          <el-checkbox v-for="k in availableKnowledge" :key="k.id" :value="k.id" class="check-item">{{ k.title }}</el-checkbox>
        </el-checkbox-group>
        <div v-if="!availableKnowledge.length" class="style-empty-tip">
          知识学习库为空，可前往
          <el-link type="primary" :underline="false" @click="goKnowledge">知识学习库</el-link>
          导入优秀小说让 AI 学习其文笔与剧情
        </div>
      </el-form-item>
      <div class="setup-actions">
        <el-button
          type="primary"
          style="flex: 1"
          :loading="planGenerating || store.busy"
          @click="startPlan"
        >
          <el-icon style="margin-right:6px"><Sparkles /></el-icon>
          {{ store.busy ? store.busyLabel : 'AI 生成创作方案' }}
        </el-button>
        <el-button :loading="searchLoading" @click="searchRef">
          <el-icon style="margin-right:4px"><Search /></el-icon>搜索参考
        </el-button>
        <el-button :loading="refSearching" @click="searchReference">
          <el-icon style="margin-right:4px"><Reading /></el-icon>参考方向
        </el-button>
      </div>

      <el-dialog v-model="searchOpen" title="联网搜索参考" width="600px">
        <div v-loading="searchLoading">
          <div v-if="!searchResults.length && !searchLoading" class="search-empty">未找到相关结果</div>
          <div v-for="(r, i) in searchResults" :key="i" class="search-result-item">
            <div class="search-result-title">
              <a :href="r.url" target="_blank" rel="noopener">{{ r.title || '(无标题)' }}</a>
            </div>
            <div v-if="r.snippet" class="search-result-snippet">{{ r.snippet }}</div>
            <div v-if="r.fetchedContent" class="search-result-content">{{ r.fetchedContent.slice(0, 300) }}…</div>
          </div>
        </div>
</el-dialog>

      <el-dialog v-model="refSearchOpen" title="同类小说参考方向" width="620px">
        <div v-loading="refSearching">
          <div class="ref-intro">以下为当前网络热门同类小说，可参考其方向确定后再生成方案：</div>
          <div v-if="!refSearchResults.length && !refSearching" class="search-empty">暂未搜索到相关参考，可直接生成创作方案</div>
          <div v-for="(r, i) in refSearchResults" :key="i" class="search-result-item" style="margin-bottom:12px">
            <div class="search-result-title">
              <a :href="r.url" target="_blank" rel="noopener">{{ r.title || '(无标题)' }}</a>
            </div>
            <div v-if="r.snippet" class="search-result-snippet">{{ r.snippet }}</div>
          </div>
        </div>
        <div v-if="refSearchResults.length" class="ref-use-check">
          <el-checkbox v-model="useReferenceInPlan">参考以上小说的套路与节奏来生成创作方案</el-checkbox>
        </div>
        <template #footer>
          <el-button @click="refSearchOpen = false">再看看别的</el-button>
          <el-button type="primary" @click="refSearchOpen = false; startPlan()">已了解，开始生成方案</el-button>
        </template>
      </el-dialog>
      <div v-if="store.busy" class="plan-progress">
        <div class="plan-progress-status">
          <el-icon class="is-loading"><Loading /></el-icon>
          <span>{{ store.busyLabel }}</span>
        </div>
        <div class="plan-progress-bar">
          <el-progress
            :percentage="store.genProgress"
            :stroke-width="10"
            :show-text="true"
            color="#7c3aed"
            striped
            striped-flow
            :duration="20"
          />
          <span class="plan-progress-pct">{{ store.genProgress }}%</span>
        </div>
        <pre v-if="store.genStream && planPreviewText" class="plan-progress-stream">{{ planPreviewText }}</pre>
      </div>
      <div class="setup-tip">
        只需一个想法，AI 将自动生成书名、世界观、大纲、角色关系网与完整章节规划
      </div>

      <div v-if="pending" class="pending-banner">
        <div class="pending-banner-head">
          <el-icon color="#d97706"><Bell /></el-icon>
          <span class="pb-title">有一个待采纳的修订方案 v{{ pending.versionNo }}</span>
          <span class="pb-feedback">意见：{{ pending.feedback || '未填' }}</span>
        </div>
        <div class="pb-actions">
          <el-button size="small" type="primary" @click="diffVisible = true">查看对比</el-button>
          <el-button size="small" plain type="primary" @click="acceptPending">采纳</el-button>
          <el-button size="small" @click="dismissPending">弃用</el-button>
        </div>
      </div>

      <div class="import-txt-entry">
        <div class="import-txt-head">
          <el-icon color="#4f46e5"><UploadFilled /></el-icon>
          <span>已有整本小说？</span>
        </div>
        <div class="import-txt-desc">导入 TXT 全文，自动拆分章节，作为新书开始创作或进行整本改编。</div>
        <el-button size="small" plain type="primary" @click="openImport">导入 TXT</el-button>
      </div>

      <div class="history-entry">
        <el-link type="primary" :underline="false" @click="openVersions">
          <el-icon><Clock /></el-icon>
          历史版本与回滚
        </el-link>
      </div>
    </el-form>

    <el-dialog
      v-model="planDialog"
      title="创作方案 · 策划讨论"
      width="680px"
      :close-on-click-modal="false"
      append-to-body
      class="plan-dialog"
    >
      <div v-if="pending" class="plan-dialog-pending-tip">
        <el-icon color="#d97706"><Bell /></el-icon>
        <span>这是基于你提出的「{{ pending.feedback || '' }}」意见生成的新方案 v{{ pending.versionNo }}。请查看对比后决定是否采纳。</span>
        <el-button size="small" type="primary" plain @click="diffVisible = true">对比旧方案</el-button>
        <el-button size="small" type="primary" @click="acceptPending">采纳</el-button>
        <el-button size="small" @click="dismissPending">弃用</el-button>
      </div>
      <div class="plan-overview" v-if="store.novel || store.chapters?.length">
        <div class="plan-head">
          <span class="plan-book">{{ store.novel?.title || '未命名' }}</span>
          <el-tag v-if="store.novel?.genre" size="small" effect="plain">{{ splitGenres(store.novel?.genre).join('、') }}</el-tag>
        </div>
        <div v-if="store.novel?.style_presets?.length" class="plan-block">
          <div class="plan-label">创作风格</div>
          <div class="plan-chars">
            <span v-for="s in store.novel.style_presets" :key="s" class="plan-char">{{ s }}</span>
          </div>
        </div>
        <div v-if="store.novel?.world_view" class="plan-block">
          <div class="plan-label">世界观设定</div>
          <div class="plan-text">{{ store.novel.world_view }}</div>
        </div>
        <div v-if="store.novel?.outline" class="plan-block">
          <div class="plan-label">剧情大纲</div>
          <div class="plan-text">{{ store.novel.outline }}</div>
        </div>
        <div v-if="store.characters?.length" class="plan-block">
          <div class="plan-label">角色（{{ store.characters.length }}）</div>
          <div class="plan-chars">
            <span v-for="c in store.characters" :key="c.id" class="plan-char">
              {{ c.name }}<i>{{ c.role_type }}</i>
            </span>
          </div>
        </div>
        <div v-if="store.chapters?.length" class="plan-block">
          <div class="plan-label">章节规划（{{ store.chapters.length }} 章）</div>
          <div class="plan-chapters">
            <div v-for="c in store.chapters" :key="c.chapter_index" class="plan-chapter">
              <span class="pc-no">第{{ c.chapter_index }}章</span>
              <span class="pc-title">{{ c.title }}</span>
              <span v-if="c.summary" class="pc-sum">{{ c.summary }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="plan-revise">
        <div class="plan-label">对方案有什么修改意见？</div>
        <el-input
          v-model="feedback"
          type="textarea"
          :rows="3"
          placeholder="例如：主角改为女性；第5章节奏太慢，加一场冲突；增加一个反派角色…"
        />
        <el-button
          type="primary"
          plain
          style="margin-top:10px; width:100%"
          :loading="store.busy"
          @click="submitRevise"
        >
          {{ store.busy ? store.busyLabel : '提交意见，让 AI 修订方案' }}
        </el-button>
        <div v-if="revHistory.length" class="plan-history">
          <div v-for="(h, i) in revHistory" :key="i" class="plan-history-item">
            <span class="ph-at">{{ h.at }}</span>
            {{ h.feedback }}
          </div>
        </div>
      </div>

      <template #footer>
        <el-button @click="closePlanDialog">先放着，稍后再看</el-button>
        <el-button type="primary" @click="confirmPlan">确认方案，开始创作</el-button>
      </template>
    </el-dialog>

    <!-- Phase 7：方案版本 diff 对话框 -->
    <el-dialog
      v-model="diffVisible"
      title="修订方案对比"
      width="780px"
      append-to-body
      class="diff-dialog"
    >
      <div class="diff-summary">
        共有 {{ diffs.filter(d=>d.changed).length }} 处文本变更，
        角色 {{ changedChars.diff ? `新增${changedChars.added.length}/改动${changedChars.removed.length}` : '未变' }}，
        章节 {{ changedChapters.diff ? `新增${changedChapters.added.length}/移除${changedChapters.removed.length}` : '未变' }}
      </div>
      <div class="diff-grid">
        <div
          v-for="d in diffs"
          :key="d.key"
          class="diff-row"
          :class="{ changed: d.changed }"
        >
          <div class="diff-label">{{ d.label }}</div>
          <div v-if="!d.changed" class="diff-unchanged">无变化</div>
          <div v-else class="diff-cols">
            <div class="diff-col old">
              <span v-for="(h, i) in d.hunks" :key="'o'+i" class="diff-line" :class="{ added: h.added, removed: h.removed }">{{ h.value || '（空）' }}</span>
            </div>
            <div class="diff-col new">
              <span v-for="(h, i) in d.hunks" :key="'n'+i" class="diff-line" :class="{ added: h.added, removed: h.removed }">{{ h.value || '（空）' }}</span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="changedChars.diff" class="diff-block">
        <div class="diff-label">角色清单</div>
        <div class="char-pills">
          <span v-for="c in changedChars.added" :key="'a'+c.name" class="pill add">+ {{ c.name }}</span>
          <span v-for="c in changedChars.removed" :key="'r'+c.name" class="pill rem">× {{ c.name }}</span>
        </div>
      </div>
      <div v-if="changedChapters.diff" class="diff-block">
        <div class="diff-label">章节清单</div>
        <div class="char-pills">
          <span v-for="c in changedChapters.added" :key="'a'+c.title" class="pill add">+ {{ c.title }}</span>
          <span v-for="c in changedChapters.removed" :key="'r'+c.title" class="pill rem">× {{ c.title }}</span>
        </div>
      </div>
      <template #footer>
        <el-button @click="diffVisible = false">关闭</el-button>
        <el-button type="primary" @click="acceptPending" :disabled="!pending">采纳新方案</el-button>
      </template>
    </el-dialog>

    <!-- Phase 7：历史版本抽屉 -->
    <el-drawer v-model="versionDrawer" title="历史版本与回滚" size="480px" direction="rtl">
      <div v-loading="versionsLoading" class="ver-list">
        <div v-for="v in versions" :key="v.id" class="ver-item" :class="{ 'is-accepted': v.accepted }">
          <div class="ver-head">
            <span class="ver-no">v{{ v.version_no }}</span>
            <el-tag v-if="v.accepted" size="small" type="success">已采纳</el-tag>
            <el-tag v-else size="small" type="warning">候选</el-tag>
            <span class="ver-at">{{ v.created_at }}</span>
          </div>
          <div class="ver-feedback" v-if="v.feedback">意见：{{ v.feedback }}</div>
          <div class="ver-feedback" v-else>初次生成 / 修订</div>
          <div class="ver-actions">
            <el-button size="small" :disabled="!v.accepted" @click="rollbackTo(v)">
              {{ v.accepted ? '回滚到此版本' : '未采纳不可回滚' }}
            </el-button>
          </div>
        </div>
        <el-empty v-if="!versions.length && !versionsLoading" description="暂无历史版本" />
      </div>
    </el-drawer>

    <el-dialog v-model="importOpen" title="导入 TXT 开始改编" width="620px" :close-on-click-modal="false" append-to-body>
      <el-form v-if="!importPreview" label-width="80px" @submit.prevent>
        <el-form-item label="作品标题">
          <el-input v-model="importTitle" placeholder="输入书名，例如：异界求生录" maxlength="80" show-word-limit />
        </el-form-item>
        <el-form-item label="选择文件">
          <el-upload
            ref="importUploadRef"
            drag
            :auto-upload="false"
            accept=".txt,text/plain"
            :on-change="onImportPick"
            :on-remove="onImportRemove"
          >
            <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
            <div class="el-upload__text">拖拽 TXT 文件到此处，或<em>点击选择</em></div>
            <template #tip>
              <div class="el-upload__tip">支持 UTF-8 / GBK 等常见编码的 .txt 全文小说，单文件 ≤ 200MB。选好文件后先预览拆分结果，确认后再正式导入。</div>
            </template>
          </el-upload>
        </el-form-item>
      </el-form>

      <div v-else class="import-preview">
        <el-alert
          type="info"
          :closable="false"
          show-icon
          :title="`解析到 ${importPreview.total || 0} 个章节，共约 ${(importPreview.total_words / 10000).toFixed(1)} 万字${importPreview.splitted ? '（部分无标题段落已自动分段）' : ''}`"
        />
        <div class="import-preview-list" v-loading="importing">
          <div v-for="c in importPreview.chapters" :key="c.index" class="import-preview-item">
            <span class="ip-idx">#{{ c.index }}</span>
            <span class="ip-title">{{ c.title }}</span>
            <span class="ip-words">{{ c.word_count }} 字</span>
            <span class="ip-head">{{ c.content_head }}</span>
          </div>
        </div>
        <div class="import-preview-hint">确认拆分无误后点击「开始导入」，将创建一本新书并写入全部章节，之后可在详情页进行整本改编。</div>
      </div>

      <template #footer>
        <template v-if="!importPreview">
          <el-button @click="importOpen = false">取消</el-button>
          <el-button type="primary" :loading="importing" :disabled="!importFile || !importTitle.trim()" @click="doImport">解析预览</el-button>
        </template>
        <template v-else>
          <el-button @click="backToPreview">重新选择</el-button>
          <el-button type="primary" :loading="importing" @click="confirmImport">开始导入</el-button>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.setup-panel {
  height: 100%;
  overflow-y: auto;
  padding: 24px 28px;
}
.setup-title {
  font-weight: 700;
  font-size: 17px;
  margin-bottom: 18px;
  color: #1e1b4b;
}
.setup-form { max-width: 560px; }
.existing-section { margin: -6px 0 14px; }
.existing-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px dashed #c7d2fe;
  border-radius: 6px;
  background: #f8faff;
  color: #4338ca;
  font-size: 13px;
  padding: 6px 12px;
  cursor: pointer;
  transition: background 0.2s;
}
.existing-toggle:hover { background: #eef2ff; }
.existing-arrow { font-size: 11px; }
.existing-count {
  color: #059669;
  font-weight: 600;
  margin-left: 4px;
}
.existing-textarea { margin-top: 10px; }
.existing-textarea :deep(.el-textarea__inner) { font-size: 13px; line-height: 1.7; }
.existing-hint {
  margin-top: 6px;
  font-size: 12px;
  color: #6b7280;
  line-height: 1.6;
}
.check-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 4px 10px;
  width: 100%;
}
.genre-hot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 2px;
  margin-bottom: 8px;
  padding: 6px 10px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  width: 100%;
}
.genre-hot-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hot-genre-item {
  margin-right: 10px;
}
.genre-search {
  max-width: 320px;
  margin-bottom: 8px;
  display: block;
}
.check-item { margin-right: 0; min-width: 0; }
.check-item :deep(.el-checkbox__label) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.setup-tip {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 2px;
  text-align: center;
}
.import-txt-entry {
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px dashed #c7d2fe;
  border-radius: 10px;
  background: #f5f7ff;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.import-txt-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 14px;
  color: #1e1b4b;
}
.import-txt-desc {
  font-size: 12px;
  color: #6b7280;
  line-height: 1.6;
}
.import-preview { padding: 4px 4px; }
.import-preview-list {
  margin-top: 12px;
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid #e5e7f0;
  border-radius: 8px;
}
.import-preview-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid #f1f3f9;
  font-size: 12.5px;
}
.import-preview-item:last-child { border-bottom: none; }
.ip-idx { color: #4f46e5; font-weight: 600; flex-shrink: 0; min-width: 34px; }
.ip-title { font-weight: 600; color: #1e1b4b; flex-shrink: 0; }
.ip-words { color: #9ca3af; flex-shrink: 0; }
.ip-head { color: #6b7280; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.import-preview-hint {
  margin-top: 12px;
  font-size: 12px;
  color: #6b7280;
  line-height: 1.7;
  background: #fafbff;
  border: 1px dashed #c7d2fe;
  border-radius: 8px;
  padding: 10px 12px;
}
.setup-actions {
  display: flex;
  gap: 8px;
}
.search-empty { padding: 20px; text-align: center; color: #9ca3af; }
.ref-intro { font-size: 13px; color: #4b5563; margin-bottom: 14px; line-height: 1.7; padding: 10px 14px; background: #f0fdf4; border: 1px solid #d1fae5; border-radius: 8px; }
.ref-use-check { margin-top: 14px; padding: 10px 14px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 8px; color: #3730a3; font-size: 13px; }
.search-result-item {
  padding: 12px;
  border: 1px solid #eef0f6;
  border-radius: 8px;
  margin-bottom: 10px;
}
.search-result-title a { font-weight: 600; color: #4f46e5; text-decoration: none; }
.search-result-title a:hover { text-decoration: underline; }
.search-result-snippet { font-size: 13px; color: #6b7280; margin-top: 4px; }
.search-result-content { font-size: 12px; color: #9ca3af; margin-top: 6px; line-height: 1.7; }
.field-tip {
  margin-top: 6px;
  font-size: 12px;
  color: #9ca3af;
  line-height: 1.6;
}
.field-help {
  color: #c0c4dd;
  cursor: help;
  vertical-align: middle;
  margin-left: 4px;
}
.field-help:hover { color: #6366f1; }
.style-empty-tip { font-size: 11px; color: #9ca3af; margin-top: 6px; line-height: 1.6; }

.plan-overview {
  max-height: 320px;
  overflow-y: auto;
  border: 1px solid #eef0f6;
  border-radius: 10px;
  padding: 14px 16px;
  background: #fafbff;
}
.plan-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}
.plan-book { font-weight: 700; font-size: 16px; color: #1e1b4b; }
.plan-block { margin-bottom: 12px; }
.plan-label {
  font-weight: 700;
  font-size: 12px;
  color: #6b7280;
  margin-bottom: 6px;
}
.plan-text {
  font-size: 13px;
  line-height: 1.8;
  color: #374151;
  white-space: pre-wrap;
}
.plan-chars { display: flex; flex-wrap: wrap; gap: 6px; }
.plan-char {
  font-size: 12px;
  color: #4b5563;
  background: #eef2ff;
  border-radius: 999px;
  padding: 2px 10px;
}
.plan-char i { font-style: normal; color: #818cf8; margin-left: 6px; }
.plan-progress {
  margin-top: 12px;
  border: 1px solid #e0e7ff;
  background: #f8faff;
  border-radius: 10px;
  padding: 10px 12px;
}
.plan-progress-status {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: #4f46e5;
}
.plan-progress-stream {
  margin: 8px 0 0;
  max-height: 180px;
  overflow-y: auto;
  font-size: 11.5px;
  line-height: 1.6;
  color: #6b7280;
  background: #fff;
  border: 1px solid #eef0f6;
  border-radius: 8px;
  padding: 8px 10px;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.plan-progress-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.plan-progress-bar .el-progress {
  flex: 1;
}
.plan-progress-pct {
  font-size: 13px;
  font-weight: 700;
  color: #4f46e5;
  min-width: 44px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.plan-chapter {
  display: flex;
  gap: 8px;
  font-size: 12px;
  line-height: 1.7;
  color: #4b5563;
}
.pc-no { flex-shrink: 0; font-weight: 700; color: #6366f1; }
.pc-title { flex-shrink: 0; color: #1f2937; }
.pc-sum { color: #9ca3af; }
.plan-revise { margin-top: 16px; }
.plan-history { margin-top: 10px; }
.plan-history-item {
  font-size: 12px;
  color: #6b7280;
  background: #f3f4f6;
  border-radius: 8px;
  padding: 6px 10px;
  margin-bottom: 6px;
  line-height: 1.6;
}
.ph-at { color: #9ca3af; margin-right: 8px; font-size: 11px; }
.length-group { display: flex; gap: 8px; width: 100%; }
.length-radio { margin-right: 0; display: flex; flex: 1; }
.length-radio :deep(.el-radio__label) { padding-left: 6px; }
.length-card { padding: 4px 0; }
.lc-title { font-weight: 700; font-size: 13px; color: #1e1b4b; }
.lc-desc { font-size: 11px; color: #9ca3af; margin-top: 3px; }

.style-target {
  min-height: 60px;
  border: 2px dashed #cbd5e1;
  border-radius: 10px;
  padding: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: flex-start;
  background: #fff;
  transition: all .15s;
  width: 100%;
}
.style-target:dragover,
.style-target[dragover] { background: #eef2ff; border-color: #6366f1; }
.style-target-empty { font-size: 12px; color: #9ca3af; padding: 12px; }
.style-pill {
  font-size: 12px;
  background: #eef2ff;
  color: #4f46e5;
  padding: 3px 10px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.style-pill .x { cursor: pointer; font-style: normal; color: #9ca3af; font-weight: 700; padding: 0 2px; }
.style-pill .x:hover { color: #ef4444; }

.style-source {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-height: 120px;
  overflow-y: auto;
  align-content: flex-start;
}
.style-tag {
  flex-shrink: 0;
  font-size: 11.5px;
  color: #6b7280;
  background: #f3f4f6;
  padding: 3px 9px;
  border-radius: 999px;
  cursor: grab;
  user-select: none;
  transition: all .1s;
}
.style-tag:hover { background: #e0e7ff; color: #4f46e5; }
.style-tag:active { cursor: grabbing; }

.pending-banner {
  margin-top: 14px;
  background: #fff7ed;
  border: 1px solid #fdba74;
  border-radius: 10px;
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.pending-banner-head { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #9a3412; }
.pb-title { font-weight: 700; }
.pb-feedback { color: #6b7280; font-size: 12px; }
.pb-actions { display: flex; gap: 6px; }
.history-entry { margin-top: 10px; font-size: 12px; }
.plan-dialog-pending-tip {
  background: #fff7ed;
  border: 1px solid #fdba74;
  border-radius: 10px;
  padding: 8px 12px;
  margin-bottom: 12px;
  font-size: 12px;
  color: #9a3412;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.plan-dialog-pending-tip span { flex: 1 1 100%; margin-bottom: 6px; }
.diff-dialog .diff-summary {
  font-size: 13px;
  color: #6b7280;
  margin-bottom: 12px;
}
.diff-grid { display: flex; flex-direction: column; gap: 8px; }
.diff-row {
  border: 1px solid #e5e7f0;
  border-radius: 8px;
  padding: 8px 10px;
  background: #fafbff;
}
.diff-row.changed { background: #fffbeb; border-color: #fde68a; }
.diff-row .diff-label {
  font-weight: 700;
  font-size: 12px;
  color: #4b5563;
  margin-bottom: 6px;
}
.diff-unchanged { font-size: 12px; color: #9ca3af; }
.diff-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.diff-col {
  font-size: 11.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.6;
  max-height: 200px;
  overflow-y: auto;
  padding: 4px 8px;
  border-radius: 6px;
  background: #fff;
  border: 1px solid #eef0f6;
}
.diff-line { display: block; }
.diff-line.removed { background: #fee2e2; color: #991b1b; }
.diff-line.added { background: #d1fae5; color: #065f46; }
.diff-col.old .diff-line.removed { background: #fee2e2; }
.diff-col.old .diff-line.added { color: #d1d5db; background: transparent; }
.diff-col.new .diff-line.added { background: #d1fae5; }
.diff-col.new .diff-line.removed { color: #e5d5d5; background: transparent; }
.diff-block {
  border: 1px solid #e5e7f0;
  border-radius: 8px;
  padding: 8px 10px;
  margin-top: 10px;
  background: #fafbff;
}
.char-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.pill {
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-weight: 600;
}
.pill.add { background: #d1fae5; color: #065f46; }
.pill.rem { background: #fee2e2; color: #991b1b; }
.ver-list { padding: 0 8px; }
.ver-item {
  padding: 10px 0;
  border-bottom: 1px solid #eef0f6;
}
.ver-item.is-accepted { background: #f0fdf4; }
.ver-head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.ver-no { font-weight: 700; color: #1e1b4b; }
.ver-at { color: #9ca3af; font-size: 11.5px; margin-left: auto; }
.ver-feedback { font-size: 12.5px; color: #4b5563; margin-top: 4px; line-height: 1.6; }
.ver-actions { margin-top: 6px; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
</style>
