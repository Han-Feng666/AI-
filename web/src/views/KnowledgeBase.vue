<script setup>
import { ref, onMounted, computed } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';
import { formatDate, GENRES, formatNumber, readTxtFile } from '../utils/format';
import FanqieImportDialog from '../components/FanqieImportDialog.vue';
import FanqieBatchBar from '../components/FanqieBatchBar.vue';
import BookSearchDialog from '../components/BookSearchDialog.vue';

// v1.4.137 参考库合并：embedded 模式下作为参考库页的 tab 嵌入，隐藏自身页头标题
defineProps({ embedded: { type: Boolean, default: false } });

const corpora = ref([]);
const loading = ref(false);
const fanqieOpen = ref(false);
const bookSearchOpen = ref(false);
const dialogOpen = ref(false);
const importing = ref(false);
const importStatus = ref('');
const importProgress = ref(0);
const detailOpen = ref(false);
const current = ref(null);
const currentAnalysis = ref(null);
const fileInput = ref(null);

const form = ref({
  title: '',
  genre: '',
  author: '',
  content: ''
});

const filterGenre = ref('');
const uploadRef = ref(null);

const filteredCorpora = computed(() => {
  if (!filterGenre.value) return corpora.value;
  return corpora.value.filter((c) => c.genre && c.genre.includes(filterGenre.value));
});

