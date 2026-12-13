# Plugin Market（插件市场）

Feature Name: plugin-market
Updated: 2026-11-23

## Description

为 AI 小说工坊桌面版新增插件市场体系：多市场源管理（GitHub 仓库 / 静态 URL）、四类插件（写作技能 / 文风包 / 毒点规则包 / 知识资料包）的浏览 / 搜索 / 安装 / 更新 / 卸载，毒点规则数据化管理页，以及可发布的官方市场仓库 `market/`。安装的插件落到项目现有写作链路，立即生效、无需重启。

## Architecture

```mermaid
graph TD
    subgraph "桌面版 Web 前端"
        PM["PluginMarket.vue 市场页"]
        PR["PoisonRules.vue 规则管理页"]
    end
    subgraph "Server"
        MR["routes.js /plugin-market/*"]
        PRR["routes.js /poison-rules/*"]
        PS["plugin_store.js 源管理+索引+下载+安装"]
        MST["poison_store.js 规则读取"]
        DB[("SQLite: plugin_sources / plugins / poison_rules")]
    end
    subgraph "官方市场仓库 market/"
        IDX["market.json 索引"]
        FILES["technique/ style/ poison/ knowledge/"]
    end
    PM --> MR --> PS
    PR --> PRR --> MST
    PS --> DB
    MST --> DB
    PS -- "fetch 镜像序列" --> IDX
    PS --> FILES
    PS -- "落库" --> SK[("skills/styles/knowledge 表")]
    PS -- "落库" --> PRT[("poison_rules 表")]
    PRT -- "getEnabledPluginPoisonRules" --> PROMPTS["prompts.js 三层检测<br/>extraRules 参数注入"]
```

## Components and Interfaces

### plugin_store.js（新模块）

- `listSources()` / `addSource(url, name)` / `updateSource(id, patch)` / `removeSource(id)`
  - `addSource`：URL 归一（GitHub 仓库 URL → `https://raw.githubusercontent.com/{owner}/{repo}/{branch}/market.json`；已是 `market.json` 直链则原样），拉取校验 `{name, plugins:[{id,type,version,name,description,tags,files}]}`，格式错误返回具体字段错误。
  - `refreshIndex(sourceId)`：重拉索引，缓存到 `settings` 表键 `plugin_market_index_<id>`，`plugin_market_index_at_<id>` 存时间戳。
- `aggregatePlugins(kw, type)`：合并启用源的索引缓存 + `plugins` 安装登记 JOIN 出安装状态（uninstalled / installed(v) / updatable(newV)）。
- `pluginDetail(sourceId, pluginId)`：索引项 + 内容预览（下载首个文件截 2000 字）。
- `installPlugin(sourceId, pluginId)`：镜像序列下载（每镜像 20s 超时，全失败列各镜像错误）→ 按类型校验 → 落库 → 登记事务。
- `updatePlugin(sourceId, pluginId)`：同 install 覆盖更新（knowledge 替换 samples；失败保持旧内容）。
- `uninstallPlugin(pluginId)`：按登记 type 分派删除（technique 先清理 `novels.skill_ids` 引用并返回受影响书数）。

### 四类插件文件格式与落库

| type | 文件格式 | 落库目标 | 生效链路 |
|------|---------|---------|---------|
| technique | SKILL.md（YAML frontmatter name/description + 正文） | skills 表 | formatSkillsBlock 正文注入（现有） |
| style | JSON `{name, notes, analysis}` | styles 表 | 文风 DNA 链路（现有） |
| poison | JSON `{name, rules:[{pattern, guidance}]}` | poison_rules 表 source='plugin' | 三层检测 + 系统提示（v1.5.0 增强） |
| knowledge | JSON `{title, genre, author, samples:[{content, scene_tags}]}` | knowledge_corpora + knowledge_samples | RAG 语料（现有） |

### 毒点规则数据化（prompts.js 保持纯函数）

- `buildPoisonBanBlock(conceptText, extraRules = [])`、`buildEmotionPoisonBlock(extraRules = [])`、`detectConceptViolations(genre, plan, extraRules = [])` 增加可选 `extraRules` 参数（`{pattern, guidance}` 数组，正则 try/catch 编译，失败跳过该条）。
- 内置规则迁为 `poison_rules` 表 `source='builtin'` 种子行；**内置检测代码保留原正则**（回归基线），`extraRules` 为增量合并——内置行为 v1.4.162 语义完全不变。
- routes.js 各调用点经 `poison_store.getEnabledPluginPoisonRules()` 取插件规则传入（骨架/细纲在线+续跑/正文 0a/总管提示）。
- 沙箱测试（v115/v161/v162）不传 extraRules，零适配。

