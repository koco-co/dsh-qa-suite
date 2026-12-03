# AI 测试平台（dsh-qa-suite）

DSH 插件包详情页。本文件由插件注册表的 `meta.detail` 引用，描述这个 bundle 能做什么、
怎么用、当前做到哪一步。

## 是什么

`dsh-qa-suite` 是一个装进 DeepSeek Harness 的 AI 测试工作台：在 DSH 侧栏新增唯一入口
「测试工作台」，进入后顶部菜单切换 项目测试管理 / 接口自动化测试 / web自动化测试 /
APP自动化测试 / 性能测试 / 数据库测试 / 缺陷管理 / 设置，左侧子菜单随模块变化；「设置」页可开关
顶部菜单与子菜单（项目测试管理与接口自动化测试默认开启且不可关闭，其余默认显示）。v1 覆盖
**需求 → 测试点 → 用例 → 接口 / Web 执行 → 报告 → 缺陷** 的纵向闭环。

- **Host 半边**（`src/host/index.ts` → `dist/host/index.js`）：数据存储域、本地 HTTP API、
  后续的执行器 / 后台任务 / QA 工具。
- **Web 半边**（`src/client/client.tsx` → `dist/client/client.js`）：原生 React 18 页面，
  注册 `main` 面板与左侧 `sidebar.panellist` 入口（不使用 iframe）。

## 当前状态（v1.17.0：测试模式预设随 bundle 声明 + 对齐内置 standard 全量工具链）

- 宿主侧打开 `qa_suite` 存储域（`storageDomain` v18，JSON per-record），已建
  `projects/docs/testpoints/cases/functionmodules/businessrules/interfaces/environments/
  scenarios/runs/defects/webscripts/settings/smoke/sqlsnippets` 等表。
- 本地 API：`/qa/api/health`、`/qa/api/bootstrap`、`/qa/api/overview`，M1 资产 CRUD，
  M2 的 `interfaces`（含 `/import` OpenAPI 3 导入去重）、`environments`、
  `/execute`（5 种断言 + JSONPath/Regex 变量提取，仅回环地址）、`runs` 运行记录，
  M3 节点流 `scenarios` CRUD 与 `/qa/api/scenarios/:id/execute`（串行步骤、变量传递、失败即停，
  逐节点结果写 `Run.steps[]`），Web 脚本 `webscripts` 与 `/qa/api/webscripts/:id/execute`（runner 子进程、
  截图/trace 证据回看），运行中心 `?async=1` 后台执行与 `POST /runs/:id/cancel`（轮询进度/取消/状态筛选，
  ADR-0021），M4 功能测试 `function-modules` / `business-rules` 与工作台
  显隐配置 `/qa/api/settings`，M4 接口依赖图谱 `/qa/api/dependencies`（由导入的
  `params`/`responseFields` 推断参数流向，只读、待验证；全部 loopback + `X-QA-Token`）。
- 工作台：单一 sidebar 入口「测试工作台」，顶部模块菜单 + 左侧动态子菜单；设置页管理
  顶部菜单/子菜单显隐（存 host settings，重启保留）。
- 测试管理：项目概览 / 项目文档 / 功能需求（MOD-###）/ 业务规则（BR-###）/ 测试点 /
  测试用例（CASE-### + 功能模块/优先级/状态/评审）已实现，其余页面占位；
  接口自动化：测试概览（真实 KPI + 回放趋势/结果分布/最近测试活动）/ 接口管理（KPI/筛选/详情抽屉调试）/
  测试环境 / 测试报告（运行详情抽屉）/ 测试用例（节点流：列表、编排抽屉、执行进度、历史执行）/
  依赖图谱（已登记/已关联/参数映射/待验证 KPI，参数流向/全局拓扑/映射清单三 tab）已实现，其余占位；
  web / APP / 性能 / 数据库模块默认隐藏。启用 web 模块后可维护 Playwright 脚本并执行：
  自动化用例页支持新建/编辑（TS 源码）/选环境执行，测试报告页按 web 运行展示步骤与证据
  （截图经 `/qa/api/artifacts/<RUN>/screenshots/final.png?token=…` 回看，`trace.zip` 可下载）；
  测试概览、测试套件、公共流程与状态、覆盖率分析仍为占位，APP/性能/数据库为骨架与空态，缺陷管理按视频留白。
