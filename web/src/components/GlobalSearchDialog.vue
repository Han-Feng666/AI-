<script setup>
// v1.4.114 新功能：跨章节全局搜索弹窗
// 千章长篇快速定位"某个词/伏笔在哪几章出现过"，点击结果直接跳章
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import { Search } from '@element-plus/icons-vue';
import { useEditorStore } from '../stores/editor';
import api from '../api';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const store = useEditorStore();
const keyword = ref('');
const searching = ref(false);
const searchResult = ref(null);
const inputRef = ref(null);

const showDialog = computed({
  get: () => props.visible,
  set: (v) => emit('update:visible', v)
});

function close() {
  emit('update:visible', false);
}

async function doSearch() {
  const q = String(keyword.value || '').trim();
  if (!q || !store.novelId) return;
  searching.value = true;
  try {
    const r = await api.searchChapters(store.novelId, q, 30);
    searchResult.value = r;
  } catch (e) {
    ElMessage.error(e.message || '搜索失败');
  } finally {
    searching.value = false;
  }
}

async function jumpTo(ch) {
  close();
  await store.selectChapter(ch.chapter_index);
}

// 转义 HTML 后高亮命中词（不引入 XSS 风险）
function highlight(text) {
  const esc = String(text || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const q = String(keyword.value || '').trim();
  if (!q) return esc;
  const escQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return esc.replace(new RegExp(escQ.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), 'gi'), (m) => `<mark>${m}</mark>`);
}

function onKeydown(e) {
  if (e.ctrlKey && e.shiftKey && (e.key === 'F' || e.key === 'f')) {
    e.preventDefault();
    showDialog.value = true;
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

watch(showDialog, async (v) => {
  if (v) {
    await nextTick();
    inputRef.value?.focus?.();
  } else {
    searchResult.value = null;
    keyword.value = '';
  }
});
</script>

<template>
  <el-dialog v-model="showDialog" title="全局搜索（Ctrl+Shift+F）" width="640px" :close-on-click-modal="true" append-to-body>
    <div class="gs-bar">
      <el-input
        ref="inputRef"
        v-model="keyword"
        placeholder="搜索标题、正文、摘要…"
        clearable
        :prefix-icon="Search"
        @keydown.enter="doSearch"
      />
      <el-button type="primary" :loading="searching" @click="doSearch">搜索</el-button>
    </div>

    <div v-if="searchResult" class="gs-meta">
      共在 <b>{{ searchResult.chapterCount }}</b> 章中命中
      <b>{{ searchResult.totalMatches }}</b> 处
      <span v-if="searchResult.truncated" class="gs-truncated">（结果已截断，可用更具体的关键词缩小范围）</span>
    </div>
    <el-empty
      v-else-if="searchResult && !searchResult.results.length"
      description="没有找到匹配内容"
      :image-size="70"
    />

    <div class="gs-results">
      <div
        v-for="ch in searchResult?.results || []"
        :key="ch.chapter_index"
        class="gs-chapter"
        @click="jumpTo(ch)"
      >
        <div class="gs-head">
          <span class="gs-idx">{{ ch.chapter_index }}</span>
          <span class="gs-title">{{ ch.title }}</span>
          <span class="gs-count">{{ ch.count }} 处</span>
        </div>
        <div v-for="(h, i) in ch.hits" :key="i" class="gs-snippet" v-html="highlight(h)"></div>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.gs-bar { display: flex; gap: 8px; }
.gs-meta { margin: 10px 0 4px; font-size: 13px; color: #64748b; }
.gs-truncated { color: #d97706; margin-left: 6px; font-size: 12px; }
.gs-results { max-height: 46vh; overflow-y: auto; margin-top: 8px; }
.gs-chapter { padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.gs-chapter:hover { background: #f1f5fd; }
.gs-head { display: flex; align-items: center; gap: 8px; }
.gs-idx {
  min-width: 22px; height: 22px; line-height: 22px; text-align: center;
  background: #eef1fb; border-radius: 6px; font-size: 12px; color: #4f5bd5;
}
.gs-title { flex: 1; font-size: 13.5px; color: #1e293b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gs-count { font-size: 12px; color: #d97706; }
.gs-snippet {
  margin: 4px 0 0 30px; font-size: 12.5px; color: #64748b; line-height: 1.6;
  word-break: break-all;
}
.gs-snippet :deep(mark) { background: #fde68a; color: #78350f; padding: 0 1px; border-radius: 2px; }
</style>
