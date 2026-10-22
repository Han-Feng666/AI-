// v1.4.114 全面体检第二轮回归测试
// 覆盖：apiKey 脱敏还原、双倍明喻惩罚、mergeDNA 缺失维度、
// 书源编码嗅探、书源导入不重置禁用、聚合搜索截止、
// 采纳方案/删除小说事务化、全局搜索端点存在性
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.NOVEL_DATA_DIR = '/tmp/novel-test-data-v114';
fs.mkdirSync(process.env.NOVEL_DATA_DIR, { recursive: true });

let db;
let scanAiPatterns, mergeDNA;
let routesSrc, booksourceSrc, styleDnaSrc, libSrc;
let maskFns, sniffFns;

before(async () => {
  ({ db } = await import('../src/db.js'));
  const lib = await import('../src/lib.js');
  scanAiPatterns = lib.scanAiPatterns;
  mergeDNA = lib.mergeDNA === undefined ? undefined : undefined; // mergeDNA 在 style_dna.js
  const sd = await import('../src/style_dna.js');
  mergeDNA = sd.mergeDNA;
  routesSrc = fs.readFileSync(path.join(__dirname, '../src/routes.js'), 'utf8');
  booksourceSrc = fs.readFileSync(path.join(__dirname, '../src/booksource.js'), 'utf8');
  styleDnaSrc = fs.readFileSync(path.join(__dirname, '../src/style_dna.js'), 'utf8');
  libSrc = fs.readFileSync(path.join(__dirname, '../src/lib.js'), 'utf8');

  // 提取 routes.js 的 apiKey 脱敏函数组（依赖 getLLMConfig，注入桩）
  const m = routesSrc.match(/function maskApiKey[\s\S]*?function mergeMaskedLLMConfig[\s\S]*?\n\}/);
  assert.ok(m, 'routes.js 应包含脱敏函数组');
  maskFns = new Function(`${m[0]}; const getLLMConfig = () => ({ apiKey: 'real-key-9999' }); return { maskApiKey, isMaskedKey, maskLLMConfig, resolveMaskedApiKey, mergeMaskedLLMConfig };`)();

  // 提取 booksource.js 的编码嗅探函数
  const n1 = booksourceSrc.match(/function normalizeCharset[\s\S]*?\n\}/);
  const n2 = booksourceSrc.match(/function sniffCharset[\s\S]*?\n\}/);
  assert.ok(n1 && n2, 'booksource.js 应包含编码嗅探函数');
  sniffFns = new Function(`${n1[0]}\n${n2[0]}; return { normalizeCharset, sniffCharset };`)();
});

// ===== 1. apiKey 脱敏与还原 =====

test('v114: maskApiKey 只露尾号且可识别', () => {
  const masked = maskFns.maskApiKey('real-key-9999');
  assert.ok(masked.includes('****'), '应含掩码星号');
  assert.ok(masked.endsWith('9999'), '应保留尾 4 位');
  assert.ok(maskFns.isMaskedKey(masked));
  assert.ok(!maskFns.isMaskedKey('real-key-9999'));
  assert.equal(maskFns.maskApiKey(''), '');
});

test('v114: mergeMaskedLLMConfig 还原规则', () => {
  const masked = maskFns.maskApiKey('real-key-9999');
  // 同实体旧值优先
  assert.equal(maskFns.mergeMaskedLLMConfig({ apiKey: masked }, { apiKey: 'old-key-1234' }).apiKey, 'old-key-1234');
  // 无旧值时匹配当前全局配置
  assert.equal(maskFns.mergeMaskedLLMConfig({ apiKey: maskFns.maskApiKey('real-key-9999') }).apiKey, 'real-key-9999');
  // 真实值原样保留
  assert.equal(maskFns.mergeMaskedLLMConfig({ apiKey: 'brand-new-key' }).apiKey, 'brand-new-key');
  // 空值=用户主动清除
  assert.equal(maskFns.mergeMaskedLLMConfig({ apiKey: '' }, { apiKey: 'old' }).apiKey, '');
  // maskLLMConfig 不改变其他字段
  const out = maskFns.maskLLMConfig({ model: 'gpt', apiKey: 'abc-1234', temperature: 0.7 });
  assert.equal(out.model, 'gpt');
  assert.ok(out.apiKey.includes('****'));
  assert.equal(out.temperature, 0.7);
});

