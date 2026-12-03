# 架构决策记录（ADR）

> 状态：持续维护｜规则：影响架构 / 范围 / 数据模型 / 安全的决定必须登记。
> 简化流程：小决策直接加行；大决策（涉及推翻已接受决策、引入新依赖、改变范围）另开编号文件。
| ADR-0026 | v1.2 接口模块资产与功能测试补齐：新增测试夹具/测试套件/执行计划/待澄清事项四类实体（域 v10），规范类页面用固定文档落地 | Accepted | m03170 | 2026-12-03 |
| ADR-0027 | v1.2.1 执行计划定时调度：插件进程内 cron（5 段）调度器，仅在插件存活期间生效；启用需绑定套件与执行环境，DSH 重启后自动恢复 | Accepted | m03316 | 2026-12-03 |
| ADR-0034 | v1.5 Web 公共流程作为独立资产（`FLOW-###`）登记步骤片段，v1 只支持编辑/复制粘贴到脚本，不做脚本级 import 或运行时注入；不进入执行链路 | 视频的「公共流程与状态」在 v1 语境下是复用需求，但真正的脚本引用需要变量作用域、依赖解析与执行记录，属于 runner 级设计；先做低风险资产沉淀，避免过早耦合 Playwright 执行模型 | Accepted | 2026-12-03 |
| ADR-0035 | v1.6 性能测试使用内置并发 HTTP 客户端（`fetch` + 回环白名单 + 请求/总量上限）实现「压测场景 → 执行 → 记录」，不接 JMeter/Locust：v1 无受控压测后端与监控栈，内置客户端可在本机对靶场演示吞吐/延迟/错误率，且无新增原生依赖；分布式压测与 Prometheus 采集推迟到 v2 | 现状约束（AGENTS 禁原生模块、v1 本机演示）；外接压测工具会引入跨平台安装与进程管理复杂度，不符合当前阶段 | Accepted | 2026-12-03 |
| ADR-0033 | v1.4 数据库测试用系统 `sqlite3` CLI `-readonly -json` 访问本机 SQLite 文件，不引入原生模块、不支持远程数据库；SQL 守卫仅允许查询类单语句 | 宿主运行在 Electron Node 中，原生模块（better-sqlite3）为硬约束禁区；Electron 对 `node:sqlite` 支持不可依赖；macOS 自带 sqlite3 CLI 且 `-readonly` 能在进程层面兜底只读。代价是需本机安装 sqlite3，且 MySQL/PG 后续需另做连接器 | Accepted | 2026-12-03 |
| ADR-0032 | v1.3 接口数据驱动：`POST /qa/api/execute/data-driven` 按行合并变量顺序执行同一接口，逐行落 RUN 并记 `dataRow`；不新增存储表，复用调试执行链路 | 同一接口多组数据（正常/边界/异常）是测试高频诉求，视频「数据驱动」在 v1.2+ 清单内；复用既有执行器保证断言/脱敏语义一致，比新增 runner 风险低 | Accepted | 2026-12-03 |
| ADR-0031 | v1.3 知识库文档导入：新增 `POST /qa/api/docs/import`（base64），`.docx` 由 host 内纯 Node 解析（手写 ZIP 中央目录 + `word/document.xml` 转文本，零第三方依赖），`.md/.txt/.json/.yaml` 直接解码；`Doc.format` 增 `docx` | 让现成 Word PRD 直接进入知识库；不引入 mammoth 等新依赖、不写磁盘临时文件，保持 host 可移植与安全边界 | Accepted | 2026-12-03 |
| ADR-0030 | v1.3 项目设置与数据：存储域整体导出/恢复（JSON 信封 + RESTORE 确认 + 未知表 422 + 清表重写），恢复为整体替换而非合并；密钥不进入备份 | 让用户可迁移/备份本机测试资产（v1.0 起数据只在 DSH storageDomain，无导出手段）；复用 storageDomain entries/put，不引入文件系统写权限与原生模块 | Accepted | 2026-12-03 |
| ADR-0029 | v1.2.5 测试夹具接入节点流执行：`Fixture.steps` 存可执行步骤，`Scenario.fixtureId` 绑定夹具；执行时夹具步骤合并在节点流步骤前（Run 记 P1/P2…、名称前缀「夹具·」），失败即停、变量可传递；后置自动执行未实现 | 让夹具从资产说明变为可执行前置，复用节点流执行器与变量/断言能力；不改变现有节点流执行语义与数据兼容 | Accepted | 2026-12-03 |
| ADR-0028 | v1.2.3 测试套件扩展为两类：`kind='scenario'`（节点流）与 `kind='web'`（Web 脚本批量执行），复用既有 suites 表与 /suites/:id/run 路由 | Accepted | m03556 | 2026-12-03 |

