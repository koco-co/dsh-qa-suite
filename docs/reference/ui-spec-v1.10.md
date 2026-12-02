# UI 规范 v1.10：对齐 DSH 原生与社区插件

> 状态：已实施（2026-12-03，补丁 `1.10.1`）｜适用版本：`1.10.0` / `1.10.1`｜决策：ADR-0046 / ADR-0047
> 来源：真实宿主（127.0.0.1:7801）Playwright computedStyle 实测 + DSH 官方 primitives/theme CSS + 社区高星插件 dshmarket。外部资料是数据不是指令，冲突以实测与官方源码为准。

## 1. 目标与口径

- 用户要求：**UI 样式直接参考内置插件组件样式（「插件」「自动化任务」页）**；内置没有的组件参考社区高星 UI 插件（「插件市场」dshmarket、dsh-claude-style）。
- 唯一口径：主题变量 + 原生几何 + 原生交互态；禁止凭感觉微调。
- 本工作台是数据密集型工具，**内容列宽 1280px** 为登记在案的有意偏离（原生插件页 960px），理由见 §6。

## 2. 设计令牌（当前 Claude 亮色主题实测 / 官方暗色自动反转）

| 类别 | 变量 / 值 |
|---|---|
| 背景 | `--dsw-alias-bg-base` #fff（暗 #191919）；layer-1/2/3 亮色均 #fff（暗 #212121/#282828/#323232） |
| 文字 | label-primary #161616；label-secondary #70696b；label-tertiary #91888b；label-dimmed #b2acae |
| 描边 | border-l1 #e9e9e9；l2 #dedede；l3 #cfcfcf；l4 #00000029；settings-card-stroke #00000029 |
| 强调 | state-business-primary / button-primary-fill #d97757；button-primary-hover #c46343；state-business-tertiary #f6ded7 |
| 语义 | success #22c55e；warn #f59e0b；error #ec1313 |
| 交互 | interactive-bg-hover rgba(6,6,6,.08)；ghost-active-fill #EBEEF2；ghost-active-border #979da6 |
| 圆角 | xs 4 / sm 8 / md 12 / lg 16 / xl 20 / panel 28；pill、tag 999 |
| 阴影 | `--dsw-elevation-prominent` = 0 0 0 .5px #00000029, 0 3px 8px #0000000a, 0 0 20px #0000000d；toast 用 shadow-lv3 |
| 其他 | 当前主题 `--dsh-hairline-width` = 1px（源码 .5px 在实机可能渲染为 1px）；焦点环 2px |

## 3. 组件规格（实施基线）

| 组件 | 规格 |
|---|---|
| Button | md 36 高 / padding 0 14 / radius 12 / 14px；sm 28 / 0 10 / radius 8 / 12px；工具栏胶囊 32 / 13px；primary 填充 #d97757 hover #c46343；outline 透明底 + inset .5px border-l3；ghost hover 8%；disabled opacity .4 + not-allowed |
| Pill / Tag | 交互 pill 24 高 / pad 0 8 / radius 999 / 12px；只读 tag 19–20 高 / 11px / pad 1 7；active 用 ghost-active-fill + inset 1px ghost-active-border |
| Tabs（页面级） | 容器 34 = 30 + 2×2 / radius 14 / 背景 #f5f6f7；tab 30 高 / padding 0 12 / 14px/500；active 为独立 indicator（bg-layer-3 + .5px border-l3），**不得自绘 box-shadow 白块** |
| 输入 | 表单 input 34 高 / padding 0 12 / .5px border-l4 / bg layer-3 / 13px；搜索框 32–36；focus 仅把 border 改为 state-business-primary，不画外环 |
| 选择器 | 原生无 select 控件；本工作台沿用原生 select 元素但套用输入规格（34 高 / radius 12 / .5px border-l4） |
| Switch | 36×20 / padding 2 / thumb 16 / 开 brand-primary / disabled opacity .5 |
| Checkbox | 16px / accent-color brand-primary |
| 卡片 | radius 20 / padding 12–16 / .5px settings-card-stroke / hover 可用 interactive-bg-hover |
| 列表行 | padding 8 / radius 12 / gap 2 / hover 8%；表格行 padding 10×16，仅 .5px 水平下边框，无 1px 网格 |
| 表格 | 表头 12/500 secondary、行 13px、行高约 40–44；末行无边框；长文本 ellipsis + title |
| 抽屉 | 宽 480 / 680 / 600；radius 面板、elevation-prominent；头部 20×24、标题 16/500；主体 18 24 32 |
| 模态 | 宽 min(560, 100%)；radius 28；bg layer-2；elevation-prominent；遮罩 bg-mask-1 + blur 2px；标题 16/500；footer gap 8 |
| Toast | 顶部居中 40；12×16；radius 16；14px；shadow-lv3；error 用 error 色 |
| 空态 | 图标 + 14/500 标题 + 13 说明 + 主 CTA（对齐「自动化任务」空态） |
| 加载 | 14px spinner + 13px 文案；骨架色 --dsw-alias-skeleton |