- 测试模式 preset 由本 bundle 的 `cordis.patch.yml` 声明（`preset-test-mode`，id `test-mode`，
  name `测试模式`，order 40）：安装或升级 bundle 即自动进入「设置 → Agent 预设 → 自定义」，
  不再由宿主运行时 `ctx.agentPresets.register` 注册；宿主只读取 `agentPresets.list()` 校验声明是否生效
  （health 的 `preset` 字段）。declared composition 共 23 项，对齐内置「标准模式」：persona /
  agent-instructions / time-context、bash + PowerShell 平台互斥、文件读写与检索、后台任务、定时任务、
  skill-filesystem + tool-skill、goal、plan mode、上下文压缩、subagent/workflow、ask-user、todo、
  web、present、office、plugin-manager 与 `dsh-qa-suite/preset-agent`；其中 `customSkillDirs`
  同时加载 `dsh-doc` 与本插件 `skills/` 下的 6 个测试技能（测试模式作用域内可见）。
  `preset-agent` 只注入测试工作流提示词。
- 34 个 `qa.*` 工具：
  文档/测试点/用例的查询与草稿创建、`qa_set_status`，以及 M2 的 `qa_list_interfaces` /
  `qa_create_interfaces` / `qa_run_interface`，M4 的 `qa_list_function_modules` /
  `qa_list_business_rules` / `qa_create_business_rules`，以及失败归因与缺陷闭环的
  `qa_analyze_run` / `qa_list_defects` / `qa_create_defect` / `qa_update_defect_status`。工具经本机 API 读写资产，
  编号、校验与草稿态只有宿主一套逻辑。

## 使用

1. `pnpm build` 后，在 DSH 插件管理中安装本 bundle（本地路径指向本仓库根目录）。
2. 在 DSH 插件管理中安装/更新本 bundle（若插件管理提示需要重启则重启宿主），左侧栏出现「测试工作台」入口；
   同时「设置 → Agent 预设 → 自定义」出现「测试模式」，点「查看配置」可看到完整 composition；
   顶部菜单切换模块，运行记录页可回看步骤与 evidence（截图/trace 通过 /qa/api/artifacts 读取）；
   「设置」里可启用 web/App/性能/数据库/缺陷等模块。
   其它模块仍为骨架与空态；缺陷管理按视频留白。
   接口模块的「测试报告」页可做接口调试；AI 会话选「测试模式」后用 `qa.*` 工具生成草稿。
3. 在「知识库」粘贴 PRD，在「测试点 / 用例」建资产；草稿确认后进入已生效状态。
4. 在「接口管理」导入 OpenAPI（请求参数/响应字段会被解析），切到「依赖图谱」查看参数流向；
   所有映射标注「待验证」——推断不代表已执行验证。

数据落在 DSH 自己的存储域（`qa_suite`），不写系统数据库；环境里以 `@` 开头声明的密钥变量
只以 DSH credentials 引用（`QA_SUITE_<ENV>_<KEY>`）保存，存储域内 value 恒为空，接口返回掩码。

## 安全

- 本地 API 只监听 127.0.0.1；写操作要求本机令牌（`X-QA-Token`，仅经 loopback
  的 `/qa/api/bootstrap` 下发）。
- 被测系统只允许本机地址（域名白名单 v1.1）；执行有超时与并发上限（后台执行最多 3 个，超出 429）。
- 运行记录对敏感请求头与已展开的密钥值统一脱敏为 `***`；不在仓库、日志、报告中出现明文密钥（ADR-0022）。

## 文档

仓库文档入口见 `docs/README.md`：

- 产品范围：`docs/product/scope-v1.md`
- 路线图与推迟项：`docs/product/roadmap.md`
- 架构：`docs/architecture/overview.md`
- 关键决策：`docs/adr/README.md`

