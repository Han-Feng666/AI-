<script setup>
import { ref, computed } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Search } from '@element-plus/icons-vue';
import { useEditorStore } from '../stores/editor';
import { api } from '../api';

const store = useEditorStore();

const CATEGORIES = ['人物', '地点', '势力', '物品', '时间线', '法术规则', '其他'];

const addOpen = ref(false);
const editId = ref(null);
const form = ref({ category: '其他', name: '', content: '' });

// v1.4.106 D4：世界观硬矛盾检测
const conflictsOpen = ref(false);
const conflictsLoading = ref(false);
const conflictList = ref([]);

async function runConflictCheck() {
  if (conflictsLoading.value) return;
  if (!store.worldSettings.length) return ElMessage.warning('还没有设定条目，先添加或从方案导入');
  conflictsLoading.value = true;
  try {
    const data = await api.detectWorldConflicts(store.novelId);
    conflictList.value = data.conflicts || [];
    conflictsOpen.value = true;
  } catch (e) {
    ElMessage.error(e.response?.data?.error || e.message || '冲突检测失败');
  } finally {
    conflictsLoading.value = false;
  }
}

// v1.4.107 D10：设定搜索（名称+内容模糊过滤，大设定集快速定位）
const searchKey = ref('');

const grouped = computed(() => {
  const map = {};
  const key = searchKey.value.trim().toLowerCase();
  for (const s of store.worldSettings) {
    if (key) {
      const hit = String(s.name || '').toLowerCase().includes(key) || String(s.content || '').toLowerCase().includes(key);
      if (!hit) continue;
    }
    (map[s.category || '其他'] = map[s.category || '其他'] || []).push(s);
  }
  return map;
});

// v1.4.107 D10：搜索无结果时的空态
const searchEmpty = computed(() => !!searchKey.value.trim() && !Object.keys(grouped.value).length);

function openAdd() {
  editId.value = null;
  form.value = { category: '其他', name: '', content: '' };
  addOpen.value = true;
}

function openEdit(s) {
  editId.value = s.id;
  form.value = { category: s.category, name: s.name, content: s.content };
  addOpen.value = true;
}

