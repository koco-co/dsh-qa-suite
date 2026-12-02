# AI 测试平台（dsh-qa-suite）

DSH 插件包详情页。本文件由插件注册表的 `meta.detail` 引用，描述这个 bundle 能做什么、
怎么用、当前做到哪一步。

## 是什么

`dsh-qa-suite` 是一个装进 DeepSeek Harness 的 AI 测试工作台：在 DSH 侧栏新增
「AI 测试平台」入口，在客户端区域打开一个整页工作台，覆盖 **需求 → 测试点 → 用例 →
接口 / Web 执行 → 报告 → 缺陷** 的纵向闭环。

- **Host 半边**（`src/host/index.ts` → `dist/host/index.js`）：数据存储域、本地 HTTP API、
  后续的执行器 / 后台任务 / QA 工具。
- **Web 半边**（`src/client/client.tsx` → `dist/client/client.js`）：原生 React 18 页面，
  注册 `main` 面板与左侧 `sidebar.panellist` 入口（不使用 iframe）。

## 当前状态（M1 进行中）

- 宿主侧打开 `qa_suite` 存储域（`storageDomain`，JSON per-record），已建
  `projects/docs/testpoints/cases/settings/smoke` 表。
- 本地 API：`/qa/api/health`、`/qa/api/bootstrap`、`/qa/api/overview` 以及
  `projects/docs/testpoints/cases` 的 CRUD（loopback + `X-QA-Token`）。
- 面板四个页签：概览、知识库、测试点、用例；新建内容先落 draft，人工「确认」后生效。
- 待做（M1 剩余）：独立 QA 测试模式 preset 与 AI 生成工具（需求→测试点→用例）。

## 使用

1. `pnpm build` 后，在 DSH 插件管理中安装本 bundle（本地路径指向本仓库根目录）。
2. 刷新页面（替换已装包需重启宿主），左侧栏出现「AI 测试平台」，点击进入。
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
