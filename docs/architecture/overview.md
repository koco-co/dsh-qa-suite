# 架构总览

> 状态：已确认（Round 3，2026-12-02）｜适用版本：v1.0
> 依据：ADR-0001 ~ ADR-0013（ADR-0011/0012 已接受）；能力事实见 [../reference/dsh-plugin-capabilities.md](../reference/dsh-plugin-capabilities.md)；
> 数据契约见 [data-model.md](data-model.md)（草案）。

## 1. 运行时约束（硬性）

| 项 | 约束 |
|---|---|
| DSH | 0.2.2-rc.5；host 运行于 Electron Node 24.21 |
| client | React 18.3.1（外部化），ModuleLoader 产物格式 |
| 路由 | client 无 URL 路由，深链只用 hash；主面板常驻不卸载 |
| 数据 | `storageDomain`（JSON，per-record）；禁止原生模块 |
| 执行 | `ctx.subprocess` 子进程 + `ctx.jobs` 后台任务 |
| 安全 | 自定义 HTTP 路由无内建鉴权 → 仅 127.0.0.1 + 本机令牌 |

## 2. 组件图

```mermaid
flowchart LR
  subgraph DSH[DSH 宿主进程]
    P[qa-suite host 插件<br/>src/host/index.js]
    S[(storageDomain qa_suite)]
    W[webServer /qa/api/*<br/>+ SSE]
    SUB[ctx.subprocess<br/>runner 子进程]
    LLM[ctx.llm.stream]
    J[ctx.jobs / ctx.schedule]
  end
  subgraph CLIENT[DSH Web UI]
    SL[sidebar.panellist 入口]
    MAIN[main keyed 面板]
    PAGE[React 页面]
  end
  subgraph ENG[执行引擎子进程]
    R[runner: api / web]
  end
  T[自建靶场 examples/target]
  AG[DSH QA 会话<br/>preset + qa.* tools + skill]

  SL --> MAIN --> PAGE
  PAGE -->|fetch /qa/api| W --> P
  P --> S
  P --> J --> SUB --> R --> T
  R -->|结果/事件| W --> PAGE
  AG -->|工具调用 qa.*| P
  P --> LLM
  AG <-->|会话| P
```

## 3. 单包双面 bundle

M0 用纯 JS 直出版本（ADR-0013）；M1 起切换为 TS 构建到 `dist/`，由 `scripts/build.mjs`
（esbuild）完成：host 打包为单文件 ESM（`node:*` 外部化，zod 打进产物），client 只转译
不打包（ModuleLoader factory 内 `require('react')`，React 外部化）。

```text
package.json         # name, exports {".": dist/host, "./client": dist/client, "./locale/*", "./icon"},
                     # dsh.bundle.patch, dsh.client{platform:web, immediately:true}
cordis.patch.yml     # 向 DSH 组合树插入 qa-suite 插件
src/shared/entities.ts   # 实体 + zod 输入契约 + 编号规则（host/client 单一来源）
src/host/index.ts        # host 入口：name / inject / apply(ctx)、存储域、/qa/api 路由、preset 注册
src/host/tools.ts        # qa.* 工具注册（17 个；薄 HTTP 客户端，复用 /qa/api 校验与编号）
src/host/preset-agent.ts # 「测试模式」preset 子插件：systemPrompt 区段（测试工作流）
src/host/domain.ts       # qa_suite 存储域定义（表 ↔ 实体，版本 6 → 兼容 v1–v5；表名强制小写 snake）
src/host/openapi.ts      # OpenAPI 3 JSON/YAML 解析（接口草稿 + params/responseFields）
src/host/dependency.ts   # 依赖图谱推断：响应字段 → 请求参数（只读、待验证）
src/host/executor.ts     # 接口执行器：fetch + 超时 + 5 种断言 + JSONPath/Regex 提取（仅回环）
src/host/http-util.ts    # joinUrl + {{变量}} 替换（调试执行与节点流共用）
src/host/scenario.ts     # 节点流执行器：串行步骤、变量传递、失败即停（写 Run.steps）
src/client/client.tsx    # client 页面：ModuleLoader.load({id, factory})
scripts/build.mjs        # src → dist（esbuild，host 入口 index + preset-agent）
scripts/smoke-host.mjs   # host API 集成冒烟（假 ctx + 真实 HTTP）
scripts/smoke-client.mjs # client 渲染冒烟（React server render）
locale/{en,zh}.json      # meta.title/description/detail（注册表显示元数据）
icon.svg                 # 侧栏与注册表图标
skills/*/SKILL.md        # QA Skill（可选，随 bundle 分发，M1 起）
examples/target/         # 演示靶场（零依赖 Node http）
```

