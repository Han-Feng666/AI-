<template>
  <el-dialog
    title="批量生成章节"
    :model-value="props.visible"
    @update:modelValue="emit('update:visible', $event)"
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    :show-close="!busy"
    destroy-on-close
    width="420px"
  >
    <div v-if="!busy" class="batch-form">
      <el-radio-group v-model="mode">
        <el-radio value="count">生成指定章节数</el-radio>
        <el-radio value="all"
          >生成全本（剩余 {{ target - written }} 章）</el-radio
        >
      </el-radio-group>
      <el-input-number
        v-if="mode === 'count'"
        v-model="count"
        :min="1"
        :max="999"
        :step="1"
        precision="0"
        placeholder="章节数"
        class="count-input"
      />
      <!-- v1.4.107 D5：按历史每章耗时估算预计用时 -->
      <div v-if="etaText" class="eta-tip">预计耗时约 {{ etaText }}（按历史平均每章 {{ Math.round(avgChapterSec / 60) }} 分钟估算，仅供参考）</div>
    </div>

    <div v-else class="batch-running">
      <el-progress
        :percentage="(done / total) * 100"
        :stroke-width="18"
        color="#7c3aed"
      >
        <template #default>
          <span>
            第 {{ done + (stopped ? 0 : 1) }}/{{ total }} 章{{
              done ? `（已完成 ${done} 章）` : '……'
            }}
          </span>
        </template>
      </el-progress>
      <div v-if="errors.length" class="err-tips">
        停止于第 {{ errors[0].chapter }} 章：{{ errors[0].msg }}
      </div>
    </div>

    <template #footer>
      <el-button :disabled="busy" @click="emit('update:visible', false)"
        >取 消</el-button
      >
      <el-button
        v-if="!busy"
        type="primary"
        :disabled="!canStart"
        @click="doBatch"
        >开 始</el-button
      >
      <el-button v-if="busy" type="danger" @click="abortAll"
        >停 止</el-button
      >
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { useEditorStore } from '../stores/editor';
import api from '../api';

const props = defineProps({
  visible: { type: Boolean, default: false },
});
const emit = defineEmits(['update:visible']);
const store = useEditorStore();

// v1.4.107 D5：历史每章平均耗时（quality-metrics 的 duration_ms 均值）
const avgChapterSec = ref(0);
onMounted(async () => {
  try {
    const data = await api.getQualityMetrics(store.novelId);
    const rows = (data.metrics || []).filter((m) => m.duration_ms > 0);
    if (rows.length) {
      avgChapterSec.value = Math.round(rows.reduce((s, m) => s + m.duration_ms, 0) / rows.length / 1000);
    }
  } catch { /* 估算失败不影响功能 */ }
});

const etaText = computed(() => {
  if (!avgChapterSec.value) return '';
  const n = mode.value === 'all' ? Math.max(0, target.value - written.value) : count.value;
  if (!n) return '';
  const totalMin = Math.round((n * avgChapterSec.value) / 60);
  if (totalMin < 60) return `${totalMin} 分钟`;
  return `${Math.floor(totalMin / 60)} 小时 ${totalMin % 60} 分`;
});

const mode = ref('count');
const count = ref(5);
const busy = ref(false);
const total = ref(0);
const done = ref(0);
const errors = ref([]);
const stopped = ref(false);

const target = computed(() => Number(store.novel?.target_chapters) || 0);
const written = computed(() =>
  store.chapters.filter((c) => c.word_count > 0).length
);
const canStart = computed(() =>
  mode.value === 'all' ? target.value > written.value : count.value > 0
);

function doBatch() {
  errors.value = [];
  const n = mode.value === 'all' ? target.value - written.value : count.value;
  if (!n || n <= 0) {
    ElMessage.warning('没有需要生成的章节');
    return;
  }
  total.value = n;
  done.value = 0;
  busy.value = true;
  stopped.value = false;

  (async () => {
    // 服务端登记批量任务断点：刷新/断连后可续跑
    try {
      const st = await api.batchStart(store.novelId, n);
      if (st.resumed && st.done > 0) {
        done.value = Math.min(st.done, n);
        ElMessage.info(`检测到未完成的批量任务，已从第 ${done.value + 1} 章续跑`);
      }
    } catch { /* 断点登记失败不影响生成本身 */ }

    for (let i = 0; i < n; i++) {
      if (stopped.value) break;
      try {
        const r = await store.generateChapter({ mode: 'next' });
        // generateChapter 被停止时返回 null（不抛错）：不计入完成数，直接退出。
        // v1.4.114：必须上报 stop——否则服务端任务停留 running，章节列表永远
        // 显示"上次批量生成还有 X 章未完成"，下次批量起步进度也是脏数据
        if (r === null) {
          stopped.value = true;
          try { await api.batchProgress(store.novelId, 'stop', done.value); } catch { /* 上报失败不阻塞 */ }
          break;
        }
        done.value++;
        try { await api.batchProgress(store.novelId, 'step'); } catch { /* 进度上报失败不阻塞 */ }
      } catch (e) {
        errors.value.push({
          chapter: done.value + 1,
          msg: e.message || '生成失败',
        });
        ElMessage.error(
          `第 ${done.value + 1} 章失败，已停止：${e.message || ''}`
        );
        try { await api.batchProgress(store.novelId, 'stop', done.value); } catch { /* 上报失败不阻塞 */ }
        break;
      }
    }
    busy.value = false;
    if (!errors.value.length && !stopped.value) {
      ElMessage.success(`批量生成完成，共生成 ${done.value} 章`);
      try { await api.batchProgress(store.novelId, 'stop', done.value); } catch { /* 上报失败不阻塞 */ }
      emit('update:visible', false);
    }
    if (stopped.value && !errors.value.length) {
      ElMessage.info('批量生成已停止');
    }
  })();
}

function abortAll() {
  stopped.value = true;
  try {
    store.stop();
  } catch {}
  // 进度已在服务端留档，刷新后可从断点续跑
}
</script>

<style scoped>
.batch-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
/* v1.4.107 D5：预计耗时提示 */
.eta-tip { font-size: 12px; color: #9ca3af; line-height: 1.6; }
.count-input {
  width: 100%;
}
.batch-running {
  display: flex;
  flex-direction: column;
  gap: 16px;
  align-items: stretch;
}
.err-tips {
  color: #ef4444;
  font-size: 13px;
}
</style>
