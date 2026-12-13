import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v1.5.8（用户实报"本地部署了小模型，想导入但没有地方填地址"）：离线模式卡
// Ollama 层此前只有"检测"按钮写死 localhost:11434，Ollama 装在别的机器/
// 非默认端口的用户没有任何地方填地址。修复：地址输入行 + 保存端点 +
// 状态回显 savedUrl（available=false 时 url 为空，靠它回显用户地址）。

const routesSrc = readFileSync(new URL('../src/routes.js', import.meta.url), 'utf8');
const llmLocalSrc = readFileSync(new URL('../src/local_llm.js', import.meta.url), 'utf8');
const settingsVueSrc = readFileSync(new URL('../../web/src/views/Settings.vue', import.meta.url), 'utf8');
const apiSrc = readFileSync(new URL('../../web/src/api/index.js', import.meta.url), 'utf8');

test('v172: Ollama 自定义地址端点（保存+校验+保存后立即探测）', () => {
  const idx = routesSrc.indexOf("router.post('/local-model/ollama/url'");
  assert.ok(idx > 0, '/local-model/ollama/url 端点存在');
  const seg = routesSrc.slice(idx, idx + 700);
  assert.ok(/setSetting\('ollama_url', url\)/.test(seg), '保存 ollama_url 设置项');
  assert.ok(/!\/\^https\?:\\\/\\\/\//.test(seg) || /需以 http: \/ https: 开头/.test(seg), '校验 http(s) 前缀');
  assert.ok(/await detectOllama\(\)/.test(seg), '保存后立即用保存的地址探测');
  assert.ok(/savedUrl: url/.test(seg), '响应携带 savedUrl（前端回显用户填的地址）');
});

test('v172: detectOllama 优先用已保存地址探测', () => {
  assert.ok(/const urls = \[savedUrl, OLLAMA_DEFAULT_URL/.test(llmLocalSrc), 'savedUrl 在探测列表第一位');
  const idx = llmLocalSrc.indexOf('savedUrl: getSetting');
  assert.ok(idx > 0, 'getLocalModelStatus 返回 savedUrl（available=false 时回显用户地址）');
});

test('v172: 前端离线模式卡有地址输入行', () => {
  assert.ok(/setOllamaUrl/.test(apiSrc), 'api 定义 setOllamaUrl');
  assert.ok(/v-model="ollamaUrl"/.test(settingsVueSrc), '地址输入框绑定 ollamaUrl');
  assert.ok(/saveOllamaUrl/.test(settingsVueSrc), '保存并检测函数存在');
  assert.ok(/ollama\?\.savedUrl/.test(settingsVueSrc), '地址回显优先用 savedUrl');
  assert.ok(/vLLM \/ LM Studio/.test(settingsVueSrc), '检测失败提示引导非 Ollama 服务走模型接入');
});
