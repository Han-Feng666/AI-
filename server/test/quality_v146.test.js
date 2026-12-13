import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateSource, evalJsonPath, searchBook, exploreList, BookSourceError
} from '../src/booksource.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bsSrc = readFileSync(join(__dirname, '..', 'src', 'booksource.js'), 'utf8');

// 用户实报：书源在 Legado（阅读 3.0）里可搜索，本软件导入后搜不到书。
// 根因是三处真实世界规则语法引擎不支持，逐项回归：
// 1) @json: 前缀规则   2) searchUrl 相对路径   3) bookList && 拼接

const JSON_SEARCH = JSON.stringify({
  code: 0,
  data: { books: [
    { title: 'JSON书甲', author: 'J甲', url: '/api/book/1' },
    { title: 'JSON书乙', author: 'J乙', url: '/api/book/2' }
  ] }
});

const HTML_SEARCH = `<!doctype html><html><body>
<div class="hot"><div class="bookbox"><h3><a href="/book/1">热门书A</a></h3></div>
<div class="bookbox"><h3><a href="/book/2">热门书B</a></h3></div></div>
<div class="new"><div class="bookbox"><h3><a href="/book/3">新书C</a></h3></div>
<div class="bookbox"><h3><a href="/book/4">新书D</a></h3></div></div>
</body></html>`;

const mkHtmlSource = (searchUrl) => validateSource({
  bookSourceName: 't', bookSourceUrl: 'https://site.test', searchUrl,
  ruleSearch: {
    bookList: 'class.hot.0@class.bookbox&&class.new.0@class.bookbox',
    name: 'tag.h3@tag.a@text',
    bookUrl: 'tag.h3@tag.a@href'
  },
  ruleToc: { chapterList: 'class.item', chapterName: 'tag.a@text', chapterUrl: 'tag.a@href' },
  ruleContent: { content: 'id.content' }
});

const mkJsonSource = (searchUrl) => validateSource({
  bookSourceName: 'j', bookSourceUrl: 'https://api.test', searchUrl,
  ruleSearch: {
    bookList: '@json:$.data.books[*]',
    name: '@json:$.title',
    bookUrl: '@json:$.url',
    author: '@json:$.author'
  },
  ruleToc: { chapterList: '$.list', chapterName: '$.name', chapterUrl: '$.url' },
  ruleContent: { content: '$.content' }
});

const fetchImpl = async (url) => {
  const u = String(url);
  const body = u.includes('/api') ? JSON_SEARCH : HTML_SEARCH;
  return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(body, 'utf-8') };
};

test('v1.4.146 @json: 前缀规则可求值（JSON API 源不再解析为空）', async () => {
  const { results } = await searchBook(mkJsonSource('https://api.test/s?q={{key}}'), '模拟', fetchImpl);
  assert.equal(results.length, 2, '@json: 前缀列表规则应解析出 2 本');
  assert.equal(results[0].name, 'JSON书甲');
  assert.equal(results[0].bookUrl, 'https://api.test/api/book/1');
});

test('v1.4.146 searchUrl 相对路径按书源主页解析（不再报 Failed to parse URL）', async () => {
  // 旧实现把 /s?q=... 直接喂给 fetch，抛 "站点请求失败: Failed to parse URL from /s?q=..."
  const { results } = await searchBook(mkHtmlSource('/s?q={{key}}'), '模拟', fetchImpl);
  assert.equal(results.length, 4);
  assert.equal(results[0].bookUrl, 'https://site.test/book/1');
});

test('v1.4.146 bookList && 拼接语义：两段列表合并（不再只取第一段）', async () => {
  const { results } = await searchBook(mkHtmlSource('https://site.test/s?q={{key}}'), '模拟', fetchImpl);
  assert.deepEqual(results.map((r) => r.name), ['热门书A', '热门书B', '新书C', '新书D']);
});

test('v1.4.146 evalJsonPath 剥离 @json: 前缀（大小写不敏感）', () => {
  const obj = { data: { list: [{ t: 'a' }, { t: 'b' }] } };
  assert.deepEqual(evalJsonPath(obj, '@json:$.data.list[*].t'), ['a', 'b']);
  assert.deepEqual(evalJsonPath(obj, '@JSON:$.data.list[0].t'), ['a']);
  assert.deepEqual(evalJsonPath(obj, '$.data.list[*].t'), ['a', 'b'], '无前缀路径不受影响');
});

test('v1.4.146 exploreList 分类地址相对路径同样按书源主页解析', async () => {
  const src = mkHtmlSource('https://site.test/s?q={{key}}');
  src.rules.ruleExplore = {
    bookList: 'class.hot.0@class.bookbox&&class.new.0@class.bookbox',
    name: 'tag.h3@tag.a@text',
    bookUrl: 'tag.h3@tag.a@href'
  };
  const { books } = await exploreList(src, '/cat/1.html', 1, fetchImpl);
  assert.equal(books.length, 4);
  assert.equal(books[3].bookUrl, 'https://site.test/book/4');
});

test('v1.4.146 结构断言：三处修复必须存在于 booksource.js 源码', () => {
  assert.ok(bsSrc.includes("replace(/^@json:\\s*/i, '')"), 'evalJsonPath 必须剥离 @json: 前缀');
  assert.ok(bsSrc.includes('const reqUrl = resolveUrl(url, source.sourceUrl);'), 'searchBook 必须把 searchUrl 解析到书源主页');
  assert.ok((bsSrc.match(/const reqUrl = resolveUrl\(url, source\.sourceUrl\);/g) || []).length >= 2, 'searchBook 与 exploreList 两处都要解析相对路径');
  assert.ok(bsSrc.includes("branch.split('&&')"), 'evalList 必须处理 && 拼接的每一段');
});