### 运行报告导出（v1.1.3）

运行详情抽屉「导出报告」支持 Markdown / JSON / HTML 三种格式，由 host `GET /qa/api/runs/:id/report` 生成，client 直接下载；报告含请求/响应、断言、步骤、AI 归因与关联缺陷。PDF 待 v1.1 后续。

### 运行汇总报告（v1.1.4）

测试报告页工具栏可选 Markdown/JSON/HTML 并「导出汇总报告」，内容为近 7 天运行的状态分布、类型分布、每日趋势与失败/取消明细（含关联缺陷）；host 端点 `GET /qa/api/reports/summary`。

### 接口测试概览与接口覆盖率（v1.1.5）

- 接口测试概览新增「执行进度」（排队/执行中运行，每 3 秒刷新，可打开运行详情）与「环境表现」（按环境统计运行次数/通过率/平均耗时）。
- 新增「接口覆盖率」页：4 KPI（接口总数/已执行接口/接口覆盖率/待补接口）、覆盖分布 donut、模块覆盖表、待补接口清单（前 20 条）；口径为至少一次已结束运行关联到该接口，只读派生、不写数据。

### 页面细节（v1.1.6）

- 缺陷管理「缺陷列表」新增严重级分布（阻断/严重/一般/轻微，按当前列表统计）。
- 接口管理卡片新增「最近执行」状态徽标（取该接口最近一次运行的状态与时间）。


### 模块资产与功能测试补齐（v1.2）

- 接口模块：测试规范（文档型规范页）、业务流程（节点流派生清单）、测试夹具（FIX-###，前置/后置步骤登记）、测试套件（SUITE-###，组合节点流并执行）、执行计划（PLAN-###，绑定套件与 cron，支持立即执行；自动调度后续版本）。
- 功能测试：公共规范、数据库设计（文档型页面）、待澄清事项（CLAR-###，可标记已澄清/重新打开）、覆盖审计（按模块聚合规则/测试点/用例并列出缺口）、数据与知识库（文档索引）。
- 存储域 v10 新增 fixtures/suites/plans/clarifications 四表；health 版本 1.2.0-dev.0。

### 执行计划定时调度（v1.2.1）

- 计划支持 cron（5 段）+ 执行环境；启用后由插件进程内调度器触发，列表显示「下次执行」与上次错误；DSH 重启后自动恢复启用中的计划。
- 复杂 cron 表达式与跨重启补偿仍推迟（见 roadmap）。

### Web 模块补齐（v1.2.2）

- 测试概览（运行记录派生 KPI + 最近测试活动）、环境配置（复用环境管理）、覆盖率分析（脚本执行覆盖率与未覆盖清单）。
- 探索测试、测试套件、公共流程与状态仍为说明页（能力边界），实施计划见 roadmap。

### Web 测试套件（v1.2.3）

- Web 模块「测试套件」：把多个自动化用例按顺序批量执行，每个用例落一条 RUN；选择执行环境后一键运行。
- 与接口模块的节点流套件共用 suites 表，通过 `kind` 区分。

### Postman 导入（v1.2.4）

- 接口管理「导入接口」支持粘贴 OpenAPI 3（JSON/YAML）或 Postman Collection v2/v2.1（JSON），自动识别并导入为接口草稿。

### 测试夹具执行（v1.2.5）

- 测试夹具支持「可执行步骤」；节点流编辑时可选择绑定夹具，执行时先跑夹具步骤再跑节点流步骤。

### 失败三因归类（v1.2.6）

- AI 失败归因会先输出三因归类（用例问题 / 环境问题 / 产品缺陷），并在归因面板与导出报告中展示。

