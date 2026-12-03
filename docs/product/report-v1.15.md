# v1.15.0 交付报告：服务器数据采集（Prometheus 兼容 HTTP 数据源）

> 状态：已交付｜日期：2026-12-03｜版本：`1.15.0`｜关联 ADR：ADR-0052

## 1. 目标

性能测试模块此前只剩「服务器数据采集」一个规划中页（另两个规划页是 APP 设备工作台/环境与模拟、Web 探索测试）。真实 Prometheus 集群属于外部依赖，但「采集器配置 + PromQL 查询 + 面板保存」本身是纯本地能力，且 Prometheus HTTP API 已是事实标准。本轮以 **Prometheus 兼容 HTTP 数据源** 落地该页：host 代理查询、只允许回环地址、面板存本地，并用靶场内的 `/metrics` 兼容桩完成端到端本地验证，不引入 Prometheus/JMeter 依赖、不伪造真实集群指标。

## 2. 交付内容

### 2.1 数据模型（存储域 v18）

- `PerfCollector`（`PCOLL-###`，表 `perfcollectors`）：`name`(1–120)、`description`(≤500)、`baseUrl`(1–1000)、`panels`(≤12)、`meta`。
- `PerfCollectorPanel`（`PANEL-###`）：`name`(1–120)、`expr`(1–2000)、`category`(`network|mysql|redis|custom`，默认 custom)、`unit`。
- 项目计数器增 `pcoll`；`formatId` 前缀增 `PCOLL`；域版本 17 → 18，`compatibleVersions` 1–17。
- `health.tables` 补齐 `perfDatasets` / `perfPlans` / `perfCollectors` 三项（v1.13 的 perf 表此前未登记）。

### 2.2 宿主 API 与采集语义

- `GET|POST /qa/api/perf/collectors`、`GET|PATCH|DELETE /qa/api/perf/collectors/:id`（不存在 404「性能采集器不存在：<id>」）。
- `POST /qa/api/perf/collectors/:id/query`：代查 `<baseUrl>/api/v1/query_range`（query/start/end/step），复用 `assertUrlAllowed` **只允许回环/白名单地址**（否则 422「采集器地址不可用：…」），`AbortController` 6s 超时；解析 matrix `values` 与 vector `value`，最多返回 8 条序列与 `stats {count,min,max,avg,last}`。
- 错误口径：采集器 `status!=='success'` → 424「采集器返回失败：…」；非 2xx → 424「采集器返回 HTTP <status>」；网络异常 → 424「采集器查询失败：…」；参数越界 → 422（expr ≤2000、rangeSeconds 60–86400 默认 900、stepSeconds 5–3600 默认 60）。
- `POST /qa/api/perf/collectors/:id/test`：用表达式 `up`、300s/60s 查询，返回延迟与采样点数，供新建模态「测试连接」使用。

### 2.3 页面

- **服务器数据采集**：KPI（采集器 / 已保存面板 / 当前数据源）；采集器表格（编号/名称/地址/面板/更新时间/操作：查询·测试连接·编辑·删除）；PromQL 查询编辑器（数据源、15m/1h/3h、30/60/300s、表达式默认 `up`）；运行查询后展示 5 张统计卡（采样点/最小/平均/最大/最新）+ 纯 SVG 折线；「保存为面板」；已保存面板表格（面板/表达式/分类/操作：运行·删除）；空态 CTA。
- **性能概览**：KPI「服务器数据采集」改为真实采集器数量；底部原 3 张静态占位卡替换为采集器卡片（名称/面板数/baseUrl/首个面板迷你曲线）+「查看服务器数据采集」入口；无采集器时诚实空态 + 新建采集器 CTA。
- 规划中页：性能采集页移除后，全插件规划中页 4 → 3（APP 设备工作台、环境与模拟 + Web 探索测试）。

### 2.4 本地验证桩

`examples/target/server.mjs` 新增 `GET /metrics/api/v1/query_range` 与 `GET /metrics/api/v1/query`：按 query 关键字生成确定性合成序列（network/node_ ≈ 40±12、mysql ≈ 12±5、redis ≈ 900±120、up=1），matrix/vector、`status: success`，metric 带 `__name__/instance/job`。用于无外部 Prometheus 时验证采集链路。

## 3. 验证证据

- `pnpm typecheck`、`pnpm build`、`pnpm test` 全绿。
  - client smoke **799 断言**：perf bundle 断言含「Prometheus 兼容」「新建采集器」「运行查询」「保存为面板」；perf SSR 矩阵新增 `['collectors','服务器数据采集']`。
  - host smoke 新增 v1.15 段：创建采集器 → 列表 → `/test`（ok、samples>0）→ `/query`（series>0、stats.count>0）→ 非白名单地址 422 → PATCH 保存 `PANEL-001` → DELETE → 列表清空；输出「v1.15: 采集器=PCOLL-001 连接测试=6 采样点 查询序列=2 非白名单=422 面板=PANEL-001」。
- 真实宿主 GUI（Playwright + Chrome，`artifacts/ui-audit/after-v115/`，不入库）：性能测试 → 服务器数据采集（空态）→ 新建采集器「本机靶场指标」→ 测试连接成功 → 运行查询（1 条序列 / 16 采样点）→ 保存面板「健康检查 up」→ 性能概览显示采集 KPI=1 与迷你曲线；全程 0 console error；测试采集器已清理、无残留。
- 宿主 `/qa/api/health`：version `1.15.0`、storage `qa_suite` v18、tables 含 `perfCollectors`。

## 4. 明确推迟

- 真实 Prometheus 服务对接（多数据源鉴权/告警/PromQL 校验）与 JMeter/Locust 外接引擎：属 v2，依赖外部服务。
- 采集器仅支持单条 PromQL 查询与最多 12 个面板；图表为轻量 SVG 折线，不做 Prometheus 原生图例/区间选择。
- APP 真机执行/投屏、Web 视觉探索、MySQL/PostgreSQL、多租户与团队协同继续按 roadmap 推迟。

## 5. 文件与提交

涉及：`src/shared/entities.ts`、`src/host/domain.ts`、`src/host/index.ts`、`src/client/client.tsx`、`examples/target/server.mjs`、`scripts/smoke-host.mjs`、`scripts/smoke-client.mjs`、`package.json` 与 docs。

提交按主题拆分：

- `feat:` 服务器数据采集（Prometheus 兼容 HTTP 数据源）与性能概览迷你曲线（v1.15）；
- `test:` smoke 覆盖采集器 CRUD/查询/连接测试；
- `docs:` v1.15.0 交付报告、数据模型、ADR、roadmap、验收记录；
- `chore:` 版本号升至 1.15.0。

## 6. 后续

继续清理 roadmap 本地可交付项：需求-规则-用例追溯矩阵、缺陷看板视图等；随后做全量回归（全页一致性扫描、真实宿主逐页截图）与最终报告，再通知验收。外部硬件/服务依赖保持推迟并逐条登记。