async function load() {
  loading.value = true;
  try {
    corpora.value = await api.listKnowledge();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

function openImport() {
  form.value = { title: '', genre: '', author: '', content: '' };
  importStatus.value = '';
  uploadRef.value?.clearFiles();
  dialogOpen.value = true;
}

async function onFileChange(uploadFile) {
  const raw = uploadFile.raw;
  if (!raw) return;
  if (!/\.(txt|md|text)$/i.test(raw.name) && raw.type !== 'text/plain') {
    ElMessage.warning('请选择 .txt 或纯文本文件');
    uploadRef.value?.clearFiles();
    return;
  }
  try {
    form.value.content = await readTxtFile(raw);
    form.value.title = form.value.title || raw.name.replace(/\.(txt|md|text)$/i, '');
    ElMessage.success(`已读取「${raw.name}」（${formatNumber(form.value.content.length)} 字）`);
  } catch (e) {
    ElMessage.error(`读取文件失败：${e.message}`);
  }
  // 立即清空 upload 内部 fileList，否则 :limit 会阻止连续导入第二个文件
  uploadRef.value?.clearFiles();
}

async function doImport() {
  if (!form.value.content.trim()) return ElMessage.warning('请导入小说文本');
  if (!form.value.genre) return ElMessage.warning('请选择小说题材');
  importing.value = true;
  importProgress.value = 0;
  importStatus.value = '正在解析文本并分块…';
  try {
    const data = await api.importKnowledge({
      title: form.value.title || '未命名作品',
      genre: form.value.genre,
      author: form.value.author,
      content: form.value.content
    }, {
      onStatus: (m) => { importStatus.value = m; },
      onProgress: (pct) => { importProgress.value = pct; },
      onError: (m) => { throw new Error(m); }
    });
    corpora.value.unshift(data.corpus);
    dialogOpen.value = false;
    ElMessage.success('学习完成！该知识库已可在新建小说时勾选使用。');
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    importing.value = false;
  }
}

async function showDetail(c) {
  current.value = c;
  detailOpen.value = true;
  currentAnalysis.value = null;
  try {
    const full = await api.getKnowledge(c.id);
    let parsed = null;
    try { parsed = JSON.parse(full.analysis); } catch { /* plain text */ }
    currentAnalysis.value = parsed || { raw: full.analysis };
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function removeCorpus(c) {
  try {
    await ElMessageBox.confirm(`确定删除知识库「${c.title}」吗？已引用该知识库的小说会失去参考。`, '删除知识库', { type: 'warning' });
  } catch { return; }
  try {
    await api.deleteKnowledge(c.id);
    corpora.value = corpora.value.filter((x) => x.id !== c.id);
    ElMessage.success('已删除');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

function statusType(s) {
  return { learned: 'success', learning: 'warning', pending: 'info', failed: 'danger' }[s] || 'info';
}
function statusLabel(s) {
  return { learned: '已学习', learning: '学习中', pending: '待学习', failed: '学习失败' }[s] || s;
}

// v1.4.109：重新深入学习——把已有样本切片拼回文本，重跑 LLM 精细分析。
// 适合两类场景：离线学习的库想在连上模型后升级为精细分析；之前 LLM 学习失败的库重试
const relearning = ref(false);
const relearnStatus = ref('');
async function relearnCorpus() {
  if (!current.value) return;
  const c = current.value;
  try {
    await ElMessageBox.confirm(
      `对「${c.title}」重新深入学习？将用 AI 模型重新分析全部样本切片（约 1-3 分钟），学习期间知识库暂时不可用于正文参考。`,
      '重新深入学习',
      { type: 'info', confirmButtonText: '开始学习' }
    );
  } catch { return; }
  relearning.value = true;
  relearnStatus.value = '准备中…';
  try {
    await api.relearnKnowledge(c.id, {
      onStatus: (m) => { relearnStatus.value = m; },
      onProgress: (p, m) => { relearnStatus.value = m || `${p}%`; }
    });
    ElMessage.success('重新学习完成');
    detailOpen.value = false;
    await load();
  } catch (e) {
    ElMessage.error(e.message || '重新学习失败');
  } finally {
    relearning.value = false;
    relearnStatus.value = '';
  }
}

// v1.4.109：导出学习报告 JSON
function exportCorpus() {
  if (!current.value) return;
  window.open(api.exportKnowledgeUrl(current.value.id), '_blank');
}

// v1.4.135：一键转风格库——复用本库块分析与切片（含场景标签），
// 只跑 15 维文风综合 + DNA 统计，约 30 秒，免去重复导入重复学习
const derivingStyle = ref(false);
const deriveStatus = ref('');
async function deriveStyle() {
  if (!current.value) return;
  const c = current.value;
  try {
    await ElMessageBox.confirm(
      `将「${c.title}」转为文风库？复用本库已有的块分析结果与样本切片，只综合文风报告（约 30 秒）。转换后在写作设置里绑定该文风即可生效。`,
      '转为文风库',
      { type: 'info', confirmButtonText: '开始转换' }
    );
  } catch { return; }
  derivingStyle.value = true;
  deriveStatus.value = '准备中…';
  try {
    const r = await api.deriveStyleFromKnowledge(c.id, {
      onStatus: (m) => { deriveStatus.value = m; },
      onProgress: (p, m) => { deriveStatus.value = m || `${p}%`; }
    });
    ElMessage.success(`文风库「${r?.styleName || '已生成'}」衍生完成，可在写作设置中绑定使用`);
    detailOpen.value = false;
  } catch (e) {
    ElMessage.error(e.message || '文风库衍生失败');
  } finally {
    derivingStyle.value = false;
    deriveStatus.value = '';
  }
}

// v1.4.109：离线快速学习（规则引擎+统计，不依赖 LLM；未连模型时的兜底入口）
const offlineLearningId = ref(0);
async function offlineLearn(c) {
  try {
    await ElMessageBox.confirm(
      `对「${c.title}」离线学习？将用本地统计引擎分析文风特征（无需 AI 模型，秒级完成），分析精细度低于 AI 学习。`,
      '离线学习',
      { type: 'info', confirmButtonText: '开始' }
    );
  } catch { return; }
  offlineLearningId.value = c.id;
  try {
    const res = await api.offlineLearnCorpus(c.id);
    ElMessage.success('离线学习完成');
    const idx = corpora.value.findIndex((x) => x.id === c.id);
    if (idx >= 0) corpora.value[idx] = { ...corpora.value[idx], status: 'learned', learned_at: new Date().toISOString(), analysis: res.analysis };
    if (current.value?.id === c.id) {
      current.value = { ...current.value, status: 'learned' };
      currentAnalysis.value = res.analysis;
    }
  } catch (e) {
    ElMessage.error(e.message || '离线学习失败');
  } finally {
    offlineLearningId.value = 0;
  }
}

const analysisFields = [
  ['writing_style', '文笔风格'],
  ['plot_patterns', '剧情套路'],
  ['logic_rules', '逻辑规律'],
  ['worldview', '世界观构建'],
  ['character_craft', '人物塑造'],
  ['replicable_techniques', '可复用技法']
];

// 场景切片浏览 / 打标
const SCENE_TAGS = ['对话', '动作/打斗', '心理', '环境', '开篇', '悬念/转折', '日常', '情绪高潮'];
const slicesOpen = ref(false);
const slices = ref([]);
const slicesLoading = ref(false);
const activeTag = ref('');
const retagging = ref(false);
const retagStatus = ref('');
const tagStats = ref([]);

async function loadSlices(corpusId) {
  slicesLoading.value = true;
  try {
    const r = await api.getKnowledgeSlices(corpusId, activeTag.value || undefined);
    slices.value = r.slices || [];
    tagStats.value = r.distribution || [];
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    slicesLoading.value = false;
  }
}

function openSlices(c) {
  current.value = c;
  activeTag.value = '';
  slices.value = [];
  tagStats.value = [];
  slicesOpen.value = true;
  loadSlices(c.id);
}

function pickTag(tag) {
  activeTag.value = activeTag.value === tag ? '' : tag;
  if (current.value) loadSlices(current.value.id);
}

async function retagCorpus() {
  const c = current.value;
  if (!c) return;
  retagging.value = true;
  retagStatus.value = '准备中…';
  try {
    await api.retagKnowledge(c.id, {
      onStatus: (m) => { retagStatus.value = m; },
      onError: (m) => { throw new Error(m); }
    });
    ElMessage.success('切片与打标已更新');
    await loadSlices(c.id);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    retagging.value = false;
  }
}

function safeTags(s) {
  if (!s?.scene_tags) return [];
  try {
    const t = typeof s.scene_tags === 'string' ? JSON.parse(s.scene_tags) : s.scene_tags;
    return Array.isArray(t) ? t : [];
  } catch { return []; }
}

const TAG_STATUS_LABEL = { tagged: 'LLM 已打标', 'rule-tagged': '规则预分类', partial: '部分打标', none: '未打标' };

onMounted(load);
</script>

<template>
  <div>
    <div class="page-head">
      <div v-if="!embedded">
        <h2 class="page-title">知识学习库</h2>
        <p class="page-sub">导入优秀小说 txt，AI 自动学习其文笔、剧情逻辑、人物塑造和世界观构建方式，创作同类小说时可勾选参考</p>
      </div>
      <el-button type="primary" size="large" @click="openImport">
        <el-icon style="margin-right:6px"><Plus /></el-icon>导入小说学习
      </el-button>
      <el-button size="large" @click="fanqieOpen = true">
        <el-icon style="margin-right:6px"><Connection /></el-icon>从番茄批量导入
      </el-button>
      <el-button size="large" @click="bookSearchOpen = true">
        <el-icon style="margin-right:6px"><Search /></el-icon>书源搜索导入
      </el-button>
    </div>

    <FanqieBatchBar @done="load" />
    <FanqieImportDialog v-model="fanqieOpen" default-target="knowledge" @refresh="load" />
    <BookSearchDialog v-model="bookSearchOpen" default-target="knowledge" @refresh="load" />

    <div class="filter-bar">
      <el-select v-model="filterGenre" placeholder="按题材筛选" clearable size="default" style="width:200px">
        <el-option v-for="g in GENRES" :key="g" :label="g" :value="g" />
      </el-select>
      <span class="count-hint">共 {{ filteredCorpora.length }} 个知识库</span>
    </div>

    <div v-loading="loading" class="corpus-grid" :style="{ minHeight: loading ? '200px' : 'auto' }">
      <el-empty v-if="!loading && !corpora.length" description="知识库为空，导入一部优秀小说让它学习">
        <el-button type="primary" @click="openImport">导入小说</el-button>
      </el-empty>

      <div v-for="c in filteredCorpora" :key="c.id" class="corpus-card" @click="showDetail(c)">
        <div class="card-head">
          <div class="card-icon"><el-icon :size="20"><Reading /></el-icon></div>
          <div class="card-title-area">
            <div class="card-title">{{ c.title }}</div>
            <div class="card-meta">
              <el-tag size="small" effect="plain" type="info">{{ c.genre }}</el-tag>
              <el-tag size="small" :type="statusType(c.status)" effect="light">{{ statusLabel(c.status) }}</el-tag>
            </div>
          </div>
        </div>
        <div class="card-body">
          <span v-if="c.author" class="card-author">作者：{{ c.author }}</span>
          <span class="card-words">{{ formatNumber(c.total_words) }} 字</span>
        </div>
        <div class="card-foot">
          <span class="card-time">{{ formatDate(c.learned_at || c.created_at) }}</span>
          <span class="card-ops" @click.stop>
            <el-tooltip content="离线快速学习（不依赖 AI 模型，统计规则分析，适合未配置模型时使用）" placement="top">
              <el-icon class="op" @click="offlineLearn(c)"><Cpu /></el-icon>
            </el-tooltip>
            <el-icon class="op danger" @click="removeCorpus(c)"><Delete /></el-icon>
          </span>
        </div>
      </div>
    </div>

    <!-- 导入弹窗 -->
    <el-dialog v-model="dialogOpen" title="导入小说 · AI 学习分析" width="660px" :close-on-click-modal="false">
      <el-form :model="form" label-width="80px">
        <el-form-item label="作品名称">
          <el-input v-model="form.title" maxlength="50" placeholder="如：斗破苍穹 / 鬼吹灯 / 凡人修仙传" />
        </el-form-item>
        <el-form-item label="题材" required>
          <el-select v-model="form.genre" placeholder="选择小说题材" filterable style="width:100%">
            <el-option v-for="g in GENRES" :key="g" :label="g" :value="g" />
          </el-select>
        </el-form-item>
        <el-form-item label="作者">
          <el-input v-model="form.author" maxlength="30" placeholder="可选：原作者名" />
        </el-form-item>
        <el-form-item label="小说文本" required>
          <el-upload
            ref="uploadRef"
            drag
            :auto-upload="false"
            :show-file-list="false"
            accept=".txt,.md,.text,text/plain"
            :on-change="onFileChange"
          >
            <div class="upload-tip">
              <el-icon :size="34" color="#9ca3af"><UploadFilled /></el-icon>
              <div class="upload-text">点击选择 .txt 文件（支持大文件，AI 将全文逐段分析，不遗漏任何章节）</div>
            </div>
          </el-upload>
          <el-input
            v-model="form.content"
            type="textarea"
            :rows="6"
            placeholder="或直接粘贴小说原文（建议至少 1 万字，越多学习越充分）"
          />
          <div class="text-hint">
已输入 {{ formatNumber(form.content.length) }} 字
            <template v-if="form.content.length > 10000">（文本较长，AI 将全文逐段分析，进度条实时展示处理进度）</template>
          </div>
        </el-form-item>
      </el-form>
      <div v-if="importing" class="import-status">
        <el-icon class="is-loading"><Loading /></el-icon> {{ importStatus }}
        <el-progress v-if="importProgress > 0" :percentage="importProgress" :stroke-width="6" style="width:100%;margin-top:8px" />
      </div>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="importing" :disabled="!form.content.trim() || !form.genre" @click="doImport">
          <el-icon style="margin-right:4px"><MagicStick /></el-icon>开始学习
        </el-button>
      </template>
    </el-dialog>

    <!-- 详情抽屉 -->
    <el-drawer v-model="detailOpen" size="580px" :title="current?.title">
      <div v-if="current" class="detail-body">
        <div class="detail-meta">
          <el-tag size="small" effect="plain" type="info">{{ current.genre }}</el-tag>
          <el-tag size="small" :type="statusType(current.status)" effect="light">{{ statusLabel(current.status) }}</el-tag>
          <span v-if="current.author" class="meta-text">作者：{{ current.author }}</span>
          <span class="meta-text">{{ formatNumber(current.total_words) }} 字</span>
        </div>

        <div v-if="!currentAnalysis" class="loading-block">
          <el-icon class="is-loading" :size="24"><Loading /></el-icon>
          <span>正在加载分析结果…</span>
        </div>

        <template v-if="currentAnalysis">
          <template v-if="currentAnalysis.raw">
            <div class="field">
              <div class="field-text raw">{{ currentAnalysis.raw }}</div>
            </div>
          </template>
          <template v-else>
            <div v-for="[key, label] in analysisFields" :key="key" class="field">
              <div class="field-label">{{ label }}</div>
              <div class="field-text">{{ currentAnalysis[key] || '—' }}</div>
            </div>
          </template>
        </template>

        <div class="detail-ops">
          <el-button size="small" type="primary" plain @click="openSlices(current)">
            <el-icon style="margin-right:4px"><DataAnalysis /></el-icon>场景切片与分布
          </el-button>
          <el-button size="small" type="success" plain :loading="relearning" @click="relearnCorpus">
            <el-icon v-if="!relearning" style="margin-right:4px"><MagicStick /></el-icon>重新深入学习
          </el-button>
          <!-- v1.4.135 一键转风格库：复用知识库块分析结果，约 30 秒完成文风综合 + DNA，
               无需再导入一次原文重新学习 10-20 分钟 -->
          <el-button size="small" type="warning" plain :loading="derivingStyle" @click="deriveStyle">
            <el-icon v-if="!derivingStyle" style="margin-right:4px"><MagicStick /></el-icon>转为文风库
          </el-button>
          <el-button size="small" plain @click="exportCorpus">
            <el-icon style="margin-right:4px"><Download /></el-icon>导出报告
          </el-button>
          <el-button size="small" type="danger" plain @click="removeCorpus(current)">
            <el-icon style="margin-right:4px"><Delete /></el-icon>删除知识库
          </el-button>
        </div>
        <div v-if="relearning" class="retag-status">{{ relearnStatus || '学习中…' }}</div>
      </div>
    </el-drawer>

    <!-- 场景切片抽屉 -->
    <el-drawer v-model="slicesOpen" size="620px" :title="`${current?.title} · 场景切片`">
      <div v-loading="slicesLoading" class="slice-body">
        <div v-if="tagStats.length" class="dist-block">
          <div class="field-label">场景标签分布</div>
          <div v-for="t in tagStats" :key="t.tag" class="dist-row">
            <span class="dist-tag">{{ t.tag }}</span>
            <el-progress :percentage="t.pct" :stroke-width="8" :show-text="false" class="dist-bar" />
            <span class="dist-count">{{ t.count }} 片</span>
          </div>
        </div>

        <div class="slice-head">
          <div class="field-label" style="margin:0">样本切片（{{ slices.length }}）</div>
          <el-button size="small" :loading="retagging" @click="retagCorpus">
            <el-icon style="margin-right:4px"><Refresh /></el-icon>{{ retagging ? '处理中' : '重新打标' }}
          </el-button>
        </div>
        <div v-if="retagging" class="retag-status">{{ retagStatus }}</div>
        <div class="tag-filter">
          <el-tag
            v-for="tag in SCENE_TAGS"
            :key="tag"
            :effect="activeTag === tag ? 'dark' : 'plain'"
            class="tag-chip"
            @click="pickTag(tag)"
          >{{ tag }}</el-tag>
        </div>
        <div v-if="slicesLoading" style="min-height:120px"></div>
        <blockquote v-for="s in slices" :key="s.id" class="slice-item">
          <div class="slice-tags">
            <el-tag v-for="t in safeTags(s)" :key="t" size="small" effect="plain" type="info">{{ t }}</el-tag>
          </div>
          {{ s.text }}
        </blockquote>
        <el-empty v-if="!slicesLoading && !slices.length" description="暂无切片数据" :image-size="60" />
        <div v-if="current?.tag_status && slicesOpen" class="tag-status-hint">
          打标状态：{{ TAG_STATUS_LABEL[current.tag_status] || current.tag_status }}
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped>
.page-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
.page-title { margin: 0; font-size: 24px; font-weight: 700; }
.page-sub { margin: 6px 0 0; color: #6b7280; font-size: 13px; }
.filter-bar { display: flex; align-items: center; gap: 16px; margin-bottom: 16px; }
.count-hint { font-size: 12px; color: #9ca3af; }
.corpus-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
.corpus-card {
  background: #fff;
  border-radius: 12px;
  padding: 18px;
  box-shadow: 0 1px 3px rgba(20,24,80,.08);
  cursor: pointer;
  transition: transform .15s, box-shadow .15s;
}
.corpus-card:hover { transform: translateY(-2px); box-shadow: 0 6px 16px rgba(20,24,80,.1); }
.card-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
.card-icon {
  width: 40px; height: 40px;
  border-radius: 10px;
  background: linear-gradient(135deg, #ecfdf5, #d1fae5);
  color: #059669;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.card-title-area { flex: 1; min-width: 0; }
.card-title { font-size: 15px; font-weight: 700; color: #1e1b4b; margin-bottom: 6px; }
.card-meta { display: flex; gap: 6px; flex-wrap: wrap; }
.card-body { font-size: 12.5px; color: #6b7280; display: flex; gap: 12px; margin-bottom: 10px; }
.card-foot { display: flex; justify-content: space-between; align-items: center; padding-top: 10px; border-top: 1px solid #f3f4f8; }
.card-time { font-size: 11px; color: #9ca3af; }
.card-ops { display: flex; gap: 10px; color: #9ca3af; }
.card-ops .op:hover { color: #ef4444; }
.upload-tip { padding: 6px 0; }
.upload-text { font-size: 12px; color: #9ca3af; margin-top: 6px; }
.text-hint { font-size: 11px; color: #9ca3af; margin-top: 6px; }
.import-status { display: flex; align-items: center; gap: 8px; color: #059669; font-size: 13px; padding: 10px 0; }
.detail-body { padding: 4px 2px; }
.detail-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
.meta-text { font-size: 12px; color: #6b7280; }
.loading-block { display: flex; align-items: center; gap: 8px; color: #9ca3af; padding: 20px 0; }
.field { margin-bottom: 16px; }
.field-label { font-size: 12px; color: #059669; font-weight: 700; margin-bottom: 4px; }
.field-text { font-size: 13.5px; color: #374151; line-height: 1.8; white-space: pre-wrap; }
.field-text.raw { white-space: pre-wrap; }
.detail-ops { margin-top: 24px; display: flex; gap: 10px; }
.slice-body { padding: 4px 2px; }
.dist-block { margin-bottom: 16px; }
.dist-row { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
.dist-tag { font-size: 12px; color: #059669; width: 76px; flex-shrink: 0; text-align: right; }
.dist-bar { flex: 1; }
.dist-count { font-size: 11px; color: #9ca3af; width: 52px; flex-shrink: 0; }
.slice-head { display: flex; justify-content: space-between; align-items: center; margin: 16px 0 8px; }
.retag-status { font-size: 12px; color: #059669; margin-bottom: 8px; }
.tag-filter { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.tag-chip { cursor: pointer; }
.slice-item {
  margin: 8px 0;
  padding: 8px 12px;
  border-left: 3px solid #a7f3d0;
  background: #f8fffb;
  color: #4b5563;
  font-size: 12.5px;
  line-height: 1.8;
  max-height: 140px;
  overflow: hidden;
}
.slice-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 4px; }
.tag-status-hint { font-size: 11.5px; color: #9ca3af; margin-top: 12px; }
</style>
