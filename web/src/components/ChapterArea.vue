<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useEditorStore } from '../stores/editor';
import { copyText } from '../utils/format';
import api from '../api';

const store = useEditorStore();
const contentBox = ref(null);
const genFloatBox = ref(null);
const showGenStream = ref(false);
const showBeats = ref(false);

const beatsList = computed(() => {
  const raw = store.activeChapter?.beats;
  if (!raw) return [];
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(arr) ? arr : [];
  } catch { return [];
  }
});
const showSummary = ref(false);

// 正文按段落拆分渲染（首行缩进）
const paragraphs = computed(() => {
  const text = store.activeChapter?.content || '';
  return text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
});

// 上 / 下一章
const prevIndex = computed(() => {
  const arr = store.chapters;
  const i = arr.findIndex((c) => c.chapter_index === store.activeChapter?.chapter_index);
  if (i <= 0) return null;
  return arr[i - 1].chapter_index;
});
const nextIndex = computed(() => {
  const arr = store.chapters;
  const i = arr.findIndex((c) => c.chapter_index === store.activeChapter?.chapter_index);
  if (i === -1 || i >= arr.length - 1) return null;
  return arr[i + 1].chapter_index;
});

function goChapter(idx) {
  if (idx == null) return;
  store.selectChapter(idx);
}

// 编辑态实时字数
const editLen = computed(() => store.editContent.length);
const targetLen = computed(() => store.novel?.chapter_word_count || 2000);
const editReached = computed(() => editLen.value >= targetLen.value);

// 快捷键：←/→ 切换章节，Ctrl+S 保存编辑
function onKeydown(e) {
  if (store.chapterEdit) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveEdit();
    }
    return;
  }
  if (store.busy) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'ArrowLeft' && prevIndex.value != null) goChapter(prevIndex.value);
  else if (e.key === 'ArrowRight' && nextIndex.value != null) goChapter(nextIndex.value);
}
onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

// 编辑草稿自动保存（localStorage），防止刷新/误关丢失
const draftKey = computed(() => {
  if (!store.activeChapter) return null;
  return `novel_draft_${store.novelId}_${store.activeChapter.chapter_index}`;
});
let draftTimer = null;
let pendingDraft = null; // { key, content }：已输入但尚未落盘的草稿（键在输入时捕获）

function flushPendingDraft() {
  clearTimeout(draftTimer);
  if (pendingDraft) {
    try {
      if (pendingDraft.key && pendingDraft.content) localStorage.setItem(pendingDraft.key, pendingDraft.content);
    } catch { /* 配额满/隐私模式静默失败 */ }
    pendingDraft = null;
  }
}

watch(
  () => store.editContent,
  () => {
    if (!store.chapterEdit) return;
    clearTimeout(draftTimer);
    // v1.4.114：键在输入时立刻捕获——原实现在 1.2 秒定时器回调里才读 draftKey.value，
    // 期间切章会把 A 章正文写进 B 章的草稿（恢复后覆盖 B 章内容）
    pendingDraft = { key: draftKey.value, content: store.editContent };
    draftTimer = setTimeout(() => { flushPendingDraft(); }, 1200);
  }
);

// v1.4.114：切章时立即把挂起草稿落盘到捕获时的旧章键（绝不写进新章），并清定时器
watch(
  () => store.activeChapter?.chapter_index,
  () => { flushPendingDraft(); },
  { flush: 'sync' }
);

function clearDraft() {
  // v1.4.114：清草稿时同时作废挂起写盘，避免刚删掉的草稿又被定时器写回
  pendingDraft = null;
  clearTimeout(draftTimer);
  try { if (draftKey.value) localStorage.removeItem(draftKey.value); } catch { /* ignore */ }
}

function startEdit() {
  store.editContent = store.activeChapter.content || '';
  store.chapterEdit = true;
  let saved = null;
  try { saved = draftKey.value ? localStorage.getItem(draftKey.value) : null; } catch { saved = null; }
  if (saved && saved !== (store.activeChapter.content || '')) {
    ElMessageBox.confirm('检测到上次未保存的编辑草稿，是否恢复？', '恢复草稿', {
      confirmButtonText: '恢复',
      cancelButtonText: '忽略'
    })
      .then(() => { store.editContent = saved; })
      .catch(() => { clearDraft(); });
  }
}

function cancelEdit() {
  store.chapterEdit = false;
  clearDraft();
}