- 知识库（v1.3）：项目文档支持上传 .md/.txt/.json/.yaml/.docx（DOCX 在 host 内纯 Node 解析正文，零依赖）。
- 项目设置与数据（v1.3）：备份导出/恢复（JSON，RESTORE 确认，整体替换）。
- 接口调试（v1.3）：支持数据行 JSON 数组逐行执行同一接口并各记运行记录（数据驱动）。
- 数据库测试（v1.4）：本机 SQLite 只读连接，支持表/视图结构、前 5 行样例与只读 SQL 查询；MySQL/PostgreSQL 推迟。
- Web 公共流程（v1.5）：登记可复用步骤片段（登录/准备数据等），支持编辑/复制到脚本；脚本级引用推迟。
- 数据库演示库：运行 `pnpm demo:db` 生成 `examples/target/demo.sqlite`（users/products/orders 三表），在「数据库连接」登记该绝对路径即可试用。
- 性能测试（v1.6）：本机内置 HTTP 压测——压测场景（并发/时长/URL）、执行、压测记录与概览统计（total/RPS/P95/错误率）；仅回环地址，单次最多 20000 请求。
- 缺陷台账导出（v1.6）：缺陷页「导出台账（Markdown）」可下载全部缺陷的摘要表与逐条明细。
- APP 自动化（v1.7）：设备管理（手动登记 + adb 探测/状态）与 Appium/WebdriverIO 脚本资产；真机执行与投屏推迟 v2。
- 资产导出（v1.7）：项目设置与数据页「导出资产 YAML」下载 16 张资产表的 YAML（或 JSON），用于备份/阅读，不含密钥与运行记录。
- 内嵌 AI 助手（v1.8）：右下角「AI 助手」只读问答；报告 PDF 导出；文档查看/编辑与全文检索；概览运行趋势与缺陷分布。

### v1.8.0 Wave2：依赖手工映射 / 批量 / newman / 节点流数据行

- 依赖图谱页新增「手工映射」面板（源/目标接口、源字段、目标参数、参数位置）与映射清单「已确认/待验证」状态、手工映射删除；手工映射落 `dependencymaps` 表（域 v13）。
- 测试点/用例列表支持勾选后「批量确认」（PATCH bulk）。
- 运行记录页支持「导入 newman 报告」（选择 newman JSON，导入为只读运行记录）。
- 节点流执行抽屉支持「数据行（JSON 数组）」逐行执行，结果表显示每行 RUN 与通过情况；数据行模式不可后台执行。


## v1.8.1-dev.0（2026-12-03，Wave3 批次三）

- 项目测试管理新增：源码与版本（只读 Git 概览 + AI 变更影响分析）、经验沉淀（EXP-###）、需求覆盖（规则/测试点/用例覆盖口径）。
- 安全与审计：环境变量批量导入、密钥轮换（只写 DSH 凭据）、审计日志列表（设置与数据页）。
- 缺陷台账：新增「指派给」字段、按指派人筛选与列表列展示。
- 工具：`pnpm demo:db` 生成 SQLite 示例库（v1.4）；全部测试通过（host smoke 含 v1.8c、client smoke 644 断言）。

## v1.9.0（2026-12-03，视频级对齐与设计系统统一）

