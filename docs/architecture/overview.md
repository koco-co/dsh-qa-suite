# 架构总览（v1 草案）

> 状态：草案（待 Round 3 数据契约/安全确认后定稿）｜更新：2026-12-02
> 依据：ADR-0001 ~ ADR-0009；能力事实见 [../reference/dsh-plugin-capabilities.md](../reference/dsh-plugin-capabilities.md)。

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
    P[qa-suite host 插件<br/>lib/index.js]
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

```text
package.json         # name, dsh.bundle.patch, dsh.client{platform:web, inject, immediately}
cordis.patch.yml     # 向 DSH 组合树插入 qa-suite 插件
lib/index.js         # host 入口：export name / inject / apply(ctx)
lib/**               # host 与 runner 的构建产物（ESM）
client/client.js     # client 产物：window.__ModuleLoader__.load({ id, factory })
skills/*/SKILL.md    # QA Skill（可选，随 bundle 分发）
assets/              # 图标等静态资源
```

构建由 `scripts/` 驱动（host: tsc/tsdown；client: tsdown + 外部化 React），
本地安装通过 `plugin_manager install_bundle` 指向本目录绝对路径（先 build）。

## 4. host 分层

1. **存储层**：`storageDomain('qa_suite')`，按实体分 store（projects / docs / testpoints / cases /
   interfaces / environments / scenarios / runs / results / defects / settings），运行记录用 per-record。
2. **契约层**：`src/shared/` 定义实体类型、状态机、API DTO、断言 DSL；host/client/runner 共用。
3. **API 层**：`ctx.webServer.register({ kind: 'prefix', path: '/qa/api' })` 提供 REST；
   运行事件走 `/qa/api/runs/:id/events` SSE；`settings` 等请求带本机令牌头校验。
4. **编排层**：运行中心把「用例/场景 → 执行任务」写入队列，经 `ctx.jobs` 后台执行；
   取消/超时由 jobs + subprocess 句柄管理；定时回归留 v1.1（`ctx.schedule`）。
5. **执行层**：`ctx.subprocess.spawn(node lib/runner/main.js)`，runner 读取任务 JSON、
   逐步执行并写事件文件/stdout 行（NDJSON），host 汇总为 SSE 与结果存储。
6. **AI 层**：`ctx.llm.stream()` 做测试点/用例生成、失败归因；界面按钮调用 host 端点；
   另为「QA 测试模式」会话注册 `qa.*` 工具（带 output schema）、QA Skill 与系统提示词区段。

## 5. client 结构

- 注册 1 个 `sidebar.panellist` 入口（id `qa-suite`，标题「AI 测试平台」）+
  1 个 keyed `main` 面板；先注册 main 再注册 panellist，id 必须一致。
- 面板内部用「顶部模块导航 + hash 二级路由」切换 16 个页面；只渲染 active 页面（面板常驻）。
- 组件：React + `@deepseek-ai/dsh-client-ui-primitives`（Button/Modal/Toast 等）+ DSH 主题 token；
  图表用 echarts（打包进 client.js）；表格/表单自研轻组件。
- 数据访问：`fetch(new URL('qa/api/…', document.baseURI))`，统一封装错误与 loading；
  运行进度用 EventSource 订阅 SSE，页面失焦时降频/断开。
- 所有 AI 写操作走「草稿态」：AI 产出先落 draft，人工确认后生效（ADR-0011 待确认）。

## 6. 执行引擎（runner）

- 入口 `lib/runner/main.js`，每种类型一个 worker：
  - `api`：fetch/undici 发请求，执行 5 种断言与变量提取，记录请求/响应/耗时/断言 diff。
  - `web`：Playwright（`channel:'chrome'`，系统 Chrome）执行 TS 脚本，开启 trace/截图。
- 任务协议：stdin/文件读 `JobSpec`，stdout 逐行 NDJSON 事件（started/step/finished/metrics），
  结束写 `JobResult`；host 负责校验与落库。
- 隔离：子进程崩溃不影响 DSH；环境变量需显式传入（DSH 会 scrub 敏感变量）。
- 上限：并发数、单任务超时、最大步数、响应体上限；超限终止并标记 failed。

## 7. 数据与安全

- 实体：Project、RequirementDoc、TestPoint、TestCase、Interface、Environment、Scenario、
  Run、RunResult、Defect、Setting；编号 TP-/CASE-/API-/RUN-/BUG-（细则见数据契约文档）。
- 密钥：只存 credentials 引用（DSH credentials 服务），渲染时掩码；日志与报告中不出现明文。
- 路由：仅 127.0.0.1；client 启动时从 host 获取短期令牌，所有非 GET 请求校验令牌。
- 被测地址：默认 localhost/白名单；执行前做 URL 校验，禁止内网扫描行为。

## 8. 待定（Round 3）

- 数据契约字段与状态机细节（下一节补 `data-model.md`）。
- AI 写入门控（draft/confirm）与「AI 不得覆盖已确认资产」的边界。
- 验收演示脚本与 DoD 的最终签字。
- Q19a 的 DB 断言节点与「数据库模块不在 v1」的冲突裁定。
