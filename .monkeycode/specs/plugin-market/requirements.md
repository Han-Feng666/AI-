# Requirements Document: plugin-market（插件市场）

## Introduction

为 AI 小说工坊桌面版新增插件市场：用户可从多个远程市场源浏览、搜索、下载、安装、更新、卸载四类插件（写作技能 / 文风包 / 毒点规则包 / 知识资料包），体验对标 VS Code 扩展市场。安装的插件落到项目现有链路（skills 表 → 正文注入；styles 表 → 文风 DNA；毒点规则新表 → 全局铁律；knowledge_corpora → RAG）。

## Glossary

- **市场源（Plugin Source）**：一个可访问的索引地址（GitHub 仓库或静态 URL），提供 `market.json` 插件清单索引。用户可添加多个。
- **官方源（Official Source）**：项目方维护的市场仓库，桌面版出厂默认添加。
- **插件（Plugin）**：市场中一个可安装单元，属于四类之一：`technique`（写作技能）、`style`（文风包）、`poison`（毒点规则包）、`knowledge`（知识资料包）。
- **安装登记（Install Record）**：`plugins` 表中的记录：插件 id、类型、版本、来源源 id、落库目标 id，用于更新与卸载。
- **下载镜像（Download Mirror）**：源内每个插件文件可经多个基础 URL 下载（CDN / gitee / GitHub 直连），按序尝试直至成功。

## Requirements

### R1 市场源管理

**User Story:** AS 作者，我想添加和管理多个市场源（官方 GitHub 仓库、第三方、自建静态地址），以便按需获取插件。

#### Acceptance Criteria

1. WHEN 用户打开市场页，系统 SHALL 展示当前已添加的市场源列表（名称/地址/类型/启用状态/索引状态）。
2. WHEN 用户添加一个源地址（GitHub 仓库 URL 或静态 `market.json` URL），系统 SHALL 拉取并校验索引格式（`{name, plugins:[...]}`，plugins 每项含 id/type/version/name/description/files），校验通过后保存到 `plugin_sources` 表并展示该源插件列表。
3. IF 索引拉取失败或格式校验不通过，系统 SHALL 返回具体错误（网络超时 / HTTP 状态码 / 字段缺失）并拒绝保存。
4. WHEN 用户删除一个源，系统 SHALL 删除 `plugin_sources` 记录；已安装插件 SHALL 保持可用（安装登记保留 origin 元数据）。
5. WHEN 用户停用一个源，市场页 SHALL 不再展示该源的新插件，但已安装插件 SHALL 保持可用。
6. 系统出厂 SHALL 预置官方源（GitHub 仓库地址），并在索引拉取时按镜像序列回退。
7. WHEN 用户对源执行"刷新"，系统 SHALL 重新拉取索引并更新缓存（缓存保存在 `settings` 表，键 `plugin_market_index_<sourceId>`，TTL 由用户手动刷新控制）。

### R2 插件浏览与搜索

**User Story:** AS 作者，我想按类型/关键词浏览和搜索插件，以便快速找到需要的写作技法或资料包。

#### Acceptance Criteria

1. WHEN 用户打开市场页，系统 SHALL 聚合所有启用源的插件，按类型 Tab（全部/写作技能/文风包/毒点规则/知识资料）分类展示，每项含名称/类型/版本/描述/标签/来源源名称/安装状态（未安装/已安装/可更新）。
2. WHEN 用户输入关键词搜索，系统 SHALL 在名称/描述/标签字段上做大小写不敏感的子串匹配并过滤列表。
3. WHEN 用户点击插件，系统 SHALL 展示详情（完整描述、版本、更新时间、文件清单、README 或内容预览前 2000 字）。
4. WHEN 同一插件 id 出现在多个源，系统 SHALL 全部展示并标注来源（用户选择从哪个源安装）。

### R3 插件安装

**User Story:** AS 作者，我想一键安装市场插件并立即在写作链路中使用，以便不用手工复制粘贴。

#### Acceptance Criteria