## 索引

| ID | 决策 | 理由 | 状态 | 日期 |
|---|---|---|---|---|
| ADR-0001 | 产品形态：DSH 纯插件（host + web client 单包双面），无独立服务端 | DSH 槽位/服务已支持整页与运行期能力；个人自用无多端需求 | Accepted | 2026-12-02 |
| ADR-0002 | v1 范围：纵向闭环（项目/用例 + 接口 + Web + 缺陷）；APP/性能/数据库移出 v1 | 6–8 周工时预算下闭环优先；三大模块依赖缺失 | Accepted | 2026-12-02 |
| ADR-0003 | 前端：原生 React 18 client + DSH primitives + 主题 token，不用 iframe | 主题/布局/常驻面板一致；iframe 割裂且调试链路长 | Accepted | 2026-12-02 |
| ADR-0004 | 数据：`storageDomain` JSON per-record 为唯一真相；SQLite 推迟 | DSH 已内置存储服务；Electron Node 24.21 对原生模块有兼容风险 | Accepted（推翻早期 SQLite 决定） | 2026-12-02 |
| ADR-0005 | AI：独立「测试模式」preset + `qa.*` 工具 + host 侧 `ctx.llm.stream` | 工具 schema 不污染普通会话；页面按钮不依赖会话 | Accepted | 2026-12-02 |
| ADR-0006 | 执行：host 通过 `ctx.subprocess` 拉起 runner 子进程，`ctx.jobs` 后台任务 + SSE 进度 | 隔离崩溃；取消/超时可控；与 UI 解耦 | Accepted（接口调试改由 ADR-0014 在 host 内 fetch；子进程保留给 M3 Web 执行） | 2026-12-02 |
| ADR-0007 | 靶场：`examples/target` 自建 Node 单进程电商 API + 极简 Web，一键启动 | 零外部依赖、可故意造缺陷、可复现 | Accepted | 2026-12-02 |
| ADR-0008 | 接口场景：用例节点流（前置→主接口→后置，串行），不做通用编排 | 覆盖主流接口用例形态；分支/循环推迟 v1.2 | Accepted | 2026-12-02 |
| ADR-0009 | 文档与仓库规范：docs 分区 + ADR + roadmap 登记推迟项 + Conventional Commits；GitHub 仓库 `koco-co/dsh-qa-suite`（private，后续可转 public） | 防止资料乱放与推迟功能丢失；便于后续开源 | Accepted | 2026-12-02 |
| ADR-0010 | 验收：两条端到端闭环 + 16 页工作台 + 3 个视频场景的可见能力 | 以可演示、可复现为验收口径 | Accepted | 2026-12-02 |
| ADR-0011 | AI 产出写入门控：一律先 draft，人工确认后生效；禁止 AI 覆盖已确认资产 | 防止 AI 幻觉污染资产；保持可追溯 | Accepted（Round 3 确认） | 2026-12-02 |
| ADR-0012 | 密钥与接口鉴权：密钥只存 DSH credentials 引用；自定义路由仅 127.0.0.1 + 本机令牌 | 无内建鉴权；密钥不得落库/落日志 | Accepted（Round 3 确认） | 2026-12-02 |
| ADR-0013 | M0 用纯 JS 直出版本（无构建链）；M1 起引入 TS 构建到 `dist/` | 最快验证安装/槽位/存储/路由链路；避免 M0 就搭构建脚手架 | Accepted | 2026-12-02 |
| ADR-0014 | M2 接口执行器在 host 内 `fetch` 同步执行（超时/上限/5 断言/提取），仅回环地址；不做队列/SSE；runner 子进程只留给 M3 Web 执行 | 接口调试需要低延迟与变量链，子进程/队列在 M2 是过度设计；回环限制闭合本地安全红线 | Accepted | 2026-12-02 |
| ADR-0015 | 信息架构复刻视频：7 个平级 `sidebar.panellist` 模块入口 + 模块内二级导航，取代原「AI 测试平台」单入口 + 顶部页签 | 用户明确要求先复刻视频插件功能与文案，模块名沿用视频通俗叫法 | Superseded by ADR-0017（用户新指令 m01164：改为单入口 + 顶部模块导航） | 2026-12-02 |
| ADR-0016 | 节点流执行语义：串行步骤（request/wait）、变量在步骤间传递、遇到首个失败即停、整体 passed/failed/error，逐节点结果写 `Run.steps[]` | 与视频演示的「前置→主接口→后置」串行用例一致；失败即停避免后续步骤基于错误状态继续跑；v1 不做分支/循环 | Accepted（执行器/API/节点流页面已实现） | 2026-12-02 |
| ADR-0017 | 工作台信息架构：左侧栏只保留一个入口「测试工作台」，模块全部收进页面顶部菜单（测试管理 / 接口自动化 / web自动化测试 / App自动化 / 性能测试 / 数据库测试 / 缺陷管理 / 设置）（**模块文案与默认显隐已由 ADR-0043 修订**），左侧子菜单随模块动态变化；「设置」页集中配置顶部菜单与左侧子菜单显隐（测试管理、接口自动化默认开启且不可关闭，其余默认关闭），设置存 host settings | 用户新指令（m01164）：单入口更贴近 DSH 低噪音侧栏，模块可扩展、显隐可配置；多入口会让 DSH 侧栏被测试插件占满，且无法按需隐藏 | Accepted（用户指令 m01164，取代 ADR-0015） | 2026-12-02 |
| ADR-0018 | 接口依赖图谱 v1：由 OpenAPI 导入的请求参数/响应字段做字段名推断，只读展示「参数流向/全局拓扑/映射清单」，映射不落库、状态一律「待验证」；执行证据自动验证与人工编辑推迟 v1.1 | 用户要求复刻视频页面（m01164）；无执行证据时不能声称已验证，只读推断成本最低，先闭合可视化闭环 | Accepted（M4 实现） | 2026-12-02 |
| ADR-0019 | 失败归因与缺陷闭环：归因用宿主默认模型（`agentDefaultModel` + `ctx.llm.stream`，temperature 0）在 host 内完成，只输出 JSON 且根因必须引用执行证据、不得建议删/降断言；结果存 `Run.analysis`，不新增表/密钥。缺陷由失败运行派生（同运行仅一个，重复 409），存 `defects` 表（域 v7）并回填 `Run.defectId`；状态机 open→in_progress/resolved、in_progress→resolved、resolved→closed/open，closed 终态。 | 复用用户 DSH 已配置模型可零配置演示；归因必须可追溯才有价值；缺陷与运行强关联才能支撑 F7 闭环；独立 AI key 与独立归因表在 v1 属过度设计 | Accepted（M4 实现） | 2026-12-03 |
| ADR-0020 | Web 执行与证据：host 通过 `ctx.subprocess.spawn` 拉起独立 runner 子进程（`dist/runner/web.cjs`），runner 内用 esbuild 转译 TS 脚本、playwright-core `channel:'chrome'` 无头执行系统 Chrome，开启 tracing、成功/失败截图，结果写 `result.json`；host 复制证据到 `~/.cache/dsh-qa-suite/artifacts/runs/<RUN>/` 并以 `GET /qa/api/artifacts/:runId/<path>?token=` 只读暴露；v1 仅回环地址。 | 隔离浏览器进程避免拖垮 host；证据必须可回看才支撑 F8；复用系统 Chrome 无需下载浏览器；独立 runner 也为后续批量/并行执行留位 | Accepted（M3 实现） | 2026-12-03 |
| ADR-0021 | 运行中心：节点流/Web 支持 `?async=1` 后台执行，运行先落 `queued` 再由 host 后台推进 `running`→终态；`GET /runs/:id` 轮询进度、`GET /runs?status=&kind=` 筛选历史、`POST /runs/:id/cancel` 用 AbortController（接口/节点流）与 runner 子进程 signal（Web）取消并写 `canceled`；接口调试保持同步执行。并发队列与 SSE 实时进度推迟 v1.1 | F6 要求后台执行/进度刷新/取消且重启后可见；单次后台+轮询是满足验收的最小实现，避免在 v1 引入 jobs 队列的调度/持久化复杂度；接口调试需要即时结果，保持同步 | Accepted（M3 实现） | 2026-12-03 |
| ADR-0022 | 安全收尾 F10：环境 `secret` 变量明文只存 DSH credentials（引用 `QA_SUITE_<ENV>_<KEY>`），API 返回掩码、执行时 resolve、缺失 422；运行记录对敏感头与已展开密钥值统一脱敏为 `***`；后台执行并发上限 3（超出 429）；被测地址仅回环。 | F10 要求密钥不明文显示/不入日志；凭据是 DSH 唯一安全存储；脱敏放在 Run 落库前保证回看/报告/日志一致；并发上限防止宿主被本地脚本拖垮，队列/SSE 推迟 v1.1 | Accepted（M4 实现） | 2026-12-03 |
| ADR-0023 | AI 生成用例（单接口/节点流）：`POST /qa/api/interfaces/:id/generate-cases` 与 `POST /qa/api/scenarios/:id/generate-cases` 用当前默认模型按接口定义/流程步骤生成用例草稿（输出 JSON `cases[]` 契约、`extractJsonObject` 校验）；只落 `draft`（`review='pending'`、`createdBy='ai'`、回链 `interfaceId`/`scenarioId`），不自动确认；「生成并运行」额外创建/复用节点流并同步执行、落 RUN 记录，但用例本身仍需人工确认。 | v1.1 复刻视频「生成用例」流程；AI 产出必须经人工确认（ADR-0011 门控）；生成结果需可追溯到接口定义，避免编造字段 | Accepted（v1.1 实现） | 2026-12-03 |
| ADR-0024 | 运行报告导出：单条运行支持 Markdown/JSON/HTML 三种格式，host 生成内容、client 以 Blob 下载；报告含请求/响应/断言/步骤/归因/缺陷号，敏感值来自脱敏后的 Run（ADR-0022）。PDF 在 ADR-0038 用系统 Chrome 渲染 | 视频/验收需要可带走的运行报告；三种文本格式零依赖、便于评审与归档，PDF 属增强项另行处理 | Accepted（v1.1.3 实现） | 2026-12-03 |
| ADR-0025 | 运行汇总报告：`GET /qa/api/reports/summary?days=&format=md|json|html` 按近 N 天聚合运行数与通过率、失败明细，供回归汇报；只读派生、不落表 | 单条报告不足以回答「这一轮回归怎么样」；汇总只在内存里按已有 RUN 计算，避免新增统计表与不一致风险 | Accepted（v1.1.4 实现） | 2026-12-03 |
| ADR-0036 | APP 自动化 v1 只做设备登记 + adb 探测 + APP 脚本资产（APP-###），不执行真机脚本：真机执行/投屏/视觉检查需要 Android SDK/Appium/截图链路，列为 v2 | 本机审计无 adb/SDK/模拟器（env-audit）；先交付可演示的资产与探测页，执行能力依赖外部环境，强行实现只会留下假功能 | Accepted（v1.7.0 实现） | 2026-12-03 |
| ADR-0037 | 资产 YAML/JSON 导出：`GET /qa/api/assets/export?format=yaml|json` 导出 16 张资产表（项目/文档/功能模块/规则/测试点/用例/接口/环境/节点流/夹具/套件/计划/Web 脚本/性能场景/设备/APP 脚本），不含运行记录、缺陷、设置与凭据 | 资产可迁移、可进 Git 评审是本地工具的基本诉求；运行/缺陷是历史数据不属「资产」，凭据绝不导出 | Accepted（v1.7.0 实现） | 2026-12-03 |
| ADR-0038 | 内嵌 AI 助手只读（POST /qa/api/ai/chat，宿主默认模型，不写数据）；运行报告 PDF 由 host 动态加载 playwright-core、用系统 Chrome（channel:'chrome'）无头渲染 A4；无 llm/无 Chrome 时 503/502 并保留 HTML/Markdown 降级路径 | 内嵌对话要复用用户已配置模型、零额外密钥；PDF 复用已验证的 Chrome 链路，避免原生依赖；AI 只读防止绕过草稿门控（ADR-0011） | Accepted（v1.8.0 实现） | 2026-12-03 |
| ADR-0043 | 工作台 IA 对齐演示视频（修订 ADR-0017）：①顶部模块文案改为视频原文案（项目测试管理 / 接口自动化测试 / web自动化测试 / APP自动化测试 / 性能测试 / 数据库测试 / 缺陷管理）；②7 个模块默认全部显示（设置页仍可关），仅项目测试管理、接口自动化测试锁定——旧版本默认只显示两个模块，host 用 settings version 2 做一次性迁移（仅当 5 个非锁定模块均未开启时视为旧默认并全部打开）；③「项目测试管理」左侧改为视频四组：项目知识库（项目概览/知识库/项目文档/经验沉淀）、测试设计（功能需求/业务规则/测试点/测试用例/待澄清事项）、代码分析（源码与版本/业务分析/变更影响/回归清单）、质量与数据（覆盖审计/需求覆盖/公共规范/数据库设计/数据与知识库/项目设置与数据）；④新增知识库、业务分析、变更影响、回归清单四页（业务分析含源码版本下拉 + AI 分析此版本 + 模块测试点/规则与证据/梳理范围三 tab；变更影响复用 /qa/api/source/analyze；回归清单为只读派生）；⑤测试点与用例补齐功能模块/来源文档归属，使模块维度统计真实 | 用户 m00001 要求「视频里那样能用」且不得擅改视频模块文案；视频顶部 7 模块全部可见、项目测试管理页签为项目知识库/测试设计/代码分析/项目设置四组，缺页与命名差异会被判定为未对齐；模块归属缺失会让业务分析/覆盖审计的模块维度全是 0（假数据）。旧默认迁移用「未主动开启过」启发式，避免覆盖用户已有选择 | Accepted（2026-12-03 实现并真实宿主验证） | 2026-12-03 |
| ADR-0039 | 依赖图谱手工映射：`POST/DELETE /qa/api/dependencies/mappings` 落 `dependencymaps` 表（域 v13）；同一「目标接口+参数名+参数位置」手工映射覆盖推断映射；手工映射状态为 manual（人工确认），推断映射仍为 inferred（待验证）；`verifiedCount` 只统计 manual | 字段名推断不可能全对；人工补充必须稳定可删除、且不能被下一次推断覆盖；把「人工登记」直接视为确认、不做执行证据验证（执行证据 v1.1 推迟） | Accepted（v1.8.0 Wave2 实现） | 2026-12-03 |

