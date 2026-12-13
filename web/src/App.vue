<script setup>
import { ref, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { useSettingsStore } from './stores/settings';
import ChatPanel from './components/ChatPanel.vue';

const route = useRoute();
const settings = useSettingsStore();

const isDark = ref(false);
// v1.4.151 全局总管：聊天从编辑页右栏迁出为全局抽屉——书架/灵感页/设置页都能直接
// 和总管聊（先聊想法完善、再生成灵感/方案的闭环第一步不再依赖已有书籍）
const managerOpen = ref(false);

function applyDark(dark) {
  isDark.value = dark;
  document.documentElement.classList.toggle('dark', dark);
  localStorage.setItem('novel_studio_theme', dark ? 'dark' : 'light');
}

function toggleTheme() {
  applyDark(!isDark.value);
}

onMounted(() => {
  if (!settings.loaded) settings.load();
  applyDark(localStorage.getItem('novel_studio_theme') === 'dark');
});
</script>

<template>
  <el-config-provider>
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <el-icon :size="26"><MagicStick /></el-icon>
          <div class="brand-text">
            <div class="brand-name">AI 小说工坊</div>
            <div class="brand-sub">智能创作引擎</div>
          </div>
        </div>
        <el-menu
          :default-active="route.path"
          router
          class="nav-menu"
        >
          <el-menu-item index="/">
            <el-icon><Collection /></el-icon>
            <span>我的书架</span>
          </el-menu-item>
          <el-menu-item index="/settings">
            <el-icon><Setting /></el-icon>
            <span>设置</span>
          </el-menu-item>
          <el-menu-item index="/library">
            <el-icon><Reading /></el-icon>
            <span>参考库</span>
          </el-menu-item>
          <el-menu-item index="/skills">
            <el-icon><Lightning /></el-icon>
            <span>技能库</span>
          </el-menu-item>
          <el-menu-item index="/market">
            <el-icon><Goods /></el-icon>
            <span>插件市场</span>
          </el-menu-item>
          <el-menu-item index="/poison-rules">
            <el-icon><CircleCloseFilled /></el-icon>
            <span>毒点规则</span>
          </el-menu-item>
        </el-menu>
        <div class="sidebar-footer">
          <el-button class="manager-btn" @click="managerOpen = true">
            <el-icon><ChatDotRound /></el-icon>
            <span>AI 总管</span>
          </el-button>
          <el-button link class="theme-toggle" @click="toggleTheme">
            <el-icon><Moon v-if="!isDark" /><Sunny v-else /></el-icon>
            <span>{{ isDark ? '浅色模式' : '深色模式' }}</span>
          </el-button>
          <el-tag :type="settings.isConfigured ? 'success' : 'danger'" effect="plain" size="small" round>
            {{ settings.isConfigured ? '模型已连接' : '未配置模型' }}
          </el-tag>
        </div>
      </aside>
      <main class="main">
        <router-view v-slot="{ Component }">
          <keep-alive :include="['InspirationGenerator']">
            <component :is="Component" />
          </keep-alive>
        </router-view>
      </main>

      <!-- v1.4.151 全局总管抽屉：所有页面可聊（没书时走全局消息流，进书后带书上下文） -->
      <el-drawer v-model="managerOpen" title="AI 总管" direction="rtl" size="440px" :with-header="false" :z-index="2000" class="manager-drawer">
        <ChatPanel />
      </el-drawer>
    </div>
  </el-config-provider>
</template>

<style scoped>
.app-shell {
  display: flex;
  height: 100vh;
  overflow: hidden;
}
.sidebar {
  width: 220px;
  flex-shrink: 0;
  background: linear-gradient(180deg, #1e1b4b 0%, #312e81 100%);
  display: flex;
  flex-direction: column;
  color: #fff;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 22px 20px 18px;
}
.brand-name { font-size: 18px; font-weight: 700; letter-spacing: 1px; }
.brand-sub { font-size: 11px; color: #a5b4fc; margin-top: 2px; }
.nav-menu {
  flex: 1;
  border-right: none;
  background: transparent;
  padding: 0 10px;
}
.nav-menu :deep(.el-menu-item) {
  color: #c7d2fe;
  border-radius: 8px;
  margin-bottom: 4px;
}
.nav-menu :deep(.el-menu-item:hover) { background: rgba(255,255,255,0.08); color: #fff; }
.nav-menu :deep(.el-menu-item.is-active) {
  background: rgba(255,255,255,0.16);
  color: #fff;
}
.sidebar-footer {
  padding: 16px 20px;
  border-top: 1px solid rgba(255,255,255,0.12);
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}
.manager-btn {
  width: 100%;
  justify-content: flex-start;
  gap: 8px;
  background: rgba(255,255,255,0.12);
  border: 1px solid rgba(255,255,255,0.18);
  color: #e0e7ff;
  border-radius: 8px;
  height: 36px;
  padding: 0 14px;
  font-size: 13px;
}
.manager-btn:hover {
  background: rgba(255,255,255,0.2);
  color: #fff;
}
:global(.manager-drawer .el-drawer__body) {
  padding: 0;
  display: flex;
  flex-direction: column;
}
:global(.manager-drawer .chat-panel) {
  flex: 1;
  min-height: 0;
}
.theme-toggle {
  color: #c7d2fe;
  font-size: 12px;
  padding: 0;
}
.theme-toggle:hover { color: #fff; }
.main {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}
</style>