本地安装通过 `plugin_manager install_bundle` 指向本目录绝对路径（先 `pnpm build`）；
替换已安装包后需重启 DSH 宿主，client 改动刷新页面即可。

## 4. host 分层

1. **存储层**：`storageDomain('qa_suite')`，按实体分 store（projects / docs / testpoints / cases /
   interfaces / environments / scenarios / runs / results / defects / webscripts / settings），运行记录用 per-record。
2. **契约层**：`src/shared/` 定义实体类型、状态机、API DTO、断言 DSL；host/client/runner 共用。
3. **API 层**：`ctx.webServer.register({ kind: 'prefix', path: '/qa/api' })` 提供 REST；
   所有非 health/bootstrap 请求带 `X-QA-Token`；接口调试 `/execute` 同步执行并写 RUN 记录；
   节点流/Web 的 `/execute?async=1` 先落 `queued` 运行再后台推进，`GET /runs/:id` 轮询、
   `POST /runs/:id/cancel` 取消（ADR-0021）。SSE 实时进度留 v1.1。
4. **编排层**：v1.0 用 host 内 `AbortController` 管理单次后台运行与取消（ADR-0021），
   不做并发队列，也暂不接 `ctx.jobs`；批量/并发与定时回归留 v1.1（`ctx.jobs`/`ctx.schedule`）。
5. **执行层**：接口请求在 host 内 `fetch`（ADR-0014，仅回环地址）；Web 执行（M3，ADR-0020）
   用 `ctx.subprocess.spawn(node dist/runner/web.cjs <job.json>)`，runner 写回 `result.json`
   与截图/trace，host 复制为可回看的证据文件（`/qa/api/artifacts`）。
6. **AI 层**：`ctx.llm.stream()` 做测试点/用例生成、失败归因；界面按钮调用 host 端点；
   另为「测试模式」会话提供 17 个 `qa.*` 工具（文档/测试点/用例/接口/环境/节点流的查询、草稿创建与执行，
   `qa_set_status`；M2 增加 `qa_list_interfaces`、`qa_create_interfaces`、`qa_run_interface`；
   M4 增加 `qa_list_function_modules`、`qa_list_business_rules`、`qa_create_business_rules`、
   `qa_analyze_run`、`qa_list_defects`、`qa_create_defect`、`qa_update_defect_status`，
   均带 output schema）。归因走 `ctx.llm.stream` + `ctx.agentDefaultModel`（ADR-0019），
   `health` 暴露 `tools`/`preset` 状态。工具注册在宿主全局作用域（v1 所有会话可见；
   scope 化留待 preset 隔离修订）；工具内部调 `/qa/api/*`（loopback + 令牌），不二次打开
   storageDomain。`test-mode` preset 由 host 通过 `ctx.agentPresets.register` 注册，
   子插件入口 `dsh-qa-suite/preset-agent` 仅 inject `systemPrompt` 并注册测试工作流区段；
   preset 注册失败只影响该入口，不阻断工作台（health 暴露 `preset.state`）。

## 5. client 结构

- 按 ADR-0017：只注册 1 个 `sidebar.panellist` 入口「测试工作台」（id `qa-workbench`，order −70）
  和 1 个 keyed `main` 面板（key `qa-workbench`）。
- 面板内部 = 顶部模块菜单（测试管理 / 接口自动化 / web自动化测试 / App自动化 / 性能测试 /
  数据库测试 / 缺陷管理 / 设置，名称逐字用视频里的模块名）+ 模块标题区 + 左侧子菜单（分组，
  随模块动态变化）+ 右侧内容区；切换用 `useState`，无 URL 路由；只渲染当前 active 页面（面板常驻）。
- 显隐配置：`GET/PATCH /qa/api/settings` 读写 `settings.modules`（顶部菜单）与
  `settings.submenus`（`<module>:<page>`）；测试管理（functional）与接口自动化（api）服务端
  强制开启；其余默认关闭。设置页集中提供两组开关。
- 功能测试页（测试管理模块）：项目概览 / 项目文档 / 功能需求（MOD-### 列表，含业务规则、
  用例计数）/ 业务规则（BR-###）/ 测试点 / 测试用例（CASE-### + moduleId/优先级/状态/评审）；
  公共规范、数据库设计、待澄清事项、覆盖审计、数据与知识库为占位页。
