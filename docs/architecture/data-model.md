# 数据模型（v1）

> 状态：已确认（2026-12-02 评审通过）｜适用版本：v1.0｜依据：ADR-0004、ADR-0011，Round 3 Q23–Q26 已确认原则
> 存储实现：DSH `storageDomain('qa_suite')`，`layout: 'per-record'`（ADR-0004）；本文件只定义契约，
> 代码契约放 `src/shared/`，host 侧用 zod schema 校验。

## 1. 设计原则（已确认）

1. **实体独立、ID 引用**：实体之间只用 ID 关联，不嵌套可变副本；展示层自行 join。
2. **统一基础字段**：`id`（`crypto.randomUUID()`）、`createdAt` / `updatedAt`（ISO 8601）、
   `source: 'human' | 'ai'`（记录来源）。
3. **编号与 ID 分离**：`id` 是内部主键；业务编号（`PROJ-` / `TP-` / `CASE-` / `API-` / `RUN-` / `BUG-`）面向人，
   按项目内计数器生成，允许重号检测但不做主键。
4. **运行快照**：`Run` 创建时冻结所引用用例/接口的**只读快照**，后续用例编辑不影响历史报告。
5. **AI 写入门控**：AI 产出只创建 `draft`；`confirmed` 记录只能由人工操作变更（ADR-0011）。
6. **删除**：v1 一律软删（`deletedAt`），列表默认过滤；被引用实体（项目、接口、用例）不允许硬删。
7. **导入导出**：整库导出为 JSON（`{ schemaVersion, exportedAt, tables: {...} }`），导入做 schema 校验与 ID 冲突处理。
8. **不存储明文密钥**：`Environment` / 设置中的密钥字段只存 DSH credentials 引用（ADR-0012）。

## 2. 实体清单

| 实体 | 编号前缀 | 说明 | v1 |
|---|---|---|---|
| Project | `PROJ-` | 项目根实体，含计数器与默认环境 | ✅ |
| RequirementDoc | — | 需求文档（粘贴的 Markdown/纯文本），解析出业务规则 | ✅ |
| TestPoint | `TP-` | 测试点，可由文档 AI 生成或人工新增 | ✅ |
| TestCase | `CASE-` | 测试用例（步骤 + 期望），可绑定功能模块/测试点/接口场景 | ✅ |
| FunctionModule | `MOD-` | 功能测试的功能需求（功能模块），下挂业务规则与用例 | ✅（M4） |
| BusinessRule | `BR-` | 功能测试的业务规则，按功能模块归类 | ✅（M4） |
| Interface | `API-` | 接口定义（OpenAPI 导入或手工新增） | ✅ |
| Environment | — | 测试环境：base_url、变量、密钥引用 | ✅ |
| Scenario | — | 接口用例节点流（前置 → 主接口 → 后置，串行） | ✅ |
| Run | `RUN-` | 一次执行（单用例或批量），含快照与配置 | ✅ |
| RunResult | — | 单个用例在一次运行中的结果与证据 | ✅ |
| Defect | `BUG-` | 缺陷，可从失败结果一键创建 | ✅ |
| Setting | — | 全局设置（AI 端点、执行器、Playwright、导出） | ✅ |
| WebScript | — | Web 脚本用例（Playwright TS 源码与路径） | ✅（P1） |

## 3. 字段契约（v1 必填/可选）

> 所有实体均含 `id`、`createdAt`、`updatedAt`、`source`、`deletedAt?`，下表不再重复。

### 3.1 Project

| 字段 | 类型 | 说明 |
|---|---|---|
| `name` | string | 项目名 |
| `key` | string | 大写短码，`/^[A-Z][A-Z0-9]{1,7}$/`，编号前缀使用 |
| `description` | string? | 简介 |
| `defaultEnvironmentId` | string? | 默认环境 |
| `counters` | Record<string, number> | 各类编号计数器（`TP`/`CASE`/`API`/`RUN`/`BUG`） |

### 3.2 RequirementDoc

| 字段 | 类型 | 说明 |
|---|---|---|
| `projectId` | string | 所属项目 |
| `title` | string | 文档标题 |
| `format` | `'markdown' \| 'text'` | v1 只支持粘贴/导入 md、txt |
| `content` | string | 原文（v1 限制大小，例如 ≤ 200KB） |
| `status` | `'draft' \| 'parsed' \| 'confirmed' \| 'archived'` | 解析与确认状态 |
| `summary` | string? | AI 解析摘要（草稿） |

### 3.3 TestPoint

| 字段 | 类型 | 说明 |
|---|---|---|
| `projectId` | string | 所属项目 |
| `requirementDocId` | string | 来源文档 |
| `number` | string | `TP-001` |
| `title` | string | 测试点标题 |
| `description` | string? | 展开说明 |
| `priority` | `'P0' \| 'P1' \| 'P2'` | 优先级 |
| `status` | `'draft' \| 'confirmed' \| 'deprecated'` | draft 来自 AI |
| `businessRule` | string? | 关联的业务规则原文 |

### 3.4 TestCase

| 字段 | 类型 | 说明 |
|---|---|---|
| `projectId` | string | 所属项目 |
| `number` | string | `CASE-001` |
| `title` | string | 用例标题 |
| `testPointIds` | string[] | 关联测试点（可多个） |
| `type` | `'api' \| 'web'` | 用例类型 |
| `steps` | TestStep[] | 步骤（嵌入，见 3.4.1） |
| `bindings` | `{ scenarioId?: string; webScriptId?: string }` | 绑定的接口场景 / Web 脚本 |
| `status` | `'draft' \| 'confirmed' \| 'deprecated' \| 'disabled'` | 状态机 |
| `tags` | string[] | 自定义标签 |

#### 3.4.1 TestStep（嵌入）

| 字段 | 类型 | 说明 |
|---|---|---|
| `order` | number | 执行顺序 |
| `action` | string | 操作描述 |
| `expected` | string | 期望结果（人读） |
| `assertions` | Assertion[]? | 接口用例的结构化断言 |

### 3.4.2 实现说明（M4）

实际落库字段（`src/shared/entities.ts` 的 `testCaseSchema`）：`id CASE-###`、`projectId`、
`testPointId: string | null`、`moduleId: MOD-### | null`（功能测试用例）、`title`、
`kind: 'manual' | 'api' | 'web'`、`priority: P0–P3`、`steps: string[]`、
`status: 'draft' | 'confirmed' | 'deprecated'`、`review: 'pending' | 'passed' | 'rejected'`
（M4 新增，默认 `pending`）。早期草案里的 `type`/`bindings` 字段未落地。

v1.1（ADR-0023）新增 `interfaceId: API-### | null` 与 `scenarioId: SCN-### | null`：AI 按接口生成的
用例回链来源接口（列表/详情可跳回），按节点流生成时回链场景；手工/功能测试/Web 用例为 `null`。
`createdBy: 'ai'` 标记生成来源，全部先落为 `draft` + `review: 'pending'`。

### 3.5 Interface

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `API-001` |
| `projectId` | string | 所属项目 |
| `name` | string | 接口名（OpenAPI summary/operationId） |
| `method` | `'GET' \| 'POST' \| 'PUT' \| 'PATCH' \| 'DELETE' \| 'HEAD' \| 'OPTIONS'` | v1 支持方法 |
| `path` | string | 路径（可含 `{param}`） |
| `module` | string | 业务模块/首个 tag，默认「默认」 |
| `summary` | string | 描述（≤2000） |
| `headers` | `Record<string,string>` | 调试时附带的请求头 |
| `assertions` | `Assertion[]` | 5 种断言（status/jsonpath/contains/max_ms/schema） |
| `extracts` | `ExtractRule[]` | 变量提取（jsonpath/regex） |
| `params` | `{ name: string; in: 'path' \| 'query' \| 'header' \| 'body' }[]` | **M4**：OpenAPI 导入时解析的请求参数，用于依赖图谱推断 |
| `responseFields` | `string[]` | **M4**：响应字段名（如 `token`、`items[].product_id`），用于依赖图谱推断 |
| `source` | `'manual' \| 'openapi'` | 来源 |
| `status` | `'draft' \| 'confirmed'` | 草稿/确认（人工确认后生效） |