async function save() {
  if (!form.value.name.trim()) return ElMessage.warning('请填写设定名称');
  try {
    if (editId.value) {
      await store.updateWorldSetting(editId.value, form.value);
      ElMessage.success('已保存修改');
    } else {
      await store.addWorldSetting(form.value);
      ElMessage.success('已添加设定，生成章节时会自动注入');
    }
    addOpen.value = false;
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function removeSetting(s) {
  try {
    await ElMessageBox.confirm(`确定删除设定「${s.name}」吗？`, '删除设定', { type: 'warning' });
  } catch { return; }
  try {
    await store.removeWorldSetting(s.id);
    ElMessage.success('已删除');
  } catch (e) {
    ElMessage.error(e.message);
  }
}

const importing = ref(false);
async function importFromPlan() {
  importing.value = true;
  try {
    const data = await store.importWorldSettingsFromPlan();
    const n = data.imported || 0;
    if (n > 0) ElMessage.success(`已从方案导入 ${n} 条设定`);
    else ElMessage.info('方案中没有可导入的内容（需要先生成创作方案）');
  } catch (e) {
    ElMessage.error(e.response?.data?.error || e.message);
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <div class="world-settings-panel">
    <div class="ws-head">
      <span class="ws-title">世界观设定</span>
      <div class="ws-head-ops">
        <el-tooltip content="AI 逐条比对全部设定，找出互相冲突的硬矛盾" placement="top">
          <div class="conflict-btn-wrap">
            <el-button size="small" :loading="conflictsLoading" @click="runConflictCheck">
              <el-icon style="margin-right:4px"><Warning /></el-icon>矛盾检测
            </el-button>
            <!-- v1.4.107 E5：上次检测发现矛盾时红点提示 -->
            <span v-if="conflictList.length && !conflictsLoading" class="red-dot" :title="`上次检测发现 ${conflictList.length} 处矛盾`"></span>
          </div>
        </el-tooltip>
        <el-button size="small" :loading="importing" @click="importFromPlan">从方案导入</el-button>
        <el-button size="small" type="primary" plain @click="openAdd">
          <el-icon style="margin-right:4px"><Plus /></el-icon>新增设定
        </el-button>
      </div>
    </div>
    <div class="ws-tip">
      记录人物、地点、势力、物品等恒定设定，生成章节时自动注入，保证长篇写作前后一致。生成创作方案后会自动导入世界观、人物与势力；「从方案导入」可随时重新同步。
    </div>

    <!-- v1.4.107 D10：设定搜索框 -->
    <div class="ws-search" v-if="store.worldSettings.length">
      <el-input v-model="searchKey" size="small" clearable placeholder="搜索设定名称或内容…" :prefix-icon="Search" />
    </div>

    <div v-loading="store.worldSettingsLoading" class="ws-body">
      <el-empty v-if="searchEmpty" description="没有匹配的设定" :image-size="54" />
      <el-empty v-else-if="!store.worldSettings.length" description="还没有设定。可点击「从方案导入」自动同步创作方案中的人物与势力，或点「新增设定」手动添加" :image-size="54" />
      <div v-for="(list, cat) in grouped" :key="cat" class="ws-group">
        <div class="ws-cat">{{ cat }}（{{ list.length }}）</div>
        <div v-for="s in list" :key="s.id" class="ws-item">
          <div class="ws-item-main">
            <span class="ws-name">{{ s.name }}</span>
            <span v-if="s.content" class="ws-content ellipsis-2">{{ s.content }}</span>
          </div>
          <div class="ws-item-ops">
            <el-button link size="small" @click="openEdit(s)"><el-icon><Edit /></el-icon></el-button>
            <el-button link size="small" type="danger" @click="removeSetting(s)"><el-icon><Delete /></el-icon></el-button>
          </div>
        </div>
      </div>
    </div>

    <el-dialog v-model="conflictsOpen" title="世界观矛盾检测" width="620px">
      <el-empty v-if="!conflictList.length" description="未发现互相冲突的设定" :image-size="60" />
      <div v-else class="conflict-list">
        <div v-for="(c, i) in conflictList" :key="i" class="conflict-item">
          <div class="conflict-desc">{{ c.conflict }}</div>
          <div v-if="c.a || c.b" class="conflict-pair">
            <span>{{ c.a }}</span><span class="vs">冲突</span><span>{{ c.b }}</span>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="conflictsOpen = false">关闭</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="addOpen" :title="editId ? '编辑设定' : '新增设定'" width="440px">
      <el-form label-width="64px">
        <el-form-item label="分类">
          <el-select v-model="form.category" style="width:100%">
            <el-option v-for="c in CATEGORIES" :key="c" :label="c" :value="c" />
          </el-select>
        </el-form-item>
        <el-form-item label="名称">
          <el-input v-model="form.name" placeholder="如：青云门 / 灵石 / 天劫" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="form.content" type="textarea" :rows="4" placeholder="描述该设定的事实，越具体越好。生成时会原样注入，AI 不得与之冲突。" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="addOpen = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.world-settings-panel {
  height: 100%;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.ws-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.ws-head-ops { display: flex; align-items: center; gap: 8px; }
.ws-title { font-size: 15px; font-weight: 700; color: #1e1b4b; }
.ws-tip { font-size: 12px; color: #9ca3af; line-height: 1.6; margin-bottom: 10px; }
/* v1.4.107 D10：设定搜索 */
.ws-search { padding: 0 12px 8px; }
/* v1.4.107 E5：矛盾检测红点 */
.conflict-btn-wrap { position: relative; display: inline-block; }
.red-dot {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #ef4444;
  border: 1.5px solid #fff;
  pointer-events: none;
}
.ws-body { flex: 1; overflow-y: auto; }
.ws-group { margin-bottom: 14px; }
.ws-cat {
  font-size: 12px;
  font-weight: 700;
  color: #4f46e5;
  background: #eef2ff;
  display: inline-block;
  padding: 2px 10px;
  border-radius: 10px;
  margin-bottom: 6px;
}
.ws-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  background: #fafbff;
  border: 1px solid #eef0f6;
  border-radius: 8px;
  margin-bottom: 6px;
}
.ws-item-main { min-width: 0; }
.ws-name { font-size: 13px; font-weight: 600; color: #374151; }
.ws-content { display: block; font-size: 12px; color: #6b7280; margin-top: 2px; line-height: 1.6; }
.ws-item-ops { display: flex; flex-shrink: 0; }
.conflict-list { max-height: 55vh; overflow-y: auto; }
.conflict-item {
  padding: 10px 14px;
  margin-bottom: 8px;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-radius: 8px;
}
.conflict-desc { font-size: 13px; color: #7c2d12; line-height: 1.7; }
.conflict-pair { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 12px; color: #9a3412; font-weight: 600; }
.conflict-pair .vs { color: #dc2626; font-weight: 700; }
.conflict-suggestion { margin-top: 6px; font-size: 12px; color: #92400e; line-height: 1.6; }
.ellipsis-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