- 接口管理列表按视频截图用卡片行：名称 + 请求方法/路径 + 文档来源 + 更新时间 + 查看详情/调试。
- 接口依赖图谱（M4）：4 KPI（已登记/已关联/参数映射/待验证）+ 接口目录 + 参数流向/全局拓扑/映射清单三个 tab；
  全局拓扑为自绘 SVG（拖拽平移、缩放、适应画布），映射来自 `GET /qa/api/dependencies`，不造假数据。
- 运行详情（M4，ADR-0019）：失败运行可「AI 失败归因」（展示 summary/根因/证据/建议与模型脚注）、
  「一键创建缺陷」，已有缺陷显示 `BUG-###` 与「开始处理/标记已解决/关闭缺陷/重新打开」状态动作；
  运行列表行带缺陷徽标；缺陷状态来自 `GET /qa/api/defects`。
- 已接真实数据：项目概览、知识库、测试点、测试用例、接口管理、测试环境、测试报告、
  接口测试概览（真实 KPI + 最近运行）、节点流「测试用例」页（接口模块 COMPOSE 分组：
  节点流列表 / 520px 编排抽屉（request/wait 步骤增删改排序）/ 选环境执行 / 逐节点执行进度与断言 /
  历史执行）；其余页面按视频保留标题与分组，空态一句说明，不展示假数据；缺陷管理按视频留白（空 region）。
- 节点流执行进度：`ScenarioResultView` 按 `run.steps[]` 渲染 N1…Nn 流水，失败节点默认展开
  `AssertionsTable`，提炼「提取变量」聚合展示；执行与查看结果共用该视图。
- 组件：React 18.3.1 + 自研轻组件与 `qa-*` 样式（`ensureStyle` 注入），无图表库依赖；
  内置 primitives 与 echarts 等后续按需接入，避免 client 产物体积失控。
- Web 模块（M3，ADR-0020）：自动化用例页（列表/新建编辑 TS 脚本/headless/选测试环境执行/结果与证据）、
  测试报告页（web 运行列表 + 步骤/截图/trace 回看）；测试概览、测试套件、公共流程与状态、覆盖率分析占位。
- 数据访问：`fetch(new URL('qa/api/…', document.baseURI))`，先取 `/qa/api/bootstrap` 的
  本机令牌再带 `X-QA-Token`；证据图片/下载用 `?token=` 查询参数（`<img>` 无法带 header）；
  SSE 进度随 M3 运行中心引入。
- 所有 AI 写操作走「草稿态」：AI 产出先落 draft，人工确认后生效（ADR-0011 已接受）。

## 6. 执行引擎（接口在 host 内，Web 在 runner 子进程）

- 接口执行（M2）：`src/host/executor.ts` 在 host 内 fetch，`AbortSignal` 超时（默认 15s，
  上限 60s），响应体上限 2MB；5 种断言（status / jsonpath / contains / max_ms / schema），
  变量提取（jsonpath / regex）；仅允许回环地址，域名白名单随 M3 接入（ADR-0014）。
- Web 执行（M3，ADR-0020）：`src/runner/web-runner.ts` 构建为 `dist/runner/web.cjs`（CJS，node 子进程）：
  - host 写 job JSON `{script,baseUrl,headless,timeoutMs,outDir}` 到临时 job 目录，`ctx.subprocess.spawn`
    的 spec 为 `{argv:[node, dist/runner/web.cjs, jobPath], cwd: <插件根>, stdio:{stdin:'ignore',stdout:{maxBytes:64k},stderr:{maxBytes:64k}}, graceMs:5000}`。
  - runner 用 esbuild `transformSync`（loader ts）把脚本转 CJS 写入 `outDir/script.cjs` 后 require，
    脚本契约 `export default async function ({ page, context, baseUrl, step, assert }) {…}`；
    `playwright-core` 以 `channel:'chrome'` 启动系统 Chrome（无头默认，超时 5–300s，默认 60s）。
  - 证据：tracing 全程开启，成功截 `screenshots/final.png`、失败截 `screenshots/failure.png`，
    结束 `context.tracing.stop({path: 'trace.zip'})`；结果写 `outDir/result.json`
    `{status,steps,error,artifacts,durationMs,browser}`。
  - host 把声明产物复制到 `~/.cache/dsh-qa-suite/artifacts/runs/<RUN-###>/`（`QA_ARTIFACTS_DIR` 可覆盖），
    以 `GET /qa/api/artifacts/:runId/<相对路径>?token=` 只读读取（loopback+令牌，路径越界 404）。
  - 任务协议为「文件 job → result.json」；SSE 实时进度与并行/取消推迟（roadmap）。
