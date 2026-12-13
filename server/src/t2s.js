// v1.4.154（用户实报"下载的小说有些是繁体字"）：繁简统一治理。
// 繁体源文本的三类实害：①隔离名单是繁体人名，扫简体生成文本扫不中（隔离失效）；
// ②繁体片段/范文注入生成 prompt，正文文风被传染混入繁体字；③知识采样按精确
// 字符串匹配，繁简互查落空。策略：入库侧转换（新库干净）+ 读取出口转换
// （存量繁体书同治），大模型分析提炼本身双向通读无需处理。
//
// v1.4.157（用户实报"更新 1.4.154 后软件打不开"）：原实现顶层 ESM import
// opencc-js——补丁只打包代码不带 node_modules，用户机器缺包时启动即崩
// （ERR_MODULE_NOT_FOUND，内置服务 code=1）。改为 createRequire 惰性同步
// 加载：①首次转换时才 require，启动零依赖；②缺包时静默降级返回原文（软件
// 照常启动，转换功能退化为原文）；补丁器同时会把 opencc-js 字典包打进补丁。
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);

let converter = null;
let loadFailed = false;

// 惰性单例：首次调用时加载 opencc-js 并构建转换器（繁体 → 大陆简体，含用词转换）
function getConverter() {
  if (loadFailed) return null;
  if (!converter) {
    try {
      const OpenCC = req('opencc-js');
      converter = OpenCC.Converter({ from: 't', to: 'cn' });
    } catch {
      // 缺包/加载失败：标记后不再重试，全程降级为原文透传
      loadFailed = true;
      return null;
    }
  }
  return converter;
}

// 繁体转简体（非字符串原样返回；opencc-js 缺失或转换失败时静默返回原文，不阻塞业务）
export function toSimplified(text) {
  if (typeof text !== 'string' || !text) return text;
  try {
    const cvt = getConverter();
    if (!cvt) return text;
    return cvt(text);
  } catch {
    return text;
  }
}
