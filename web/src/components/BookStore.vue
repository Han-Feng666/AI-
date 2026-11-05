<script setup>
// v1.4.138 书城：书源分类浏览导入。
// 有 exploreUrl（Legado 发现规则）的书源按分类挑书，一键导入走 /import/source
// 整本管线——target 固定 knowledge（v1.4.136 导入即双学，知识库+文风库一起产出）。
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { Loading, ArrowLeft, ArrowRight, Setting } from '@element-plus/icons-vue';
import api from '../api';
import { GENRES } from '../utils/format';
import BookSourceDialog from './BookSourceDialog.vue';
import FanqieBatchBar from './FanqieBatchBar.vue';

const emit = defineEmits(['refresh']);

const sources = ref([]);
const loadingSources = ref(false);
const sourceId = ref(null);
const categories = ref([]);
const loadingCategories = ref(false);
const activeCategory = ref(null);
const books = ref([]);
const loadingBooks = ref(false);
const page = ref(1);
const loadError = ref('');

// 导入确认状态
const confirmOpen = ref(false);
const selected = ref(null);
const genre = ref('');
const enqueueing = ref(false);
const showManage = ref(false);

const exploreSources = computed(() => sources.value.filter((s) => s.exploreUrl));

async function loadSources() {
  loadingSources.value = true;
  try {
    const data = await api.listSources();
    sources.value = data.sources || [];
    const first = exploreSources.value[0];
    if (first && !sourceId.value) {
      sourceId.value = first.id;
      await loadCategories();
    }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loadingSources.value = false;
  }
}

async function loadCategories() {
  if (!sourceId.value) return;
  loadingCategories.value = true;
  categories.value = [];
  activeCategory.value = null;
  books.value = [];
  loadError.value = '';
  try {
    const data = await api.exploreCategories(sourceId.value);
    categories.value = data.categories || [];
    if (categories.value.length) await pickCategory(categories.value[0]);
  } catch (e) {
    loadError.value = e.message;
  } finally {
    loadingCategories.value = false;
  }
}

async function pickCategory(cat) {
  activeCategory.value = cat;
  page.value = 1;
  await loadBooks();
}

async function loadBooks() {
  if (!activeCategory.value) return;
  loadingBooks.value = true;
  loadError.value = '';
  try {
    const data = await api.exploreBooks(sourceId.value, activeCategory.value.url, page.value);
    books.value = data.books || [];
    if (!books.value.length && page.value > 1) ElMessage.info('没有更多了，已到最后一页');
  } catch (e) {
    loadError.value = e.message;
    books.value = [];
  } finally {
    loadingBooks.value = false;
  }
}

async function turnPage(delta) {
  page.value = Math.max(1, page.value + delta);
  await loadBooks();
}

function pickBook(b) {
  selected.value = b;
  genre.value = '';
  confirmOpen.value = true;
}

async function doEnqueue() {
  if (!genre.value) return ElMessage.warning('请选择题材');
  enqueueing.value = true;
  try {
    await api.importFromSource({
      sourceId: sourceId.value,
      bookUrl: selected.value.bookUrl,
      name: selected.value.name,
      author: selected.value.author || '',
      target: 'knowledge',
      genre: genre.value
    });
    ElMessage.success(`「${selected.value.name}」已加入导入队列：整本抓取完成后自动学习，知识库与文风库一起产出（v1.4.136 双学）`);
    selected.value = null;
    confirmOpen.value = false;
    emit('refresh');
  } catch (e) {
    if (e.response?.status === 409) ElMessage.info(e.response.data?.error || '该书已在队列中');
    else ElMessage.error(e.message);
  } finally {
    enqueueing.value = false;
  }
}

onMounted(loadSources);
</script>