- 节点流（M3 地基）：`src/host/scenario.ts` 串行执行 Scenario.steps（request 调 M2 执行器、wait 等待），
  变量从环境带出并在步骤间传递，遇到首个失败/错误即停；`POST /qa/api/scenarios/:id/execute`
  写入 `RUN-###`（kind `scenario`，逐节点结果在 `run.steps[]`）；页面由 client 渲染，执行进度/SSE
  随 M3 运行中心补齐（ADR-0016）。
- 隔离：子进程崩溃不影响 DSH；环境变量需显式传入（DSH 会 scrub 敏感变量）。
- 上限：并发数、单任务超时、最大步数、响应体上限；超限终止并标记 failed。

## 7. 数据与安全

- 实体：Project、RequirementDoc、TestPoint、TestCase、FunctionModule、BusinessRule、Interface、
  Environment、Scenario、Run、Defect、Setting；编号 TP-/CASE-/MOD-/BR-/API-/ENV-/SCN-/RUN-/BUG-；
  域版本 v8（ADR-0019 增 defects 表与 Run.analysis/Run.defectId；ADR-0020 增 webscripts 表与 Run.artifacts）
  （细则见数据契约文档）。
- 密钥：环境 `secret` 变量明文只存 DSH credentials（引用 `QA_SUITE_<ENV>_<KEY>`），API 返回掩码；
  执行时 resolve，缺失 422；运行记录的敏感头与已展开密钥值统一脱敏为 `***`（ADR-0022）。
- 执行上限：后台执行同时最多 3 个（超出 429），接口 15s（1–60s）、Web 60s（5–300s），仅回环地址。
- 路由：仅 127.0.0.1；client 启动时从 host 获取短期令牌，所有非 GET 请求校验令牌。
- 被测地址：默认 localhost/白名单；执行前做 URL 校验，禁止内网扫描行为。

## 8. Round 3 结论（2026-12-02 已确认）

> 2026-12-02 增补（ADR-0017）：工作台改为单入口「测试工作台」+ 顶部模块导航 + 设置页显隐配置；
> 域升 v5 增加 `functionmodules` / `businessrules` 表与 `TestCase.moduleId/review`；
> host 新增 `/qa/api/settings`、`/qa/api/function-modules`、`/qa/api/business-rules`；
> qa.* 工具增至 17 个；`health` 版本 `0.6.0-m4`；域 v7 增 `defects` 表与 `Run.analysis/Run.defectId`。
>
> 2026-12-03 增补（ADR-0020/0021/0022）：Web 执行与证据（域 v8 增 `webscripts`/`Run.artifacts`；
> `health` 0.7.0-m3）→ 运行中心后台执行/取消/筛选（ADR-0021，`health` 0.7.1-m3）→ 安全收尾 F10
> （环境密钥入 DSH credentials、运行记录脱敏、并发上限 3，`health` 0.7.2-m3，ADR-0022）。
>
> 2026-12-03 增补（M4 概览打磨）：项目概览对齐视频——4 KPI（来源文档/功能模块/业务规则/测试点）、
> 测试设计进度（规则/测试点/用例确认率）、需要跟进（草稿与最近失败运行）、功能需求进度表；
> `/qa/api/overview` 增 `progress`、`modules`、`recentRuns`，`health` 0.8.0-m4。
>
> 2026-12-03 增补（M5 验收）：版本 `1.0.0`、`health` 版本 `1.0.0`；DoD F1–F10 均已有实现与自动化证据，
> 验收手册见 [docs/product/acceptance-v1.md](../product/acceptance-v1.md)（含十分钟演示脚本与已知限制）。


- 数据契约：实体/字段/状态机/存储映射见 [data-model.md](data-model.md)（已确认，2026-12-02 评审）。
- AI 写入门控：一律 draft，人工确认后生效；AI 不得覆盖已确认资产（ADR-0011 已接受）。
- 安全：密钥只存 credentials 引用；路由仅 127.0.0.1 + 本机令牌（ADR-0012 已接受）。
- DB 断言节点：v1 不做（schema 预留、UI 灰显），随 v1.1 数据库模块（roadmap 已登记）。
- 验收：DoD 与演示脚本见 [acceptance-v1.md](../product/acceptance-v1.md)（v1.0.0 已就绪）。
