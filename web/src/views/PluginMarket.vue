<script setup>
import { ref, onMounted, computed } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';
import { formatDate } from '../utils/format';

// v1.5.0 插件市场：多源管理 + 浏览搜索 + 安装/更新/卸载
const sourcesOpen = ref(false);
const loading = ref(false);
const kw = ref('');
const typeFilter = ref('');
const plugins = ref([]);
const sources = ref([]);
const detailOpen = ref(false);
const detail = ref(null);
const detailLoading = ref(false);
const addSourceOpen = ref(false);
const addSourceForm = ref({ url: '', name: '' });
const adding = ref(false);
const busy = ref('');

const TYPE_LABELS = { technique: '写作技能', style: '文风包', poison: '毒点规则', knowledge: '知识资料' };
const TYPE_TAGS = { technique: 'primary', style: 'success', poison: 'danger', knowledge: 'warning' };

const filteredPlugins = computed(() => {
  if (!kw.value) return plugins.value;
  const k = kw.value.toLowerCase();
  return plugins.value.filter((p) =>
    `${p.name}${p.description}${(p.tags || []).join(' ')}`.toLowerCase().includes(k)
  );
});

async function loadPlugins() {
  loading.value = true;
  try {
    plugins.value = await api.listMarketPlugins(typeFilter.value ? { type: typeFilter.value } : {});
  } catch (e) {
    ElMessage.error('加载市场插件失败：' + e.message);
  } finally {
    loading.value = false;
  }
}

async function loadSources() {
  try {
    sources.value = await api.listMarketSources();
  } catch (e) {
    ElMessage.error('加载市场源失败：' + e.message);
  }
}

async function refreshAll() {
  await Promise.allSettled(sources.value.map((s) => api.refreshMarketSource(s.id)));
  await Promise.all([loadSources(), loadPlugins()]);
  ElMessage.success('全部源已刷新');
}

async function refreshSource(s) {
  try {
    await api.refreshMarketSource(s.id);
    await Promise.all([loadSources(), loadPlugins()]);
    ElMessage.success(`「${s.name}」已刷新`);
  } catch (e) {
    ElMessage.error(e.message);
  }
}

function openAddSource() {
  addSourceForm.value = { url: '', name: '' };
  addSourceOpen.value = true;
}

async function addSource() {
  if (!addSourceForm.value.url.trim()) return ElMessage.warning('请填写源地址');
  adding.value = true;
  try {
    const r = await api.addMarketSource(addSourceForm.value);
    ElMessage.success(`源添加成功：${r.pluginCount} 个插件`);
    addSourceOpen.value = false;
    await Promise.all([loadSources(), loadPlugins()]);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    adding.value = false;
  }
}

