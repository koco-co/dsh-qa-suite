# v1.0 验收手册

> 状态：已就绪（2026-12-03）｜适用版本：v1.0.0｜DoD 定义见 `scope-v1.md` §5

本手册用于按 DoD F1–F10 逐项验收 v1.0.0，并对照录屏类要求执行一次 ≤10 分钟演示。
自动化证据由冒烟脚本提供，交互类证据由演示者在 DSH GUI 中确认。

## 1. 环境准备

```bash
# 1) 构建（host/client/runner 三份产物）
pnpm build

# 2) 安装/更新插件（DSH 插件管理，指向本目录绝对路径）
#    首次安装或替换已装包后，必须重启 DSH 宿主
#    本机命令等价：在 DSH 会话中调用 plugin_manager install_bundle

# 3) 重启 DSH，确认健康接口
curl -s http://127.0.0.1:<GUI端口>/qa/api/health
# 期望：{"ok":true,"version":"1.0.0","storage":{"state":"open","version":8,...},"tools":{"count":17},"preset":{"state":"ok"}}

# 4) 启动演示靶场（127.0.0.1:4173，零外部依赖）
pnpm target

# 5) 冒烟（不需要 DSH 宿主；使用假 ctx + 假数据）
pnpm typecheck && pnpm test
node scripts/smoke-web.mjs   # 真实 Chrome，验证 Web 执行与证据

# 6) 智能体预设：DSH 会话选择「测试模式」
```

- 宿主只监听 127.0.0.1；`/qa/api/*` 需要 `x-qa-token`（页面自动处理），证据读取允许 `?token=`。
- 测试数据均在 DSH `storageDomain`（域 `qa_suite` v8）；重启宿主后保留，删插件即清理。

## 2. DoD 验收清单

| 项 | 验收动作 | 期望 | 证据 |
|---|---|---|---|
| F1 安装 | 按 §1 构建、安装、重启 | 侧栏唯一入口「测试工作台」；顶部菜单可切换测试管理/接口自动化/设置；设置开关刷新后保留；health 版本 `1.0.0` | 本手册 §1 第 3 步 + `smoke-host` 的 health/preset 段 |
| F2 闭环 A | 新建项目 → 粘贴需求文档 → 会话选「测试模式」让 AI 生成测试点/用例 → 人工确认 | 文档、测试点、用例依次生成且均为 draft，确认后变 confirmed | `smoke-host` 的 docs/testpoints/cases 段；GUI 项目概览 KPI 与进度条 |
| F3 接口导入 | 接口自动化 → 接口管理 → 导入靶场 OpenAPI（20 个操作） | 导入 20 个接口；列表可搜索/筛选；任意接口可「调试」发请求 | `smoke-host` `- m2: import=2` 与靶场 20 条断言；`deps: 接口=25` |
| F4 断言与变量 | 在接口调试中对 `/qa/api/health` 使用 5 种断言 + JSONPath/Regex 提取 | 5 种断言全部判定通过；提取变量进入运行详情 | `smoke-host` 的 5 断言/提取段（domain=qa_suite, name=qa-suite） |
| F5 节点流 | 接口自动化 → 测试用例 → 新建 5 步节点流并执行 | 5 步串行通过；失败时步骤级断言 diff 可见 | `smoke-host` `- m3: scenario=SCN-001 steps=5 status=passed` |
| F6 运行中心 | 节点流勾选「后台执行」（可离开页面）；再执行一条并取消 | 状态 排队中→执行中→通过/已取消；列表可筛选；刷新/重启后记录仍在 | `smoke-host` `- m3c: 异步节点流=RUN-007 取消=RUN-008 异步Web=RUN-011` |
| F7 缺陷闭环 | 让创建订单失败（product_id=P-999）→ 运行详情「一键创建缺陷」→ 修靶场为 P-1001 重跑通过 → 关闭缺陷 | 缺陷 BUG-xxx 生成、状态流转到 closed，回归运行可见 | `smoke-host` `- m4b: … 缺陷=BUG-001→closed` |
| F8 Web | web 自动化测试 → 自动化用例 → 新建脚本并执行 | 运行通过；报告页可看截图与 trace（失败时有 failure.png） | `smoke-web.mjs` 两条链路；`smoke-host` `- m3b` |
| F9 AI 归因 | 打开失败运行 → 「AI 失败归因」 | 返回 summary/根因/证据/建议，引用真实请求响应与断言差异；可一键转缺陷 | `smoke-host` 假 llm 段；真实链路见 §3 第 8 步 |
| F10 安全 | 环境变量用 `@KEY=VALUE` 写入密钥；查看环境与运行记录 | 页面只显示掩码；运行记录含 `***`；并发第 4 个后台执行返回 429 | `smoke-host` `- f10: 密钥环境=ENV-002 掩码=••••23 并发上限=… 脱敏=***` |