- 顶部模块改视频原文案并 7 个默认全显：项目测试管理 / 接口自动化测试 / web自动化测试 / APP自动化测试 / 性能测试 / 数据库测试 / 缺陷管理（设置页仍可关；settings v2 迁移，ADR-0043）。
- 项目测试管理四组 IA（项目知识库/测试设计/代码分析/质量与数据），新增知识库 / 业务分析 / 变更影响 / 回归清单四页；测试点与用例补齐功能模块、来源文档归属。
- 统一设计系统：CSS 全量改用 DSH 主题 token（`--dsw-alias-*`）+ 原生几何（30/32px 控件、12px 圆角、分段 topnav、13px 表格、抽屉/模态/空态/加载态），新增 QaButton / QaSeg / QaModal / QaLoading / PlannedPage / CsvImportButton 等组件。
- 接口自动化视频级对齐：测试概览 4 步流程卡 + 近 7/14/30 天范围、接口管理统计与视频式表格（详情 / 生成用例 / 运行全部用例）、导入接口文档模态（粘贴 / 本地文件 / 在线地址）、接口详情抽屉「文档 / 调试 / 用例(N)」三 tab；接口调试支持请求头/请求体/变量与路径参数填充。
- AI 按钮联动：生成用例、分析版本按钮自动新开「测试模式」会话并附内置上下文、自动发送，AI 生成草稿回链 interfaceId/scenarioId（ADR-0044）。
- Web / 性能 / 设备管理 / 数据库连接页面按视频重写；压测报告补 P50/P90/P95/P99/TPS/SLA 判定与逐秒吞吐；设备管理 3 KPI + 设备卡片 + adb 检查；数据库连接需「测试连接」通过才可保存（MySQL/PG 标 v2）。
- Web 套件执行计划（定时与立即执行）、CSV 数据驱动导入、缺陷关闭后可重新打开、设置页子菜单搜索。
- 未实现页面（APP 7 页 / 性能 3 页 / 数据库 公共 SQL / Web 探索测试）统一为 PlannedPage 说明页：规划中徽标 + 推迟原因 + 当前可用替代 + roadmap 指向，不再出现裸占位文案。
- 质量：`pnpm typecheck` / `pnpm build` / host smoke（含 Web 套件计划用例）/ client smoke 724 断言全绿；真实宿主 GUI 走通闭环 A（需求→测试点→用例）、B（接口调试→节点流→执行→报告）、C（AI 归因→一键建缺陷→状态流转→回归→关闭）；版本 1.9.0。

## v1.10.0（2026-12-03，UI 全面对齐 DSH 原生与社区插件）

- 新增 `docs/reference/ui-spec-v1.10.md`（ADR-0046）：以真实宿主 computedStyle + DSH 官方 primitives/theme CSS + dshmarket 三线交叉，给出令牌表、12 类组件规格、10 条硬性规则与有意偏离；内容列 1280 为登记在案偏离（原生插件页 960，数据表需要宽度）。
- 组件层与页面模板重写：按钮 36/28、工具栏 32、输入 34、pill 24、只读 tag 20、switch 36×20、圆角 12/8/20/28/999；页面级 tabs 改分段容器 + `bg-layer-3`+`.5px border-l3` indicator；表格仅 .5px 水平线、10×16 行距；卡片/面板 radius 20 + 发丝描边；抽屉/模态/Toast/空态/加载全部按原生几何；表单裸控件由通用兜底样式统一。
- 页面结构：移除模块顶部重复大标题带，只保留内容区 h1 20/500 + 一句话副标题；60 个子页全部补副标题；设置页去重并收窄到 960。
- 新手视角修复：7 处禁用按钮补原因 title；Empty 组件支持图标/标题/说明/CTA 并铺到关键空态；导出报告状态与时间本地化；缺陷关闭后可重新打开、关联运行可点；DB 表/视图改原生列表行、示例数据可横向滚动；APP 自动化用例页、执行计划/Web 用例抽屉、SQL 查询统一原生表单。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（host smoke + client smoke 724 断言）全绿；全页一致性扫描 60 页 0 问题；真实宿主逐页截图 0 console error；版本 1.10.0。

## v1.11.0（2026-12-03，概览页快捷按钮与四步流程操作）

- 四个概览页补齐视频里的页头操作组：项目概览（刷新/整理需求/需求整理记录/知识库/查看测试点）、接口概览（近 7/14/30 天 + 全部测试环境 + 刷新 + 收起/展开流程）、Web 概览（环境/时间/刷新/新建用例）、性能概览（新建场景/AI 会话/刷新/执行引擎）。
- 接口概览 4 步流程卡逐步带按钮：导入文档（打开导入模态）、解析依赖图谱、「生成单接口用例」+「盘点业务流」、「运行用例」+「查看测试报告」；配置测试环境直达环境页；KPI 改为 接口数量/自动化用例/执行次数/执行通过率。
- 跨页动作桥（ADR-0048）：`requestPageAction` 切页 + `qa:page-action` 事件（5s 过期、双次派发），目标页 `usePageAction` 打开导入模态 / 新建 Web 脚本抽屉 / 新建压测场景模态；概览页用 `ownHead` 自带页头。
- AI 会话再扩两处：项目概览「整理需求」把文档/模块/规则/测试点/待澄清作为内置上下文，新开测试模式会话产出草稿；性能概览「AI 会话」带入压测场景与最近结果，明确声明未接外部引擎时不伪造指标。
- `GET /qa/api/overview` modules 增 `testpointCount`/`openClarificationCount`，真实计数用于概览与需要跟进面板。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke 755 断言）全绿；`pnpm test:web` 通过；真实宿主 4 概览页 0 console error，快捷按钮/模态/抽屉/AI 会话均实测；版本 1.11.0。