### 3.5.1 接口依赖图谱（推断，不落库）

- **数据来源**：`Interface.params` 与 `Interface.responseFields`（OpenAPI 导入时解析；手工接口为空）。
- **推断规则**（`src/host/dependency.ts`）：字段名取叶子并归一化（小写、只留字母数字），源接口响应字段
  与目标接口请求参数同名即推断一条映射；同一参数最多取 3 个来源，同模块优先、其次按接口编号；
  映射不写存储，每次请求按当前接口即时生成（`GET /qa/api/dependencies`）。
- **状态**：v1 全部为 `inferred`（页面显示「待验证」）——推断不等于执行验证；
  后续用节点流执行证据（变量提取/参数替换命中）或人工「查看详情」确认才转 `verified`，登记在 roadmap。
- **统计口径**：`registeredInterfaces`（接口总数）、`linkedInterfaces`（参与任一映射的接口数）、
  `mappingCount`（映射总数）、`pendingCount`（待验证映射数，v1 = mappingCount）、`verifiedCount`（已验证，v1 = 0）。

### 3.6 Environment

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `ENV-001` |
| `projectId` | string | 所属项目 |
| `name` | string | 环境名（dev/test/staging） |
| `baseUrl` | string | 被测系统基地址（执行前只允许回环地址） |
| `variables` | `{ key, value, secret }[]` | 变量列表；`secret=true` 的 `value` 恒为空字符串 |

#### 3.6.1 密钥管理（F10，ADR-0022）

- 密钥不落存储域：`secret=true` 的变量只在 DSH credentials 中存放明文，引用名规则
  `QA_SUITE_<ENV-ID>_<KEY>`（大写、非字母数字转 `_`，如 `QA_SUITE_ENV-002_SECRETTOKEN`）。
- `GET /qa/api/environments` 返回掩码 DTO：secret 变量 `value:''` + `masked`（已配置为 `••••xx`，
  未配置为空）；明文永不通过 API 返回。
- 执行时由 host 调用 `ctx.credentials.resolve` 展开变量；未配置返回 422
  「环境变量 X 的密钥未配置（环境 ENV-XXX）」；PATCH 时 secret 变量给新值才覆盖，空值保留原值，
  被移除的 secret 变量会从 credentials 中删除。
- 运行记录脱敏：敏感请求头（authorization/cookie/token/x-api-key/x-qa-token 等）统一写 `***`，
  所有已展开的密钥值在 `request.url/headers/body`、`response.bodyPreview`、`error`、`extracted`、
  `steps[].assertions/extracted/error` 中出现时替换为 `***`。

### 3.7 Scenario（接口节点流，编号 `SCN-`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `SCN-001` |
| `projectId` | string | 所属项目 |
| `name` | string | 节点流名称 |
| `description` | string | 说明（可为空） |
| `steps` | ScenarioStep[] | 串行节点，最多 30 个 |
| `status` | `draft` \| `confirmed` | 草稿/已确认（AI 只能建草稿） |

`ScenarioStep`：`{ nodeId: 'N1'.., name, kind: 'request' | 'wait', interfaceId | null, waitMs: 0–10000,
assertions[], extracts[] }`。`request` 必须给 `interfaceId`，断言/提取留空时继承接口默认；`wait` 只等
`waitMs`。v1 只允许串行执行，分支/循环推迟（roadmap）。

执行语义（ADR-0016）：按 `steps` 顺序串行；变量 = 环境变量 + 执行时覆盖，某步 `extracted` 的变量自动
注入后续步骤的 `{{name}}`；遇到第一个失败/错误步骤即停止，剩余步骤不执行；整体状态 passed/failed/error；
每个节点结果写入 `Run.steps[]`。

### 3.8 Run

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `RUN-001`（实现以 id 为准，旧稿 `number` 字段已废弃） |
| `projectId` | string | 所属项目 |
| `kind` | `'debug' \| 'scenario' \| 'web'` | 接口调试 / 节点流 / Web 脚本 |
| `interfaceId` / `environmentId` | string \| null | 关联接口与执行环境（环境变量运行期展开） |
| `request` | object | `{ method, url, headers, body }`（scenario 为 `scenario://SCN-###`，web 为 `web://WEB-###`）；敏感头与密钥值落库前脱敏为 `***`（ADR-0022） |
| `response` | object \| null | `{ status, ms, bodyPreview }`（节点流/Web 为 null，细节在 steps） |
| `assertions` / `extracted` | array / object | 断言结果明细与提取变量 |
| `steps` | array | 节点流/Web 逐节点结果（`index/nodeId/name/kind/status/statusCode/ms/assertions/extracted/error`） |
| `artifacts` | string[] | Web 执行证据相对路径（`screenshots/final.png`、`trace.zip`） |
| `defectId` / `analysis` | string \| null / object \| null | 关联缺陷与 AI 失败归因（ADR-0019） |
| `status` | `'queued' \| 'running' \| 'passed' \| 'failed' \| 'canceled' \| 'error'` | 运行状态（异步执行见 §3.8.1） |
| `error` | string \| null | 失败/取消/超时摘要 |
| `startedAt` / `finishedAt` | string | 时间 |
| `createdAt` / `updatedAt` / `createdBy` | string | 审计字段 |

### 3.8.1 运行中心：后台执行、取消与进度

v1.0 提供单次后台执行，不做并发队列（并发队列与 SSE 实时进度推迟 v1.1，见 roadmap）；后台执行并发上限
`MAX_ACTIVE_RUNS=3`，超出返回 429「当前并发执行已达上限（3），请稍后重试」，健康检查暴露
`limits.maxActiveRuns` 与实时 `activeRuns`：

- `POST /qa/api/scenarios/:id/execute?async=1`、`POST /qa/api/webscripts/:id/execute?async=1`
  立即返回 `202 { run }`，`run.status='queued'`；host 在后台把状态推进为 `running`，结束后写终态。
- `GET /qa/api/runs/:id` 轮询进度；`GET /qa/api/runs?status=&kind=&limit=` 按状态/类型筛选历史。
- `POST /qa/api/runs/:id/cancel`：`queued`/`running` 可取消，写入 `canceled` 并中断执行
  （接口/节点流通过 `AbortSignal`，Web 通过 runner 子进程 signal）；已结束的运行返回 422。
- 接口调试 `/qa/api/execute` 保持同步（调试场景需要立即看结果）；节点流/Web 页面可选择「后台执行」，
  client 每 1.5–2s 轮询直至终态，期间可取消。重启 DSH 后运行记录仍在（storageDomain per-record）。

### 3.9 FunctionModule（功能需求，M4）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `MOD-001` |
| `name` | string | 功能模块名（如「账号认证（注册/登录/找回密码）」） |
| `description` | string | 业务目标与说明 |
| `status` | `'draft' \| 'confirmed'` | 草稿 / 已确认（AI 产出先 draft） |

列表 DTO 附带 `ruleCount`、`caseCount`（按 `BusinessRule.moduleId` / `TestCase.moduleId` 统计）。

### 3.10 BusinessRule（业务规则，M4）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `BR-001` |
| `moduleId` | string \| null | 所属功能模块 `MOD-###` |
| `title` | string | 一句话规则 |
| `content` | string | 规则细节、边界与异常说明 |
| `status` | `'draft' \| 'confirmed'` | 草稿 / 已确认 |

### 3.11 RunResult

| 字段 | 类型 | 说明 |
|---|---|---|
| `runId` | string | 所属运行 |
| `caseId` | string | 原用例 ID（展示跳转用） |
| `status` | `'passed' \| 'failed' \| 'error' \| 'skipped'` | 结果 |
| `stepResults` | StepResult[] | 每步请求/响应/断言 diff/耗时/提取变量 |
| `evidence` | `{ screenshots?: string[]; tracePath?: string; logs?: string }` | 证据文件相对路径 |
| `defectId` | string? | 一键建缺陷后回填 |

实现说明（M3/M4）：`Run` 直接承载 `analysis` 与 `defectId`，不再单独建 `RunResult` 表：
`defectId: string | null`（建缺陷后回填）、`analysis: { summary, rootCause, evidence[], suggestions[], model, at } | null`
（AI 失败归因，见 ADR-0019）。`results` 表在 v1 不建，节点流逐节点结果存 `Run.steps[]`。