## 3. 十分钟演示脚本

1. 起靶场 `pnpm target`；打开 DSH 侧栏「测试工作台」。
2. 测试管理 → 项目文档：粘贴一段 PRD（或使用已有 DOC-001）。
3. 测试管理 → 功能需求/业务规则/测试点：查看 AI 生成草稿并确认。
4. 测试管理 → 测试用例：确认一条用例（CASE-001）。
5. 接口自动化 → 接口管理：导入 `examples/target/openapi.json`（20 个接口）。
6. 接口自动化 → 测试环境：确认 ENV-001 指向 `http://127.0.0.1:4173`；新建含密钥的环境体验掩码。
7. 接口自动化 → 测试用例：新建 5 步节点流并执行；再点「后台执行」，离开页面后从「测试报告」看进度并取消一条。
8. 接口自动化 → 测试报告：对失败运行点「AI 失败归因」，看证据后一键创建缺陷。
9. web 自动化测试 → 自动化用例：执行「打开首页并断言标题」；报告页查看截图/trace。
10. 修复靶场（把失败请求的 product_id 改为 P-1001）后重跑，缺陷标记已解决 → 关闭。

## 4. 已知限制（已登记 roadmap）

- 依赖图谱的交互编辑与执行证据自动验证：v1.1；当前映射为只读推断（待验证状态）。
- 追溯矩阵、缺陷管理工作台页面、运行报告导出：v1.1。
- 接口执行并发队列/SSE 实时进度：v1.1（当前单用户后台执行 + 2s 轮询 + 取消）。
- APP/性能/数据库测试：骨架与空态，不在 v1.0 验收范围。
- 环境密钥轮换/批量导入与凭据审计：v1.1。

## 5. 质量门槛核对

- `pnpm typecheck` 通过（TS 严格模式）。
- `pnpm test` 通过：host smoke（node 内存域 + 假 ctx）+ client smoke（SSR 渲染 425 断言）。
- `node scripts/smoke-web.mjs` 通过（真实 Chrome，成功/失败两条链路，含截图与 trace）。
- 面板切换不重复轮询（`useAutoRefresh` 无活动行即停）；client 产物 gz < 1.5 MB。
- 文档与代码同步：README / scope / roadmap / ADR / 本手册。

## 6. 执行记录

### 2026-12-03 · v1.0.0 宿主实测（自动化部分）

- 宿主：DSH 桌面宿主（GUI 端口以实际为准），插件 `dsh-qa-suite@1.0.0`。
- `GET /qa/api/health` → `version:"1.0.0"`、`storage.version:8`（tables 全量，`defects/webscripts` 存在）、`tools.count:17`、`preset.state:"ok"`、`activeRuns:0`、`limits.maxActiveRuns:3`。
- 靶场：`node examples/target/server.mjs` → `GET /health` 200。
- 接口导入：导入 `examples/target/openapi.json`（20 个操作）→ `imported:12, skippedExisting:8`（既有 8 条来自旧靶场定义的导入），导入后接口总数 20。
- 依赖图谱：`GET /qa/api/dependencies` → `{registeredInterfaces:20, linkedInterfaces:18, mappingCount:56, pendingCount:56, verifiedCount:0}`。
- 自动化冒烟（同日）：`pnpm typecheck`、`pnpm build`、`pnpm test` 全绿；`node scripts/smoke-web.mjs` 真实 Chrome 双链路通过；client 产物 gzip 47 KB。
- 结论：F1、F3、F4、F5 的自动化证据在 v1.0.0 宿主上重新确认；F2/F6–F10 的交互类操作按本手册 §3 由演示者执行（此前 0.7.x–0.8.0 版本已在真实宿主逐项验证，代码路径未变更）。