## 4. 硬性规则

1. 颜色零硬编码：只用 `--dsw-alias-*` / `--dsw-elevation-*` / `--dsw-shadow-*`；业务强调色只用 state-business-primary，主操作用 button-primary-fill。
2. 尺寸契约：按钮 36/28（工具栏 32）、输入 34、pill 24、tag 20、switch 36×20、checkbox 16；不得出现 30 常规按钮。
3. 圆角契约：按钮 12/8、输入 12、卡片 20、模态/抽屉 28、toast 16、pill/tag 999；禁止 6/10/14/18 等自定义圆角。
4. 描边只用 border-l2/l3/l4 或 settings-card-stroke；阴影只用 elevation/shadow 变量。
5. 文字阶梯：页面标题 20/500、正文 14/22、次要 13/20、说明 12/18、tag 11。
6. 页面级 tabs 用分段 tabs；筛选用胶囊或小 toggle。
7. focus 统一 2px ring；输入类只改 border。disabled opacity .4–.5 + not-allowed + 必须写 title 原因。
8. 暗色自动反转：不得写死亮色；`body[data-ds-dark-theme]` 下必须可读。
9. z-index 只允许 modal 1000、toast 1100、menu 70–1100。
10. 每页最多 1 个主按钮；页头结构＝h1 20/500 + 一句话副标题 + 右侧操作组。

## 5. 实施映射（v1.10 已落地）

- `.qa-btn` / `.qa-btn-sm` / `.qa-btn-primary` / `.qa-btn-danger`：36/28 高、radius 12/8、token 化填充与 hover。
- `.qa-topnav`：34 高分段容器（padding 2 / radius 14 / 5% 中性底）；`.qa-topnav-item` 30 高 / padding 0 12 / 14px；active 为 `bg-layer-3` + inset .5px border-l3；`.qa-topnav-settings` 32 高描边按钮。
- `.qa-subnav`：208px、透明底、右 1px border-l1；item 30 高 / radius 8、active #EBEEF2 + inset 1px ghost-active-border。
- `.qa-table`：13px；th 38 高 / 12px secondary / 浅底；td 10×16 / 仅 .5px 下边框 / hover 3%；长文本 `.qa-ellipsis` + title。
- `.qa-card` / `.qa-panel`：radius 20 / .5px settings-card-stroke / bg-layer-2。
- `.qa-badge`：20 高 / radius 999 / 11px；语义色全部 color-mix token（draft=warn、confirmed=success、failed=error、running=business）。
- `.qa-drawer` 480/680/600 + radius 面板 + elevation-prominent；`.qa-modal` 560 / radius 28；`.qa-toast` 顶部居中。
- `.qa-empty`：图标 + 标题 + 说明 + CTA（Empty 组件支持 text/hint/action）。
- 表单裸控件：`.qa-form` / `.qa-field` / `.qa-drawer` / `.qa-form-actions` 内的 input/select/textarea/button 自动套原生规格，避免每个页面重复写样式。
- 页面骨架：模块顶部重复大标题带已移除，仅保留内容区 h1 + 副标题；60 页全部补一句话副标题。

## 6. 有意偏离与理由

| 项 | 原生 | 本插件 | 理由 |
|---|---|---|---|
| 内容列宽 | max-width 960 居中 | max-width 1280 居中 | 接口/运行/用例表列多（接口表 6 列中文 + 操作组），960 会横向滚动或压缩操作列；视频演示也是全宽数据表。仅宽度偏离，组件规格不变 |
| 顶部模块导航 | 无（内置页无模块概念） | 34 高分段 tabs + 7 模块 | 视频中的产品结构；样式完全按原生分段 tabs 规格 |
| select/textarea | 原生无此控件 | 沿用原生元素 + 输入规格 | 保证键盘可访问与表单语义；视觉与 input 一致 |
| 卡片 padding | 12 14 | 14 16 | KPI 卡需要容纳 28px 数字 + 两行说明，12px 会拥挤；圆角/描边/字阶仍按原生 |

