// v1.4.138 书城测试。
// 用户需求：添加书源即可在分类里挑书导入参考库（知识+文风双学），不用逐本搜索下载。
// 落地：Legado exploreUrl（发现规则）支持——分类清单 + 分类书单抓取（ruleExplore
// 与 ruleSearch 同构复用解析核心），导入复用 /import/source 整本管线（双学）。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  validateSource, parseExploreCategories, buildExploreRequest, exploreList
} from '../src/booksource.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const routesSrc = readFileSync(join(__dirname, '..', 'src', 'routes.js'), 'utf8');
const dbSrc = readFileSync(join(__dirname, '..', 'src', 'db.js'), 'utf8');
const apiSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'api', 'index.js'), 'utf8');
const storeSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'components', 'BookStore.vue'), 'utf8');
const refSrc = readFileSync(join(__dirname, '..', '..', 'web', 'src', 'views', 'ReferenceLibrary.vue'), 'utf8');

const EXPLORE_HTML = `<!doctype html><html><body>
<div class="grid">
  <div class="bookbox"><h4><a href="/book/9">仙逆</a></h4><span class="author">耳根</span><span class="kind">仙侠·完本</span><p class="intro">顺为凡，逆则仙。</p></div>
  <div class="bookbox"><h4><a href="/book/10">凡人修仙传</a></h4><span class="author">忘语</span><span class="kind">仙侠·完本</span><p class="intro">一个普通少年的修仙路。</p></div>
</div>
</body></html>`;

const LEGADO_EXPLORE_SOURCE = {
  bookSourceName: '书城测试源',
  bookSourceUrl: 'https://fake.test',
  searchUrl: 'https://fake.test/search?q={{key}}',
  exploreUrl: '玄幻::https://fake.test/sort/xuanhuan_{{page}}/\n仙侠::https://fake.test/sort/xianxia_{{page}}/',
  ruleSearch: { bookList: 'class.bookbox', name: 'tag.h4@tag.a@text', author: 'class.author@text', bookUrl: 'tag.h4@tag.a@href' },
  ruleExplore: {
    bookList: 'class.bookbox',
    name: 'tag.h4@tag.a@text',
    author: 'class.author@text',
    kind: 'class.kind@text',
    intro: 'class.intro@text',
    bookUrl: 'tag.h4@tag.a@href'
  },
  ruleToc: { chapterList: 'class.item', chapterName: 'tag.a@text', chapterUrl: 'tag.a@href' },
  ruleContent: { content: 'id.content@html' }
};

describe('v138: 书源 exploreUrl/ruleExplore 解析（可选字段）', () => {
  test('带发现规则的书源进 rules，不带的书源不受影响', () => {
    const s = validateSource(LEGADO_EXPLORE_SOURCE);
    assert.equal(s.exploreUrl, LEGADO_EXPLORE_SOURCE.exploreUrl);
    assert.ok(s.rules.ruleExplore, 'ruleExplore 应进 rules');
    assert.equal(s.rules.ruleExplore.bookList, 'class.bookbox');

    const plain = validateSource({
      bookSourceName: '纯搜索源', bookSourceUrl: 'https://x.test',
      searchUrl: 'https://x.test/s?key={{key}}',
      ruleSearch: { bookList: 'class.b', name: 'tag.a@text', bookUrl: 'tag.a@href' },
      ruleToc: { chapterList: 'class.i', chapterName: 'tag.a@text', chapterUrl: 'tag.a@href' },
      ruleContent: { content: 'id.c@html' }
    });
    assert.equal(plain.exploreUrl, '', '无 exploreUrl 的书源为空串');
    assert.ok(!plain.rules.ruleExplore, 'rules 不应带空 ruleExplore');
  });
});

describe('v138: parseExploreCategories（分类清单）', () => {
  test('「分类名::url」换行分隔解析，容忍空行与杂质', () => {
    const cats = parseExploreCategories('玄幻::https://x.test/a/{{page}}\n\n都市::https://x.test/b\n坏行没有分隔符::\n::https://x.test/no-title');
    assert.equal(cats.length, 2);
    assert.equal(cats[0].title, '玄幻');
    assert.equal(cats[0].url, 'https://x.test/a/{{page}}');
    assert.equal(cats[1].title, '都市');
    assert.equal(parseExploreCategories('').length, 0);
  });
});

describe('v138: buildExploreRequest（{{page}} 占位与 JSON 选项）', () => {
  test('页码替换 {{page}}', () => {
    const r = buildExploreRequest('https://x.test/sort/xuanhuan_{{page}}/', 3);
    assert.equal(r.url, 'https://x.test/sort/xuanhuan_3/');
  });
  test('JSON 请求选项剥离：charset/method/body 均生效', () => {
    const r = buildExploreRequest('https://x.test/api,{"method":"POST","charset":"gbk","body":"page={{page}}"}', 2);
    assert.equal(r.url, 'https://x.test/api');
    assert.equal(r.init.method, 'POST');
    assert.equal(r.init.body, 'page=2');
    assert.equal(r.charset, 'gbk');
  });
  test('无 {{page}} 时 URL 原样（不支持翻页的分类不报错）', () => {
    const r = buildExploreRequest('https://x.test/all', 1);
    assert.equal(r.url, 'https://x.test/all');
    assert.equal(r.init.method, 'GET');
  });
});

