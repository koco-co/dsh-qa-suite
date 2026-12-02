# v1.10.0 交付报告：UI 全面对齐 DSH 原生插件

> 状态：已交付（2026-12-03）｜适用版本：`1.10.0`｜决策：ADR-0046｜规范：docs/reference/ui-spec-v1.10.md

## 1. 本轮目标（用户指令 m02779）

1. UI 样式**直接参考内置插件**（「插件」「自动化任务」页）组件样式；内置没有的参考社区高星 DSH UI 插件（「插件市场」dshmarket、dsh-claude-style）。
2. 产品设计以高级产品经理视角；验收以**无经验普通用户**视角。
3. 用户睡觉期间授权自主处理剩余问题/需求，要求自设 goal/plan 防止上下文漂移。

## 2. 交付摘要

### 2.1 设计规范（新增文档）

- 从真实宿主实测 computedStyle + 官方 primitives/theme CSS + dshmarket 三线交叉，产出 `docs/reference/ui-spec-v1.10.md`：令牌表、12 类组件规格、10 条硬性规则、实施映射、有意偏离。
- 关键修正口径：按钮 36/28、工具栏 32、输入 34、pill 24、只读 tag 20、switch 36×20、圆角 12/8/20/28/999、表格仅 .5px 水平线、页面级 tabs 用分段容器 + `bg-layer-3`+`.5px border-l3` indicator、内容列 1280（有意偏离原生 960，已登记理由）。

### 2.2 组件层与页面模板

- 重写 `.qa-*` 覆盖层 CSS（全部 `--dsw-alias-*` token）：按钮、输入/选择、顶部分段 tabs、左侧子导航、卡片/面板、表格、徽标/胶囊、抽屉、模态、Toast、空态、加载、开关、进度条、筛选栏、工具条。
- 新增通用表单兜底：`.qa-form` / `.qa-field` / `.qa-drawer` / `.qa-form-actions` 内裸 input/select/textarea/button 自动套原生几何，消灭页面各自手写样式。
- Empty 组件升级为「图标 + 14/500 标题 + 13 说明 + CTA」，全站空态补齐可执行入口（如用例空态→新建用例、接口空态→导入接口）。
- 移除每个模块顶部重复的大标题带：页面只保留内容区 h1（20/500）+ 一句话副标题；60 个子页全部补齐高级 PM 视角副标题。
- 设置页：删除内部重复 h2 与重复提示、内容列收窄到 960、保留子菜单搜索；开关行样式与原生一致。
- 表格：仅 .5px 水平分隔线、10×16 行距、13px；接口表首列名称 + 来源/最近执行两行信息不再被裁切（允许换行）、操作列单行不换行；用例表固定布局避免横向溢出。

### 2.3 新手可用性修复（来自 v1.8/v1.9 审计清单）

- 7 处禁用按钮补 title 原因（用例评审、恢复备份、按场景生成、批量导入、轮换密钥、RunsTab 执行等）。
- 删除重复控件：设置页标题/提示、测试报告页冗余刷新；面板「收起/新建」展开态不再误用主按钮橙色。
- 缺陷：关闭后可「重新打开」；关联运行编号可点击打开运行详情抽屉（ADR-0045）。
- 报告本地化：导出 Markdown/HTML 的状态、类型、时间改为中文标签 + 本地时间（不再 UTC/英文）。
- DB 表结构页：表/视图选择改原生列表行样式；示例数据表可横向滚动不再被面板裁切。
- 执行计划/Web 用例抽屉、SQL 查询表单、APP 脚本表单统一套原生表单样式。
- APP 自动化用例页重写（工具栏 + 新建模态 + 表格 + 查看脚本抽屉 + 空态 CTA）。

### 2.4 v1.9 遗留项收尾（本轮一并验证）