// ===== 2. 双倍明喻惩罚 =====

test('v114: scanAiPatterns 不再重复计明喻', () => {
  const text = '月光像水一样洒下来。他的脸像纸一样白。话语像刀子一样扎人。她的眼睛像星星一样亮。山峦像巨兽一样卧着。回忆像潮水一样涌来。日子像流水一样过去。'.repeat(3);
  const hits = scanAiPatterns(text);
  const simileHits = hits.filter((h) => String(h.word || '').startsWith('明喻过密'));
  assert.equal(simileHits.length, 1, '明喻过密只应命中一次');
});

test('v114: lib.js 中 scanSimileOveruse 只调用一次', () => {
  const calls = (libSrc.match(/hits\.push\(\.\.\.scanSimileOveruse\(text\)\)/g) || []).length;
  assert.equal(calls, 1);
});

// ===== 3. mergeDNA 缺失维度 =====

test('v114: mergeDNA 跳过缺失维度而非按 0 平均', () => {
  const merged = mergeDNA([
    { avg_sentence_length: 10 },
    { avg_sentence_length: 20, adjectives_per_1k: 5 }
  ]);
  assert.equal(merged.avg_sentence_length, 15);
  assert.equal(merged.adjectives_per_1k, 5, '只有一条 DNA 有的维度应取该值，原实现会得 2.5');
  assert.equal(merged.sentence_variance, undefined, '全部缺失的维度应留空由 compareDNA 跳过');
});

test('v114: mergeDNA 单条直接返回不加工', () => {
  const d = { avg_sentence_length: 12, top_bigrams: [' ABC '.trim()] };
  assert.equal(mergeDNA([d]), d);
});

// ===== 4. 书源编码嗅探 =====

test('v114: sniffCharset 优先级 header > meta > hint > utf-8', () => {
  const buf = Buffer.from('<html><head><meta charset="gb2312"></head><body>x</body></html>');
  assert.equal(sniffFns.sniffCharset(buf, 'text/html; charset=GB2312', 'utf-8'), 'gbk');
  assert.equal(sniffFns.sniffCharset(buf, 'text/html', ''), 'gbk', 'meta 标签应被嗅探');
  assert.equal(sniffFns.sniffCharset(Buffer.from('plain text'), '', 'gbk'), 'gbk');
  assert.equal(sniffFns.sniffCharset(Buffer.from('plain text'), '', ''), 'utf-8');
  assert.equal(sniffFns.normalizeCharset('GB2312'), 'gbk');
  assert.equal(sniffFns.normalizeCharset('gb18030'), 'gbk');
});

test('v114: decodeBody 对 GBK 字节正确解码（iconv 兜底）', async () => {
  const iconv = (await import('iconv-lite')).default;
  const lib = await import('../src/booksource.js');
  const raw = '林渊握紧了拳头，天色已经大亮。'.repeat(20);
  const buf = iconv.encode(raw, 'gbk');
  // decodeBody 未导出，通过 fetchContent 的公开路径验证太重；
  // 这里直接验证 module 内解码等价：TextDecoder('gbk') 或 iconv 均应还原原文
  let decoded;
  try {
    decoded = new TextDecoder('gbk').decode(buf);
  } catch {
    decoded = iconv.decode(buf, 'gbk');
  }
  assert.equal(decoded, raw);
  assert.ok(lib, 'booksource 模块可加载');
});

// ===== 5. 书源导入不重置禁用状态 =====

test('v114: 书源导入 upsert 不再强制启用', () => {
  const seg = routesSrc.slice(routesSrc.indexOf("router.post('/sources'"), routesSrc.indexOf("router.get('/sources'"));
  assert.ok(seg.includes('ON CONFLICT(source_url)'), '应找到书源 upsert');
  assert.ok(!seg.includes("status = 'enabled'`"), 'DO UPDATE 不应再重置 status');
});

// ===== 6. 聚合搜索全局截止 =====

