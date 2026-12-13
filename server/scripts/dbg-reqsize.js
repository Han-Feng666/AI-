// 实测：总管 r1 请求体在两态（精简 vs 完整文档）下的 token 量
import { managerSystemContext, pickManagerTools, MANAGER_CORE_TOOLS, getNeedsFullGuideModels } from '../src/routes.js';
import { getToolSchemas, schemasFor } from '../src/tools.js';

const MODEL = 'deepseek-flash';
const tok = (s) => Math.round(s.length / 1.4);

// 模拟书状态记忆（用户实际有书+档案，取中等偏大样本）
const fakeNovelCtx = '当前作品《测试书》：大纲约 2000 字设定摘要…'.repeat(30);
const fakeMem = '记忆档案：' + '作者偏好与剧情记忆条目。'.repeat(200);

for (const mode of ['compact(默认精简)', 'full_guide(needs_full_guide标记)']) {
  const compact = mode.startsWith('compact');
  const sys = managerSystemContext(1, { compactTools: compact });
  const tools = compact ? pickManagerTools('帮我写第三章') : getToolSchemas();
  const userMsg = '帮我构思第三章，主角进入遗迹';
  const history10 = Array.from({ length: 10 }, (_, i) => `第${i}轮对话内容约三百字。`.repeat(10)).join('\n');
  const total = tok(sys) + tok(JSON.stringify(tools)) + tok(history10) + tok(userMsg) + tok(fakeNovelCtx) + tok(fakeMem);
  console.log(`${mode}: 系统提示≈${tok(sys)} schema(${tools.length}工具)≈${tok(JSON.stringify(tools))} 历史10条≈${tok(history10)} 书状态+记忆≈${tok(fakeNovelCtx) + tok(fakeMem)} 总≈${total} tok`);
}
console.log('needs_full_guide 当前名单:', getNeedsFullGuideModels());
