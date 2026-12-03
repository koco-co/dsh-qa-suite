# v1.13.0 交付报告：压测数据集、数据驱动压测与压测计划

> 状态：已交付｜日期：2026-12-03｜版本：`1.13.0`｜关联 ADR：ADR-0050

## 1. 目标

性能测试模块此前只有「内置 HTTP 压测」的场景、执行与记录；视频里出现的数据驱动（压测数据集）与压测计划在 roadmap 中长期标为推迟。本轮在不引入 JMeter/Locust/Prometheus 等外部依赖的前提下，把这两项本地能力补齐，让性能模块从「规划中 3 页」收敛为「规划中 1 页（服务器数据采集）」。

## 2. 交付内容

### 2.1 数据模型（存储域 v16）

- `PerfDataset`（`PDATA-###`，表 `perfdatasets`）：`name`、`description`、`rows`（1–500 行、每行字符串键值）、`meta`。
- `PerfPlan`（`PPLAN-###`，表 `perfplans`）：`scenarioId`、`cron`（5 段）、`enabled`（默认 true）、`lastRunAt`/`lastRunId`/`lastError`。
- `PerfScenario` 增 `datasetId`；`PerfResult` 增 `datasetRows`；项目计数器增 `pdata`/`pplan`；域版本 15 → 16，`compatibleVersions` 1–15。

### 2.2 宿主 API

- `GET|POST /qa/api/perf/datasets`、`GET|PATCH|DELETE /qa/api/perf/datasets/:id`；被场景引用时删除返回 409，提示先解绑。
- `GET|POST /qa/api/perf/plans`、`GET|PATCH|DELETE /qa/api/perf/plans/:id`、`POST /qa/api/perf/plans/:id/run`；计划列表附 `nextRunAt`（停用为 null）。
- 压测执行统一走 `runPerfScenarioShared`：按数据集行轮换请求，替换 URL/请求头/请求体中的 `{{变量}}`，结果落 `Run.perf.datasetRows`；手动压测与计划执行共用同一条链路。
- 调度器新增压测计划定时器；停用/删除计划会清理定时器；`nextRunAt` 仅对启用计划返回时间。

### 2.3 页面

- 新增「压测数据集」页：KPI（数据集/总数据行/被引用）、JSON 数据行编辑与 CSV 导入、表格与数据行抽屉、新建/编辑模态。
- 新增「压测计划」页：KPI（压测计划/已启用/下次执行/最近执行）、新建/编辑（场景、cron、启用）、立即执行后提示并打开压测报告。
- 压测场景页：新增数据集绑定、编辑场景、场景定义与数据行预览、开始压测后报告标注「数据行 N」；页头增加「压测数据集」入口。
- 性能概览：数据集/计划/采集 KPI 改为真实数量，「数据集」「计划」可点击跳转；场景/数据集/计划三页使用 `ownHead` 避免标题重复。

## 3. 验证证据

- `pnpm typecheck`、`pnpm build` 通过。
- `pnpm test` 全绿：
  - client smoke **778 断言**（新增压测数据集/CSV 导入/压测计划/立即执行与 datasets、plans 页面 SSR 矩阵）；
  - host smoke 新增 v1.13 段：数据集 CRUD → 场景绑定 → 执行行数 2 → 计划创建（停用 nextRunAt 为 null）→ 立即执行 → 非法 cron 422 → 被引用数据集删除 409 → 解绑后删除；输出含「v1.13: 数据集=PDATA-001 行=2 数据驱动行数=2 计划=PPLAN-001 立即执行=RUN-0xx 引用保护=409」。
- 真实宿主 GUI（Playwright + Chrome，`artifacts/ui-audit/after-v113/`，不入库）：性能概览 → 新建数据集（3 行 JSON）→ 新建场景绑定数据集并开始压测 → 报告显示「数据行 3」（请求数 11,410、TPS 11410、P99 0ms、错误率 0%）→ 新建计划（cron `0 9 * * 1-5`）→ 立即执行 → 报告正常；全程 0 console error，测试数据已通过 API 清理。
- 页面体验：数据集/场景/计划均单页头（无重复标题）、数据行可横向滚动、停用计划明确显示「停用」与空下次执行。

## 4. 明确推迟

- JMeter/Locust/k6 外接引擎：需外部压测后端与结果解析，仍属 v2。
- Prometheus 服务器数据采集与 PromQL：需要监控栈；本轮性能概览采集卡仍明确标注未接入（后续 v1.15 以本地 Prometheus 兼容 stub 验证采集链路）。
- 压测 SLA 阈值可配置：当前为内置默认阈值（P95≤2000ms、P99≤5000ms、错误率≤1%），配置化留待后续。

## 5. 文件与提交

本轮涉及：`src/shared/entities.ts`、`src/host/domain.ts`、`src/host/perf.ts`、`src/host/index.ts`、`src/client/client.tsx`、`scripts/smoke-client.mjs`、`scripts/smoke-host.mjs`、`package.json` 与 docs。

提交按主题拆分：

- `feat:` 性能数据集、数据驱动压测与压测计划；
- `test:` smoke 覆盖数据集/数据驱动/计划；
- `docs:` v1.13.0 交付报告、数据模型、ADR、roadmap、验收记录；
- `chore:` 版本号升至 1.13.0。

## 6. 后续

继续按 roadmap 清理本地可交付项：APP 自动化可本地实现的页面（公共流程/串行套件/批量回归/测试报告/功能覆盖）、Prometheus 兼容采集链路、追溯矩阵与缺陷看板；外部硬件/服务依赖保持推迟并逐条登记。全部完成后做全量回归、一致性扫描与真实宿主逐页截图，再通知验收。
