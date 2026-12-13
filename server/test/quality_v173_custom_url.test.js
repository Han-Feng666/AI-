import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// v1.5.9（用户实报"模型接入没有自定义 AI 接入口，接入不了我的大模型"）：主配置
// 「模型接入」卡只有服务商下拉+API Key+模型名——选「自定义 (OpenAI 兼容)」时
// baseUrl 被填成空串，界面上没有任何地方能填服务地址（多模型对话框里才有，
// 主配置缺失），点保存直接被"请填写 API Base URL"卡死。修复：主配置补 Base URL
// 输入框；custom 服务商免强制 Key（本地 vllm / LM Studio / 无鉴权中转没有 Key）。

const settingsVueSrc = readFileSync(new URL('../../web/src/views/Settings.vue', import.meta.url), 'utf8');

test('v173: 主配置「模型接入」卡有 Base URL 输入框', () => {
  const cardIdx = settingsVueSrc.indexOf('card-title">模型接入');
  assert.ok(cardIdx > 0, '模型接入卡存在');
  const cardEnd = settingsVueSrc.indexOf('多模型同时启用');
  const card = settingsVueSrc.slice(cardIdx, cardEnd);
  assert.ok(/v-model="store\.llm_config\.baseUrl"/.test(card), '卡内有 Base URL 输入框（此前缺失导致自定义模型无法填地址）');
  assert.ok(/API Base URL/.test(card), '表单项标签为 API Base URL');
  // 输入即自动拉取模型列表
  assert.ok(/@input="scheduleAutoFetch"/.test(card), '地址输入联动自动拉取');
});

test('v173: 自定义服务商免强制 Key（本地/无鉴权服务可接入）', () => {
  assert.ok(/provider !== 'ollama' && store\.llm_config\.provider !== 'custom'/.test(settingsVueSrc), 'needKey 对 custom 放行');
});

test('v173: 预设列表保留自定义 (OpenAI 兼容) 选项', () => {
  assert.ok(/value: 'custom', name: '自定义 \(OpenAI 兼容\)'/.test(settingsVueSrc), 'custom 预设存在');
});
