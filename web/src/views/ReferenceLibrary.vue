<script setup>
// v1.4.137 参考库：风格库与知识学习库合并为单页双 tab。
// 数据层两张表与生成侧勾选逻辑不变，只是入口合一——知识库导入后自动双学
// （v1.4.136），切到文风 tab 即可见同步产出的衍生风格。
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import KnowledgeBase from './KnowledgeBase.vue';
import StyleLibrary from './StyleLibrary.vue';
import BookStore from '../components/BookStore.vue';

const route = useRoute();
const router = useRouter();
const activeTab = ref(['knowledge', 'style', 'store'].includes(route.query.tab) ? route.query.tab : 'knowledge');

// tab 状态与 URL query 双向同步：外部跳转（/library?tab=style）能直接落到对应 tab
watch(() => route.query.tab, (t) => {
  activeTab.value = ['knowledge', 'style', 'store'].includes(t) ? t : 'knowledge';
});
const onTabChange = (name) => {
  router.replace({ path: '/library', query: { tab: name } });
};
</script>

<template>
  <div class="library-page">
    <div class="page-head">
      <div>
        <h2 class="page-title">参考库</h2>
        <p class="page-sub">导入小说文本，AI 一次学习同时产出知识库（剧情逻辑、人物塑造、世界观）与文风库（文笔风格），创作时可分别勾选参考</p>
      </div>
    </div>
    <el-tabs v-model="activeTab" class="library-tabs" @tab-change="onTabChange">
      <el-tab-pane label="知识学习库" name="knowledge">
        <KnowledgeBase embedded />
      </el-tab-pane>
      <el-tab-pane label="文风库" name="style">
        <StyleLibrary embedded />
      </el-tab-pane>
      <el-tab-pane label="书城" name="store">
        <BookStore />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.library-tabs :deep(.el-tabs__header) { margin-bottom: 16px; }
.library-tabs :deep(.el-tabs__item) { font-size: 15px; }
</style>
