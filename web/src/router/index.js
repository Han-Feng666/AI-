import { createRouter, createWebHistory } from 'vue-router';

const routes = [
  { path: '/', name: 'home', component: () => import('../views/Home.vue') },
  { path: '/novel/:id', name: 'editor', component: () => import('../views/Editor.vue') },
  { path: '/settings', name: 'settings', component: () => import('../views/Settings.vue') },
  // v1.4.137 参考库合并：风格库/知识库单页双 tab，旧地址跳转保持书签与站内旧链接可用
  { path: '/library', name: 'library', component: () => import('../views/ReferenceLibrary.vue') },
  { path: '/styles', redirect: (to) => ({ path: '/library', query: { tab: 'style', ...to.query } }) },
  { path: '/knowledge', redirect: (to) => ({ path: '/library', query: { tab: 'knowledge', ...to.query } }) },
  { path: '/ideas', name: 'ideas', component: () => import('../views/InspirationGenerator.vue') },
  { path: '/shared-characters', name: 'shared-characters', component: () => import('../views/SharedCharacters.vue') },
  { path: '/skills', name: 'skills', component: () => import('../views/SkillsLibrary.vue') },
  { path: '/market', name: 'market', component: () => import('../views/PluginMarket.vue') },
  { path: '/poison-rules', name: 'poison-rules', component: () => import('../views/PoisonRules.vue') }
];

const router = createRouter({
  history: createWebHistory(),
  routes
});

export default router;
