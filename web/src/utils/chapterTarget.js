// v1.4.152（用户实报"每本书固定 20 章，只能手动加"）：建书时从灵感/聊天种子
// 里提取作者定下的目标章数（"写一部两千章的超长篇""规划1200章"），
// 提不到才回落默认 20。总管工具 target_chapters 缺省时同样用这里兜底。
const CN_DIGITS = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_UNITS = { 千: 1000, 百: 100, 十: 10 };

function parseCnNumber(str) {
  let total = 0;
  let current = 0;
  let has = false;
  for (const ch of String(str || '')) {
    if (CN_DIGITS[ch] != null) { current = CN_DIGITS[ch]; has = true; }
    else if (CN_UNITS[ch]) { total += (current || 1) * CN_UNITS[ch]; current = 0; has = true; }
    else break;
  }
  return has ? total + current : null;
}

// 提取目标章数：阿拉伯数字（1200章 / 写到2000章）或中文数字（一千二百章 / 两千章）。
// "第3章""前5章"这类序号（<5）不算目标；每章字数（3000字）不会误匹配（字≠章）
export function extractChapterTarget(...texts) {
  const s = texts.filter(Boolean).join(' ');
  if (!s) return null;
  let m = s.match(/(\d{1,4})\s*[多几余]?章/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 5 && n <= 10000) return Math.min(2000, Math.max(1, n));
  }
  m = s.match(/([一二两三四五六七八九十百千]{1,12})\s*[多几余]?章/);
  if (m) {
    const n = parseCnNumber(m[1]);
    if (n && n >= 5 && n <= 10000) return Math.min(2000, Math.max(1, n));
  }
  return null;
}
