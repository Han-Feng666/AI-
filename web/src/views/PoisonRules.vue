<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import api from '../api';

// v1.5.0 毒点规则管理：内置展示 + 插件安装 + 自定义增删改启停
const rules = ref([]);
const loading = ref(false);
const dialogOpen = ref(false);
const editOpen = ref(false);
const form = ref({ name: '', pattern: '', guidance: '' });
const editForm = ref({ id: 0, name: '', pattern: '', guidance: '' });
const current = ref(null);

const SOURCE_LABELS = { builtin: '内置', plugin: '插件', custom: '自定义' };
const SOURCE_TAGS = { builtin: 'info', plugin: 'danger', custom: 'success' };

async function load() {
  loading.value = true;
  try {
    rules.value = await api.listPoisonRules();
  } catch (e) {
    ElMessage.error('加载毒点规则失败：' + e.message);
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  form.value = { name: '', pattern: '', guidance: '' };
  dialogOpen.value = true;
}

async function create() {
  if (!form.value.name.trim()) return ElMessage.warning('请填写规则名称');
  if (!form.value.pattern.trim()) return ElMessage.warning('请填写正则表达式');
  try {
    new RegExp(form.value.pattern);
  } catch (e) {
    return ElMessage.error('正则无法编译：' + e.message);
  }
  try {
    await api.createPoisonRule(form.value);
    dialogOpen.value = false;
    ElMessage.success('规则已添加');
    load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

function openEdit(r) {
  current.value = r;
  editForm.value = { id: r.id, name: r.name, pattern: r.pattern, guidance: r.guidance };
  editOpen.value = true;
}

async function saveEdit() {
  try {
    new RegExp(editForm.value.pattern);
  } catch (e) {
    return ElMessage.error('正则无法编译：' + e.message);
  }
  try {
    await api.updatePoisonRule(editForm.value.id, {
      name: editForm.value.name, pattern: editForm.value.pattern, guidance: editForm.value.guidance,
    });
    editOpen.value = false;
    ElMessage.success('已保存');
    load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function toggle(r) {
  try {
    await api.updatePoisonRule(r.id, { enabled: r.enabled ? 0 : 1 });
    load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function remove(r) {
  try {
    await ElMessageBox.confirm(`确定删除规则「${r.name}」吗？`, '删除规则', { type: 'warning' });
  } catch { return; }
  try {
    await api.deletePoisonRule(r.id);
    ElMessage.success('已删除');
    load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

onMounted(load);
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h2 class="page-title">毒点规则</h2>
        <p class="page-sub">管理全局毒点禁令：内置铁律 + 插件市场安装的规则包 + 自定义规则，启停即生效（下次生成时应用）</p>
      </div>
      <div>
        <el-button type="primary" size="large" @click="openCreate">
          <el-icon style="margin-right:6px"><Plus /></el-icon>新增规则
        </el-button>
      </div>
    </div>

    <el-alert type="info" :closable="false" style="margin-bottom:14px"
      title="毒点规则作用于骨架/细纲/正文三层检测与系统提示，命中即触发重写。插件规则来自插件市场安装的毒点规则包；内置规则为出厂铁律，禁删可停（停用后仍以内置代码层为准执行 v1.4.162 语义）。" />

    <div v-loading="loading">
      <el-table :data="rules" style="width:100%">
        <el-table-column label="名称" min-width="160">
          <template #default="{ row }">
            <span style="font-weight:600">{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column label="来源" width="90">
          <template #default="{ row }">
            <el-tag :type="SOURCE_TAGS[row.source] || 'info'" size="small" effect="plain">{{ SOURCE_LABELS[row.source] || row.source }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="正则模式" min-width="220">
          <template #default="{ row }">
            <code class="rule-pattern ellipsis">{{ row.pattern }}</code>
          </template>
        </el-table-column>
        <el-table-column label="禁令说明" min-width="220">
          <template #default="{ row }">
            <span class="ellipsis" style="display:block">{{ row.guidance }}</span>
          </template>
        </el-table-column>
        <el-table-column label="启用" width="80">
          <template #default="{ row }">
            <el-switch :model-value="!!row.enabled" @change="toggle(row)" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.source !== 'builtin'" size="small" @click="openEdit(row)">编辑</el-button>
            <el-button v-if="row.source !== 'builtin'" size="small" type="danger" plain @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-if="!loading && !rules.length" description="暂无规则" />
    </div>

    <el-dialog v-model="dialogOpen" title="新增毒点规则" width="600px" :close-on-click-modal="false">
      <el-form :model="form" label-width="90px">
        <el-form-item label="规则名称" required>
          <el-input v-model="form.name" placeholder="如：禁止系统面板文" />
        </el-form-item>
        <el-form-item label="正则表达式" required>
          <el-input v-model="form.pattern" type="textarea" :rows="2" placeholder="如：(系统面板|属性面板|状态栏)" />
        </el-form-item>
        <el-form-item label="禁令说明">
          <el-input v-model="form.guidance" type="textarea" :rows="3" placeholder="命中时给 AI 的修正指引，如：禁止系统面板类设定，金手指与数值体系用功法/血脉表述" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" @click="create">添加</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="editOpen" title="编辑规则" width="600px" :close-on-click-modal="false">
      <el-form :model="editForm" label-width="90px">
        <el-form-item label="规则名称" required>
          <el-input v-model="editForm.name" />
        </el-form-item>
        <el-form-item label="正则表达式" required>
          <el-input v-model="editForm.pattern" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item label="禁令说明">
          <el-input v-model="editForm.guidance" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editOpen = false">取消</el-button>
        <el-button type="primary" @click="saveEdit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.rule-pattern {
  font-family: monospace;
  font-size: 12px;
  background: var(--el-fill-color-light);
  padding: 2px 6px;
  border-radius: 4px;
}
</style>