### API

```
GET    /plugin-market/sources              源列表（含索引时间）
POST   /plugin-market/sources              添加源（url, name）
PUT    /plugin-market/sources/:id          启停/改名
DELETE /plugin-market/sources/:id          删除源（保留安装登记）
POST   /plugin-market/sources/:id/refresh  刷新索引
GET    /plugin-market/plugins?kw=&type=   聚合插件+安装状态
GET    /plugin-market/plugins/:sid/:pid   详情+预览
POST   /plugin-market/install             {sourceId, pluginId}
POST   /plugin-market/update              {sourceId, pluginId}
POST   /plugin-market/uninstall           {pluginId}
GET    /poison-rules                       全部规则（builtin/plugin/custom）
POST   /poison-rules                       新增自定义规则
PUT    /poison-rules/:id                   启停/编辑
DELETE /poison-rules/:id                  删除
```

### 前端

- 侧边栏新增「插件市场」「毒点规则」两个入口；路由 `/market`、`/poison-rules`。
- PluginMarket.vue：源管理 Tab（列表/添加/启停/刷新）+ 插件浏览 Tab（类型 Tab + 搜索框 + 卡片列表 + 安装/更新/卸载按钮 + 详情抽屉）。
- PoisonRules.vue：三类规则表格（来源徽标），启停开关、新增表单（pattern 正则即时校验）、编辑、删除。

## Data Models

```sql
CREATE TABLE IF NOT EXISTS plugin_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  enabled INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS plugins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plugin_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  source_id INTEGER,
  source_name TEXT DEFAULT '',
  target_id INTEGER,
  meta TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS poison_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  pattern TEXT NOT NULL,
  guidance TEXT NOT NULL DEFAULT '',
  enabled INTEGER DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'custom',
  plugin_id TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
```

种子：官方源（plugin_sources 预置 GitHub raw `market.json` 地址）+ builtin 毒点规则行（重生/绿帽/女主亲密异性，pattern 存内置正则 source 文本，行仅作管理页展示；检测代码仍用内置常量）。

## Correctness Properties

1. 内置毒点检测行为与 v1.4.162 完全一致（extraRules 缺省时零差分，现有 712 测试全绿不变）。
2. 卸载 technique 前先清 `novels.skill_ids` 引用，事务内完成。
3. 更新失败保持旧版本内容不变（下载校验全部通过才写库）。
4. 同一 plugin_id 只存在一条安装登记；重复安装返回明确错误。
5. 所有远程请求 Host 白名单校验（复用 v1.4.160 语义），拒内网/环回。
6. poison 正则安装时校验可编译；执行 try/catch，单条崩溃跳过不阻塞生成。

## Error Handling

- 索引拉取失败：报网络超时/HTTP 状态/格式错误三类具体原因，源不保存或缓存保持旧值。
- 下载全镜像失败：返回 `{error, mirrorErrors:[{mirror, reason}]}`。
- 格式校验失败：返回具体字段名与期望格式。
- 22 项审查清单既有规则（SSRF/大小上限/转义）全部沿用。

## Test Strategy

- 单元（node:test，新增 `quality_v163_market.test.js` 或按版本号）：
  - URL 归一（GitHub 仓库 URL / 直链 / 非法内网拒绝）
  - 索引格式校验（缺字段/类型错误）
  - 四类插件文件校验器（合法/缺字段/poison 正则不可编译）
  - install/uninstall 落库与登记一致性、重复安装拒绝
  - extraRules 注入：buildPoisonBanBlock/buildEmotionPoisonBlock/detectConceptViolations 带自定义规则命中；不带时与 v1.4.162 输出一致（回归）
  - uninstall technique 清理 skill_ids 引用
- 交付 market/ 示例仓库：8 个插件文件全部通过校验器（用测试直接读文件验证）。
- 版本 bump 到 1.5.0（三处 package.json + 测试断言）。

## References

- 需求文档：`.monkeycode/specs/plugin-market/requirements.md`
- 现有链路：`server/src/skill_store.js`、`server/src/routes.js`（/skills 路由）、`web/src/views/SkillsLibrary.vue`
- 毒点现状：`server/src/prompts.js`（REBIRTH_TROPE_RE/CUCKOLD_TROPE_RE/FEMALE_INTIMATE_TROPE_RE/buildPoisonBanBlock/buildEmotionPoisonBlock）