describe('v138: exploreList（分类书单抓取，ruleExplore 与 ruleSearch 同构）', () => {
  test('HTML 分类页解析书单并绝对化链接', async () => {
    const s = validateSource(LEGADO_EXPLORE_SOURCE);
    let requestedUrl = '';
    const fetchImpl = async (url) => {
      requestedUrl = String(url);
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(EXPLORE_HTML, 'utf-8') };
    };
    const { books, page } = await exploreList(s, 'https://fake.test/sort/xianxia_2/', 2, fetchImpl);
    assert.equal(page, 2);
    assert.ok(requestedUrl.includes('/sort/xianxia_2/'), '请求应携带页号替换后的地址');
    assert.equal(books.length, 2);
    assert.equal(books[0].name, '仙逆');
    assert.equal(books[0].author, '耳根');
    assert.equal(books[0].kind, '仙侠·完本');
    assert.ok(books[0].bookUrl.startsWith('https://fake.test/book/9'), '相对链接应绝对化');
    assert.ok(books[1].intro.includes('普通少年'));
  });
  test('解析为空时抛 BookSourceError', async () => {
    const s = validateSource(LEGADO_EXPLORE_SOURCE);
    const fetchImpl = async () => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from('<html><body>空页</body></html>', 'utf-8') });
    await assert.rejects(
      () => exploreList(s, 'https://fake.test/sort/x/', 1, fetchImpl),
      (e) => e.message.includes('解析为空')
    );
  });
});

describe('v138: 服务端路由与持久化', () => {
  test('书城两路由注册（分类清单 + 分类书单）', () => {
    assert.ok(routesSrc.includes("router.post('/sources/:id/explore',"), '须有分类清单路由');
    assert.ok(routesSrc.includes("router.post('/sources/:id/explore/list'"), '须有分类书单路由');
    assert.ok(routesSrc.includes('parseExploreCategories(src.exploreUrl)'), '分类清单须解析 exploreUrl');
    assert.ok(routesSrc.includes('await exploreList(src,'), '书单须走 exploreList');
    assert.ok(routesSrc.includes('Math.max(1, Math.min(500, Number(page) || 1))'), '页码须夹在 1-500 防呆');
    // 无 explore 能力的书源给出明确提示（不出现在书城）
    assert.ok(routesSrc.includes('该书源没有分类浏览能力'), '无 exploreUrl 须明确提示');
  });
  test('explore_url 落库（INSERT/UPDATE + 读取回显）', () => {
    assert.ok(dbSrc.includes("ensureColumn('book_sources', 'explore_url'"), 'book_sources 须有 explore_url 列迁移');
    assert.ok(routesSrc.includes('INSERT INTO book_sources (name, source_url, search_url, explore_url, rules_json'), 'INSERT 须写 explore_url');
    assert.ok(routesSrc.includes('explore_url = excluded.explore_url'), '冲突更新须同步 explore_url');
    assert.ok(routesSrc.includes('exploreUrl: row.explore_url'), 'sourceRowToItem 须回显 exploreUrl');
  });
});

describe('v138: 前端书城', () => {
  test('参考库第三个 tab「书城」+ api 两方法', () => {
    assert.ok(refSrc.includes('label="书城"'), '参考库须有书城 tab');
    assert.ok(refSrc.includes('import BookStore'), '参考库须引入书城组件');
    assert.ok(refSrc.includes("'store'"), 'tab 名 store 须进 query 同步白名单');
    assert.ok(apiSrc.includes('exploreCategories: (sourceId)'), 'api 须有分类清单方法');
    assert.ok(apiSrc.includes('exploreBooks: (sourceId, url, page)'), 'api 须有分类书单方法');
  });
  test('书城导入固定双学（target knowledge）+ 进度可见', () => {
    assert.ok(storeSrc.includes("target: 'knowledge'"), '书城导入固定知识库目标（自动双学生成风格）');
    assert.ok(storeSrc.includes('FanqieBatchBar'), '书城须挂导入任务进度条');
    assert.ok(storeSrc.includes('exploreSources'), '书源下拉须过滤有 exploreUrl 的源');
    assert.ok(storeSrc.includes('知识库与文风库一起产出'), '成功提示须说明双学');
    assert.ok(storeSrc.includes('BookSourceDialog'), '须保留书源管理入口（添加书源）');
  });
});
