# v1.12.0 交付报告：公共 SQL 模板库

> 状态：已交付｜日期：2026-12-03｜版本：`1.12.0`｜关联 ADR：ADR-0049
> 上游目标：用户 m04345「继续」——按 roadmap 自主推进本地可交付项；本版消灭数据库测试模块最后一个「规划中」页面。

## 1. 目标与判断

- 视频里「公共 SQL」是真实页面：可保存常用 SQL、复用查询。v1.9 起该页只有「规划中」说明页（依赖 MySQL/PostgreSQL 的说法过宽：模板库本身是纯本地能力）。
- 本版把「公共 SQL」做成真实模板库：只读 SQL 模板 CRUD + 参数占位 + 从查询页另存 + 一键运行回查询页，**不引入多数据库方言、不新增执行通道**。
- 同时补齐 SQL 查询页的两处缺口：参数绑定（`{{name}}`）与「从公共 SQL 载入 / 另存为公共 SQL」。

## 2. 交付内容

### 2.1 数据与接口

- 新实体 `SqlSnippet`（`SQL-###`）与域表 `sqlsnippets`：存储域 **v15**（compatibleVersions 1–14，自动升级）。
- 字段：`name(1..120)`、`description(≤500)`、`connectionId: DB-### | null`、`sql(1..20000)`、`meta{createdAt,updatedAt,createdBy}`。
- 路由：`GET|POST /qa/api/sqlsnippets`、`GET|PATCH|DELETE /qa/api/sqlsnippets/:id`。
  - 列表支持 `q`（名称/SQL/说明）与 `connectionId` 过滤，返回 `{items, counts{total, withConnection, withParams}}`。
  - 归属连接不存在返回 404「数据库连接不存在：DB-xxx」；`PATCH` 支持改名/改 SQL/改连接。
- 执行链路不变：参数由 client 用「绑定参数」JSON 替换后调用既有 `POST /qa/api/db/query`；host 仍走 `sqlite3 -readonly` + `assertReadOnlySql`（select/with/explain/pragma，单条，最多 200 行）。

### 2.2 页面

- **数据库测试 → 公共 SQL**（新页，替换规划中说明页）：
  - 页头（标题/副标题/刷新/新建 SQL）+ 4 KPI（模板总数、已绑定连接、含绑定参数、最近更新）。
  - 搜索 + 连接筛选；表格列：编号 / 名称与 SQL 摘要 / 适用连接 / 参数标签 / 更新时间 / 操作（运行·编辑·删除）。
  - 新建/编辑模态：名称、适用连接（可「未绑定（运行时选连接）」）、说明、SQL；空态带「新建 SQL」CTA 与「清空筛选」。
  - 「运行」经跨页动作桥 `requestPageAction('db','sql-query','db:query-sql',{sql,connectionId,autoRun:true})` 跳到 SQL 查询页并自动执行。
- **数据库测试 → SQL 查询**：
  - 「绑定参数（JSON 对象）」输入，替换 SQL 内 `{{name}}`；缺失参数给明确错误「缺少绑定参数：name…」。
  - 「从公共 SQL 载入…」下拉直接载入模板（含连接与 SQL）。
  - 「另存为公共 SQL」模态，保存当前 SQL 为新模板并提示成功。
  - 接收跨页动作 payload 后等连接列表加载完成再自动执行（避免跳转瞬间误报「先登记数据库连接」）。

### 2.3 兼容与安全

- 域版本 v15，旧数据（1–14）自动升级；无破坏性字段变更。
- 模板库只读执行：仍受既有只读 SQL 校验、单条限制与 200 行上限约束；不新增网络/子进程通道。
- 删除为显式确认（浏览器 confirm），批量/写操作无新增上限风险。

## 3. 验证证据

### 3.1 自动化

- `pnpm typecheck`、`pnpm build` 通过。
- host smoke：新增 v1.12 段（创建 `SQL-001` → 列表统计 → `q`/`connectionId` 过滤 → 绑定不存在连接 404 → `PATCH` 改名与去参数后 `withParams=0` → 详情 → 空名称 422 → 删除后归零），输出 `- v1.12: 公共 SQL=SQL-001 参数统计/过滤/更新/删除=ok`。
- client smoke：**769 断言**，新增公共 SQL / 另存 / 从公共 SQL 载入 / 绑定参数 / 缺少绑定参数 / 模板总数 / 已绑定连接 / 含绑定参数等断言与 SSR 页面矩阵 `db:shared-sql`。

### 3.2 真实宿主 GUI（Playwright + 真实 Chrome）

流程（审计宿主 `dsh qa-audit --port 7801`，独立 profile、与桌面端同一 `DSH_HOME` 存储；截图存 `artifacts/ui-audit/after-v112/`，不入库）：

1. API 预置一条无参数模板「用户角色统计」；
2. GUI 新建参数化模板「按角色查询用户」（绑定 `DB-001 · shop 演示库`，SQL 含 `{{role}}`），列表显示参数标签；
3. 无参数模板「运行」→ 跳转 SQL 查询并自动执行，结果含 buyer/admin 角色数据；
4. 参数化模板「运行」→ 查询页预填 SQL 与参数提示，填 `{"role":"buyer"}` 后执行成功；
5. 「另存为公共 SQL」→ 公共 SQL 列表出现新模板；
6. 编辑改名成功、删除成功；全程 0 console error。
- 收尾清理测试模板，宿主数据恢复干净（`sqlSnippets=0`）。

## 4. 与视频的差距变化

- 公共 SQL：从「规划中说明页」→ 真实可用模板库（视频：保存/复用查询已对齐；多数据库方言仍推迟）。
- SQL 查询：补齐视频中的「AI 生成查询 SQL / 另存为公共 SQL / 绑定参数」中的**另存与绑定参数**；AI 生成查询 SQL 仍不在本版（可走测试模式会话 + qa.* 工具作为替代路径）。

## 5. 仍推迟（未变）

- MySQL/PostgreSQL/Redis 连接与只读查询、字段映射断言（roadmap v2）。
- 压测数据集/计划、Prometheus/JMeter、APP 真机投屏/Appium、Web 视觉探索、多租户/协同等外部依赖项。
- 公共 SQL 的 AI 生成/改写与跨项目共享。

## 6. 提交与版本

- 版本：`package.json`、`/qa/api/health`、host smoke 版本断言均升至 `1.12.0`。
- 文档：本报告、`docs/README.md` 索引、`docs/DETAIL.md`、`docs/product/scope-v1.md` §5.7、`docs/product/roadmap.md`、`docs/architecture/data-model.md` §36、`docs/adr/README.md` ADR-0049。