1. WHEN 用户点击"安装"，系统 SHALL 按源配置的镜像序列下载插件文件（单镜像超时 20 秒，全部失败时报错并列出各镜像失败原因）。
2. 下载完成后系统 SHALL 校验内容格式（technique：SKILL.md 风格文本含正文；style：JSON 含 `analysis` 字段；poison：JSON `rules` 数组，每项含 `pattern`（正则）与 `guidance`（禁令文案）；knowledge：JSON `samples` 数组非空），校验失败 SHALL 返回具体字段错误并终止安装。
3. 校验通过后系统 SHALL 按类型落库：technique → `skills` 表；style → `styles` 表；poison → `poison_rules` 表；knowledge → `knowledge_corpora` + `knowledge_samples`；并写入 `plugins` 安装登记（插件 id、版本、源 id、落库目标 id）。
4. IF 同一插件 id 已安装，系统 SHALL 拒绝重复安装并返回"已安装，可更新"提示。
5. 安装成功后系统 SHALL 立即生效：technique 进入 SkillsLibrary 可被选用；poison 进入毒点检测链路（骨架/细纲/正文三层）与总管系统提示；style 进入文风库；knowledge 进入知识库语料。
6. WHEN 安装的是毒点规则包，系统 SHALL 默认全局启用（`poison_rules.enabled = 1`），且不依赖灵感否定语境（与 v1.4.162 全局铁律同机制）。

### R4 插件更新

**User Story:** AS 作者，我想知道哪些已装插件有新版本并一键更新，以便获得修复与增强。

#### Acceptance Criteria

1. WHEN 市场页刷新索引，系统 SHALL 对比安装登记版本与索引版本（semver 字符串比较），标记"可更新"。
2. WHEN 用户点击"更新"，系统 SHALL 下载新版本、校验格式、更新落库目标内容并刷新登记版本；knowledge 类型更新 SHALL 替换该语料全部 samples。
3. IF 更新下载或校验失败，系统 SHALL 保持旧版本内容不变并返回错误。

### R5 插件卸载

**User Story:** AS 作者，我想卸载不再需要的插件，以便清理写作链路。

#### Acceptance Criteria

1. WHEN 用户点击"卸载"，系统 SHALL 删除安装登记及落库目标记录（technique：`skills` 行；style：`styles` 行；poison：`poison_rules` 行；knowledge：语料及 samples）。
2. IF 卸载的 technique 技能正被某书选用（`novels.skill_ids` 引用），系统 SHALL 同步移除该书引用后再删除，并在结果中提示受影响书籍数。
3. 卸载后系统 SHALL 立即从写作链路移除该插件效果（无需重启）。

### R6 毒点规则包数据化

**User Story:** AS 作者，我想安装/卸载毒点规则包而不改代码，以便灵活管理禁忌清单。

#### Acceptance Criteria

1. 系统 SHALL 新建 `poison_rules` 表（id/name/pattern/guidance/enabled/source（builtin/plugin/自定义）/plugin_id/created_at/updated_at）。
2. 系统 SHALL 将 v1.4.161/v1.4.162 内置毒点规则（重生/绿帽/女主亲密异性关系）迁移为 `source='builtin'` 种子行。
3. 写作三层检测（骨架 detectConceptViolations / 细纲 poisonFix / 正文 0a 兜底）与 `buildPoisonBanBlock`、`buildEmotionPoisonBlock` SHALL 在内置规则之外合并读取 DB 中 `enabled=1` 且 `source='plugin'` 的规则（内置行为保持 v1.4.162 语义，回归测试全绿）。
4. WHEN 用户在毒点规则管理界面（Settings 或 SkillsLibrary 内新 Tab）启停一条规则，系统 SHALL 立即影响后续生成（无需重启）。

### R7 网络与安全

#### Acceptance Criteria

1. 所有市场请求 SHALL 强制 HTTP/HTTPS 且禁止内网/环回地址（复用 v1.4.160 Host 白名单语义），SSRF 防护。
2. 单文件下载 SHALL 有大小上限（默认 20MB）与超时（20 秒/镜像）。
3. 插件内容 SHALL 以纯文本/JSON 存储，安装时做 HTML 字符转义处理入库，展示时前端 `v-text`/转义渲染，防注入。
4. 插件正则（poison rules）安装时 SHALL 校验可编译性，编译失败拒绝安装；执行时用 try/catch 包裹防 ReDoS 崩溃（沿用 v1.4.161 模式）。

### R8 官方市场仓库（交付物）

#### Acceptance Criteria

1. 项目 SHALL 交付官方市场仓库目录 `market/`：`market.json` 索引 + 分类子目录 + 至少 8 个示例插件（technique 4 个、style 1 个、poison 2 个、knowledge 1 个），可发布到任意静态托管/GitHub Pages 即成可用源。
2. `market.json` SHALL 含源名称、更新时间、镜像列表（默认含 gitee 加速与 GitHub raw 两个镜像）、插件清单（id/type/version/name/description/tags/files）。
3. 桌面版出厂配置 SHALL 预置官方源地址（GitHub 仓库 raw 地址，镜像在索引内声明）。

## Non-Goals

- 插件间依赖关系（插件依赖插件）。
- 付费/账号体系。
- 插件市场服务端托管运营（只交付仓库内容，发布平台由项目方自选）。