### 3.12 Defect

| 字段 | 类型 | 说明 |
|---|---|---|
实现（M4，域 v7）：`id: BUG-###`、`projectId`、`runId: string | null`（来源运行，可空=手工缺陷）、
`title`、`severity: 'blocker' | 'critical' | 'normal' | 'minor'`、`status: 'open' | 'in_progress' | 'resolved' | 'closed'`、
`description`（空则用运行错误）、`expected` / `actual`（取首个失败断言的期望/实际 JSON，可空）、
`steps: string[]`（节点流逐节点摘要，接口运行为请求-响应摘要）、`createdBy/createdAt/updatedAt`。
`POST /qa/api/defects {runId?, title?}` 从运行派生标题与证据并回填 `Run.defectId`；同一运行重复建返回 409；
状态机 `open→in_progress|resolved`、`in_progress→resolved`、`resolved→closed|open`、`closed` 为终态（ADR-0019）。
`RunResult.defectId` 回填即 `Run.defectId`。

### 3.13 Setting

单条记录（id 固定为 `global`），字段：`ai: { endpoint?: string; model?: string; credentialRef?: string }`、
`executor: { apiTimeoutMs: number; maxSteps: number }`、`web: { playwrightChannel: 'chrome'; headless: boolean }`、
`ui: { locale: 'zh' | 'en' }`。密钥同样只存引用。

### 3.14 WebScript

| 字段 | 类型 | 说明 |
|---|---|---|
| `projectId` | string | 所属项目 |
| `name` | string | 名称 |
| `language` | `'ts'` | v1 只支持 TS |
| `source` | string | 脚本源码（存库；执行时写临时目录） |
| `baseUrlRef` | `'environment' \| 'custom'` | 从环境取 baseUrl 或脚本内自定 |
| `lastRunId` | string? | 最近一次运行 |

## 4. 状态机

```text
TestPoint/TestCase:  draft ──确认──▶ confirmed ──停用──▶ deprecated
                        │                 │
                        └──人工修改──────┘
Run:    queued ──▶ running ──▶ passed | failed | canceled | error
Defect: open ──▶ in_progress ──▶ resolved ──▶ closed
                                  └──reopened──▶ in_progress
```

- 只有 `confirmed` 的用例可被「批量执行 / 回归」选中；`draft` 只能单次调试运行。
- `resolved`/`closed` 缺陷可被重新打开（`reopened`），并记录一条回归运行。

## 5. 存储映射

域 `qa_suite` 的 `tables` 与实体一一对应（M0 仅建 `projects` / `smoke`，M1 起补齐）。
域版本历史：v2（M1 基础表）→ v3（M2 接口/环境/运行）→ v4（M3 节点流 + Run.steps）→
v5（M4 功能模块/业务规则/用例评审字段）→ v6（M4 Interface.params/responseFields）→
v7（M4 缺陷闭环：`defects` 表 + Run.analysis/Run.defectId）→ v8（M3 Web：`webscripts` 表 + Run.artifacts）→
v9（v1.1 生成用例：TestCase.interfaceId/scenarioId），`compatibleVersions` 覆盖旧数据。

| 域表名 | 实体 | 备注 |
|---|---|---|
| `projects` | Project | M0 已建 |
| `docs` | RequirementDoc | M1 |
| `testpoints` | TestPoint | M1 |
| `cases` | TestCase | M1；M4 增 `moduleId/review`；v1.1 增 `interfaceId/scenarioId`（域 v9） |
| `functionmodules` | FunctionModule | M4（域 v5） |
| `businessrules` | BusinessRule | M4（域 v5） |
| `interfaces` | Interface | M2；M4 增 `params/responseFields`（依赖图谱） |
| `environments` | Environment | M2 |
| `scenarios` | Scenario | M3（节点流地基） |
| `runs` | Run | M2；M3 起 `steps[]` 记录节点流逐节点结果，Web 运行存 `artifacts[]`；M4 增 `analysis`/`defectId` |
| `results` | RunResult | M2 |
| `defects` | Defect | M4（域 v7，ADR-0019） |
| `settings` | Setting | M1；M4 起 key `workspace` 存工作台显隐配置 |
| `webscripts` | WebScript | M3（域 v8，ADR-0020） |
| `smoke` | — | M0 调试用，M1 移除 |

## 6. 契约与校验

- 类型与常量：`src/shared/`（M1 起 TS：`entities.ts`、`ids.ts`、`states.ts`、`dto.ts`）。
- host 端在写入前用 zod schema 校验（与 `src/shared` 单一来源；避免 client 与 host 漂移）。
- API DTO 与实体分离：`GET /qa/api/cases` 返回列表 DTO（含 join 后的 `testPointTitles` 等展示字段），
  写请求只接受白名单字段，服务端忽略未知字段。
- `schemaVersion`：整库导出与域 spec `version` 同步递增；迁移逻辑写入 `src/host/migrations/`。
- 节点流执行（M3 起）：`POST /qa/api/scenarios/:id/execute { environmentId, variables?, timeoutMs? }`，
  host 内串行调用 M2 执行器；返回 `{ run, result: { steps, status, error, extracted, ms } }`，并写入
  `RUN-###` 记录（`kind: 'scenario'`）。

## 7. 待评审点

1. `Scenario` 的 v1 形态是否简化为「单接口 + 断言 + 变量提取」，还是保留多节点？（当前草案保留多节点但串行）
2. `TestCase.type` 与 `bindings` 是否合并为 `kind: 'manual' | 'api' | 'web'`？
3. `RunResult` 证据文件放 `artifacts/` 还是域内 JSON（建议大文件放磁盘、记录相对路径）。
4. `Setting` 单例用固定 id `global` 是否可接受（备选：`settings` 表按 key 存）。
5. 编号计数器放在 `Project.counters` 会带来并发写冲突（host 单进程可接受；导入时需重排）。

## 8. 评审结论（2026-12-02）

五个待评审点按推荐值定稿：

1. `Scenario` v1 保留多节点但串行（前置 → 主接口 → 后置），分支/循环推迟 v1.2。
2. `TestCase.type` 与 `bindings` 不合并：类型定「怎么执行」，bindings 定「节点与变量」。
3. 证据文件（trace/截图/日志）写 `artifacts/`，域内记录只存相对路径。
4. `Setting` 用固定 id `global` 的单例记录。
5. 编号计数器放 `Project.counters`；host 单进程可接受，导入时重排编号。

实现进度：M1 `projects/docs/testpoints/cases/settings`、M2 `interfaces/environments/runs` 已按本模型实现；
M3（2026-12-02）域升 v4，新增 `scenarios` 表与 `Run.steps[]`，节点流执行器/API/页面（列表、编排、执行进度、历史）已落地；
`RunResult/Defect/WebScript` 在 M3–M4 落地。

## 9. 增补（2026-12-02，ADR-0017 / 功能测试模块）

- 新增 `FunctionModule`（`MOD-###`）与 `BusinessRule`（`BR-###`）实体，`Project.counters` 增
  `mod`、`br` 计数；`TestCase` 增 `moduleId` 与 `review`；`Overview.counts` 增
  `functionmodules`、`businessrules`。
- 工作台设置（非资产）：`settings` 表 key `workspace`，值
  `{ modules: Record<moduleId, boolean>, submenus: Record<"<module>:<page>", boolean> }`；
  默认 `modules.functional/api=true`（服务端强制，不可关闭），其余 false；`submenus` 缺省 true。
- API：`GET/POST /qa/api/function-modules`、`PATCH /qa/api/function-modules/:id`、
  `GET/POST /qa/api/business-rules`、`PATCH /qa/api/business-rules/:id`、
  `GET/PATCH /qa/api/settings`；权限与其他 `/qa/api/*` 相同（loopback + `X-QA-Token`）。
- 编号：`MOD_`、`BR_` 计数在 `Project.counters`，与既有计数器一致，单进程内自增。

## 10. 增补（2026-12-02，ADR-0018 / 接口依赖图谱）