<template>
  <div class="bookstore">
    <FanqieBatchBar />
    <div class="store-bar">
      <el-select
        v-model="sourceId"
        placeholder="选择书源"
        style="width: 240px"
        :loading="loadingSources"
        @change="loadCategories"
      >
        <el-option
          v-for="s in exploreSources"
          :key="s.id"
          :label="s.name"
          :value="s.id"
        />
      </el-select>
      <el-button :icon="Setting" @click="showManage = true">管理书源</el-button>
      <span class="bar-hint">导入即双学：整本抓取完成后自动产出知识库与文风库</span>
    </div>

    <el-alert
      v-if="!loadingSources && !exploreSources.length"
      type="info" :closable="false" style="margin-top: 12px"
      title="当前书源都不支持分类浏览"
      description="支持分类浏览的书源需带 exploreUrl（发现规则）。点击右上角「管理书源」导入带分类的书源后即可在这里挑书"
    />

    <template v-if="exploreSources.length">
      <div v-if="loadingCategories" class="status-line">
        <el-icon class="spin"><Loading /></el-icon> 正在加载分类…
      </div>

      <template v-else-if="categories.length">
        <div class="category-row">
          <span
            v-for="c in categories"
            :key="c.url"
            class="category-tag"
            :class="{ active: activeCategory && activeCategory.url === c.url }"
            @click="pickCategory(c)"
          >{{ c.title }}</span>
        </div>

        <div class="list-head">
          <span class="list-title">{{ activeCategory?.title || '' }}</span>
          <div class="pager">
            <el-button size="small" :icon="ArrowLeft" :disabled="page <= 1 || loadingBooks" @click="turnPage(-1)">上一页</el-button>
            <span class="page-no">第 {{ page }} 页</span>
            <el-button size="small" :disabled="loadingBooks || !books.length" @click="turnPage(1)">下一页<el-icon style="margin-left:4px"><ArrowRight /></el-icon></el-button>
          </div>
        </div>

        <div v-if="loadingBooks" class="status-line">
          <el-icon class="spin"><Loading /></el-icon> 正在获取书单…
        </div>
        <el-alert v-else-if="loadError" type="error" :closable="false" :title="loadError" style="margin-top: 8px" />
        <el-alert v-else-if="!books.length" type="info" :closable="false" title="本页没有书籍" style="margin-top: 8px" />

        <div v-else class="book-grid">
          <div v-for="(b, i) in books" :key="i" class="book-card" @click="pickBook(b)">
            <div class="book-title">
              <span class="name">{{ b.name }}</span>
              <span v-if="b.author" class="author">{{ b.author }}</span>
            </div>
            <div v-if="b.kind || b.wordCount" class="book-meta">{{ [b.kind, b.wordCount].filter(Boolean).join(' · ') }}</div>
            <div v-if="b.intro" class="book-intro">{{ b.intro }}</div>
            <div class="book-foot">
              <span v-if="b.latest" class="latest">{{ b.latest }}</span>
              <el-button size="small" type="primary" plain @click.stop="pickBook(b)">导入双学</el-button>
            </div>
          </div>
        </div>
      </template>
    </template>

    <!-- 导入确认：选题材（target 固定 knowledge，双学自动产出风格） -->
    <el-dialog v-model="confirmOpen" :title="selected ? `导入《${selected.name}》` : '导入'" width="560px" :close-on-click-modal="false">
      <template v-if="selected">
        <el-descriptions :column="1" border style="margin-bottom: 16px">
          <el-descriptions-item label="书名">{{ selected.name }}</el-descriptions-item>
          <el-descriptions-item label="作者">{{ selected.author || '未知' }}</el-descriptions-item>
          <el-descriptions-item v-if="selected.intro" label="简介">{{ selected.intro }}</el-descriptions-item>
        </el-descriptions>
        <el-form label-width="90px">
          <el-form-item label="题材">
            <el-select v-model="genre" placeholder="选择题材（必选）" filterable style="width: 220px">
              <el-option v-for="g in GENRES" :key="g" :label="g" :value="g" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <span class="hint">整本全量抓取（后台逐章进行），完成后自动学习并同步产出知识库与文风库，可关闭窗口</span>
          </el-form-item>
        </el-form>
        <div style="display:flex; gap:10px">
          <el-button @click="confirmOpen = false">取消</el-button>
          <el-button type="primary" :loading="enqueueing" @click="doEnqueue">加入导入队列</el-button>
        </div>
      </template>
    </el-dialog>

    <BookSourceDialog v-model="showManage" />
  </div>
</template>

<style scoped>
.bookstore { padding-top: 4px; }
.store-bar { display: flex; align-items: center; gap: 10px; }
.bar-hint { color: var(--el-text-color-secondary); font-size: 12px; }
.status-line { margin-top: 14px; color: var(--el-text-color-secondary); display: flex; align-items: center; gap: 8px; }
.category-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.category-tag { padding: 4px 14px; border: 1px solid var(--el-border-color-lighter); border-radius: 14px; font-size: 13px; cursor: pointer; color: var(--el-text-color-regular); }
.category-tag:hover { border-color: var(--el-color-primary-light-5); color: var(--el-color-primary); }
.category-tag.active { background: var(--el-color-primary); border-color: var(--el-color-primary); color: #fff; }
.list-head { display: flex; justify-content: space-between; align-items: center; margin-top: 16px; }
.list-title { font-weight: 600; }
.pager { display: flex; align-items: center; gap: 8px; }
.page-no { font-size: 13px; color: var(--el-text-color-secondary); }
.book-grid { margin-top: 12px; display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
.book-card { border: 1px solid var(--el-border-color-lighter); border-radius: 8px; padding: 12px 14px; cursor: pointer; display: flex; flex-direction: column; gap: 6px; }
.book-card:hover { border-color: var(--el-color-primary-light-5); background: var(--el-color-primary-light-9); }
.book-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.book-title .name { font-weight: 600; }
.book-title .author { color: var(--el-text-color-secondary); font-size: 13px; }
.book-meta { color: var(--el-text-color-secondary); font-size: 12px; }
.book-intro { color: var(--el-text-color-secondary); font-size: 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.book-foot { display: flex; justify-content: space-between; align-items: center; }
.latest { color: var(--el-text-color-secondary); font-size: 12px; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hint { color: var(--el-text-color-secondary); font-size: 12px; }
.spin { animation: spin 1s linear infinite; color: var(--el-color-primary); }
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
</style>