## v1.12.0（2026-12-03，公共 SQL 模板库）

- 数据库测试最后一个「规划中」页落地为真实「公共 SQL」模板库：新增实体 `SqlSnippet`（`SQL-###`）与域表 `sqlsnippets`（域 v15，兼容 1–14 自动升级）；字段 name/description/connectionId/sql/meta；宿主 CRUD `GET|POST /qa/api/sqlsnippets`、`GET|PATCH|DELETE /qa/api/sqlsnippets/:id`，支持按关键词与连接过滤、返回 `counts{total,withConnection,withParams}`，归属连接不存在 404。
- 页面：搜索 + 连接筛选 + 4 KPI（模板总数/已绑定连接/含绑定参数/最近更新）+ 表格（编号/名称与 SQL 摘要/适用连接/参数标签/更新时间/操作 运行·编辑·删除）+ 新建/编辑模态 + 空态 CTA。
- SQL 查询页补齐：`{{name}}` 绑定参数（JSON 对象替换，缺参数给明确错误）、「从公共 SQL 载入」、「另存为公共 SQL」；公共 SQL 「运行」经 v1.11 跨页动作桥跳到 SQL 查询页，等连接列表加载后自动执行并展示结果。
- 参数占位在客户端替换、host 仍走既有 `sqlite3 -readonly` 只读校验，不新增执行通道、不引入 MySQL/PG 方言（ADR-0049）。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke **769 断言**、host smoke 含 v1.12 公共 SQL 段）全绿；真实宿主 GUI 走通 新建→列表→运行（自动执行）→参数执行→另存→编辑→删除，0 console error；版本 1.12.0。

## v1.13.0（2026-12-03，压测数据集 / 数据驱动压测 / 压测计划）

- 性能测试补齐本地闭环：新增 `PerfDataset`（`PDATA-###`，域表 `perfdatasets`）与 `PerfPlan`（`PPLAN-###`，域表 `perfplans`），存储域升至 **v16**（compatibleVersions 1–15）。
- 数据驱动压测：压测场景可绑定数据集，执行时按数据行轮换并替换 URL/请求头/请求体中的 `{{变量}}`；压测结果记录 `datasetRows`，报告标题显示「数据行 N」。数据行支持 JSON 编辑与 CSV 导入。
- 压测计划：按 5 段 cron 定时执行压测场景（插件存活期间生效），也可立即执行；列表显示「下次执行」，停用计划 `nextRunAt` 为 null；执行后直接打开压测报告 Drawer。
- 页面：性能概览 KPI 改为真实数据集/计划数量并加「数据集」「计划」入口；新增压测数据集页、压测计划页；压测场景页支持绑定数据集、编辑场景、查看数据行与报告；性能模块规划中页由 3 个减为 1 个（服务器数据采集，待 Prometheus 接入）。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke **778 断言**、host smoke 含 v1.13 段：数据集/数据驱动/计划/引用保护 409）全绿；真实宿主 GUI 走通 数据集新建 → 场景绑定 → 压测报告（数据行 3）→ 计划新建 → 立即执行 → 报告；0 console error；版本 1.13.0。

## v1.14.0（2026-12-03，APP 公共流程 / 串行套件 / 批量回归 / 测试报告 / 功能覆盖）

