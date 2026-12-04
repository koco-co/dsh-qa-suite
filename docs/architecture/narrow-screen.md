# 窄屏与内容宽度适配

> 状态：现行基准｜更新日期：2026-12-04｜适用版本：v1.18.0

插件面板常驻于 DSH 侧边栏之内：1440 视口下内容区约 931px，而 1024 视口在宿主侧边栏展开时只剩约 515px；768 视口下侧边栏消失、内容区约 539px。因此**页面的断点判断必须基于内容区实测宽度，而不是 `window.innerWidth`**，否则窄内容区下会出现多列挤压、工具栏被裁切、宽表格撑破版面等问题。

## 1. 内容宽度档位

`WorkbenchPanel`（`src/client/client.tsx`）用 `ResizeObserver` 观测 `.qa-content` 的 `clientWidth`，写入两个值：

| 输出 | 含义 |
| --- | --- |
| `.qa-content[data-qa-w="xs"\|"md"\|"lg"]` | 内容档位：`xs` < 640px，`md` < 900px，其余 `lg` |
| `--qa-content-w`（CSS 变量，像素） | 内容区实测宽度，供弹层取宽等需要精确数值的场景使用 |

样式统一写在 `.qa-content[data-qa-w="…"] .目标` 选择器下（`src/client/styles.ts` 末尾的「内容宽度断点」段）。**不要**为新布局再加按视口写的 `@media` 断点；只有「整页视口级」行为（如 ≤720px 时弹层全宽）才继续使用 `@media`。

## 2. 子菜单图标栏

`WorkbenchPanel` 同时观测 `.qa-module` 宽度：`<800px` 自动把左侧子菜单收成图标栏（悬停/聚焦提示页名，点击进入），`≥820px` 恢复完整导航，800–820 之间滞回保持，避免窗口拖动时抖动。图标栏提供两个按钮：展开完整导航（保留用户意图，`≥820px` 后自动清除该覆盖）、收起导航。手动收起状态仍持久化在 `localStorage` 的 `dsh-qa-suite:subnav-collapsed`。

## 3. 宽表格

所有 `qa-table` 由 `h` 工厂统一包进 `qa-table-frame > qa-table-scroll`：

- `qa-table-scroll` 负责横向滚动，表格 `min-width` 在窄档降为 680px（固定列宽表 720px）；
- 首列吸附：`position:sticky; left:0`，横向滚动时编号/名称列保持可见；
- 内容宽度 < 640px 时，低优先级列可折叠，并提供「显示全部列 / 精简低优先级列」切换。

可折叠列按以下**优先级**判定（`QaTableFrame`）：

1. 表格属性 `data-qa-no-fold`：整表不折叠（每一列都参与决策时使用，例如缺陷列表）；
2. 表格属性 `data-optional-cols="更新时间,备注"`：显式指定可折叠列（逗号分隔，按表头文案匹配），覆盖关键词启发式；
3. 表头 `th` 上的 `data-qa-optional="1"`：单列显式声明（运行时自动标记使用 `"auto"`，不写回源码）；
4. 以上均未声明时，按关键词兜底：`更新时间`、`最近更新`、`更新于`、`创建时间`、`备注`。

示例：

```ts
// 整表不折叠
h('table', { className: 'qa-table', 'data-qa-no-fold': true }, ...)
// 只允许折叠「开始时间」
h('table', { className: 'qa-table', 'data-optional-cols': '开始时间' }, ...)
```

## 4. 弹窗与抽屉

- 抽屉宽度取 `clamp(420px, var(--qa-content-w, 480px), 560px)`，宽抽屉上限 760px、流程抽屉上限 700px；弹窗宽度取 `min(560px, 100vw - 24px, var(--qa-content-w, 560px))`。即：**窄内容区下弹层宽度贴近内容区**，不再整块遮挡；宽内容区保持紧凑弹层，不抢占阅读上下文。
- `≤720px` 视口下抽屉与弹窗撑满可用宽度，并收紧内边距。
- 内容档位为 `xs` 时，弹层内部的 `qa-grid`、`qa-dash-grid`、`qa-db-form-grid` 一律降为单列，避免两列表单在窄抽屉里互相挤压。

## 5. 回归校验

布局改动后除 `pnpm test` 外，须在真实宿主上执行：

```bash
pnpm audit:narrow   # 默认连接 http://127.0.0.1:7801
```

脚本 `scripts/narrow-audit.mjs` 会遍历 9 档视口（1440/1280/1024/960/900/860/820/768/700）× 全部模块页面，检查可见元素右侧溢出、内容区横向溢出、文档级横向溢出、表格未包裹等问题，任一命中即以非零码退出。可选参数：`--base`、`--token`、`--host-log`、`--widths`、`--shots`、`--json`。
