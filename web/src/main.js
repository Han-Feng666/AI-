import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import * as Icons from '@element-plus/icons-vue';
import App from './App.vue';
import router from './router';
import './assets/global.css';
import './assets/dark.css';

// v1.5.10（卡顿治理）：渲染层高频 console 警告会经 Electron 主进程逐条同步写盘
// （render.log）造成窗口周期性卡顿，源头直接静默。ResizeObserver loop 警告是
// Element Plus 应用最高频的刷屏源（布局抖动时每帧一条）
{
  const SILENT = [/ResizeObserver loop (completed|limit exceeded)/];
  const wrap = (orig, tag) => (...args) => {
    const first = args[0];
    if (typeof first === 'string' && SILENT.some((re) => re.test(first))) return;
    orig(...args);
  };
  console.error = wrap(console.error.bind(console), 'error');
  console.warn = wrap(console.warn.bind(console), 'warn');
}

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.use(ElementPlus, { locale: zhCn });
for (const [name, comp] of Object.entries(Icons)) {
  app.component(name, comp);
}
app.mount('#app');