- `Interface` 增 `params[]`（name + in: path/query/header/body）与 `responseFields[]`；OpenAPI 导入时
  从 parameters、路径占位符、JSON 请求体与 2xx JSON 响应解析（含一层嵌套，数组写作 `items[].field`）。
- 依赖映射为**派生数据**，不建表：`GET /qa/api/dependencies` 按当前接口即时推断，返回
  `stats`（已登记/已关联/参数映射/待验证）、`nodes`（in/out 计数）与 `mappings`（源字段→目标参数，
  `status: 'inferred'`）；状态名称与统计口径见 §3.5.1。
- 重复导入同一 OpenAPI 时，已存在接口仅在其 `params`/`responseFields` 为空时补全（返回 `enriched` 计数），
  不覆盖人工维护的数据。
- 推迟项（roadmap）：交互编辑（手工登记/删除/合并映射）、按执行证据自动验证、画布细节（缩放滚轮、
  布局重排）。

## 11. 增补（2026-12-03，ADR-0019 / 失败归因与缺陷闭环）

- 失败归因：`POST /qa/api/runs/:id/analyze` 仅允许 `passed` 之外的运行；使用宿主默认模型
  （`ctx.agentDefaultModel.currentSelection()`，`ctx.llm.stream`，temperature 0），提示词要求只输出
  JSON 且根因必须引用执行证据、不得建议删除/降低断言；结果校验通过后写入 `Run.analysis`（model 存
  `provider/model`）。未提供 llm/agentDefaultModel、未配置模型返回 503，模型调用或输出异常返回 502；
  通过的运行返回 422。
- 缺陷闭环：`POST /qa/api/defects { runId? }` 从运行派生标题/期望/实际/步骤并回填 `Run.defectId`；
  `PATCH /qa/api/defects/:id` 按状态机流转；`GET /qa/api/defects` 返回 `counts { total, open }`；
  `overview` 增 `defects/openDefects`。
- 工具：`qa_analyze_run`、`qa_list_defects`、`qa_create_defect`、`qa_update_defect_status`，qa.* 共 17 个。
- 演示口径（F7）：靶场 `POST /api/orders` 对不存在商品返回 `404 PRODUCT_NOT_FOUND`，制造失败运行，
  归因 → 建缺陷 → 修复请求后回归通过 → 缺陷关闭。

## 12. 增补（2026-12-03，ADR-0020 / Web 执行与证据）

- 实体：`WebScript`（`WEB-###`，域 v8 `webscripts` 表）+ `Run.artifacts[]`；`Run.kind` 增 `web`。
- 执行：host `POST /qa/api/webscripts/:id/execute` 写 job JSON，经 `ctx.subprocess.spawn` 拉起
  `node dist/runner/web.cjs <job.json>`；runner 用 esbuild 把 TS 脚本转 CJS 后 require，按
  `{page,context,baseUrl,step,assert}` 契约执行，`channel:'chrome'` 无头运行系统 Chrome，
  开启 tracing，成功截 `screenshots/final.png`、失败截 `screenshots/failure.png`，trace 停止写
  `trace.zip`，最终 `result.json` 回传 `{status,steps,error,artifacts,durationMs,browser}`。
- 证据落盘：host 把 job 目录产物复制到 `~/.cache/dsh-qa-suite/artifacts/runs/<RUN-###>/`
  （可用 `QA_ARTIFACTS_DIR` 覆盖），只读暴露 `GET /qa/api/artifacts/:runId/<相对路径>?token=`
  （图片给 `<img>`、zip 供下载，路径越界 404）。
- 状态：脚本 `lastRunId` 回填；Run `status` 由 runner 结果决定（passed/failed/error）；
  非回环 baseUrl 422；runner 缺失结果时返回 error 并带 stderr 摘要。

## 13. 增补（2026-12-03，ADR-0022 / 安全收尾 F10）

- 环境密钥：`Environment.variables[].secret` 为 true 时明文只存 DSH credentials（引用名
  `QA_SUITE_<ENVID>_<KEY>`），API 返回掩码，执行时 resolve，缺失 422；PATCH 支持覆盖/保留/删除。
- 运行记录脱敏：敏感头与所有已展开密钥值在 url/请求头/请求体/响应预览/error/extracted/steps 中
  一律 `***`，密钥明文不落存储域、不进日志与报告。
- 并发与超时上限：后台执行同时最多 3 个（超出 429）；接口 15s（1–60s）、Web runner 60s（5–300s）、
  节点流按步骤累计；被测地址仅回环（域名白名单 v1.1）。
- 工具共 17 个；health 返回 `limits`、`activeRuns`、`storage`、`tools`、`preset` 供排查。

## 14. 增补（2026-12-03，M4 项目概览打磨）

- `GET /qa/api/overview` 在 counts 之外新增：
  - `progress: { rules|testpoints|cases: { total, confirmed } }`（确认率，按当前状态即时计算）；
  - `modules: { id,name,status,ruleCount,caseCount,updatedAt }[]`（按更新时间取前 5，规则/用例按
    `BusinessRule.moduleId` / `TestCase.moduleId` 计数）；
  - `recentRuns: Run[]`（最近 3 条，用于「需要跟进」的失败运行）。
- client「项目概览」按视频结构重写：4 KPI（来源文档/功能模块/业务规则/测试点）、测试设计进度
  （三条确认率进度条）、需要跟进（草稿资产 + 最近失败运行）、功能需求进度表（功能模块/编号/
  业务规则数/测试用例数/状态/更新时间）；空态引导「从第一份需求文档开始」。

## 15. 增补（2026-12-03，ADR-0023 / 接口 AI 生成用例）

- 触发：接口列表/详情「生成用例」→ `POST /qa/api/interfaces/:id/generate-cases`，body
  `{ count?: 1–10（默认 3）, focus?: ≤500 }`；模型取当前默认（`ctx.agentDefaultModel.currentSelection()`）。
- 输入证据：接口 `id/name/method/path/module/summary/headers/params/responseFields/assertions` 的
  JSON；system 固定「资深软件测试工程师…只输出一个 JSON 对象…不要编造接口定义里不存在的路径、参数或字段」。
- 输出契约（`generatedCasesSchema`）：`{"cases":[{title, priority?, kind?, steps[1..20], summary?}], "notes"?}`；
  host 侧 `extractJsonObject` 解析后校验，解析失败 502「模型输出无法解析为用例 JSON：…」，
  模型/凭证缺失 503，调用异常 502。
- 落库：逐条分配 `CASE-###`，写 `interfaceId`、`kind='api'`、`status='draft'`、`review='pending'`、
  `createdBy='ai'`，`testPointId/moduleId=null`；不自动确认、不自动执行（「生成并运行」保持 v1.2 候选）。
- 单接口：「接口自动化 → 接口管理」行「生成用例」，`POST /qa/api/interfaces/:id/generate-cases`，
  工具 `qa_generate_cases_for_interface`；`TestCase.interfaceId` 回链，用例页显示「来源接口 API-###」。
- 按场景：「接口自动化 → 用例编排 → 测试用例」页「按场景生成用例」，`POST /qa/api/scenarios/:id/generate-cases`，
  工具 `qa_generate_cases_for_scenario`；证据为节点流步骤（含各接口 method/path/断言/提取），
  `TestCase.scenarioId` 回链；输出契约同 `generatedCasesSchema`，同样只写草稿、不自动执行。
- 「生成并运行」（v1.1.1-dev.0）：接口入口 `POST /qa/api/interfaces/:id/generate-and-run`、
  场景入口 `POST /qa/api/scenarios/:id/generate-and-run`；请求体在 `generateCasesRequest` 基础上加
  `environmentId`（必填）、`variables?`、`timeoutMs?`（1–60s）。接口入口先落一条**单节点草稿节点流**
  （`N1` request，接口断言/提取复制为节点断言/提取，`createdBy='ai'`），再同步执行；场景入口直接执行原节点流。
  两者都返回 `{ created, model, notes, run?, scenario?, result }`，Run 仍走统一脱敏与 RUN- 编号。
- 工具总数 17→19；两个抽屉共用 `GenerateCasesDrawer`（target=interface|scenario），可只生成或生成并运行
  （两工具均支持可选 `environmentId`，提供时走后端 generate-and-run）。早期模型提案中的
  `type/bindings/TestStep` 仍未落地。