- Web 套件执行计划：`suite.kind==='web'` 的计划可 cron 触发与立即执行，逐个调用 webscript execute 并写 RUN（host smoke 覆盖）。
- CSV 数据驱动导入：接口调试 tab 与节点流执行抽屉「导入 CSV」，首行表头→每行一组 `{{变量}}`。
- 报告本地化、缺陷重开、设置搜索均在本轮验证。

## 3. 验证证据

| 项 | 结果 |
|---|---|
| `pnpm typecheck` | 通过 |
| `pnpm build` | 通过（host/client/runner 三产物） |
| `pnpm test`（host smoke + client smoke） | host smoke 全绿；client smoke **724 断言**通过 |
| `pnpm test:web`（真实 Chrome） | 见本轮执行记录（smoke-web 覆盖 Web 脚本执行 + 证据） |
| 全页一致性扫描 | 7 模块 **60 子页**：内容区横向溢出 0、表格溢出 0、按钮高度集合 ⊂ {36,28}、禁用无 title 0、重复按钮 0、缺标题/副标题 0 |
| 真实宿主 GUI | 逐页截图 60 页（`artifacts/ui-audit/after-v110/`，gitignored），0 console error；设置、接口详情抽屉、导入模态、Web 新建脚本抽屉人工复核与原生一致 |
| 计数一致性 | `/qa/api/health` storage 表计数与 `/qa/api/overview` 一致（docs=2 / cases=36 / runs=24 / interfaces=20 / defects=2） |

## 4. 效果对比（before → after）

| 页面 | v1.9 | v1.10 |
|---|---|---|
| 顶部分段 tabs | 30 高 / 13px / active 自绘白底阴影 | 34 容器 + 30 tab / 14px / active 为 bg-layer-3 + .5px border-l3 |
| 卡片 | radius 16 / padding 16×18 / 1px #DEDEDE | radius 20 / padding 14×16 / .5px settings-card-stroke |
| 表格 | 12px / 行内 12×16 / 1px 网格 / 无 hover | 13px / 10×16 / 仅 .5px 水平线 / hover 3% |
| 徽标 | 24 高 / 12px | 20 高 / 11px / 语义色 color-mix token |
| 页面标题 | 模块标题带 + 页面标题（两个 20px 标题） | 仅内容区 h1 20/500 + 副标题 |
| 空态 | 纯文字 | 图标 + 标题 + 说明 + CTA |
| 设置页 | 标题重复 + 全宽 1280 | 单标题 + 960 内容列 + 搜索 |

## 5. 有意偏离（已登记 ADR-0046）

- 内容列宽 1280（原生插件页 960）：数据表列多，960 会横向滚动/压缩操作列；视频演示为全宽数据表。仅宽度偏离，组件规格全部对齐原生。
- 保留原生 select/textarea 元素（官方 primitives 无此控件），视觉套用输入规格，保证键盘可访问与表单语义。
- KPI 卡片 padding 14×16（原生 12×14）：容纳 28px 数字与两行说明。

## 6. 推迟项（未在本轮做，均登记 roadmap）

- APP 真机执行/投屏/视觉检查（依赖 adb + Appium/模拟器）。
- 性能 Prometheus 采集 / JMeter/Locust 引擎（依赖外部服务）。
- 数据库 MySQL/PostgreSQL 连接与字段映射断言（v1 仅本机 SQLite 只读）。
- Web 视觉探索/AI 探索、多浏览器矩阵、视觉回归。
- 多项目切换 UI、团队协同/多租户、Git 协同、PDF 需求文档解析。

## 7. 版本与提交

- 版本 `1.10.0`（`package.json` 与 `/qa/api/health` 一致，host smoke 断言同步）。
- 文档：本报告、`docs/reference/ui-spec-v1.10.md`、ADR-0045/0046、roadmap/scope/DETAIL/docs/README 同步。
- 提交按主题拆分：`feat` UI 系统对齐与页面模板、`fix` 新手可用性缺陷修复、`docs` v1.10 规范与报告、`chore` 版本号。