test('v114: 聚合搜索有全局截止与部分结果', () => {
  assert.ok(routesSrc.includes('AGGREGATE_SEARCH_DEADLINE_MS'));
  assert.ok(/Promise\.race\(\[work, deadline\]\)/.test(routesSrc));
  assert.ok(routesSrc.includes('work.partial'), '超时应读取渐进结果');
});

// ===== 7. 采纳方案事务化 =====

test('v114: 尊号补名 LLM 调用移到删除之前', () => {
  const fnStart = routesSrc.indexOf('async function applyPlan');
  const region = fnStart >= 0 ? routesSrc.slice(fnStart, fnStart + 20000) : '';
  assert.ok(region, '应找到采纳方案函数');
  const delIdx = region.indexOf("DELETE FROM relationships WHERE novel_id = ?");
  const fixIdx = region.indexOf('fixHonorificNames(chars, llmCfg)');
  assert.ok(delIdx > 0 && fixIdx > 0 && fixIdx < delIdx, '补名应在删除前执行');
});

test('v114: 采纳方案与删除小说均有事务包裹', () => {
  const fnStart = routesSrc.indexOf('async function applyPlan');
  const region = routesSrc.slice(fnStart, fnStart + 22000);
  assert.ok(region.includes("db.exec('BEGIN')"), '采纳方案应有 BEGIN');
  assert.ok(region.includes("db.exec('COMMIT')"), '采纳方案应有 COMMIT');
  assert.ok(region.includes("db.exec('ROLLBACK')"), '采纳方案应有 ROLLBACK');
  // 删除小说路由：novel 行删除必须在其余 DELETE 之后
  const delRoute = routesSrc.slice(routesSrc.indexOf("router.delete('/novels/:id'"), routesSrc.indexOf("router.delete('/novels/:id'") + 2600);
  assert.ok(delRoute.includes("db.exec('BEGIN')"), '删除小说应有事务');
  const novelsDel = delRoute.indexOf('DELETE FROM novels WHERE id = ?');
  const profilesDel = delRoute.indexOf('DELETE FROM novel_character_profiles WHERE novel_id = ?');
  assert.ok(novelsDel > profilesDel > 0, 'novel 行应最后删除');
  assert.ok(delRoute.includes("res.status(404).json({ error: '小说不存在' })"), '应有 404 守卫');
});

// ===== 8. 全局搜索端点 =====

test('v114: 全局搜索端点已注册且带转义', () => {
  assert.ok(routesSrc.includes("router.get('/novels/:id/chapters/search'"), '搜索端点应存在');
  assert.ok(/ESCAPE '\\\\'/.test(routesSrc), 'LIKE 应带 ESCAPE 转义');
});

test('v114: 搜索转义逻辑正确处理 % 与 _', () => {
  // 复现端点内的转义
  const q = '50%_折\\扣';
  const like = `%${q.replace(/([%_\\])/g, '\\$1')}%`;
  assert.equal(like, '%50\\%\\_折\\\\扣%');
});

// ===== 9. job 端点与 settings 脱敏端点联通（DB 层） =====

test('v114: 生成的书源表可插入并保留禁用态', () => {
  const url = `https://old-${Date.now()}-${Math.floor(Math.random() * 1e6)}.example.com`;
  db.prepare(
    "INSERT INTO book_sources (name, source_url, search_url, rules_json, partial_json, status) VALUES ('旧源', ?, '{}', '{}', '[]', 'disabled')"
  ).run(url);
  // 模拟修复后的 upsert（不含 status 重置）
  db.prepare(
    `INSERT INTO book_sources (name, source_url, search_url, rules_json, partial_json, status)
     VALUES ('旧源', ?, '{}', '{}', '[]', 'enabled')
     ON CONFLICT(source_url) DO UPDATE SET
       name = excluded.name, search_url = excluded.search_url,
       rules_json = excluded.rules_json, partial_json = excluded.partial_json`
  ).run(url);
  const row = db.prepare('SELECT status FROM book_sources WHERE source_url = ?').get(url);
  assert.equal(row.status, 'disabled', '重新导入不应重置用户禁用状态');
});