## 16. 增补（2026-12-03，v1.1.3-dev.0 / 运行报告导出）

- 只读派生数据，不新增实体/表；输入为已脱敏的 `Run`（含 steps/assertions/extracted/analysis/artifacts/error）与关联 `Defect`。
- 接口：`GET /qa/api/runs/:id/report?format=md|json|html`（默认 `md`；非法 format 回退 `md`；运行不存在 404）。
  返回 JSON 信封 `{ ok, format, filename, contentType, content }`，`content` 为字符串：Markdown 文档 / 序列化 JSON（`{reportVersion:1, generatedAt, run, defect}`）/ 单文件 HTML（内联样式）。
- Client：运行详情抽屉新增「导出报告」区（Markdown/JSON/HTML 三个按钮），用 Blob + `URL.createObjectURL` 触发下载，不经过宿主文件系统。
- 报告内容：运行元信息、请求、响应、断言明细（期望/实际/说明/通过数）、执行步骤（节点流/Web）、AI 失败归因、关联缺陷、提取变量、证据清单、错误信息；内容已由运行记录脱敏，不再额外处理密钥。
- 安全：路由与其他 `/qa/api/*` 一致（仅 loopback + 本机令牌），JSON 信封由 client 主动拉取，无外部 URL 访问。

## 17. 增补（2026-12-03，v1.1.4-dev.0 / 运行汇总报告）

- 只读派生数据，不新增实体/表；输入为全部 `Run` 记录，按 `startedAt` 取近 N 天（默认 7，范围 1–90）。
- 接口：`GET /qa/api/reports/summary?days=&format=md|json|html`（默认 md，非法 format 回退 md）。
  返回 JSON 信封 `{ ok, format, filename, contentType, content }`；JSON 内容为
  `{reportVersion:1, generatedAt, days, stats:{total,finished,passRate,byStatus,byKind}, daily[], failures[]}`。
- 统计口径：`finished` = passed+failed+error+canceled；`passRate` 按 finished 计算（无已结束运行显示 —）；
  `daily` 为逐日 `{date,total,passed,failed,error,canceled}`；`failures` 取 failed/error/canceled 前 10 条（含 defectId/error）。
- Client：测试报告页工具栏新增格式下拉（Markdown/JSON/HTML）+「导出汇总报告」按钮，Blob 下载。


## 18. 增补（2026-12-03，v1.2 模块资产与功能测试补齐）

- 域升 v10（compatibleVersions 1–9），新增四张表：

| 表 | 实体 | 编号 | 说明 |
|---|---|---|---|
| fixtures | Fixture | FIX-### | 测试夹具：name/description/before/after（文字步骤，v1.2 仅记录） |
| suites | Suite | SUITE-### | 测试套件：name/description/scenarioIds[]（≤20，按顺序执行） |
| plans | Plan | PLAN-### | 执行计划：name/suiteId/cron/enabled/lastRunId（立即执行，自动调度推迟） |
| clarifications | Clarification | CLAR-### | 待澄清事项：moduleId/title/detail/status(open|resolved) |

- `Project.counters` 增加 `fixture/suite/plan/clar`；`Overview.counts` 增加 `fixtures/suites/plans/clarifications/openClarifications`。
- 接口：
  - `GET|POST /qa/api/fixtures`、`PATCH /qa/api/fixtures/:id`
  - `GET|POST /qa/api/suites`、`PATCH /qa/api/suites/:id`、`POST /qa/api/suites/:id/run`（批量顺序执行节点流，每个节点流落一条 RUN）
  - `GET|POST /qa/api/plans`、`PATCH /qa/api/plans/:id`、`POST /qa/api/plans/:id/run`（立即执行；`lastRunId` 回填）
  - `GET|POST /qa/api/clarifications`（支持 moduleId/status 过滤）、`PATCH /qa/api/clarifications/:id`
- 页面：接口模块「测试规范/业务流程/测试夹具/测试套件/执行计划」，功能测试「公共规范/数据库设计/待澄清事项/覆盖审计/数据与知识库」；规范与设计为固定文档页，业务流程为节点流派生，覆盖审计为规则/测试点/用例聚合的只读派生。
- 安全：套件/计划执行复用节点流执行链（环境解析、密钥脱敏、并发上限）；路由与其它 `/qa/api/*` 一致（loopback + 本机令牌）。

## 19. 增补（2026-12-03，v1.2.1 执行计划定时调度）

- Plan 增加 `environmentId`、`lastRunAt`、`lastError` 字段（域 11，兼容 1–10）。
- `GET /qa/api/plans`、`POST`、`PATCH` 返回 `nextRunAt`（启用的计划按 cron 计算）与 `scheduleError`（未绑定套件/环境或 cron 非法时的原因）。
- 调度语义：宿主插件进程内 `setTimeout` 调度，5 段 cron（分 时 日 月 周，支持 `*`、`n`、`a-b`、`*/n`、`a,b`）；插件卸载/DSH 退出即停止；启用计划在插件 ready 后自动恢复。触发时顺序执行套件内节点流（每个节点流落一条 RUN），结果写入 `lastRunId/lastRunAt/lastError`。
- 安全：调度执行复用节点流执行链（环境密钥解析、脱敏、并发上限）；`cron` 在创建/更新时校验，启用必须绑定 `suiteId` 与 `environmentId`。
- 已知限制：调度仅在 QA 插件存活期间生效；复杂 cron（L/W/#）与跨重启补偿未实现（见 roadmap）。

## 20. 增补（2026-12-03，v1.2.3 Web 测试套件）

- `Suite` 扩展：`kind: 'scenario' | 'web'`（默认 scenario）、`webScriptIds: WEB-###[]`（≤20）；域升 **v12**（compatible 1–11）。
- `GET /qa/api/suites?kind=web` 可按类型过滤；`POST /qa/api/suites/:id/run` 对 `kind='web'` 的套件按顺序执行其 Web 脚本：
  内部以本机令牌调用 `/qa/api/webscripts/:id/execute`（复用环境解析、密钥脱敏、证据归档与运行记录），每个脚本落一条 `kind='web'` 的 RUN。
- 空套件执行返回 422（「该测试套件还没有 Web 用例」/「该测试套件还没有节点流」）；缺环境 400。
- 页面：Web 自动化 → 测试套件（新建/用例多选/批量执行）；接口自动化的测试套件仍为节点流套件（默认 scenario）。
- 安全：批量执行沿用宿主并发上限与 loopback 限制。

## 21. 增补（2026-12-03，v1.2.4 Postman Collection 导入）

- 接口导入支持两种文档：OpenAPI 3（JSON/YAML）与 Postman Collection v2/v2.1（JSON）。按 `info.schema` 含 `collection` 自动识别。
- Collection 解析：递归 `item`/`item.item`（文件夹名作 module）、`request.method`、`request.url`（字符串或 `{raw}`）→ path（URL 解析后 decode，路径占位生成 path 参数）、`request.body.mode='raw'` 的 JSON 字段生成 body 参数；不读取 tests/pre-request 脚本，不推断 responseFields；≤500 请求。
- 导入结果与 OpenAPI 导入同形（`imported/enriched/skippedExisting/items`），落库 `source='openapi'`（来源仍标记 OpenAPI 文档导入，页面显示「OpenAPI 导入」；后续如需区分来源可加字段，已登记 roadmap）。
- 安全：沿用导入大小上限（2MB 请求体、1.5MB 文档）与去重（method+path）。

## 22. 增补（2026-12-03，v1.2.5 测试夹具接入节点流执行）

