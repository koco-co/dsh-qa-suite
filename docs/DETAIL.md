# AI 测试平台（dsh-qa-suite）

DSH 插件包详情页。本文件由插件注册表的 `meta.detail` 引用，描述这个 bundle 能做什么、
怎么用、当前做到哪一步。

## 是什么

`dsh-qa-suite` 是一个装进 DeepSeek Harness 的 AI 测试工作台：在 DSH 侧栏新增 7 个
模块入口（项目测试管理 / 接口自动化测试 / web自动化测试 / APP自动化测试 / 性能测试 /
数据库测试 / 缺陷管理，按演示视频的插件结构复刻），每个模块在客户端区域打开整页工作台，
v1 覆盖 **需求 → 测试点 → 用例 → 接口 / Web 执行 → 报告 → 缺陷** 的纵向闭环。

- **Host 半边**（`src/host/index.ts` → `dist/host/index.js`）：数据存储域、本地 HTTP API、
  后续的执行器 / 后台任务 / QA 工具。
- **Web 半边**（`src/client/client.tsx` → `dist/client/client.js`）：原生 React 18 页面，
  注册 `main` 面板与左侧 `sidebar.panellist` 入口（不使用 iframe）。

## 当前状态（M3 进行中：节点流地基已落地，信息架构按演示视频复刻）

- 宿主侧打开 `qa_suite` 存储域（`storageDomain` v4，JSON per-record），已建
  `projects/docs/testpoints/cases/interfaces/environments/scenarios/runs/settings/smoke` 表。
- 本地 API：`/qa/api/health`、`/qa/api/bootstrap`、`/qa/api/overview`，M1 资产 CRUD，
  M2 的 `interfaces`（含 `/import` OpenAPI 3 导入去重）、`environments`、
  `/execute`（5 种断言 + JSONPath/Regex 变量提取，仅回环地址）、`runs` 运行记录，
  M3 节点流 `scenarios` CRUD 与 `/qa/api/scenarios/:id/execute`（串行步骤、变量传递、失败即停，
  逐节点结果写 `Run.steps[]`）（全部 loopback + `X-QA-Token`）。
- 项目测试管理：项目概览 / 知识库 / 测试点 / 测试用例（已实现，其余页面占位）；
  接口自动化测试：测试概览（真实 KPI + 回放趋势/结果分布/最近测试活动）/ 接口管理（KPI/筛选/详情抽屉调试）/
  测试环境 / 测试报告（运行详情抽屉）/ 测试用例（节点流：列表、编排抽屉、执行进度、历史执行）
  （已实现，其余占位）；
  web / APP / 性能 / 数据库模块只保留视频页面骨架与空态，缺陷管理按视频留白。
  新建内容先落 draft，人工「确认」后生效。
- 测试模式 preset（`ctx.agentPresets.register`，id `test-mode`）与 10 个 `qa.*` 工具：
  文档/测试点/用例的查询与草稿创建、`qa_set_status`，以及 M2 的 `qa_list_interfaces` /
  `qa_create_interfaces` / `qa_run_interface`。工具经本机 API 读写资产，
  编号、校验与草稿态只有宿主一套逻辑；preset 子插件（`dsh-qa-suite/preset-agent`）注入测试工作流提示词。

## 使用

1. `pnpm build` 后，在 DSH 插件管理中安装本 bundle（本地路径指向本仓库根目录）。
2. 重启 DSH（替换已装包必须重启宿主），左侧栏出现 7 个模块入口，点击任一模块进入。
   接口模块的「测试报告」页可做接口调试；AI 会话选「测试模式」后用 `qa.*` 工具生成草稿。
3. 在「知识库」粘贴 PRD，在「测试点 / 用例」建资产；草稿确认后进入已生效状态。

数据落在 DSH 自己的存储域（`qa_suite`），不写系统数据库；密钥只以 DSH
credentials 引用形式保存，不落盘明文。

## 安全

- 本地 API 只监听 127.0.0.1；写操作要求本机令牌（`X-QA-Token`，仅经 loopback
  的 `/qa/api/bootstrap` 下发）。
- 被测系统只允许本机 / 白名单地址；批量执行与写操作需上限与二次确认。
- 被测数据脱敏后进入报告；不在仓库、日志、报告中出现明文密钥。

## 文档

仓库文档入口见 `docs/README.md`：

- 产品范围：`docs/product/scope-v1.md`
- 路线图与推迟项：`docs/product/roadmap.md`
- 架构：`docs/architecture/overview.md`
- 关键决策：`docs/adr/README.md`