// 风格 DNA 偏差（SSE 实时事件优先，章节列兜底；事件残留按章节索引过滤）
const styleDev = computed(() => {
  const ev = store.styleDeviation;
  if (ev && (ev.chapterIndex == null || String(ev.chapterIndex) === String(store.activeChapter?.chapter_index))) {
    return { score: ev.score, details: ev.details || [], threshold: ev.threshold ?? 40 };
  }
  const col = store.activeChapter?.style_deviation;
  if (col == null) return null;
  return { score: Number(col) || 0, details: [], threshold: 40 };
});
const styleDevLevel = computed(() => {
  if (!styleDev.value) return null;
  const s = styleDev.value.score;
  if (s <= 20) return { text: '贴近参考风格', cls: 'ok' };
  if (s <= styleDev.value.threshold) return { text: '轻微偏离', cls: 'warn' };
  return { text: '明显偏离', cls: 'bad' };
});
const styleDeviationOpen = ref(false);
const polishingByDNA = ref(false);

async function polishByDNA() {
  try {
    await ElMessageBox.confirm(
      '将按风格 DNA 偏差明细（句长/对话比/标点节奏等）对当前章节做定向重润，保留剧情与人设。覆盖当前内容，确定吗？',
      '按风格 DNA 重润',
      { type: 'info', confirmButtonText: '开始重润', cancelButtonText: '取消' }
    );
  } catch { return; }
  polishingByDNA.value = true;
  try {
    const data = await store.polishByDNA();
    // v1.4.113：busy 时 store 静默返回 null（无操作），避免假"重润完成"
    if (!data) { ElMessage.warning('当前有任务进行中，请稍后再重润'); return; }
    if (data?.chapter) {
      detect.value = {
        score: data?.detect?.score ?? detect.value?.score ?? 0,
        issues: data?.detect?.issues || detect.value?.issues || [],
        blacklist: data?.detect?.blacklist || detect.value?.blacklist || [],
        passed: !!data?.passed
      };
      ElMessage.success(
        data?.before != null && data?.deviation?.score != null
          ? `重润完成，风格偏差 ${data.before} 分 → ${data.deviation.score} 分`
          : '重润完成'
      );
    }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    polishingByDNA.value = false;
  }
}

// AI 味检测
const detect = ref(null);
const detectLoading = ref(false);
const detectLevel = computed(() => {
  if (!detect.value) return null;
  const s = detect.value.score;
  if (s <= 30) return { text: '文风合格', cls: 'ok' };
  if (s <= 60) return { text: '存在 AI 味', cls: 'warn' };
  return { text: 'AI 味较重', cls: 'bad' };
});

async function runDetect() {
  if (detectLoading.value || !store.activeChapter) return;
  detect.value = null;
  detectLoading.value = true;
  try {
    const r = await api.detectChapter(store.novelId, store.activeChapter.chapter_index);
    detect.value = {
      score: r.score,
      issues: r.issues || [],
      blacklist: r.blacklist || [],
      passed: r.passed
    };
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    detectLoading.value = false;
  }
}

// 章节历史版本
const backups = ref([]);
const backupsOpen = ref(false);
const backupsLoading = ref(false);

async function openBackups() {
  if (!store.activeChapter) return;
  backupsOpen.value = true;
  backupsLoading.value = true;
  try {
    backups.value = await api.getBackups(store.novelId, store.activeChapter.chapter_index);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    backupsLoading.value = false;
  }
}