- `Fixture` 增 `steps: ScenarioStep[]`（≤15）：可执行夹具步骤（request 调接口 / wait 等待，可带断言与提取），由 host 按 N1、N2… 规范化；`before`/`after` 保留为人类可读说明，后置自动执行未实现。
- `Scenario` 增 `fixtureId: FIX-### | null`（默认 null）：节点流可绑定一个测试夹具；创建/更新时校验夹具存在（不存在 422「测试夹具不存在：FIX-xxx」）。
- 执行语义：执行节点流（同步/异步/套件/生成并运行）时，若绑定夹具且夹具含步骤，则把夹具步骤合并到节点流步骤之前执行——Run 步骤中 nodeId 记为 `P1、P2…`，名称前缀「夹具·」；夹具步骤失败即停（节点流步骤不再执行）；夹具步骤的 `extracts` 变量可被后续节点流步骤通过 `{{name}}` 使用；运行记录统一脱敏。
- 前端：夹具页可编辑可执行步骤（接口/等待/上下移/删除，最多 15 步）；节点流编辑器的「测试夹具（可选）」下拉选择绑定夹具。

## 23. 增补（2026-12-03，v1.2.6 失败三因归类）

- `Run.analysis` 增 `cause: 'case' | 'env' | 'product'`（默认 `product`）：AI 失败归因先做三因归类（用例问题 / 环境问题 / 产品缺陷），再给摘要/根因/证据/建议；归因提示词要求 cause 只能取三值之一。
- 运行报告（Markdown/HTML）、运行详情归因面板均展示「归类」及对应徽标；旧运行记录无 cause 时按产品缺陷展示。

## 24. 增补（2026-12-03，v1.3 项目设置与数据：备份 / 恢复）

- 新增 `GET /qa/api/backup`：导出存储域全部 18 张表为 JSON 信封 `{ ok, exportedAt, formatVersion: 1, tables: { 表名: { id: 记录 } } }`。
- 新增 `POST /qa/api/backup/restore`：body `{ backup: { tables }, confirm }`；`confirm` 必须为 `RESTORE`（否则 400）；`tables` 缺失/非对象 422；含未知表 422；逐表清空后写回备份记录（记录必须为对象，否则 422），最后执行默认项目兜底；返回 `{ ok, restoredAt, counts }`。
- 语义：恢复是**整体替换**（清空当前全部测试资产后写入备份内容），不合并；恢复前应先导出当前备份。备份不含 DSH 凭据明文（环境密钥以 credentials 引用保存，备份里 `value` 为空串，恢复后密钥需重新配置）。
- 前端：测试管理 → 项目设置与数据（`testsuite:settings-data`）：各表记录数与备份时间、导出备份 JSON、粘贴 JSON + 输入 RESTORE 恢复并提示各表恢复条数。

## 25. 增补（2026-12-03，v1.3 知识库文档导入）

- `Doc.format` 增 `docx`：新增 `POST /qa/api/docs/import`，body `{ fileName?, base64 }`（base64 上限约 6MB）。
- 支持格式：`.md/.markdown` → md，`.txt` → txt，`.json` → json，`.yaml/.yml` → yaml，`.docx` → docx（host 内纯 Node 解析：手写 ZIP 中央目录读取 + `word/document.xml` 转纯文本，不引入第三方依赖，见 `src/host/docx.ts`；上限 ZIP 20MB / 解压正文 5MB）。
- 语义：文档以 `status='draft'`、`source='file'` 入库，标题取文件名（去扩展名，缺省「导入文档」）；正文上限 200,000 字符；空文件/二进制内容/损坏 DOCX 返回 422；不支持 `.doc` 老格式、加密文档、图片与批注。
- 前端：项目文档页「上传文档」按钮（FileReader → base64 → 上述接口），导入成功提示编号/格式/字符数并刷新列表。

## 26. 增补（2026-12-03，v1.3 接口数据驱动执行）

- 新增 `POST /qa/api/execute/data-driven`：body `{ interfaceId, environmentId, dataRows: [{ name?, variables? }], timeoutMs? }`（1–50 行）。
- 执行语义：逐行把该行 `variables` 合并进环境变量后执行同一接口（沿用调试执行的 URL 拼接、`{{变量}}` 替换、断言、提取、脱敏与超时）；每行落一条 `kind='debug'` 的 RUN，`Run.dataRow = { name, index }` 标记行号与行名；全部行执行完返回 `{ ok, summary: { total, passed, failed }, rows: [{ index, name, runId, status, statusCode, ms, assertions, extracted, error }] }`。
- 空数据行 422；接口/环境不存在 404；仍只允许回环地址与单请求超时上限。
- 前端：接口详情抽屉「调试」区下方新增「数据行（JSON 数组）」输入与「数据驱动执行」，结果表逐行显示状态/状态码/耗时/运行编号。

## 27. 增补（2026-12-03，v1.4 数据库测试：本机 SQLite 只读）

- 新增实体 `DbConnection`（编号 `DB-###`，域表 `dbconnections`）：`{ id, name, kind:'sqlite', path（绝对路径，创建时展开 ~）, note, meta }`；创建时校验文件存在、大小 ≥100 字节、文件头为 `SQLite format 3\0`，同一路径不允许重复登记（409）。
- 只读实现：host 通过系统 `sqlite3` CLI 的 `-readonly -json` 模式执行（可用 `QA_SUITE_SQLITE3` 覆盖路径），不引入原生模块、不连接远程数据库；执行超时 10s、返回体上限 8MB、最多 200 行。
- 路由：`GET|POST /qa/api/db/connections`、`DELETE /qa/api/db/connections/:id`、`GET .../:id/tables`（sqlite_master 中 table/view，排除 sqlite_*）、`GET .../:id/tables/:table`（PRAGMA table_info + 前 5 行样例 + COUNT）、`POST /qa/api/db/query { connectionId, sql, limit≤200 }`。
- SQL 守卫：仅允许 `SELECT / WITH / EXPLAIN / PRAGMA` 开头、单条语句；写操作即使绕过守卫也会被 CLI `-readonly` 拒绝；错误统一 422。
- 范围：v1.4 仅 SQLite；MySQL/PostgreSQL、表字段映射与断言节点仍推迟（见 roadmap）；公共 SQL 模板库已在 v1.12 补齐（见 §36、ADR-0049）。

## 28. 增补（2026-12-03，v1.5 Web 公共流程与状态）

- 新增实体 `WebFlow`（编号 `FLOW-###`，域表 `webflows`）：`{ id, name, description, content（≤200k）, meta }`；用于登记登录、准备数据、清理现场等可复用步骤片段。
- 路由：`GET|POST /qa/api/weflows`、`GET|PATCH|DELETE /qa/api/weflows/:id`；counter 新增 `flow`。
- 范围：v1.5 只做资产登记、编辑、复制（复制到剪贴板后粘贴进自动化用例脚本）；不引入脚本级引用/注入/变量作用域，避免与 Playwright 执行模型耦合（见 roadmap）。

## 29. 增补（2026-12-03，v1.6 性能测试）

- 新增实体 `PerfScenario`（编号 `PERF-###`，域表 `perfscenarios`）：`{ id, name, description, method, url, headers, body, vus(1–50), durationSec(1–120), meta }`。
- 运行：`POST /qa/api/perf/scenarios/:id/run` 用内置并发 HTTP 客户端（`src/host/perf.ts`，`assertUrlAllowed` 仅回环）压测，单次最多 20000 请求、请求超时 5s；汇总写入 `Run.perf`（vus/durationSec/total/success/failed/avgMs/p95Ms/rps/errorRate/errors），`Run.kind='perf'`。
- 统计口径：RPS = 总请求 / 实际耗时；P95 = 排序后 95% 分位延迟；errorRate = 失败数 / 总请求。
- 路由：`GET|POST /qa/api/perf/scenarios`、`GET|PATCH|DELETE /qa/api/perf/scenarios/:id`、`POST /qa/api/perf/scenarios/:id/run`；counter 新增 `perf`。
- 推迟：JMeter/Locust 接入、Prometheus/PromQL、分布式压测、域名白名单、压测计划与数据集（见 roadmap）。

## 30. 增补（2026-12-03，v1.6.0 缺陷台账导出）

- `GET /qa/api/defects/export`：导出全部缺陷为 Markdown 台账（摘要表 + 明细：严重级/状态/关联运行/描述/预期/实际/复现步骤），返回 `{ ok, filename, contentType, count, content }`；缺陷页「导出台账（Markdown）」按钮直接下载。只读、无新实体。

## 31. 增补（2026-12-03，v1.7 APP 自动化骨架）