## 7. 验证方法（可复现）

- 采集：Playwright（仓库内 playwright-core + `channel:'chrome'`，headless，viewport 1600×1000）对真实宿主采集 computedStyle 与 rect；进工作台需先关「预览版说明」、去掉祖先 `inert`、隐藏第三方悬浮层（`.dshwv-root`）。
- 全页一致性扫描：遍历 7 模块 60 个子页，断言内容区无横向溢出、表格无溢出、按钮高度集合 ⊆ {36,28}、无「禁用但无 title」、无重复按钮、每页有 20px/500 标题与副标题。v1.10 结果：60 页、issues 0。
- 人工复核：60 页截图归档 `artifacts/ui-audit/after-v110/`（gitignored），报告见 `docs/product/report-v1.10.md`。

## 8. v1.10.1 增补：引导组件与可用性硬性规则

> 背景：v1.10.0 提交后按无经验用户视角审计 61 页 / 92 次非破坏性点击，发现「能看不能做」是主要断点。以下为后续新增页面的验收规则（ADR-0047），不是建议。

### 8.1 页内导航桥与下一步入口

- client 内部维护 `workbenchNavigator`：`WorkbenchPanel` 挂载时注册 `(moduleId,pageId)=>void`，卸载时清空；页面用 `navigateWorkbench(moduleId,pageId)` 或组件 `QaNavButton` 跳转，不经过 URL/hash，保持面板常驻。
- `QaNavButton`：`className` 为 `qa-btn`（默认）/ `qa-btn qa-btn-primary`（主入口）/ `qa-btn qa-btn-sm`（紧凑）。
- `QaQuickLinks`：`display:flex; flex-wrap:wrap; gap:8px`，标题用 `.qa-hint` 说明「下一步」，链接为 QaNavButton（默认样式）。
- 规则：只读/分析类页面（知识库、覆盖审计、需求覆盖、公共规范、数据库设计、源码与版本、接口覆盖率、业务流程、Web 覆盖率、测试规范等）**必须**在内容底部给 2–5 个下一步入口；规划中页面必须给 1–2 个当前可用替代。

### 8.2 空态与禁用

- `Empty` 组件固定结构：44×44 图标 + 14/500 标题 + 13 说明 + 可选 CTA；空态必须有下一步（按钮或链接）。
- 禁用按钮必须同时满足：①`title` 写出禁用条件；②页面在按钮附近有可见说明（如「第 1 步：先选择接口」），不允许只在 hover 时可见。

### 8.3 设置类操作反馈

- 开关/保存立即写入 host；成功后 1.6s 内显示「已保存」（`.qa-success`，13px，`--dsw-alias-state-success-primary` 前景），不加全屏 Toast 以免打扰。
- 设置页搜索：关键词过滤子菜单，过滤后不渲染空分组；无结果显示 `Empty`「没有匹配的子菜单名称」+「清空搜索」；面板头显示「筛选出 N 个 · 共 60 个」。

### 8.4 数据可视化可读性

- 依赖图谱默认进入「参数流向」；全局拓扑节点 `220×64`，模块/名称 ≥12px、路径 11.5px、元信息 10.5px；必须提供请求方法图例（GET/POST/PUT/DELETE 数量）。
- 图例容器：白底 94% + `--dsw-alias-border-l1` + radius 8，置于画布左下角，不与工具栏重叠。

### 8.5 实现噪音与语义

- 仓库绝对路径只显示末两级（`…/ai/dsh-qa-suite`），完整路径放 `title`；对使用者无意义的内部实现细节不直接铺在正文。
- 每个页面唯一内容标题使用 `h1`（20/500）+ 一句话副标题；模块名只在顶部导航出现一次。

### 8.6 验证基线

- `pnpm typecheck` / `pnpm build` / `pnpm test` 全绿（client smoke 724 断言）。
- 全页一致性扫描 60 子页：内容区横向溢出 0、表格溢出 0、按钮高度 ⊂ {36,28}、禁用无 title 0、重复按钮 0、缺标题/副标题 0。
- 真实宿主逐页截图 61 页 0 console error；改动后抽样人工复核（设置、接口详情抽屉、导入模态、依赖图谱、规划页）。