async function restoreBackup(b) {
  try {
    await ElMessageBox.confirm(
      `将恢复「${b.reason}」版本的 ${b.content.length} 字内容并覆盖当前章节，确定吗？`,
      '恢复历史版本',
      { type: 'warning' }
    );
  } catch { return; }
  try {
    await api.restoreBackup(store.novelId, store.activeChapter.chapter_index, b.id);
    await store.refresh();
    await store.selectChapter(store.activeChapter.chapter_index);
    backupsOpen.value = false;
    detect.value = null;
    ElMessage.success('已恢复历史版本');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function saveEdit() {
  try {
    await store.saveChapterEdit();
    clearDraft();
    ElMessage.success('已保存');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function copyChapter() {
  const text = store.activeChapter?.content || '';
  if (!text) return;
  const ok = await copyText(text);
  ElMessage[ok ? 'success' : 'warning'](ok ? '已复制到剪贴板' : '复制失败，请手动复制');
}

async function regenerate() {
  const idx = store.activeChapter.chapter_index;
  try {
    await ElMessageBox.confirm(`将重新生成第 ${idx} 章并覆盖当前内容，确定吗？`, '重新生成本章', { type: 'warning' });
  } catch { return; }
  try {
    const result = await store.generateChapter({ mode: 'regenerate', chapterIndex: idx });
    if (result) {
      ElMessage.success('本章已重新生成');
    }
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function polish() {
  try {
    await ElMessageBox.confirm(
      '将按人类写作风格重写本章，清除 AI 痕迹（保留剧情与人设）。覆盖当前内容，确定吗？',
      '去 AI 味润色',
      { type: 'info', confirmButtonText: '开始润色', cancelButtonText: '取消' }
    );
  } catch { return; }
  try {
    const data = await store.polishChapter();
    // v1.4.113：busy 时 store 静默返回 null（无操作），必须跳过而非伪造 0 偏差报告成功
    if (!data) { ElMessage.warning('当前有任务进行中，请稍后再润色'); return; }
    detect.value = {
      score: data?.detect?.score ?? 0,
      issues: data?.detect?.issues || [],
      blacklist: data?.detect?.blacklist || [],
      passed: !!data?.passed,
      rounds: data?.rounds || []
    };
    ElMessage.success(data?.passed ? '润色完成，AI 味检测已达标' : '润色完成（检测仍有残留，可再次润色）');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function revise() {
  try {
    const { value } = await ElMessageBox.prompt('请输入您对本章的修改要求，AI 将按要求改写本章。', '按要求修改', {
      inputPlaceholder: '例如：把主角的对话改得更强硬、增加一段打斗描写、把结尾改得温馨一些…',
      confirmButtonText: '开始修改',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputValidator: (v) => !!String(v).trim(),
      inputErrorMessage: '请填写修改要求'
    });
    if (!String(value).trim()) return;
    const data = await store.reviseChapter(String(value).trim());
    // v1.4.113：busy 时 store 静默返回 null（无操作），避免假"修改完成"
    if (!data) { ElMessage.warning('当前有任务进行中，请稍后再修改'); return; }
    detect.value = {
      score: data?.detect?.score ?? 0,
      issues: data?.detect?.issues || [],
      blacklist: data?.detect?.blacklist || [],
      passed: !!data?.passed,
      rounds: data?.rounds || []
    };
    ElMessage.success('修改完成');
  } catch (e) {
    if (e === 'cancel') return;
    ElMessage.error(e.message || '修改失败');
  }
}

async function removeChapter() {
  const idx = store.activeChapter.chapter_index;
  try {
    await ElMessageBox.confirm(
      `将永久删除第 ${idx} 章的全部内容（标题、概要、正文、细纲），删除后需重新生成整章，且不可恢复。\n\n如果只是想重新生成本章正文，请点「取消」，然后使用下方工具栏的「重新生成」按钮。`,
      '删除本章',
      { type: 'warning', confirmButtonText: '确认删除整章', cancelButtonText: '取消', customStyle: { whiteSpace: 'pre-line' } }
    );
  } catch { return; }
  try {
    await store.deleteChapter(idx);
    ElMessage.success('已删除');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

// 生成本章细纲（概要存在但无细纲数据时补生成，落库后刷新）
const beatsLoading = ref(false);
async function generateBeats() {
  if (!store.activeChapter) return;
  beatsLoading.value = true;
  try {
    const data = await api.getChapterBeats(store.novelId, store.activeChapter.chapter_index);
    if (data?.beats?.length) {
      await store.selectChapter(store.activeChapter.chapter_index);
      ElMessage.success('细纲已生成');
    } else {
      ElMessage.warning('未生成有效细纲，请稍后重试');
    }
  } catch (e) {
    ElMessage.error(e.message || '细纲生成失败');
  } finally {
    beatsLoading.value = false;
  }
}

// 本地模型生成本章（离线模式，Ollama 优先，降级规则引擎）
const localGenLoading = ref(false);
const localGenLayer = ref(null);
async function localGenerate() {
  // v1.4.114：并发守卫——云端生成进行中再点本地生成会互踩 genStream/busy 状态，
  // 且 finally 的 store.busy=false 会让仍在跑的云端任务提前"解锁"
  if (store.busy) { ElMessage.warning('当前有任务进行中，请等待完成或先停止'); return; }
  const idx = store.activeChapter?.chapter_index;
  if (idx == null) { ElMessage.warning('请先选择章节'); return; }
  try {
    await ElMessageBox.confirm(
      '将使用本地模型生成本章内容（Ollama 优先，无 Ollama 时用内置模板引擎），覆盖当前内容。确定吗？',
      '本地模型生成',
      { type: 'info', confirmButtonText: '开始生成', cancelButtonText: '取消' }
    );
  } catch { return; }
  localGenLoading.value = true;
  localGenLayer.value = null;
  const originId = store.novelId;
  store.busy = true;
  store.busyLabel = '本地模型生成中…';
  store.genStream = '';
  try {
    const targetWords = store.novel?.chapter_word_count || 2000;
    await api.localGenerateChapter(store.novelId, idx, targetWords, {
      onStatus: (msg) => { store.busyLabel = msg; },
      onDelta: (chunk) => {
        if (chunk) store.genStream = (store.genStream || '') + chunk;
      }
      // v1.4.113：不传 onError——streamRequest 现在会把服务端 error 事件转为 Promise 拒绝，
      // 由下方 catch 统一弹错，避免失败后既弹错误又走成功提示
    });
    if (String(store.novelId) === String(originId)) {
      await store.refresh();
      await store.selectChapter(idx);
    }
    ElMessage.success('本地模型生成完成');
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    localGenLoading.value = false;
    store.busy = false;
    store.busyLabel = '';
    store.genStream = '';
  }
}

// 生成时滚动到底部：仅在浮层展开时执行，避免折叠状态下每帧做无谓的同步布局读取
watch(
  () => store.genStream,
  async () => {
    if (!showGenStream.value || !genFloatBox.value) return;
    await nextTick();
    if (genFloatBox.value) genFloatBox.value.scrollTop = genFloatBox.value.scrollHeight;
  }
);

watch(
  () => store.activeChapter,
  async () => {
    detect.value = null;
    await nextTick();
    if (contentBox.value) contentBox.value.scrollTop = 0;
  }
);
</script>

<template>
  <div class="chapter-area">
     <!-- 生成中：顶部状态条（不遮盖阅读区，生成过程中仍可切换章节查看正文） -->
     <div v-if="store.busy" class="gen-head-bar">
       <div class="gen-status">
         <el-icon class="is-loading"><Loading /></el-icon>
         <span>{{ store.busyLabel }}</span>
       </div>
       <el-progress v-if="store.genProgress > 0 && store.genProgress < 100" :percentage="store.genProgress" :stroke-width="6" :show-text="false" color="#7c3aed" striped striped-flow :duration="20" />
       <el-button size="small" @click="store.stop()">
         <el-icon style="margin-right:4px"><VideoPause /></el-icon>停止
       </el-button>
     </div>

     <!-- 空状态（无章节且非生成中） -->
     <div v-if="!store.activeChapter && !store.busy" class="empty-area">
       <el-empty :description="store.hasPlanned ? '从左侧章节列表选择一章开始阅读，或点击「生成下一章」' : '先输入灵感想法，让 AI 生成创作方案'" />
     </div>

     <!-- 生成中且尚无章节正文：居中占位提示 -->
     <div v-else-if="store.busy && !store.activeChapter" class="gen-placeholder">
       <el-icon class="is-loading" :size="28"><Loading /></el-icon>
       <p class="gen-placeholder-text">{{ store.busyLabel || '正在生成…' }}</p>
       <p v-if="store.genProgress > 0" class="gen-placeholder-pct">{{ store.genProgress }}%</p>
     </div>

     <!-- 章节阅读/编辑（busy 时同样显示，支持生成中查看/切换章节） -->
     <div v-else class="chapter-read">
      <div class="chapter-head">
        <div class="chapter-title-wrap">
          <el-input
            v-if="store.chapterEdit"
            v-model="store.activeChapter.title"
            size="large"
            class="title-input"
            placeholder="章节标题"
          />
          <div v-else class="chapter-title">{{ store.activeChapter.title || `第${store.activeChapter.chapter_index}章` }}</div>
        </div>
        <div class="chapter-meta">
          <el-tag size="small" type="info" effect="plain">第 {{ store.activeChapter.chapter_index }} 章</el-tag>
          <el-tag size="small" type="success" effect="plain">{{ store.activeChapter.word_count || 0 }} 字</el-tag>
          <el-tag v-if="store.activeChapter.summary && !store.chapterEdit" size="small" type="warning" effect="plain" @click="showSummary = !showSummary">{{ showSummary ? '隐藏概要' : '章节概要' }}</el-tag>
          <el-tag v-if="store.activeChapter.summary && !store.chapterEdit" size="small" type="primary" effect="plain" @click="showBeats = !showBeats">{{ showBeats ? '隐藏细纲' : '章节细纲' }}</el-tag>
        </div>
      </div>

      <div v-if="showSummary && store.activeChapter?.summary && !store.chapterEdit" class="chapter-summary-bar">
        <el-icon style="margin-right:4px"><Document /></el-icon>
        <span>{{ store.activeChapter.summary }}</span>
      </div>

      <div v-if="showBeats && store.activeChapter?.summary && !store.chapterEdit && beatsList.length" class="beats-bar">
        <div class="beats-title"><el-icon><Tickets /></el-icon>本章细纲（{{ beatsList.length }} 个场景）</div>
        <div v-for="(b, i) in beatsList" :key="i" class="beats-item">
          <span class="beats-idx">场景 {{ i + 1 }}</span>
          <span class="beats-scene">{{ b.scene || b.title || b.name || '' }}</span>
          <span class="beats-action">{{ b.action || b.content || b.desc || b.summary || '' }}</span>
        </div>
      </div>
      <div v-else-if="showBeats && store.activeChapter?.summary && !store.chapterEdit && !beatsList.length" class="beats-bar beats-empty-bar">
        <div class="beats-empty-text"><el-icon><Tickets /></el-icon>本章暂无细纲数据，可基于章节概要补生成</div>
        <el-button size="small" type="primary" plain :loading="beatsLoading" @click="generateBeats"><el-icon style="margin-right:4px"><MagicStick /></el-icon>生成本章细纲</el-button>
      </div>

      <div class="chapter-tools">
        <template v-if="!store.chapterEdit">
          <el-button size="small" @click="startEdit"><el-icon style="margin-right:4px"><Edit /></el-icon>编辑</el-button>
          <el-button size="small" type="success" plain @click="copyChapter"><el-icon style="margin-right:4px"><CopyDocument /></el-icon>一键复制</el-button>
          <el-button size="small" type="info" plain :loading="detectLoading" @click="runDetect"><el-icon style="margin-right:4px"><Aim /></el-icon>AI味检测</el-button>
          <el-button size="small" type="warning" plain @click="polish"><el-icon style="margin-right:4px"><Brush /></el-icon>去AI味</el-button>
          <el-button size="small" type="warning" plain @click="revise"><el-icon style="margin-right:4px"><Edit /></el-icon>按要求修改</el-button>
          <el-button size="small" type="primary" plain @click="store.adaptDialog = true"><el-icon style="margin-right:4px"><MagicStick /></el-icon>整本改编</el-button>
          <el-button size="small" @click="openBackups"><el-icon style="margin-right:4px"><Clock /></el-icon>历史版本</el-button>
          <el-button size="small" type="warning" plain @click="regenerate"><el-icon style="margin-right:4px"><Refresh /></el-icon>重新生成</el-button>
          <el-button size="small" type="primary" plain @click="localGenerate" :loading="localGenLoading"><el-icon style="margin-right:4px"><Cpu /></el-icon>本地生成</el-button>
          <el-button size="small" type="danger" plain @click="removeChapter"><el-icon style="margin-right:4px"><Delete /></el-icon>删除本章</el-button>
        </template>
        <template v-else>
          <el-button size="small" type="primary" @click="saveEdit"><el-icon style="margin-right:4px"><Check /></el-icon>保存</el-button>
          <el-button size="small" @click="cancelEdit">取消</el-button>
        </template>
      </div>

      <!-- AI 味检测结果 -->
      <div v-if="detect && !store.chapterEdit" class="detect-box">
        <div class="detect-head">
          <span class="detect-label"><el-icon><Aim /></el-icon> AI 味检测</span>
          <span class="detect-score" :class="detectLevel.cls">AI 味 {{ detect.score }} 分 · {{ detectLevel.text }}</span>
          <span v-if="detect.passed" class="detect-pass"><el-icon><CircleCheck /></el-icon>已达标</span>
          <span v-if="detect.rounds && detect.rounds.length" class="detect-rounds">共 {{ detect.rounds.length }} 轮润色</span>
          <div class="detect-ops">
            <el-button v-if="!detect.passed" size="small" type="warning" plain @click="polish">
              <el-icon style="margin-right:4px"><Brush /></el-icon>去 AI 味润色
            </el-button>
            <el-button size="small" @click="detect = null">关闭</el-button>
          </div>
        </div>
        <div v-if="detect.blacklist && detect.blacklist.length" class="detect-blacklist">
          <span class="bl-label">命中 AI 高频词：</span>
          <el-tag v-for="w in detect.blacklist" :key="w" size="small" type="danger" effect="plain">{{ w }}</el-tag>
        </div>
        <div v-if="detect.issues.length" class="detect-issues">
          <div v-for="(issue, i) in detect.issues" :key="i" class="issue-item">
            <div class="issue-head">
              <el-tag v-if="issue.category" size="small" effect="light" class="issue-cat">{{ issue.category }}</el-tag>
              <span class="issue-problem">{{ issue.problem }}</span>
            </div>
            <div class="issue-quote">「{{ issue.quote }}」</div>
            <div v-if="issue.suggestion" class="issue-suggestion">建议：{{ issue.suggestion }}</div>
          </div>
        </div>
        <div v-else class="detect-clean">未检测到明显 AI 痕迹，文风合格。</div>
      </div>

      <!-- 风格 DNA 偏差提示 -->
      <div v-if="styleDev && !store.chapterEdit" class="dev-box" :class="styleDevLevel.cls">
        <div class="dev-head">
          <span class="dev-label"><el-icon><DataAnalysis /></el-icon>风格偏差</span>
          <span class="dev-score" :class="styleDevLevel.cls">{{ styleDev.score }} 分 · {{ styleDevLevel.text }}</span>
          <span v-if="styleDev.score > styleDev.threshold" class="dev-tip">与参考风格 DNA 差异较大，建议重润</span>
          <div class="dev-ops">
            <el-button
              v-if="styleDev.score > styleDev.threshold"
              size="small"
              type="primary"
              plain
              :loading="polishingByDNA"
              @click="polishByDNA"
            >
              <el-icon style="margin-right:4px"><MagicStick /></el-icon>按风格 DNA 重润
            </el-button>
            <el-button v-if="styleDev.details.length" size="small" text @click="styleDeviationOpen = !styleDeviationOpen">
              {{ styleDeviationOpen ? '收起明细' : '偏差明细' }}
            </el-button>
          </div>
        </div>
        <div v-if="styleDeviationOpen && styleDev.details.length" class="dev-details">
          <div v-for="(d, i) in styleDev.details" :key="i" class="dev-row">
            <span class="dev-dim">{{ d.label || d.dim }}</span>
            <span class="dev-target">参考 {{ d.target }}{{ d.unit || '' }}</span>
            <span class="dev-actual">本章 {{ d.actual }}{{ d.unit || '' }}</span>
            <span class="dev-delta">偏差 {{ d.deviation }}{{ d.unit || '' }}</span>
          </div>
        </div>
      </div>

      <!-- 历史版本弹窗 -->
      <el-dialog v-model="backupsOpen" :title="'第 ' + store.activeChapter?.chapter_index + ' 章 · 历史版本'" width="520px">
        <div v-loading="backupsLoading">
          <div v-if="!backups.length" class="backup-empty">
            暂无历史版本。每次「重新生成」「去 AI 味」「恢复版本」覆盖章节前，系统会自动保留旧内容。
          </div>
          <div v-for="b in backups" :key="b.id" class="backup-item">
            <div class="backup-info">
              <div class="backup-reason">{{ b.reason || '历史版本' }}</div>
              <div class="backup-sub">{{ b.created_at }} · {{ b.content.length }} 字{{ b.title ? ' · ' + b.title : '' }}</div>
            </div>
            <el-button size="small" type="primary" plain @click="restoreBackup(b)">恢复</el-button>
          </div>
        </div>
      </el-dialog>

      <div v-if="store.chapterEdit" class="chapter-edit-wrap">
        <el-input
          v-model="store.editContent"
          type="textarea"
          class="chapter-editor"
          placeholder="编辑章节正文…"
        />
        <div class="edit-footer">
          <span class="edit-count" :class="{ reached: editReached }">{{ editLen }} 字</span>
          <span class="edit-target">目标约 {{ targetLen }} 字{{ editReached ? ' · 已达标，可保存' : '' }}</span>
          <!-- v1.4.107 E6：字数偏离提醒 -->
          <span v-if="editLen && editLen < targetLen * 0.5" class="edit-deviant">字数不足目标一半，读者可能觉得内容单薄</span>
          <span v-else-if="editLen > targetLen * 1.8" class="edit-deviant">字数远超目标，注意情节是否拖沓</span>
          <span class="edit-shortcut">Ctrl + S 保存</span>
        </div>
      </div>
      <div v-else ref="contentBox" class="chapter-content">
        <p v-for="(p, i) in paragraphs" :key="i" class="para">{{ p }}</p>
      </div>
      <div v-if="!store.chapterEdit && store.activeChapter?.word_count > 0" class="word-progress-bar">
        <span>章节字数 {{ store.activeChapter.word_count }} / 目标 {{ targetLen }} 字</span>
        <el-progress :percentage="Math.min(100, Math.round((store.activeChapter.word_count / targetLen) * 100))" :color="store.activeChapter.word_count >= targetLen ? '#10b981' : '#6366f1'" :stroke-width="6" style="flex:1;max-width:300px" />
      </div>
      <div v-if="!store.chapterEdit" class="chapter-nav-row">
        <el-button :disabled="!prevIndex" @click="goChapter(prevIndex)">
          <el-icon style="margin-right:4px"><ArrowLeft /></el-icon>上一章
        </el-button>
        <span class="nav-hint">键盘 ← / → 快速切换章节</span>
        <el-button :disabled="!nextIndex" @click="goChapter(nextIndex)">
          下一章<el-icon style="margin-left:4px"><ArrowRight /></el-icon>
        </el-button>
      </div>
    </div>

    <!-- 生成流浮动面板：右下角折叠，独立于主区渲染链 -->
    <div v-if="store.busy && store.genStream" class="gen-float" :class="{ expanded: showGenStream }">
      <div class="gen-float-head" @click="showGenStream = !showGenStream">
        <el-icon><ArrowDown /></el-icon>
        <span style="margin-left:4px">实时生成（{{ store.genProgress }}%）</span>
      </div>
      <div v-if="showGenStream" ref="genFloatBox" class="gen-float-body">{{ store.genStream }}</div>
    </div>
  </div>
</template>

<style scoped>
.chapter-area {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 1px 3px rgba(20,24,80,.06);
  overflow: hidden;
}
/* 生成中且尚无章节正文时的居中占位提示 */
.gen-placeholder {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: #4f46e5;
}
.gen-placeholder-text { font-size: 15px; font-weight: 600; margin: 0; }
.gen-placeholder-pct { font-size: 13px; color: #9ca3af; margin: 0; }

/* 生成中顶部状态条：固定在 chapter-area 顶部，不遮盖阅读区，生成过程中仍可切换章节查看正文 */
.gen-head-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid #eef0f6;
  background: #fafbff;
}
.gen-status { display: flex; align-items: center; gap: 8px; color: #4f46e5; font-weight: 600; font-size: 14px; white-space: nowrap; }
.gen-head-bar .el-progress { flex: 1 1 0; min-width: 120px; }

.gen-head-bar :global(.el-button) { padding: 6px 12px; }

/* 生成流浮动面板：右下角折叠，不影响阅读区切换章节 */
.gen-float {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 50;
  display: flex;
  flex-direction: column;
  width: 320px;
  max-height: 260px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, .15);
  overflow: hidden;
}
.gen-float-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  cursor: pointer;
  user-select: none;
  background: #f3f4f6;
  font-size: 13px;
  color: #374151;
}
.gen-float-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px;
  font-size: 13px;
  line-height: 1.8;
  color: #374151;
  white-space: pre-wrap;
  word-break: break-word;
}
.empty-area {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.chapter-read {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.chapter-head {
  padding: 18px 28px 8px;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.title-input :deep(.el-input__wrapper) {
  background: #fafbff;
  border: 1px solid #c7d2fe;
  box-shadow: none;
}
.chapter-title { font-size: 20px; font-weight: 700; color: #1e1b4b; }
.chapter-meta { display: flex; gap: 8px; flex-shrink: 0; margin-top: 4px; }
.chapter-meta .el-tag { cursor: pointer; }
.chapter-summary-bar {
  margin: 0 28px 8px;
  padding: 8px 12px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 8px;
  font-size: 13px;
  color: #92400e;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  line-height: 1.7;
}
.beats-bar {
  margin: 0 28px 8px;
  padding: 10px 14px;
  background: #eef2ff;
  border: 1px solid #c7d2fe;
  border-radius: 8px;
  font-size: 13px;
  color: #3730a3;
}
.beats-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-weight: 600;
  margin-bottom: 6px;
}
.beats-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 3px 0;
  line-height: 1.6;
}
.beats-idx {
  flex: 0 0 auto;
  font-size: 12px;
  color: #6366f1;
  background: #e0e7ff;
  border-radius: 4px;
  padding: 1px 6px;
}
.beats-scene { font-weight: 600; flex: 0 0 auto; }
.beats-action { color: #4b5563; }
.beats-empty-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.beats-empty-text {
  display: flex;
  align-items: center;
  gap: 5px;
  color: #64748b;
  font-size: 12.5px;
}
.word-progress-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 28px 8px;
  font-size: 12px;
  color: #6b7280;
}
.chapter-tools {
  padding: 8px 28px 12px;
  display: flex;
  gap: 8px;
  border-bottom: 1px solid #eef0f6;
}
.chapter-edit-wrap { flex: 1; overflow: hidden; padding: 12px 28px; display: flex; flex-direction: column; }
.chapter-editor {
  height: 100%;
}
.chapter-editor :deep(textarea) {
  height: 100% !important;
  font-size: 15px;
  line-height: 1.9;
  font-family: inherit;
}
.edit-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 4px 0;
  font-size: 12px;
  color: #9ca3af;
}
.edit-count { font-weight: 700; color: #6b7280; }
.edit-count.reached { color: #059669; }
.edit-target { color: #9ca3af; }
.edit-shortcut { margin-left: auto; color: #c4c8dd; }
/* v1.4.107 E6：字数偏离提醒 */
.edit-deviant { color: #d97706; font-size: 12px; }
.edit-deviant + .edit-shortcut { margin-left: auto; }
.chapter-content {
  flex: 1;
  overflow-y: auto;
  padding: 24px 32px 12px;
  font-size: 15.5px;
  line-height: 2.05;
  color: #333c50;
  text-align: justify;
  width: 100%;
  max-width: 1100px;
  margin: 0 auto;
}
.chapter-content .para {
  margin: 0 0 0.9em;
  text-indent: 2em;
  white-space: pre-wrap;
}
.chapter-nav-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 32px 20px;
  max-width: 1100px;
  width: 100%;
  margin: 0 auto;
  flex-shrink: 0;
}
.nav-hint { font-size: 12px; color: #c4c8dd; }
.detect-box {
  margin: 0 28px 12px;
  padding: 12px 16px;
  background: #fafbff;
  border: 1px solid #e5e7f0;
  border-radius: 10px;
}
.detect-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.detect-label { display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 13px; color: #1e1b4b; }
.detect-score { font-size: 13px; font-weight: 700; }
.detect-score.ok { color: #059669; }
.detect-score.warn { color: #d97706; }
.detect-score.bad { color: #dc2626; }
.dev-box { border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px 14px; margin-top: 10px; background: #fafafa; }
.dev-box.ok { border-color: #a7f3d0; background: #f4fffa; }
.dev-box.warn { border-color: #fde68a; background: #fffbeb; }
.dev-box.bad { border-color: #fecaca; background: #fff5f5; }
.dev-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dev-label { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 700; color: #374151; }
.dev-score { font-size: 13px; font-weight: 700; }
.dev-score.ok { color: #059669; }
.dev-score.warn { color: #d97706; }
.dev-score.bad { color: #dc2626; }
.dev-tip { font-size: 12px; color: #9ca3af; }
.dev-ops { margin-left: auto; display: flex; align-items: center; gap: 6px; }
.dev-details { margin-top: 10px; border-top: 1px dashed #e5e7eb; padding-top: 8px; }
.dev-row { display: flex; align-items: center; gap: 12px; font-size: 12px; color: #4b5563; padding: 3px 0; }
.dev-dim { width: 110px; font-weight: 600; color: #374151; flex-shrink: 0; }
.dev-target { width: 110px; flex-shrink: 0; }
.dev-actual { width: 110px; flex-shrink: 0; }
.dev-delta { color: #d97706; font-weight: 600; }
.detect-ops { margin-left: auto; display: flex; gap: 8px; }
.detect-pass {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 700;
  color: #059669;
  background: #ecfdf5;
  border-radius: 999px;
  padding: 2px 10px;
}
.detect-rounds { font-size: 12px; color: #6b7280; }
.detect-blacklist {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
}
.bl-label { color: #b91c1c; font-weight: 600; }
.detect-issues { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.issue-item {
  padding: 10px 12px;
  background: #fff;
  border: 1px solid #fde68a;
  border-radius: 8px;
}
.issue-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.issue-cat { flex-shrink: 0; }
.issue-quote { font-size: 13px; color: #1e1b4b; }
.issue-problem { font-size: 12px; color: #b45309; }
.issue-suggestion { font-size: 12px; color: #6b7280; margin-top: 3px; }
.detect-clean { margin-top: 10px; font-size: 13px; color: #059669; }
.backup-empty { font-size: 13px; color: #9ca3af; padding: 16px 4px; text-align: center; }
.backup-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border: 1px solid #eef0f6;
  border-radius: 8px;
  margin-bottom: 8px;
  background: #fafbff;
}
.backup-reason { font-size: 13px; font-weight: 600; color: #374151; }
.backup-sub { font-size: 12px; color: #9ca3af; margin-top: 2px; }
</style>