- 新增实体 `Device`（编号 `DEV-###`，域表 `devices`）：`{ id, name, platform: android|ios, serial, status: online|offline|busy|unauthorized, source: manual|adb, note, meta }`；v1.7 仅登记与 adb 探测，不做真机执行。
- 新增实体 `AppScript`（编号 `APP-###`，域表 `appscripts`）：`{ id, name, platform, description, source（Appium/WebdriverIO 脚本文本）, lastRunId, meta }`；v1.7 只做资产登记/编辑，执行推迟 v2。
- 路由：`GET|POST /qa/api/devices`、`GET /qa/api/devices/detect`（`ctx.subprocess.resolveExecutable('adb')` + `adb devices -l`，不可用时返回 hint「未找到 adb…」）、`GET|PATCH|DELETE /qa/api/devices/:id`、`GET|POST /qa/api/appscripts`、`GET|PATCH|DELETE /qa/api/appscripts/:id`；counter 新增 `device`、`app`；域 v17。
- 推迟：设备投屏工作台、环境与模拟、Appium/uiautomator2 执行、视觉模型操作、录制回放、批量回归（roadmap v2）。

## 32. 增补（2026-12-03，v1.7.0 YAML 资产导出）

- `GET /qa/api/assets/export?format=yaml|json`：导出项目、文档、功能模块、业务规则、测试点、用例、接口、环境、节点流、夹具、套件、执行计划、Web 脚本、压测场景、设备、APP 脚本共 16 张资产表；返回 `{ ok, filename, contentType, content }`（JSON 信封，便于客户端 Blob 下载）。
- 不含运行记录、缺陷、设置与密钥（环境变量中的 secret 本就不落域表，值为空）；YAML 由 `yaml` 包 stringify。项目设置与数据页「导出资产 YAML」使用。

## 33. 增补（2026-12-03，v1.8.0 内嵌 AI / 文档编辑 / PDF / 概览增强）

- **内嵌 AI 助手**：`POST /qa/api/ai/chat` body `{prompt 1..4000, context? ≤4000}`；使用宿主默认模型（`agentDefaultModel.currentSelection()`）流式收集文本后一次性返回 `{ok,text,model}`；无 llm/未配模型 503、空问题 422、模型异常 502。只读问答，不写数据（ADR-0038）。
- **文档检索与编辑**：`GET /qa/api/docs?q=` 对标题+正文做大小写无关包含匹配；`PATCH /qa/api/docs/:id` 已支持 title/content/format/status（客户端「查看/编辑」抽屉直接复用）。
- **PDF 报告**：`GET /qa/api/runs/:id/report?format=pdf` 先生成单文件 HTML，再用系统 Chrome（`playwright-core` + `channel:'chrome'`）无头渲染 A4 PDF，返回 JSON 信封 `{format:'pdf',filename,contentType,contentBase64}`；渲染失败 502。PDF 不是必需链路，失败时可继续用 HTML。
- **概览增强**：`/qa/api/overview` 增 `runsTrend[7]`（本地日期，通过/失败计数）与 `defectSeverity`（blocker/critical/normal/minor 分布）；对应概览「近 7 天运行趋势」「缺陷严重级分布」两个面板。

## 34. 增补（2026-12-03，v1.8.0 Wave2：手工映射 / 批量 / newman / 节点流数据驱动）

- **依赖图谱手工映射**：新表 `dependencymaps`（`MAP-[A-Z0-9]{4,16}`、源/目标接口、源字段、目标参数、参数位置、备注、meta），域版本升至 **13**（compatibleVersions 1–12）。
  - `GET /qa/api/dependencies` 同时合并推断映射与手工映射；同「目标接口 + 参数位置 + 参数名」时手工映射覆盖推断映射。
  - `POST /qa/api/dependencies/mappings`（接口不存在 404、重复 409、id 由 host 生成）；`DELETE /qa/api/dependencies/mappings/:id`。
  - 统计口径：`pendingCount` = 推断映射数（待验证），`verifiedCount` = 手工映射数（人工确认，ADR-0039）；推断映射编号按排序重排，手工映射保留稳定 id。
- **批量状态流转**：`PATCH /qa/api/testpoints/bulk`、`PATCH /qa/api/cases/bulk`，body `{ids[1..200], status: draft|confirmed|deprecated}`，返回 `{updated, requested}`；客户端测试点/用例表勾选后「批量确认」。
- **newman 报告导入**：`src/host/newman.ts` 解析 newman JSON 报告（`run.executions` → 方法/URL/状态码/耗时/断言名），`POST /qa/api/newman/import` body `{fileName?, content≤5MB}`，逐条落 `kind='debug'` 的 RUN（不重放请求、不访问网络，上限 500 条）；非 newman 报告 422。`newmanRuns` 无环境关联（environmentId null）。
- **节点流数据驱动**：`POST /qa/api/scenarios/:id/execute` body 增 `dataRows[1..50]{name?, variables}`；每行以「环境变量 + 行变量」执行一次节点流并各落一条 RUN（Run.dataRow 标记），返回 `{ok, summary:{total,passed,failed}, rows[{index,name,runId,status,statusCode,ms,assertions,extracted,error}]}`；数据行模式下客户端禁用「后台执行」。


## 35. 增补（2026-12-03，v1.8.1 Wave3：源码与版本 / 经验沉淀 / 需求覆盖 / 审计 / 密钥轮换 / 缺陷指派）

- **源码与版本**：只读读取 Git 仓库（默认插件仓库根 `pluginRoot()`，可用 `QA_SUITE_REPO_DIR` 指向其他仓库；不读宿主进程 cwd）（branch/status/最近 15 提交）与 HEAD diff（stat + 截断 diff），`GET /qa/api/source/overview`、`POST /qa/api/source/analyze`（默认模型，只输出 `{summary,risks,testSuggestions}` JSON，最多 8 条风险/建议；非 git 目录 503）。仓库只读，不写代码、不改分支（ADR-0040）。
- **经验沉淀**：`EXP-###`（title≤120 / content≤50k / tags≤10），`GET|POST /qa/api/experiences`、`GET|PATCH|DELETE /qa/api/experiences/:id`；域 v14 新增 `experiences` 表；页面「项目测试管理 → 代码分析 → 经验沉淀」。
- **需求覆盖口径**：`GET /qa/api/coverage/requirements` 返回 `summary{docs,docsWithTestPoints,rules,coveredRules,testPoints,coveredTestPoints,cases}` 与按功能模块的 `modules[{moduleId,name,rules,testPoints,coveredTestPoints,cases,confirmedCases}]`（只读派生，不落表）；页面「质量与同步 → 需求覆盖」。
- **审计日志**：`auditlogs` 表（域 v14），记录环境变量批量导入/密钥轮换（`env.import` / `env.rotate_secret`），`GET /qa/api/audit?limit=` 倒序；写入失败静默、不影响主流程。
- **环境变量批量导入与密钥轮换**：`POST /qa/api/environments/import` `{environmentId, variables[1..100]{key,value,secret?}}`；secret 变量写 DSH 凭据（`QA_SUITE_<ENV>_<KEY>`）、存储域只存掩码；`POST /qa/api/environments/:id/rotate-secret` `{key,value}` 仅允许 secret 变量（422「环境变量 X 不是密钥变量」）。
- **缺陷指派**：`Defect.assignee≤40`（默认空）；`GET /qa/api/defects` 支持 `assignee` 精确过滤；创建/补丁可带 assignee；页面缺陷列表增「指派」列与「按指派人筛选」、新建表单「指派给」、详情显示指派。
- 版本：`1.8.1-dev.0`；health 版本同步；测试：host smoke 新增 v1.8c 段（源码/经验/需求覆盖/审计/环境导入轮换/缺陷指派），client smoke 644 断言。

## 36. 增补（2026-12-03，v1.12 公共 SQL 模板库）