- APP 自动化把 7 个「规划中」页中的 5 个落地为真实数据页：新增 `AppFlow`（`AFLOW-###`，域表 `appflows`）作为可复用步骤片段资产，存储域升至 **v17**（compatibleVersions 1–16，ADR-0051）。
- 串行套件复用既有 `suites` 表：`Suite.kind` 增 `app`，新增 `appScriptIds: APP-###[]`（最多 20）；创建/更新时校验脚本存在（404「APP 脚本不存在」）；执行接口明确返回 422「APP 串行套件执行依赖 Appium 与真机/模拟器（v2 推迟项）」，不伪造执行与运行记录。
- 页面：APP 公共流程（CRUD + 查看/复制 + 空态 CTA）、APP 串行套件（勾选脚本编排、脚本顺序查看、执行按钮禁用并标注 v2）、批量回归（按 APP 套件派生回归批次/在线设备/待接入状态）、测试报告（资产就绪度 + 「APP 尚无执行记录」诚实空态）、功能覆盖（按 Android/iOS 平台统计脚本与套件编排覆盖率，执行覆盖标注 v2）；仅设备工作台、环境与模拟保留规划中页。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke **794 断言**、host smoke 含 v1.14 段：公共流程 CRUD、app 套件创建/引用校验 404/执行 422）全绿；真实宿主 GUI 走通 新建 APP 脚本 → 新建公共流程 → 串行套件勾选脚本 → 批量回归 → 测试报告诚实空态 → 功能覆盖；0 console error；版本 1.14.0。

## v1.17.0（2026-12-03，测试模式预设随 bundle 声明）

- 「测试模式」preset 从宿主运行时注册改为 bundle 声明：`cordis.patch.yml` 新增 `preset-test-mode`
  （`@deepseek-ai/dsh-agent-preset`，id `test-mode`，order 40），安装/升级本插件即自动出现在
  「设置 → Agent 预设 → 自定义」，无需宿主代码注册；删除 `PresetDefinition` 与
  `ctx.agentPresets.register`，health 改为轮询 `agentPresets.list()` 校验声明，缺失或 broken 时给出明确错误。
- composition 对齐内置「标准模式」的 23 项子插件（bash/PowerShell、文件读写与检索、后台任务、定时任务、
  skills、goal、plan mode、压缩、subagent/workflow、ask-user、todo、web、present、office、plugin-manager），
  并保留 persona 的测试工程师前缀与 `dsh-qa-suite/preset-agent` 提示词；6 个 QA skill 改由
  `skill-filesystem.customSkillDirs` 加载，与 `dsh-doc` 同列在测试模式作用域。
- `preset-agent` 精简为只注入 `test-mode-rules` systemPrompt；不再手工扫描 `skills/`，避免两套技能注册逻辑。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke **833 断言**、host smoke 含 preset 声明与
  health 版本断言）全绿；真实宿主安装后 `/qa/api/health` 返回 `1.17.0`、`preset.state=ok`、`tools=34`，
  cordis loader 已挂载 `preset-test-mode` 条目；版本 1.17.0。

## v1.16.0（2026-12-03，追溯矩阵与缺陷看板）

- 项目测试管理新增「追溯矩阵」页（只读派生）：模块矩阵把 需求文档 → 功能模块 → 业务规则 / 测试点 / 测试用例 串成一行，KPI 展示测试点关联用例、缺测试设计模块、用例关联测试点覆盖率；追溯状态分 complete（完整）/ partial（部分）/ missing（缺测试点或缺用例）/ no-design（无测试设计）四档；「用例追溯」tab 逐条列出 38 条用例的测试点/接口/节点流，并支持「查看接口」跨页打开接口详情抽屉。
- 缺陷管理新增「列表视图 / 看板视图」切换：看板按 待处理 / 处理中 / 已解决 / 已关闭 四列展示缺陷卡片（严重级徽标、标题、指派、关联运行、更新时间、详情与合法状态流转按钮），点击卡片或标题打开缺陷详情抽屉；列表视图与新手指引保持不变。
- 复用并扩展 v1.11 跨页动作桥：`requestPageAction('api','interfaces','api:open-interface',{ interfaceId })` 携带 payload，接口管理页用 `usePageAction` 消费后直接打开对应接口的详情抽屉。
- 无存储域变更（域仍 **v18**、表结构不变），纯 client 派生视图，不新增运行时依赖；全插件规划中页仍为 3 个（APP 设备工作台/环境与模拟 + Web 探索测试）。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke **817 断言**、host smoke 全段含 v1.16 检查）全绿；真实宿主 GUI（Playwright，截图 `artifacts/ui-audit/after-v116/`）验证缺陷看板 4 列/2 卡片/详情抽屉、追溯矩阵 3 行（含未归属模块）/KPI/8 列表头、用例追溯 38 行/9 列表头、跨页接口抽屉，全程 0 console error；版本 1.16.0。