## 模板（新增大决策时复制）

```markdown
### ADR-00XX <标题>

- 状态：Proposed / Accepted / Superseded by ADR-00YY
- 日期：YYYY-MM-DD
- 背景：<为什么需要决定，事实与约束>
- 决策：<一句话>
- 备选：<选项 A/B/C 及被放弃原因>
- 后果：<正面/负面/需要跟进的事>
```
| ADR-0040 | 源码与版本：只读读取本机 Git（分支/状态/最近提交/HEAD diff），AI 变更影响分析只引用 diff、不修改仓库；非 git 目录 503 | 执行 AI 分析不得触碰用户代码；PR 评论/提交范围筛选在 v1.2 评估 | Accepted（v1.8.1-dev.0 实现） | 2026-12-03 |
| ADR-0041 | 经验沉淀作为项目资产 `EXP-###` 存 `experiences` 表（域 v14），页面在项目测试管理→代码分析 | 经验需要可检索、可复用、可删除；不做自动从失败运行沉淀（v1.2 评估） | Accepted（v1.8.1-dev.0 实现） | 2026-12-03 |
| ADR-0042 | 环境变量批量导入与密钥轮换：secret 变量写入 DSH credentials（`QA_SUITE_<ENV>_<KEY>`）、存储域只存掩码；轮换限 secret 变量；审计写 `auditlogs`（env.import/env.rotate_secret） | 密钥不落库、不显示；轮换由用户显式触发；审计写入失败静默以不阻断主流程；凭据来源审计由 DSH 层负责 | Accepted（v1.8.1-dev.0 实现） | 2026-12-03 |
| ADR-0044 | 页面 AI 按钮联动真实会话（复刻视频交互）：点击「让 AI 在会话中生成 / 在会话中分析此版本」时，client 用 `ctx.inject(['sessions','uiWorkspace'])` 装配桥，`sessions.create({agentPreset:'test-mode'})` 新建会话→`sessions.using(id,{source:'plugin'},…)` 借 binding→`session.beginSubmission({mode:'queue',text})`+`prompt([{type:'text',text}],'queue',undefined,handle.requestId)` 自动发送→`uiWorkspace.openSession(id)` 切到会话页（mainView 自行 retain，插件释放引用）；发送内容＝任务标题+指令+「## 内置上下文」Markdown（接口定义/已关联用例、节点流步骤、源码提交），无需用户手抄上下文。配套：`qa_create_test_cases` 增 `interfaceId`/`scenarioId`（顶层与逐条）、`qa_create_test_points` 增 `moduleId`，使 AI 草稿自动回链对应接口/节点流/模块并在工作台可见；preset-agent 提示词要求必须带归属参数 | 视频里 AI 按钮会带着工作台上下文新开一个测试模式会话并自动处理、结果回写工作台；仅内嵌只读 AI 抽屉做不到「回写」。官方契约要求 create 后先 retain 才能取 binding（否则 binding undefined），用 `using` 保证释放；走公开的 ctx.sessions/uiWorkspace 服务而非伪造 RPC，避免与 HMR/多实例冲突。不带归属参数的 AI 草稿会成为孤儿用例（AI 实测 17 条挂不上接口），故把关联字段补进工具契约 | Accepted（2026-12-03 真实宿主验证：AI 生成 14 条用例自动挂到 API-014，界面「用例（14）」可见） | 2026-12-03 |
| ADR-0045 | 缺陷关闭后可重新打开（回归失败场景）：host `DEFECT_TRANSITIONS.closed = ['open']`，client 已关闭缺陷行显示「重新打开」；缺陷表格「关联运行」改为可点链接打开运行详情抽屉，便于从缺陷回看证据 | 视频闭环以「回归通过后关闭」收尾，但线上回归失败/复现时需要重新打开，否则只能改库；缺陷与运行的证据链必须可点开核对 | Accepted（v1.9 实现，2026-12-03） | 2026-12-03 |
| ADR-0046 | v1.10 UI 系统对齐 DSH 原生与社区插件：①client 样式全部走 `--dsw-alias-*` / `--dsw-elevation-*` / `--dsw-shadow-*` 主题变量与原生几何（按钮 md 36 / sm 28、工具栏胶囊 32、输入 34、pill 24、只读 tag 20、switch 36×20、checkbox 16；圆角 按钮 12/8、输入 12、菜单 12、卡片 20、抽屉 28、模态 28、toast 16、pill 999）；②页面级 tabs 用分段容器（34 高、radius 14、`#f5f6f7` 底、active 为 `bg-layer-3` + `.5px border-l3` 独立 indicator，不再自绘阴影）；③表格只保留 `.5px` 水平分隔线、行内边距 10×16、表头 12/500 secondary；④移除每个模块顶部重复的大标题带，只保留内容区 h1（20/500）+ 一句话副标题，避免与顶部导航模块名重复；⑤内容列宽保留 `max-width:1280px` 居中，**有意偏离**原生插件页的 960——本工作台核心是 20+ 列的接口/运行数据表，960 会强制横向滚动或压缩操作列；该偏离只在布局宽度，组件尺寸/颜色/圆角/状态全部按原生 | 用户明确要求 UI 直接参考内置「插件」「自动化任务」页与社区高星插件（dshmarket 等）；v1.9 页面虽已 token 化但仍存在卡片偏厚、表格网格过重、顶 nav 自绘 active、根字号 13、设置页标题重复、空态无 CTA 等断层。以实测原生 computedStyle + 官方 primitives/theme CSS 为唯一口径，避免继续凭感觉微调；宽度偏离需登记理由防止后续被误改 | Accepted（v1.10 实现：60 页一致性扫描 0 问题、真实宿主截图复核、smoke 724 断言） | 2026-12-03 |
| ADR-0048 | 概览页快捷操作采用「跨页动作桥」：client 内 `requestPageAction(moduleId, pageId, action)` 先 `navigateWorkbench` 再以 `window` 的 `qa:page-action` CustomEvent（立即 + 120ms 各一次、5s 过期）投递动作，目标页用 `usePageAction(action, handler)` 消费并打开对应模态/抽屉（导入接口文档 / 新建 Web 脚本 / 新建压测场景）；四个概览页通过 MODULES 的 `ownHead:true` 使用自身 `PageHead`（标题/副标题/右侧操作组），接口概览 4 步流程卡每步带按钮并提供收起/展开；概览数据补 `testpointCount`/`openClarificationCount` 等真实计数 | 视频里概览页是流程入口而非静态看板；React 面板常驻、无 URL 路由，跨页动作若只靠 URL/hash 会丢失或打断面板状态；自建轻量事件桥比让每个页面自行轮询导航状态更可控，配合 5s 过期与双次派发解决「目标页刚挂载时监听尚未注册」的时序问题。`ownHead` 避免外层模块标题与页头操作组重复 | Accepted（v1.11.0 实现：真实宿主 4 概览页 0 console error，快捷按钮/模态/抽屉均生效，smoke 755 断言与 smoke-web 全绿） | 2026-12-03 |
| ADR-0047 | 工作台新手可用性硬性规则（v1.10.1）：①只读/分析类页面必须给出至少一个「下一步」入口，用 client 内导航桥（QaNavButton / QaQuickLinks）跳到可编辑页面；②空态必须有 CTA 或明确下一步，不允许只有一句说明；③「规划中」页必须列出当前可用替代且可点击跳转；④禁用按钮必须同时有 title 与页面可见原因（不只 hover）；⑤设置类操作保存后 1.6s 内必须有「已保存」反馈；⑥仓库绝对路径等实现噪音只显示末两级、完整值放 title | novice-audit 61 页 92 次非破坏性点击发现 24/61 页零操作零链接、12 页规划中无可点替代、禁用原因只在 title、设置 67 个开关无保存反馈；无经验用户无法从只读页走到可执行流程。把上述要求固化为后续新增页面的验收规则，避免继续产出「能看不能做」的页面 | Accepted（v1.10.1 实现：导航桥 + 只读页入口 + 设置反馈 + 依赖图谱可读性；一致性扫描 60 页 0 问题） | 2026-12-03 |
| ADR-0050 | 压测数据集与压测计划（v1.13）：新增 `PerfDataset`（`PDATA-###`，域表 `perfdatasets`）与 `PerfPlan`（`PPLAN-###`，域表 `perfplans`），存储域升至 v16（兼容 1–15）；场景可绑定数据集，压测引擎按 `(issued-1) % rows.length` 轮换数据行并替换 `{{变量}}`；计划支持 cron 定时 + 立即执行，停用计划 `nextRunAt` 返回 null，计划执行复用 `runPerfScenarioShared` 保证与手动压测同一数据链路；被场景引用的数据集删除返回 409；不引入 JMeter/Locust/Prometheus 等外部引擎，数据驱动与计划均为纯本地能力（外部引擎仍属 v2/推迟项） | Accepted（v1.13.0：host smoke 覆盖数据集/数据驱动/计划/引用保护，client smoke 778 断言；真实宿主 GUI 数据集→场景→报告→计划→立即执行全通过，0 console error） | 2026-12-03 |
| ADR-0049 | 公共 SQL 模板库：新增实体 `SqlSnippet`（`SQL-###`）与域表 `sqlsnippets`（域 v15，兼容 1–14），CRUD 路由 `GET|POST /qa/api/sqlsnippets`、`GET|PATCH|DELETE /qa/api/sqlsnippets/:id`；参数统一写成 `{{name}}`，由 client 在执行前用「绑定参数」JSON 替换后调用既有 `POST /qa/api/db/query`，host 仍只做 `sqlite3 -readonly` + `assertReadOnlySql` 只读校验；SQL 查询页增「从公共 SQL 载入」「另存为公共 SQL」「绑定参数」；公共 SQL「运行」经 v1.11 跨页动作桥带 payload `{sql,connectionId,autoRun}` 跳到查询页，等连接列表加载后自动执行 | 视频里公共 SQL 是可保存复用的模板库，属纯本地能力；模板库不引入 MySQL/PG 方言、不新增查询执行通道，保持只读链路与 SQL 校验单一入口。参数在客户端替换而非 sqlite3 绑定，使模板可跨连接复用；host 只校验归属连接存在。自动执行必须等 `connections` 加载完成，否则跳转瞬间会误报「先登记数据库连接」 | Accepted（v1.12.0：host smoke 覆盖 CRUD/过滤/参数统计/404/422/删除，client smoke 769 断言；真实宿主 GUI 新建→列表→运行自动执行→参数执行→另存→编辑→删除全通过，0 console error） | 2026-12-03 |