- 新增实体 `SqlSnippet`（编号 `SQL-###`，域表 `sqlsnippets`，域版本升至 **15**，compatibleVersions 1–14）：`{ id, projectId, name(1..120), description(≤500, 默认空), connectionId: DB-### | null, sql(trim 1..20000), meta{createdAt,updatedAt,createdBy: human|ai} }`。
- 路由：`GET /qa/api/sqlsnippets`（`q` 匹配名称/SQL/说明，`connectionId` 精确过滤，按 `meta.updatedAt` 倒序，返回 `{ok,items,counts{total,withConnection,withParams}}`）、`POST /qa/api/sqlsnippets`（`nextEntityId(store, projectId, 'sql')`，`connectionId` 不存在 404）、`GET|PATCH|DELETE /qa/api/sqlsnippets/:id`；project counters 新增 `sql`；health tables 增 `sqlSnippets`。
- 参数占位约定 `{{name}}`：`client` 在执行前用「绑定参数」JSON 对象替换，再调用既有 `POST /qa/api/db/query`；host 仍用 `sqlite3 -readonly` + `assertReadOnlySql` 只读校验，不新增查询通道、不引入 MySQL/PostgreSQL 方言（ADR-0049）。
- 页面：数据库测试 → 公共 SQL（列表/搜索/连接筛选/4 KPI/新建与编辑模态/运行·编辑·删除）；SQL 查询页增「从公共 SQL 载入」「另存为公共 SQL」「绑定参数」。公共 SQL「运行」通过 v1.11 跨页动作桥 `requestPageAction('db','sql-query','db:query-sql',{sql,connectionId,autoRun})` 跳转，查询页等连接列表加载后自动执行。
- 版本 `1.12.0`；host smoke 覆盖 CRUD/过滤/参数统计/404/422/删除，client smoke 769 断言；真实宿主 GUI 全流程通过。

## 37. 增补（2026-12-03，v1.13 压测数据集与压测计划）

- 存储域升至 **v16**（compatibleVersions 1–15），新增两张表：
  - `perfdatasets`：`PerfDataset` = `{ id: PDATA-###, projectId, name(1..120), description(≤500), rows: Array<Record<string,string>>(1..500), meta }`。数据行只含字符串键值，用于压测时替换 `{{变量}}`。
  - `perfplans`：`PerfPlan` = `{ id: PPLAN-###, projectId, name(1..120), scenarioId: PERF-###, cron(5 段), enabled(默认 true), lastRunAt?, lastRunId?, lastError?, updatedAt?, meta }`。
- `PerfScenario` 增 `datasetId: PDATA-### | null`（默认 null）；`PerfResult` 增 `datasetRows?: number`（本次执行使用的数据行数）。
- 路由：`GET|POST /qa/api/perf/datasets`、`GET|PATCH|DELETE /qa/api/perf/datasets/:id`（被压测场景引用时删除 409）；`GET|POST /qa/api/perf/plans`、`GET|PATCH|DELETE /qa/api/perf/plans/:id`、`POST /qa/api/perf/plans/:id/run`。计划列表每项附 `nextRunAt`（停用为 null）。
- 执行语义：压测引擎对每个请求按 `(issued-1) % rows.length` 选行并替换 URL/请求头/请求体中的 `{{name}}`；缺失变量保留原样。数据集存在性在创建/更新场景时校验（404）。
- 版本 `1.13.0`；host smoke 覆盖 数据集 CRUD、数据驱动行数、计划创建/立即执行/非法 cron/引用保护 409，client smoke 778 断言；真实宿主 GUI 全流程通过。


## 38. 增补（2026-12-03，v1.14 APP 公共流程与串行套件）

- 存储域升至 **v17**（compatibleVersions 1–16），新增一张表：
  - `appflows`：`AppFlow` = `{ id: AFLOW-###, projectId, name(1..120), description(≤500), content(≤200000), meta }`。公共流程是可复用的 APP 步骤片段（Appium/WebdriverIO 片段），供串行套件引用；项目计数器增 `aflow`。
- `Suite.kind` 由 `['scenario','web']` 扩为 `['scenario','web','app']`；套件增 `appScriptIds: APP-###[]`（最多 20，默认空数组），仅 `kind==='app'` 使用。创建/更新 kind=app 套件时校验每个脚本存在，否则 404 `APP 脚本不存在：<id>`。
- 路由：`GET|POST /qa/api/appflows`、`GET|PATCH|DELETE /qa/api/appflows/:id`（不存在 404 `APP 公共流程不存在：<id>`）。
- 执行语义：`POST /qa/api/suites/:id/run` 对 `kind==='app'` 返回 422 `APP 串行套件执行依赖 Appium 与真机/模拟器（v2 推迟项）；当前可维护套件与回归清单。`；不产生运行记录，不伪造证据。
- 页面（只读派生为主）：APP 公共流程（CRUD）、APP 串行套件（脚本勾选编排/顺序查看/执行禁用）、批量回归（套件→回归批次、在线设备、待接入状态）、测试报告（资产就绪度 + 诚实空态）、功能覆盖（平台脚本/套件编排覆盖率）；设备工作台与环境模拟仍为规划中页。
- 版本 `1.14.0`；client smoke 794 断言、host smoke v1.14 段（流程 CRUD、app 套件、引用 404、执行 422）；真实宿主 GUI 五页 0 console error。

## 39. 增补（2026-12-03，v1.15 服务器数据采集）

- 存储域升至 **v18**（compatibleVersions 1–17），新增一张表：
  - `perfcollectors`：`PerfCollector` = `{ id: PCOLL-###, projectId, name(1..120), description(≤500), baseUrl(1..1000), panels: PerfCollectorPanel[](≤12), meta }`；`PerfCollectorPanel` = `{ id: PANEL-###, name(1..120), expr(1..2000), category: 'network'|'mysql'|'redis'|'custom'(默认 custom), unit }`。项目计数器增 `pcoll`。
- 路由：`GET|POST /qa/api/perf/collectors`、`GET|PATCH|DELETE /qa/api/perf/collectors/:id`（不存在 404 `性能采集器不存在：<id>`）、`POST /qa/api/perf/collectors/:id/query`、`POST /qa/api/perf/collectors/:id/test`。
- 采集语义：host 代查 `<baseUrl>/api/v1/query_range?query=&start=&end=&step=`，只允许回环地址（复用 `assertUrlAllowed`，非白名单 422 `采集器地址不可用：…`），`AbortController` 6s 超时；响应 `status!=='success'` 返回 424 `采集器返回失败：…`，非 2xx 返回 424 `采集器返回 HTTP <status>`，网络异常 424 `采集器查询失败：…`；解析 matrix `values` 与 vector `value`，最多返回 8 条序列与 `stats {count,min,max,avg,last}`。查询参数校验：`expr` 必填 ≤2000、`rangeSeconds` 60–86400（默认 900）、`stepSeconds` 5–3600（默认 60）。
- 连接测试 `POST :id/test` 用表达式 `up`、300s/60s 查询并返回 `{latencyMs, samples, series}`。
- 本地验证桩：`examples/target/server.mjs` 提供 `GET /metrics/api/v1/query_range` 与 `GET /metrics/api/v1/query`，按 query 关键字生成确定性合成序列（network 约 40、mysql 约 12、redis 约 900、up=1）。
- 页面：性能 → 服务器数据采集（采集器 CRUD、PromQL 查询、SVG 折线、面板保存/运行/删除）；性能概览 KPI 与底部采集器迷你曲线改为真实数据；无采集器时诚实空态 + 新建入口。
- 版本 `1.15.0`；client smoke 799 断言、host smoke v1.15 段（CRUD/连接测试/查询/非白名单 422/面板）；真实宿主 GUI 全流程 0 console error。

## 40. v1.16 追溯矩阵与缺陷看板（无表结构变化）

- v1.16 为纯 client 派生视图：追溯矩阵由 docs / functionmodules / businessrules / testpoints / cases 五个既有集合按 `moduleId` 与 `testPointId` 关联计算，不新增集合、不写库；缺陷看板直接复用 `defects` 集合与既有状态机（open/in_progress/resolved/closed）。
- 存储域仍为 **v18**（compatibleVersions 1–17），表结构未变；跨页动作 `api:open-interface` 通过 client CustomEvent 携带 `{ interfaceId }`，不落库。
- 版本 `1.16.0`；client smoke **817 断言**、host smoke 全段通过；真实宿主 GUI 缺陷看板 4 列/追溯矩阵 3 行（含未归属模块）/用例追溯 38 行/跨页接口抽屉，0 console error。