## v1.15.0（2026-12-03，服务器数据采集 Prometheus 兼容）

- 性能模块最后一个「规划中」页落地：新增 `PerfCollector`（`PCOLL-###`，域表 `perfcollectors`），存 Prometheus 兼容 HTTP 数据源地址与最多 12 个 `PANEL-###` 面板（名称/PromQL/分类/单位），存储域升至 **v18**（compatibleVersions 1–17，ADR-0052）。
- 采集代理：host 侧 `POST /qa/api/perf/collectors/:id/query` 代查 `GET <baseUrl>/api/v1/query_range`，只允许回环地址（`assertUrlAllowed`），6s 超时；返回最多 8 条序列与 `count/min/max/avg/last` 统计；`POST :id/test` 用 `up` 做连接测试（返回延迟与采样点数）；错误口径：地址不可用/参数越界 422、采集器失败 424。
- 页面：服务器数据采集（KPI 采集器/已保存面板/当前数据源；采集器表格与新建编辑模态；PromQL 查询编辑器 数据源/15m·1h·3h/30·60·300s/表达式；统计卡 + 纯 SVG 折线；保存为面板、运行/删除面板）；性能概览「服务器数据采集」KPI 与底部面板改为真实采集器数量与迷你曲线，无采集器时诚实空态 + CTA。
- 本地验证：靶场 `examples/target/server.mjs` 新增 Prometheus 兼容桩 `GET /metrics/api/v1/query_range` 与 `/metrics/api/v1/query`（按 query 关键字生成确定性序列），无需外部 Prometheus 即可验证整条采集链路；真实 Prometheus/JMeter/Locust 外接仍属 v2。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test`（client smoke **799 断言**、host smoke 含 v1.15 段：采集器 CRUD/连接测试/查询/非白名单 422/面板保存/删除）全绿；真实宿主 GUI 走通 新建采集器 → 测试连接 → 运行查询 → 保存面板 → 性能概览迷你曲线，0 console error；全插件规划中页 4 → 3（APP 设备工作台/环境与模拟 + Web 探索测试）。

## v1.10.1（2026-12-03，新手可用性收口）

- ADR-0047 固化可用性硬性规则：只读页必须有下一步入口、空态必须有 CTA、规划页必须给可点替代、禁用必须有可见原因、设置保存必须有反馈、实现噪音路径脱敏。
- 页内导航桥 `workbenchNavigator` + `QaNavButton`/`QaQuickLinks`：项目概览「需要跟进」4 个直达按钮；8 个只读/分析页补下一步入口；12 个规划页给出可点击替代；点击保持面板常驻。
- 设置：版本号展示、子菜单搜索过滤 + 无结果 Empty + 「清空搜索」、开关保存后 1.6s「已保存」；内容标题统一 h1。
- 可解释性：测试用例流程说明、测试报告三步引导、KPI 中文 hint、经验沉淀表单说明/删除确认/本地时间、AI 抽屉禁用原因与提示。
- 可读性：依赖图谱默认参数流向 + 视图说明，全局拓扑节点 220×64、字号提升、方法图例、token 化颜色；仓库路径只显示末两级（title 全路径）；AI 助手浮钮降级为白底次要按钮避免遮挡表格操作。
- 质量：`pnpm typecheck` / `pnpm build` / `pnpm test` 全绿（client smoke 724 断言）；`pnpm test:web` 通过；一致性扫描 60 页 0 问题；真实宿主 61 页截图 0 console error；版本 1.10.1。
