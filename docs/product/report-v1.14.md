# v1.14.0 交付报告：APP 自动化本地五页（公共流程 / 串行套件 / 批量回归 / 测试报告 / 功能覆盖）

> 状态：已交付｜日期：2026-12-03｜版本：`1.14.0`｜关联 ADR：ADR-0051

## 1. 目标

APP 自动化模块此前 9 个页面里有 7 个是「规划中」说明页，只有设备管理与自动化用例可用。其中 5 页（公共流程、串行套件、批量回归、测试报告、功能覆盖）本质是资产登记、编排与只读派生统计，不依赖 adb/Appium 也能真实可用。本轮把这 5 页落地，APP 模块规划中页由 7 个减为 2 个（设备工作台、环境与模拟仍依赖真机/模拟器），全插件的规划中页从 12 个减为 4 个。

## 2. 交付内容

### 2.1 数据模型（存储域 v17）

- `AppFlow`（`AFLOW-###`，表 `appflows`）：`name`(1–120)、`description`(≤500)、`content`(≤200000)、`meta`。公共流程是可复用的 APP 步骤片段资产，供串行套件引用。
- `Suite`：`kind` 由 `scenario|web` 扩为 `scenario|web|app`，新增 `appScriptIds: APP-###[]`（最多 20，默认空数组）。
- 项目计数器增 `aflow`；`Overview.counts` 增 `appFlows`；域版本 16 → 17，`compatibleVersions` 1–16。

### 2.2 宿主 API

- `GET|POST /qa/api/appflows`、`GET|PATCH|DELETE /qa/api/appflows/:id`；不存在返回 404「APP 公共流程不存在：<id>」。
- 套件创建/更新：`kind==='app'` 时校验每个 `appScriptIds` 存在，否则 404「APP 脚本不存在：<id>」。
- `POST /qa/api/suites/:id/run`：`kind==='app'` 明确返回 422「APP 串行套件执行依赖 Appium 与真机/模拟器（v2 推迟项）；当前可维护套件与回归清单。」，不写运行记录、不伪造证据。

### 2.3 页面

- **APP 公共流程**：KPI（流程数 / 内容字符）、表格（编号/名称/说明/字符数/更新时间/操作）、新建与编辑模态、查看抽屉（内容 + 复制）、空态 CTA。
- **APP 串行套件**：KPI（套件 / 脚本引用 / 已纳入脚本）、新建与编辑（勾选 APP 脚本，可写说明）、表格（编号/名称/脚本数/脚本/更新时间/操作）、脚本顺序抽屉 + 跳转批量回归；执行按钮禁用并标注「依赖 Appium（v2）」。
- **批量回归**：从 APP 套件、脚本、设备派生回归批次（批次/名称/脚本数/在线设备/状态）；KPI 回归批次 / 可编排批次 / 在线设备；空态引导去串行套件。
- **测试报告**：KPI（APP 脚本 / 串行套件 / 执行记录 0）；运行记录区诚实空态「APP 尚无执行记录」并说明真机执行接入后才会产生证据；资产就绪度表（脚本 / 平台 / 所属套件 / 状态「未执行（v2）」）。
- **功能覆盖**：KPI（脚本 / 公共流程 / 串行套件 / 在线设备）；按 Android / iOS 统计脚本数、已纳入套件数、编排覆盖率与说明；明确标注执行覆盖依赖 v2。
- 页面均使用 `PageHead` + `ownHead` 单页头，视觉与已对齐的 DSH 原生设计系统一致。

## 3. 验证证据

- `pnpm typecheck`、`pnpm build` 通过。
- `pnpm test` 全绿：
  - client smoke **794 断言**（新增 APP 五页 bundle 文案断言与 `flows/serial-suites/regressions/reports/coverage` SSR 矩阵，断言不含「这个页面还没有实现」）；
  - host smoke 新增 v1.14 段：公共流程创建/列表/PATCH → APP 脚本创建 → `kind=app` 套件创建（含 `appScriptIds`）/PATCH → 引用不存在脚本 404 → 执行 422（错误文案含 Appium）→ `suites?kind=app` 列表 → `overview.counts.appFlows===1` → 清理；输出含「v1.14: 公共流程=AFLOW-001 串行套件=SUITE-004 脚本=APP-002 引用校验=404 执行=422(Appium)」。
- 真实宿主 GUI（Playwright + Chrome，`artifacts/ui-audit/after-v114/`，不入库）：APP → 自动化用例新建脚本 → 公共流程新建并查看 → 串行套件勾选脚本 → 批量回归显示「待接入 Appium」与批次 → 测试报告诚实空态与就绪度 → 功能覆盖平台表；全程 0 console error。
- 数据落库可复核：`AFLOW-001`、`SUITE-002`（`appScriptIds=[APP-001]`）、`APP-001` 作为演示数据保留在共享存储。

## 4. 明确推迟

- APP 真机执行、投屏、视觉模型操作、录制回放：依赖 adb/Android SDK/Appium 与视觉模型，仍属 v2；设备工作台、环境与模拟保留「规划中」说明页并给出当前可用替代。
- APP 套件执行：接口返回 422、UI 禁用执行按钮，避免出现假执行与假报告。
- 其余外部依赖（Prometheus/JMeter、MySQL/PostgreSQL、Web 视觉探索）继续按 roadmap 推迟。

## 5. 文件与提交

本轮涉及：`src/shared/entities.ts`、`src/host/domain.ts`、`src/host/index.ts`、`src/client/client.tsx`、`scripts/smoke-client.mjs`、`scripts/smoke-host.mjs`、`package.json` 与 docs。

提交按主题拆分：

- `feat:` APP 公共流程、串行套件与只读回归/报告/覆盖页；
- `test:` smoke 覆盖 APP 五页与公共流程/串行套件；
- `docs:` v1.14.0 交付报告、数据模型、ADR、roadmap、验收记录；
- `chore:` 版本号升至 1.14.0。

## 6. 后续

继续按 roadmap 清理本地可交付项：Prometheus 兼容服务器数据采集（本地 stub 验证采集链路）、追溯矩阵与缺陷看板等；外部硬件/服务依赖保持推迟并逐条登记。全部完成后做全量回归、一致性扫描与真实宿主逐页截图，再通知验收。
