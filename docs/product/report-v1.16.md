# v1.16.0 交付报告：追溯矩阵与缺陷看板视图

> 状态：已交付｜日期：2026-12-03｜版本：`1.16.0`｜关联 ADR：ADR-0053

## 1. 目标

清理 roadmap 中剩余的两个本地可交付界面缺口：①视频级工作台需要「需求文档 → 功能模块 → 业务规则/测试点 → 测试用例」的覆盖断点一览；②缺陷管理需要按状态推进的看板视图。两项均为纯 client 派生视图，不新增存储表、不引入运行时依赖，避免双写不一致与假数据。

## 2. 交付内容

### 2.1 追溯矩阵（项目测试管理）

- 新页「追溯矩阵」，两个 tab：**模块矩阵** 与 **用例追溯**。
- KPI 4 卡：功能模块数、测试点关联用例（linked/total）、缺测试设计模块、用例关联测试点覆盖率。
- 模块矩阵按功能模块聚合：来源文档、业务规则数、测试点数、测试用例数、测试点→用例完成度（进度条 + 分数）、四档追溯状态：
  - `complete` 完整（有测试点且关联用例）；
  - `partial` 部分（部分测试点缺用例）；
  - `missing` 缺测试点或缺用例；
  - `no-design` 无测试设计（有规则/用例但无测试点）。
- 「未归属模块」行兜底无 moduleId 的 34 条用例，避免统计漏项；筛选（模块 / 状态 / 搜索）+ 空态「去功能需求 / 去测试点 / 去测试用例」CTA。
- 用例追溯：逐条列出用例编号、标题、功能模块、关联测试点、关联接口、关联节点流、优先级、状态与操作；「查看接口」跨页打开接口详情抽屉。
- 数据来自既有 `GET /qa/api/docs|function-modules|business-rules|testpoints|cases`，只读派生，不写库。

### 2.2 缺陷看板（缺陷管理）

- 顶部「列表视图 / 看板视图」切换，列表视图保持原行为。
- 看板 4 列：待处理 / 处理中 / 已解决 / 已关闭，列头显示计数与空态「暂无缺陷」。
- 卡片：编号 + 严重级徽标、标题、指派、关联运行（可点开 RunDrawer）、更新时间、`详情` + 合法状态流转按钮（开始处理 / 标记已解决 / 关闭 / 重新打开）。
- 点击卡片或标题直接打开缺陷详情抽屉；卡片内按钮阻止冒泡避免误触。
- 复用既有缺陷状态机与 `DEFECT_ACTIONS`，不新增后端接口。

### 2.3 跨页动作桥扩展

- `requestPageAction('api','interfaces','api:open-interface',{ interfaceId })` 携带 payload；接口管理页 `usePageAction` 消费后 `setDetailId(payload.interfaceId)` 直接打开对应接口详情抽屉。
- 复用 v1.11 的 `qa:page-action` CustomEvent（立即 + 120ms 双派发、5s 过期），不新增 URL/hash 或全局状态。

### 2.4 存储与依赖

- 无存储域变更（仍 `qa_suite` **v18**，compatibleVersions 1–17），表结构不变，无数据迁移。
- 无新增运行时依赖；React 18.3.1 外部化与 `window.__ModuleLoader__` 产物格式不变。

## 3. 验证证据

- `pnpm typecheck`、`pnpm build`、`pnpm test` 全绿。
  - client smoke **817 断言**：新增 追溯矩阵/模块矩阵/用例追溯/列表视图/看板视图/测试点→用例/`api:open-interface`；SSR 首屏断言追溯矩阵静态文案；缺陷页 SSR 断言列表/看板切换；页面矩阵新增 `testsuite/traceability`。
  - host smoke 全段通过（含 v1.16 无 schema 变更复核；health version 断言 1.16.0）。
- 真实宿主 GUI（Playwright + Chrome headless 1600×1000，`artifacts/ui-audit/after-v116/`，不入库，0 console error）：
  - 缺陷看板：4 列（待处理/处理中/已解决/已关闭）、2 张卡片、点击卡片打开详情抽屉；
  - 追溯矩阵：标题 + KPI、8 列表头、3 行（商品搜索/账号认证/未归属模块）；
  - 用例追溯：9 列表头、38 行；
  - 跨页接口：矩阵用例行「查看接口」→ 顶栏切到「接口自动化测试」并打开接口详情抽屉（`bridgeOk=true`）。
- 宿主 `/qa/api/health`：version `1.16.0`、storage `qa_suite` v18、规划中页仍 3 个（APP 设备工作台/环境与模拟 + Web 探索测试）。

## 4. 明确推迟

- 追溯矩阵的自动统计明细/导出、按需求文档维度的覆盖率趋势：后续评估，v1.16 只做只读派生矩阵。
- 缺陷看板拖拽换列：需要额外交互与无障碍处理，当前用合法状态按钮流转，暂不做拖拽。
- APP 真机执行/投屏、Web 视觉探索、MySQL/PostgreSQL、多租户与团队协同继续按 roadmap 推迟并逐条说明。

## 5. 文件与提交

涉及：`src/client/client.tsx`、`scripts/smoke-client.mjs`、`scripts/smoke-host.mjs`、`src/host/index.ts`、`package.json` 与 docs。

提交按主题拆分：

- `feat:` 追溯矩阵与缺陷看板视图（v1.16）；
- `test:` smoke 覆盖看板/追溯矩阵/跨页接口动作；
- `docs:` v1.16.0 交付报告、数据模型、ADR、roadmap、验收记录；
- `chore:` 版本号升至 1.16.0。

## 6. 后续

roadmap 本地可交付项已全部落地；随后做最终全量回归（全页一致性扫描、真实宿主逐页截图、`pnpm test` 复核）并汇总最终报告，再通知验收。外部硬件/服务依赖保持推迟并逐条登记。
## 7. 最终全量回归（2026-12-03）

- `pnpm typecheck` / `pnpm build` / `pnpm test`（host smoke 全段 + client smoke **817 断言**）exit 0；`node scripts/smoke-web.mjs` exit 0（真实 Chrome 158：通过运行 + 预期失败运行 + PDF 123817 bytes 证据链）。
- 真实宿主 GUI 终验：CLI 审计宿主 `127.0.0.1:7801`，`/qa/api/health` version **1.16.0**、storage `qa_suite` v18、19 个 `qa.*` 工具、preset test-mode ok。
- 全插件 **61 页**逐页 GUI 回归（Playwright + Chrome headless 1600×1000，截图 63 张存 `artifacts/ui-audit/after-v116-final/`，不入库）：`pageCount=61`、`noTitle=[]`、`overflow=[]`、`disabled=[]`（无禁用无原因按钮）、`placeholders=[]`（无裸占位）、`noSub=[]`、`errors=[]`（0 console error）；规划中页恰为 3 个（Web 探索测试、APP 设备工作台、环境与模拟），其余页面真实可用。
- 终验截图复核：缺陷看板 4 列可见（待处理 1 / 处理中 0 / 已解决 0 / 已关闭 1，含 BUG-002、BUG-001 卡片与状态按钮）；追溯矩阵 KPI、三行（商品搜索 / 账号认证 / 未归属模块）、四档状态与筛选正常。