async function toggleSource(s) {
  try {
    await api.updateMarketSource(s.id, { enabled: s.enabled ? 0 : 1 });
    await Promise.all([loadSources(), loadPlugins()]);
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function removeSource(s) {
  try {
    await ElMessageBox.confirm(
      `确定删除源「${s.name}」吗？已安装的插件会继续保留可用。`, '删除市场源', { type: 'warning' }
    );
  } catch { return; }
  try {
    await api.removeMarketSource(s.id);
    await Promise.all([loadSources(), loadPlugins()]);
    ElMessage.success('已删除');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function showDetail(p) {
  detailOpen.value = true;
  detailLoading.value = true;
  detail.value = { plugin: p };
  try {
    const r = await api.marketPluginDetail(p.source_id, p.plugin_id);
    detail.value = r;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    detailLoading.value = false;
  }
}

async function install(p) {
  busy.value = p.plugin_id;
  try {
    const r = await api.installMarketPlugin(p.source_id, p.plugin_id);
    ElMessage.success(`「${p.name}」安装成功（v${r.version}）${p.installed ? '，已更新' : ''}`);
    await Promise.all([loadPlugins()]);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    busy.value = '';
  }
}

async function uninstall(p) {
  const tip = p.type === 'technique'
    ? '已选用此技能的小说会同步移除引用。'
    : '';
  try {
    await ElMessageBox.confirm(`确定卸载「${p.name}」吗？${tip}`, '卸载插件', { type: 'warning' });
  } catch { return; }
  busy.value = p.plugin_id;
  try {
    const r = await api.uninstallMarketPlugin(p.plugin_id);
    ElMessage.success(`已卸载${r.affected_novels ? `（${r.affected_novels} 本书的引用已同步清理）` : ''}`);
    await loadPlugins();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    busy.value = '';
  }
}

onMounted(async () => {
  await Promise.all([loadSources(), loadPlugins()]);
});
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h2 class="page-title">插件市场</h2>
        <p class="page-sub">从市场源浏览并安装写作技能 / 文风包 / 毒点规则 / 知识资料，安装即生效</p>
      </div>
      <div style="display:flex; gap:10px">
        <el-button size="large" @click="refreshAll">
          <el-icon style="margin-right:6px"><Refresh /></el-icon>刷新全部
        </el-button>
        <el-button type="primary" size="large" @click="sourcesOpen = true">
          <el-icon style="margin-right:6px"><Connection /></el-icon>管理源
        </el-button>
      </div>
    </div>

    <div class="filter-bar" style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px">
      <el-radio-group v-model="typeFilter" size="small" @change="loadPlugins">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button value="technique">写作技能</el-radio-button>
        <el-radio-button value="style">文风包</el-radio-button>
        <el-radio-button value="poison">毒点规则</el-radio-button>
        <el-radio-button value="knowledge">知识资料</el-radio-button>
      </el-radio-group>
      <el-input v-model="kw" placeholder="搜索名称 / 描述 / 标签" clearable style="width:260px" />
    </div>

    <div v-loading="loading" class="plugin-grid" :style="{ minHeight: loading ? '200px' : 'auto' }">
      <el-empty v-if="!loading && !filteredPlugins.length" description="市场空空如也——添加一个市场源试试">
        <el-button type="primary" @click="sourcesOpen = true; addSourceOpen = true">添加市场源</el-button>
      </el-empty>

      <div v-for="p in filteredPlugins" :key="p.source_id + ':' + p.plugin_id" class="plugin-card" @click="showDetail(p)">
        <div class="plugin-head">
          <div class="plugin-name">{{ p.name }}</div>
          <el-tag :type="TYPE_TAGS[p.type] || 'info'" size="small" effect="plain">{{ TYPE_LABELS[p.type] || p.type }}</el-tag>
        </div>
        <div class="plugin-desc ellipsis">{{ p.description || '暂无描述' }}</div>
        <div class="plugin-tags" v-if="p.tags && p.tags.length">
          <el-tag v-for="t in p.tags" :key="t" size="small" type="info" effect="plain" round>{{ t }}</el-tag>
        </div>
        <div class="plugin-foot">
          <span class="plugin-meta">v{{ p.version }} · {{ p.source_name }}</span>
          <span class="plugin-ops" @click.stop>
            <el-tag v-if="p.installed && !p.updatable" type="success" size="small" effect="light" round>已安装</el-tag>
            <el-button v-else-if="p.updatable" type="primary" size="small" round :loading="busy === p.plugin_id" @click="install(p)">更新至 v{{ p.version }}</el-button>
            <el-button v-else type="primary" size="small" round :loading="busy === p.plugin_id" @click="install(p)">安装</el-button>
            <el-button v-if="p.installed" size="small" round @click="uninstall(p)">卸载</el-button>
          </span>
        </div>
      </div>
    </div>

    <!-- 市场源管理 -->
    <el-drawer v-model="sourcesOpen" title="市场源管理" size="520px">
      <div style="margin-bottom:14px; display:flex; justify-content:flex-end">
        <el-button type="primary" @click="addSourceOpen = true">
          <el-icon style="margin-right:6px"><Plus /></el-icon>添加源
        </el-button>
      </div>
      <div v-for="s in sources" :key="s.id" class="source-item">
        <div class="source-info">
          <div class="source-name">
            {{ s.name }}
            <el-tag :type="s.enabled ? 'success' : 'info'" size="small" effect="plain">{{ s.enabled ? '启用' : '停用' }}</el-tag>
          </div>
          <div class="source-url ellipsis">{{ s.url }}</div>
          <div class="source-meta" v-if="s.index_at">索引时间：{{ formatDate(s.index_at) }}</div>
        </div>
        <div class="source-ops">
          <el-switch :model-value="!!s.enabled" @change="toggleSource(s)" />
          <el-button size="small" @click="refreshSource(s)">刷新</el-button>
          <el-button size="small" type="danger" plain @click="removeSource(s)">删除</el-button>
        </div>
      </div>
      <el-empty v-if="!sources.length" description="还没有市场源" />
    </el-drawer>

    <!-- 添加源 -->
    <el-dialog v-model="addSourceOpen" title="添加市场源" width="560px" :close-on-click-modal="false">
      <el-form :model="addSourceForm" label-width="80px">
        <el-form-item label="源地址" required>
          <el-input v-model="addSourceForm.url" placeholder="GitHub 仓库地址（如 https://github.com/xxx/market）或 market.json 直链" />
        </el-form-item>
        <el-form-item label="源名称">
          <el-input v-model="addSourceForm.name" placeholder="留空则使用索引声明的名称" />
        </el-form-item>
      </el-form>
      <p class="form-tip">添加时会拉取并校验索引（market.json 格式）；GitHub 仓库地址会自动转为 raw 直链。支持 gitee / 任意静态托管的 JSON 地址。</p>
      <template #footer>
        <el-button @click="addSourceOpen = false">取消</el-button>
        <el-button type="primary" :loading="adding" @click="addSource">拉取并添加</el-button>
      </template>
    </el-dialog>

    <!-- 插件详情 -->
    <el-drawer v-model="detailOpen" :title="detail?.plugin?.name || '插件详情'" size="560px">
      <div v-loading="detailLoading">
        <template v-if="detail?.plugin">
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item label="类型">{{ TYPE_LABELS[detail.plugin.type] || detail.plugin.type }}</el-descriptions-item>
            <el-descriptions-item label="版本">v{{ detail.plugin.version }}</el-descriptions-item>
            <el-descriptions-item label="来源">{{ detail.plugin.source_name || '-' }}</el-descriptions-item>
            <el-descriptions-item label="描述">{{ detail.plugin.description || '暂无' }}</el-descriptions-item>
          </el-descriptions>
          <h4 style="margin:16px 0 8px">内容预览</h4>
          <pre class="plugin-preview">{{ detail.preview || '（无预览）' }}</pre>
          <div style="margin-top:16px; display:flex; gap:10px">
            <el-button v-if="!detail.plugin.installed" type="primary" @click="install(detail.plugin); detailOpen = false;">安装</el-button>
            <el-button v-else-if="detail.plugin.updatable" type="primary" @click="install(detail.plugin); detailOpen = false;">更新</el-button>
            <el-button v-else type="danger" plain @click="uninstall(detail.plugin); detailOpen = false;">卸载</el-button>
          </div>
        </template>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped>
.plugin-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px;
}
.plugin-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  padding: 14px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--el-bg-color);
  transition: border-color 0.2s;
}
.plugin-card:hover { border-color: var(--el-color-primary); }
.plugin-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.plugin-name { font-weight: 600; font-size: 15px; }
.plugin-desc { color: var(--el-text-color-secondary); font-size: 13px; min-height: 38px; }
.plugin-tags { display: flex; gap: 6px; flex-wrap: wrap; }
.plugin-foot { display: flex; justify-content: space-between; align-items: center; }
.plugin-meta { color: var(--el-text-color-secondary); font-size: 12px; }
.plugin-ops { display: flex; gap: 6px; align-items: center; }
.source-item {
  display: flex; justify-content: space-between; gap: 12px; align-items: flex-start;
  padding: 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 10px; margin-bottom: 10px;
}
.source-name { font-weight: 600; display: flex; align-items: center; gap: 8px; }
.source-url { color: var(--el-text-color-secondary); font-size: 12px; max-width: 280px; }
.source-meta { color: var(--el-text-color-placeholder); font-size: 12px; margin-top: 4px; }
.source-ops { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
.plugin-preview {
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
  padding: 12px;
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 400px;
  overflow: auto;
}
.form-tip { color: var(--el-text-color-secondary); font-size: 12px; margin: 8px 0 0; }
</style>
