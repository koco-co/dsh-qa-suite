# DSH 插件 API 侦察报告（面向「AI 测试平台」插件）

> 全部结论来自本机安装事实，不联网。证据形式统一为 `文件:行号`。
> 路径缩写：
> - `$DSH` = `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh`（真实可读安装树，含 `src/`、`docs/`、327 个 `@deepseek-ai/dsh-*` 包）
> - `$PKG` = `$DSH/node_modules/@deepseek-ai`
> - `$PROFILE` = `/Users/poco/.dsh/profiles/desktop`
> - `$ASAAR` = `/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh`（**bash/rg/glob 无法进入**，但 read 工具可读）
>
> 侦察时间：2026-12-02。宿主重启过一次，结论不变。

---

## 0. 基线事实

| 项 | 值 | 证据 |
|---|---|---|
| DSH 版本 | **0.2.2-rc.5** | `$DSH/package.json` |
| 宿主 Node | v25.8.1（`node -v`）；Electron 内置 Node v24.21.0 | `bash` |
| Web UI React | **18.3.1**（shell 内置，静态模块表共享） | `$PKG/dsh-web-frontend/dist/assets/index-Ciz7DZxv.js` |
| 当前 profile | `desktop`（`DSH_PROFILE=desktop`, `DSH_PROFILE_DIR=$PROFILE`） | 运行环境变量 |
| profile 启用 bundle | `@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`, `billion-context`, `dsh-whale-widget`, **`dshmarket`**, `@deepseek-ai/dsh-cua-bundle`, `ds-harness-remote`, `@deepseek-ai/dsh-experimental-forge-bundle`, `…session-titles-bundle`, `…badge-skill-bundle` | `$PROFILE/package.json` 的 `dsh.profile.bundles` |
| 关键：**本机已装并启用一个第三方「侧栏入口 + 整页」插件** | `dshmarket@1.66.37`（host+client 双面，源码与构建产物都在） | `$PROFILE/node_modules/dshmarket/` |
| 官方插件文档 | `$DSH/docs/user/develop/**`、`$DSH/docs/subsystems/*.md`、`$DSH/docs/cookbook/*.md`（均为完整英文 + `.zh.md`） | — |

---

## 1. 五个关键问题的直答

### ① client 插件能否注册侧栏入口并接管整页主内容区？——**能，且是官方支持的一等路径**

- 主内容区是一个 **keyed 根槽位** `main`：`$PKG/dsh-client-ui-layout/src/client/index.ts:75`
  ```ts
  'main': { kind: 'keyed'; scope: 'root' }   // 注释：保留键 conversation 承载会话，其他键不接受 Session 绑定
  ```
- 侧栏导航是一个 **list 槽位** `sidebar.panellist`，每条 = 一个入口，字段 `{ id, order, label }`；
  点击调用 `ctx.layout.selectPanel(id)`：`$PKG/dsh-client-ui-sidebar/src/client/index.ts:55-70,83`。
- `selectPanel` 会自动切到 **同 key 的 main 面板**，未注册则抛错：
  `$PKG/dsh-client-ui-layout/src/client/service.ts:19-22,72-77`
  ```ts
  readonly activePanelId: MainPanelId | null   // null = 显示会话
  selectPanel(panelId: MainPanelId | null): void  // 未注册 → throw `main panel "<id>" is not registered`
  ```
- 官方 Plugins 页面就是这么做的（同一 `PANEL_ID` 同时注册 `main` 与 `sidebar.panellist`）：
  `$ASAAR/node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/src/client/index.ts:83,129-149,167-173`（同一份文件也存在于 `$PKG/dsh-client-ui-plugin-manager/src/client/index.ts`）。
- 第三方现成范本：`$PROFILE/node_modules/dshmarket/src/client/index.ts:233-245`（`main` key `'dsh-market'` + `sidebar.panellist` id `'dsh-market'`，order 0 是 Plugins 行、order 1 是 dshmarket）。
- **没有路由/URL**：切换是内存态 panel id，刷新后回到当前选中项（由 layout store 决定）。多页面 = 多个 `main` key + 多个 `sidebar.panellist` 条目，全部可来自同一个插件。
- 面板**跨导航保持挂载**（不卸载）：`$PKG/dsh-client-ui-layout/src/client/index.ts:181-183,220`（`retainMainPanels` 收集 `main` 所有 key，`ctx.slots.subscribe('main', …)` 同步）。
- 注意：`sidebar`、`rightbar`、`shell.bottom`、`shell.leading` 是 **single 且已被占用**（侧栏/右栏由官方占用），注册进去是「替换」而非追加；只有在 `shell.overlay`(list)/`sidebar.panellist`(list)/`sidebar.panellist.actions`(list)/`shell.bottom`(single 可占) 这类座位才是「追加」语义（`index.ts:57-120` 逐槽注释写明）。

### ② 运行期按会话动态增删 Tool Schema / Skill？——**能，且是核心设计**

- `ctx.tools.register(definition, options)` **按调用方 scope 生效**：注释原文「Register globally or in the calling agent scope. Scoped tools shadow globals…」——在 `agent.ctx.tools.register()` 上注册即「仅该会话/该 agent 可见」，返回 disposer 可随时撤销；
  `options.when` 是**每一步（step-time）求值的激活条件**，即同一个工具可随状态动态开关：
  `$PKG/dsh-tools/src/index.ts:120-153`（签名 + 返回 disposer），`:106`（`tools/change` 事件）。
- 工具集在每次请求时按 scope/layer 重新计算（`ctx.systemPrompt.tools(provider)` 每次 assemble 调用）：`$PKG/dsh-tools/src/index.ts:118-124`。
- 还有 `restrict({allow,deny})`（必须 scoped）、`guard(fn)`（不可协商拒绝）、`execute` 分发生命周期：`$PKG/dsh-tools/src/index.ts:155+`。
- Skill 同理：`ctx.skill.register(skill)` 返回 disposer；`ctx.skill.registerProvider(control => provider)` 提供动态技能源；
  `$PKG/dsh-skill/src/index.ts:390,439`；`list/snapshot/get`（`BUNDLED_SKILL_RANK = 600`）。
- Agent 预设也可动态注册：`ctx.agentPresets.register({ id, name, plugins: [...] })`（返回 disposer），
  `$PKG/dsh-agent-preset-registry/src/index.ts:97`；`PresetDefinition` 结构 `$PKG/dsh-agent-preset-registry/src/definition.ts:5`（**一个 preset 就是一份插件行清单**）。
- 硬限制：工具名 `run_code` 保留（`$PKG/dsh-tools/src/index.ts:145-147`）；工具**必须声明 `output: { schema, render }`**，否则 `TypeError: tool "x" must declare output {...}`；`output.schema` 走 `assertSupportedJsonSchema`，只支持受限 JSON Schema。

### ③ 插件如何调用 LLM？能拿当前 provider/model、能独立配置 OpenAI-compatible 端点吗？——**都能**

- 直接调用（服务 `llm`）：`ctx.llm.stream(options): AsyncIterable<StreamChunk>`，选项
  `{ provider, model, messages, system?, tools?, toolHistory?, temperature?, maxTokens?, stop?, sessionId?, purpose?, signal? }`
  （`cordis_inspect_query host Service llm` + `$PKG/dsh-llm/src/index.ts`）
- **真实完整调用样例（官方压缩器）**：`$PKG/dsh-compaction-basic/src/summarizer.ts:120-179`
  ```ts
  const options: GenerateOptions = {
    provider: target.provider, model: target.model, messages,
    toolHistory: agent.session.toolHistory(), maxTokens: config.maxTokens,
    sessionId: agent.session.id, purpose: 'compaction', signal,
  }
  for await (const chunk of ctx.llm.stream(options)) assembler.push(chunk)
  const error = finishError(assembler.finish)   // finish.reason: stop|tool-calls|max-tokens|aborted|error
  ```
- 取「当前会话/默认 provider+model」：`ctx.agentDefaultModel.currentSelection(): ModelSelection`
  （`$PKG/dsh-agent-default-model/src/index.ts:67`；`saveSelection` :82）。示例回退链（configured → requestHeader().config → agent.options）见 `summarizer.ts:127-142`。
- 也可从 agent 侧取：`agent.options.provider/model`、`agent.session.requestHeader()?.config`（同上）。
- **独立 OpenAI-compatible 端点 + 独立 API Key：可以，无需自研 adapter** —— `@deepseek-ai/dsh-llm-pi-ai` 的 Config 就是 provider 目录：
  ```yaml
  providers:
    acme:
      apiKeyEnv: ACME_GATEWAY_API_KEY
      baseURL: https://gateway.acme.example/v1
  ```
  `$PKG/dsh-llm-pi-ai/src/index.ts:16-34`（文档注释里的真实示例）、`:160`（`settingsPath: ['providers', provider]`）、`:213`（`apiKeyEnv`）。
  本 profile 已经在用这一层：`$PROFILE/cordis.patch.yml` 的 `llm-pi-ai` 行配置了 `providers.opencode-go.apiKeyEnv`。
  更底层还可以 `ctx.llm.registerAdapter(providers, adapter)` 自写 provider（`$PKG/dsh-llm/src/index.ts`）。
- 流式：`StreamChunk` = `block-start | text-delta | reasoning-delta | tool-call-delta | block-end | usage | finish`；hook `llm/stream` waterfall 可拦截全部调用。
- **云端 key 安全**：key 只经 `apiKeyEnv`/credentials 服务读取（`ctx.credentials`），不要写进代码。

### ④ host 能否起子进程 / 后台任务 / 定时任务？——**都能，官方三个服务都有**

- 子进程：`ctx.subprocess.spawn(spec): SubprocessHandle`（同步返回活句柄，含 readers/terminate/waitForExit/`done`）、
  `spawnTerminal`、`resolveExecutable`、`terminalEnvironment`：`$PKG/dsh-subprocess/src/index.ts`（`abstract class SubprocessRuntime extends Service`）。
  安全：`SENSITIVE_ENV_PATTERN = /KEY|PASSWORD|SECRET|TOKEN/i` 与所有 `DSH_*` 变量**不传给子进程**（`scrubbedParentEnv()`），显式 `spec.env` 在 scrub 之后合并；代理变量由 `proxyEnvironmentForChild()` 恢复。→ **Playwright/HTTP/DB 客户端作为子进程跑没问题，凭据需显式传 env**。
- 后台任务：`ctx.jobs`（`$PKG/dsh-jobs/src/index.ts`）+ `ctx.jobController`；作业在会话日志里发 `job/registered`、`job/settled`，`JobStatus = running|stopping|completed|killed|failed`，`JobId = <kind>-<16hex>`，`JobKindMap` 可声明合并扩展（`$DSH/docs/subsystems/jobs.md:9-40`）。→ 长跑测试任务用它，客户端可经 `session.event` / job 视图订阅。
- 定时任务：`ctx.schedule`（`$PKG/dsh-schedule/src/index.ts:351-495`）`create/list/view/run/history/catalog/deliveryLimits`；
  `ScheduleCreateRequest = { title, prompt, timing: ScheduleTiming, target? }`，`ScheduleTiming = after|at|every|daily|weekly|cron|rrule`（`$PKG/dsh-schedule/src/types.ts:335-343,478-487`）。到点按 target 投递到会话（可新建会话，`cwd` 可选）。
- 命令（斜杠命令）：`ctx.commands.register(definition)`（`$PKG/dsh-commands/src/index.ts:285`；`list/find/execute`）。

### ⑤ bundle 本地安装与构建流程？——**有两条路：官方构建管线（不推荐第三方用）/ 预构建产物 + install_bundle**

- 推荐（第三方唯一可行）：**先在本机/CI 里把 host 与 client 都编译成 JS 产物**，再以「本地目录」为 spec 安装：
  `plugin_manager` 工具 `action: 'install_bundle'`，`target` 传包名或**安装 spec（本地目录路径也是合法 spec）**；
  成功后它负责改 profile `package.json` 依赖、选 bundle、触发 HMR。**不要**自己改 `$PROFILE/package.json` / `cordis.patch.yml`、不要在 profile 里跑 pnpm（`$DSH/skills/dsh-doc/references/plugin-development.md:3-5`）。
- 本地目录安装是 **link**（不是 pack），`files` 字段不过滤 —— 必须自己排除源码/测试/`node_modules` 垃圾（`host-plugin.md:31-56`）。
- 新装 bundle 可能 HMR 生效；**替换已安装包的 JS 模块需要重启宿主**（`plugin-development.md`；本次会话正是宿主重启后恢复）。
- 日志/结果看 `application` 与 `warnings` 字段，不要只看「安装成功」。
- 有两条构建路径：
  1. **host-only bundle**：纯手写 `index.js`，零构建（`$DSH/skills/dsh-doc/references/host-plugin.md:7-27,58-63`）。
  2. **host + client**：client 必须产出 `window.__ModuleLoader__.load({ id, factory(require){ … return module.exports } })` 形式的 CJS 包装文件（见 §2.4），React 等共享依赖不打包。
- `dev:web` 监听只在 **DSH 源码 checkout** 里才有（`pnpm run dev:web`）；插件作者在自己的仓库里用任意 bundler（dshmarket 用 tsdown/rolldown）即可。

---

## 2. Bundle 包结构

### 2.1 package.json 契约

```json
{
  "name": "@poco/dsh-qa-suite",
  "version": "0.1.0",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".":                { "types": "./lib/index.d.ts", "default": "./lib/index.js" },
    "./client":         "./client/client.js",
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json":   "./package.json",
    "./locale/*.json":  "./locale/*.json"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": ["@deepseek-ai/dsh-client-locale", "@deepseek-ai/dsh-client-ui-theme", "@deepseek-ai/dsh-client-ui-settings"],
      "immediately": true
    }
  },
  "files": ["lib", "client", "cordis.patch.yml", "locale", "icon", "README.md"]
}
```

证据：`$PROFILE/node_modules/dshmarket/package.json`（`main: lib/index.js`；`exports` 含 `./client`、`./cordis.patch.yml`、`./locale/*.json`；`dsh.bundle.patch`；`dsh.client = { inject:[locale, settings, theme], platform:'web' }`）。
`dsh.client` 的作用：让 host 端的 `ctx.clientModules`（`ClientModuleRegistry`）扫描到并把 `exports["./client"]` 作为浏览器 bundle 注入（`$DSH/docs/subsystems/client-modules.md:5,92-95`）。
`immediately` = 阶段一预取（`client-modules.md:22-38`）。

### 2.2 cordis.patch.yml（把插件行插进 profile）

```yaml
# 顶层 YAML 数组；按 bundle 层顺序应用
- insert:
    - id: qa-suite
      name: "@poco/dsh-qa-suite"
      config:
        llmProvider: deepseek-account   # 走 Config schema 的可调项
```

证据：`$DSH/skills/dsh-doc/references/host-plugin.md:7-27`（插行语法）；本机真实样例 `$PROFILE/cordis.patch.yml`（14 个 `- id/name/config` 行，含 `llm-pi-ai` providers、`permission` presets、`locale` 等）。

### 2.3 host 入口（`lib/index.js`）

```js
import { z } from '@deepseek-ai/schemastery'   // Config schema 用 schemastery（不是 zod）

export const name = 'qa-suite'
export const inject = ['tools', 'webServer', 'storageDomain', 'llm', 'subprocess', 'jobs', 'schedule']

export const Config = z.object({
  llmProvider: z.string().default(''),       // 空 = 跟随当前默认模型
  llmModel:    z.string().default(''),
  maxParallelRuns: z.number().default(2),
})

export function apply(ctx, config) {
  // 每个注册都套 ctx.effect(...) → fiber 卸载 / HMR 自动回收
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/qa', handler: handleHttp }), 'qa: http')
  const offTool = ctx.tools.register(qaRunTool, { when: () => true })
  ctx.effect(() => offTool, 'qa: tool')
}
```

规则：**不要混用**「`apply(ctx, config)` + `inject` + `Config`」与「default export 一个 service class」（`host-plugin.md:58-63`）；资源注册必须 `ctx.effect`/`ctx.on` 并返回 cleanup。

### 2.4 client 入口（构建产物 `client/client.js`）

**产物契约（逐字取自 dshmarket 构建产物）**：

```js
window.__ModuleLoader__.load({ id: "dshmarket", factory: (require) => {
  /* …bundled CJS body… */
  exports.apply = apply;
  exports.inject = inject;
  exports.name = name;
  return module.exports;
}});
```

证据：`$PROFILE/node_modules/dshmarket/client/client.js` 首 5 行与末尾 8 行。
→ client 模块只需命名导出 `apply(ctx)` / `inject` / `name`（可加自己的导出），由 loader 交给 Cordis 应用。
dshmarket 的 require 表（说明哪些库被当作外置共享模块）：`require("react")`、`require("react-dom")`、`require("react/jsx-runtime")`、`require("@deepseek-ai/dsh-client-ui-primitives")`（每个 1 次）。

**Web shell 实际提供的静态模块表（权威）** —— `$PKG/dsh-web-frontend/dist/assets/index-Ciz7DZxv.js`（函数 `qJ()`，偏移 1060895）：
```
react, react/jsx-runtime, react-dom, react-dom/client,
@deepseek-ai/cordis, zod, @tanstack/react-virtual,
@deepseek-ai/dsh-client-store, @deepseek-ai/dsh-client-ui-slots,
@deepseek-ai/dsh-client-ui-primitives, @deepseek-ai/dsh-client-ui-dockkit
```
→ **这些必须 `external`，其余第三方库（echarts、monaco、xterm…）全部打进 client.js。** React 18.3.1 被 shell 内联，重复打包会出现两套 React（hooks 报错）。

源码（TSX + CSS Modules）用 tsdown/rolldown 打包成上面那种 CJS 包装即可；dshmarket 的做法：`build:client = tsdown && node scripts/normalize-client-banner.mjs`（`$PROFILE/node_modules/dshmarket/package.json` scripts），devDeps 含 `tsdown@^0.22.14`、`lightningcss`、`react@^18.3.1`、`@deepseek-ai/dsh-client-runtime`、`@deepseek-ai/dsh-client-ui-primitives`。

---

## 3. Client 侧可注册的 UI 面

### 3.1 槽位总表（本机实测 + 声明位置）

**root 框架槽位**（`$PKG/dsh-client-ui-layout/src/client/index.ts:195-202` 注册，`:54-120` 声明类型）：

| 槽位 | kind | scope | 用途 / 限制 |
|---|---|---|---|
| `root` | single | root | 框架根，官方 AppFrame 占用（别抢） |
| `sidebar` | single | root | 整个左栏，**被 ui-sidebar 占用**；注册=替换导航栏 |
| `main` | **keyed** | root | **中央整页区**，key = panel id；`conversation` 保留给会话，其余 key 无 Session 绑定 |
| `rightbar` | single | root | 右栏，被官方占用 |
| `shell.bottom` | single | root | 三栏下方整宽区域，无 Session 绑定，跨面板常驻 |
| `shell.overlay` | list | root | 全框浮层（点击穿透，条目自行 opt-in pointer events）→ toast/状态胶囊 |
| `shell.leading` | single | root | 窗口左上 chrome 座位（macOS 红绿灯后） |

**sidebar 内部座位**（`$PKG/dsh-client-ui-sidebar/src/client/index.ts:91-105`，由 sidebar 声明）：

| 槽位 | kind | 用途 |
|---|---|---|
| `sidebar.panellist` | **list** | **主导航入口列表**（每条 `{id, order, label}`，点 → `selectPanel(id)`） |
| `sidebar.panellist.actions` | list | 导航区附加操作 |
| `sidebar.brand.mark` / `sidebar.brand.name` | single | 品牌图标/名称 |
| `sidebar.toggle.badge` | single | 折叠按钮角标 |
| `sidebar.workspaces` | single | 工作区列表区 |
| `sidebar.settings` | single | 设置入口区 |
| `sidebar.footer.action` | list | 底部操作 |
| `sidebar.session.action` | **hoc** | 会话行包装（HOC） |
| `sidebar.panel.icon` | factory | 入口图标工厂（`registerFactory`） |

**其它常用官方槽位**（从各插件源码实证）：

- `settings.section`（single，`{id, order, label, inject}` + ownerProps `{preferredSubsectionId}`）→ 设置页新增卡片
- `settings.plugins.tab`（list）、`plugins.bundle.config`（**keyed by bundle 包名**）→ 插件配置表单扩展
- `conversation.chat.node`（keyed，Chat 业务节点渲染器，`ConversationNodeDefinition`）
- `shell.overlay` 的第三方用法：dshmarket `PluginRefreshToast`、whale-widget 右下角挂件（`$PROFILE/node_modules/dsh-whale-widget`）
- 全量检索方式：`grep -rn "interface SlotMap" $PKG/dsh-client-*/src/client/`

### 3.2 注册 API（客户端）

```ts
// src/client/index.ts  —— 经 tsdown 打成 client/client.js
import { createElement as h } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'

export const NS = 'qa'
export const inject = ['slots', 'locale', 'layout', 'theme']

export function apply(ctx) {
  // 1) 语言包：字典注册 + 绑定（官方 8 语种风格，至少 zh/en）
  ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'qa: dictionaries')
  const t = ctx.locale.bind(NS)

  // 2) 每个功能一个「整页」：main keyed 槽位 + 同名 sidebar 入口
  for (const panel of PANELS) {                    // PANELS = 6 个功能（项目测试管理/接口/Web+APP/性能/DB/缺陷）
    ctx.slots.register(
      { name: 'main', key: panel.id, locale: NS,
        inject: () => ({ t }),
        children: { 'qa.panel.toolbar': { kind: 'list', scope: 'root' } } },  // 可选：页面内二级扩展点
      () => h(QaWorkbench, { panelId: panel.id }),
    )
    ctx.slots.register(
      { name: 'sidebar.panellist', id: panel.id, order: panel.order, label: () => t(panel.labelKey), locale: NS },
      (owner) => h(panel.Icon, { size: owner?.size ?? 16 }),   // 图标：只依赖 { size? }
    )
  }

  // 3) 浮层提示（可选）
  ctx.slots.register(
    { name: 'shell.overlay', id: 'qa.toast', locale: NS, inject: () => ({ t }) },
    QaToast,
  )
}
```

关键语义（务必照抄的写法）：

- `ctx.slots.register(options, Component)`：disposer 走**调用方 fiber** 的 effect，插件卸载即级联卸载（`$PKG/dsh-client-ui-renderer/src/client/registry.ts:120-210`；`register` 是原型方法，Cordis 代理把 `this.ctx` 绑定到调用方 context）。
- `ctx.slots.inject(slotKey, () => disposer | Iterable<disposer>)`：**槽位被声明时**才执行回调，声明塌陷自动卸载、再次声明自动重装 —— 用它做「可选 UI 座位」探测，不要读版本号（`registry.ts:205-220`）。
- `ctx.slots.registerFactory(...)`：把一个组件注册成可复用工厂（每个渲染点独立 store 句柄）。
- 面板组件收到标准 props（`inject` face + `hooks`）；`usePanelInfo` 是全局标准 prop（`$PKG/dsh-client-ui-layout/src/client/index.ts:44-51`），可判断自己是否 active，用来做「仅在可见时轮询」。
- 若 `register` 在某些宿主不返回 disposer：`const off = ctx.slots.register(...); typeof off === 'function' ? off : () => {}`（`dshmarket/src/client/index.ts:213`）。
- **任何 client factory 抛错都会拖垮整个 app**（factory 在 boot path 上执行）→ `apply` 外层包 `try/catch`（`dshmarket/src/client/index.ts:130-139`）。

### 3.3 设计系统 / 样式隔离

- 主题 = **237 个 CSS 变量别名** `--dsw-*`，定义在 `$PKG/dsh-client-ui-theme/src/styles/design-platform.css`；常用族：`--dsw-alias-bg-base/layer-1..3/overlay`、`--dsw-alias-border-l1/inverted`…。
  官方实践规则：**只用 `--dsw-alias-*` token**，不要硬编码颜色/尺寸，不要用 iframe 隔离（theme token 与 locale 不会穿透）。
- 主题服务：`ctx.theme.getTheme()/setTheme()` + `ctx.on('theme/change')`（dshmarket 用它做暗色适配）。
- 组件库：`@deepseek-ai/dsh-client-ui-primitives`（shell 外置共享；已实测导出 `Button`、`Modal`、`Toast` 等，`grep -rh "from '@deepseek-ai/dsh-client-ui-primitives'" $PROFILE/node_modules/dshmarket/src/client/`）。
  ⚠️ 官方 practices 提醒：不要 `require()` 官方源码包里的非导出实现，只依赖 primitives 公共出口；跨插件复用样式优先复制 markup + 自己的 CSS。
- 图标：即「入口组件」，只依赖 `{ size?: number }`；也可用内联 SVG（dshmarket `MarketLogo`）。
- i18n：`ctx.locale.register(ns, dict)` + `ctx.locale.bind(ns)` + `ctx.locale.subscribe`；类型可通过 `declare module '@deepseek-ai/dsh-client-ui-slots' { interface LocaleNamespaceMap { … } }` 合并（sidebar/layout 都是这么写的）。
- CSS Modules / 任意 CSS 都行（打包器负责注入），但必须 token 化，否则跟随不了主题。

### 3.4 client → host 数据通路（三种，按推荐度）

1. **裸 HTTP（第三方首选）**：host 用 `ctx.webServer.register()` 开 `prefix` 路由，client 用 `fetch(new URL('qa/api/...', document.baseURI).pathname)`。
   范式来自 dshmarket：`src/client/market-data.ts:30-34` 的 `api()` + `fetch(api('/dsh-market/installed'), {cache:'no-store'})`（`MarketSection.tsx:2583`）。
   长任务进度：handler 可**长期持有 res** 写 SSE（`WebRoute` 注释原文「Owns the full response lifecycle (may hold the response open, e.g. SSE)」，`$PKG/dsh-host-webserver/src/index.ts:52-58`），或用 `registerUpgrade` 开 WebSocket。
2. **Typert Remote（官方强类型 RPC）**：`@Remote`/`@RemoteScope` 装饰 service 方法 → client `ctx.remote.<ns>.<method>()`（需要 inject `'remote'` 与 `'remote.<ns>'`），流式 `@Remote({mode:'stream'})` 走 `/api/remote.mux` WebSocket。
   **硬门槛：必须有 codegen**（`@deepseek-ai/dsh-typert-generator` 从 Host ts.Program 生成 `lib/typert.host.*` 与 `lib/typert.remote-client.*`，package.json 导出 `./typert`、`./remote`）。没有 DSH 仓库构建管线的第三方插件基本拿不到 → **不要选这条路**（`$DSH/docs/api-gateway.md`）。
3. **Plugin Config 表单**：`Config` schema 会被 Settings → Plugins 自动渲染成配置卡片；需要自定义控件时用 `plugins.bundle.config` 槽位（keyed by bundle 名）。

---

## 4. Host 侧 Service 清单与关键签名

`cordis_inspect_query host Service.listService` 实测 + 源码核对。**服务名 → 包**：

| 服务 | 包 | 关键 API |
|---|---|---|
| `tools` | dsh-tools | `register(def, {when})`→disposer、`restrict`、`guard`、`get/schemas/execute`、事件 `tools/change` |
| `llm` | dsh-llm | `stream(opts): AsyncIterable<StreamChunk>`、`registerAdapter`、`listProviders`、`resolveModelInfo`、`registerConfigurableProviders`、`prepareCall` |
| `storage` | dsh-storage | `mount(form, facility)`、`backend` 注册表、`get domain()` |
| **`storageDomain`** | dsh-storage-domain | `open(spec): Promise<Domain>`、`get(name)`、`closeAll()`；事件 `domain/changed` |
| `subprocess` | dsh-subprocess | `spawn(spec)`、`spawnTerminal`、`resolveExecutable`、`terminalEnvironment` |
| `jobs` / `jobController` | dsh-jobs / dsh-api-job-controller | 后台作业注册表 + 控制 |
| `schedule` | dsh-schedule | `create/list/view/run/history/catalog`（cron/rrule/every/at/…） |
| `webServer` | dsh-host-webserver | `register(route)`、`registerUpgrade`、`registerFallback`、`readResource`、`tapIndex`、`renderIndex`、`getOrigin` |
| `commands` | dsh-commands | `register(def)`、`list(agent)`、`find`、`execute` |
| `systemPrompt` | dsh-system-prompt | `section({name,order,text})`、`context({name,order,text})`、`tools(provider)`、`variable()`、`suppressRuntimeContext()`、`assemble()` |
| `skill` | dsh-skill | `register(skill)`、`registerProvider(factory)`、`list/snapshot/get` |
| `agentPresets` | dsh-agent-preset-registry | `register(def)`、`list/resolve/mount/select/readDocument` |
| `agentDefaultModel` | dsh-agent-default-model | `currentSelection()`、`saveSelection()` |
| `agents` | dsh-agent | `get(sessionId)`、子代理、`agent.inject()`、`followup/steer` |
| `fs` | dsh-fs | `watch(target, cb, signal)`、`sandboxMode` |
| `workspaceFiles` | dsh-api-workspace-files | `read/readBytes/stat/list/search`、`changes()`（stream） |
| `workspaceRegistry` / `workingDirectory` | dsh-workspace / dsh-working-directory | 工作区/项目目录 |
| `sessionProjections` / `sessionQuery` / `sessionPersistence` | dsh-session-* | 会话投影、查询、持久化 |
| `permission` / `sandbox` / `approval` / `credentials` | dsh-permission-presets / dsh-sandbox / dsh-user-approval / dsh-credentials | 权限预设、沙箱、审批、凭据 |
| `mcpManager` / `subagents` / `workflowEngine` | dsh-mcp-manager / dsh-subagent / dsh-workflow | MCP、子代理、workflow |

更多服务名可用 `grep -rn "super(ctx, '" $PKG/*/src/` 全量枚举（本机共 100+ 个）。

### 4.1 HTTP 路由（`ctx.webServer`）

```ts
const off = ctx.webServer.register({
  kind: 'prefix',                      // 'exact' | 'prefix'（prefix = /qa 与 /qa/**
  path: '/qa',                         // 必须绝对路径、无尾斜杠
  handler: async (req, res) => {       // Node req/res，自己负责整个响应生命周期（可 SSE）
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/qa/api/projects' && req.method === 'GET') return sendJson(res, 200, await db.projects())
    // 无匹配 → 自己写 404
  },
})
```
`$PKG/dsh-host-webserver/src/index.ts:49-82,445-520`。资源型（GET/HEAD、Web Request/Response）用 `WebResourceRoute` + `readResource(request, peer)`（:68-74,500）。
⚠️ **自定义路由没有内建鉴权**：dshmarket 在非 desktop 场景自己包了一层 `refuseUnadmitted(request,response)`（`$PROFILE/node_modules/dshmarket/src/routes.ts:2068-2078`）。我们的插件也应只服务本机页面，若开启远程访问需自带校验。

### 4.2 持久化（推荐 `storageDomain`，自带 JSON 落盘，零运维）

```ts
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'          // 记录 schema 用 zod（不是 schemastery）

// 官方写法参照 $PKG/dsh-schedule/src/storage.ts:134-137
export const qaDomain = defineDomain({
  name: 'qa_suite',              // 必须匹配 /^[a-z][a-z0-9_]*$/
  version: 1,
  global: { schema: z.object({ activeProjectId: z.string().nullable() }), initial: { activeProjectId: null } },
  tables: {
    projects: domainTable(z.object({ id: z.string(), name: z.string(), createdAt: z.number() })),
    cases:    domainTable(CaseSchema),
    runs:     domainTable(RunSchema),          // 建议 layout: 'per-record'（每个 run 一份文档，避免大文档重写）
  },
})
const domain = await ctx.storageDomain.open(qaDomain)   // 官方同款：dsh-schedule/src/index.ts:268

await domain.table('runs').put(runId, run)
domain.table('runs').get(runId)                 // 同步读（内存索引）
for (const [k, v] of domain.table('runs').entries()) { /* … */ }
await domain.close()                             // 调用方负责关闭
```

- API：`Domain.global.get()/set(v)`、`Domain.table(name)` → `get/entries/keys/size/put/delete/deleteMany/update`（`$PKG/dsh-storage-domain/src/domain.ts`）。
- 导出：`defineDomain` / `domainTable` / `descriptorOf`（`$PKG/dsh-storage-domain/src/spec.ts:91,107,154`，经 `index.ts:20-27` 再导出）；`DomainSpec` 字段见 `spec.ts:35`；官方真实 spec 样例 `$PKG/dsh-schedule/src/storage.ts:134-137`、打开方式 `$PKG/dsh-schedule/src/index.ts:268`。
- **本 profile 默认后端已就绪**：`dsh-base` 的 patch 里 `storage` + `storage-json`(root=`dshHomePath('storages')`) + `storage-domain(backend: 'json')`（`$PKG/dsh-base/cordis.patch.yml:179-191`）→ 插件 `open()` 即落盘到 DSH home 下的 JSON 文档。
- 语义细节：重复 `open` 报 `already-open`；打开时按 `valueSchema` 校验，坏记录默认 `invalid-record`，可声明 `invalidRecords: 'backup-and-skip'`；`global` 槽 `null` = 未写。
- 大文件/产物（截图、trace、报告）不要进 storage，写 workspace 文件（`ctx.fs`/`workspaceFiles`）并在 UI 里用 `/qa/api/artifact/<id>` 流式下载。

---

## 5. LLM 接入细节（测试平台用「AI 生成用例 / 定位失败原因」）

```ts
// 方式 A：跟随当前默认模型（推荐）
const target = config.llmProvider
  ? { provider: config.llmProvider, model: config.llmModel }
  : ctx.agentDefaultModel.currentSelection()

// 方式 B：跟随某个 agent/session 实际路由
const routed = ctx.agents.get(sessionId)?.session.requestHeader()?.config

// 调一次（流式）
const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]
const options = { ...target, messages, maxTokens: 2048, purpose: 'qa-analysis', signal }
let text = ''
for await (const chunk of ctx.llm.stream(options)) {
  if (chunk.type === 'text-delta') text += chunk.text          // SSE 给前端
  if (chunk.type === 'finish' && chunk.reason === 'error') throw new Error('llm failed')
}
```
- `GenerateOptions`/`StreamChunk` 类型来自 `@deepseek-ai/dsh-llm`（`$PKG/dsh-llm/src/types.ts`），`purpose` 只用于遥测/计费归类。
- **独立端点**：在插件 Config 里放 `providers` 子结构 + 引导用户在 Settings → Models 配 `baseURL`/`apiKeyEnv`（pi-ai 层已支持 OpenAI-compatible 的 `baseURL` + `apiKeyEnv`）。要在插件里程序化注册 provider 目录用 `ctx.llm.registerConfigurableProviders([...])`（含 `settingsNs/settingsPath/defaultBaseURL/baseURLEnv`）。
- 需要工具调用（让 AI 自己跑测试）：把 QA 工具注册进 `ctx.tools`，然后 `ctx.llm.stream({ tools: ctx.tools.schemas(), … })` 手写 tool loop；或更省事——让 agent 用 `/qa` 命令/预设（见 §6）。

---

## 6. Agent 集成面（把 QA 能力交给 AI 会话）

| 需求 | API | 证据 |
|---|---|---|
| 系统提示词片段 | `ctx.systemPrompt.section({ name, order: 50, text: () => '…' })`（可 scope 局部 shadow） | `$PKG/dsh-system-prompt/src/index.ts:485` |
| 动态上下文（如「当前项目/环境」） | `ctx.systemPrompt.context({ name, order, text })` + `ctx.systemPrompt.variable(name, provider)` | :520, :568 |
| 注入会话上下文（workspace 文档等） | `agent.inject()` / `ctx.agents.get(sessionId)` | `$DSH/docs/cookbook/extension-cookbook.md` |
| QA 专用 Agent 预设 | `ctx.agentPresets.register({ id:'qa', name, plugins:[…] })`（preset = 插件行清单，可含本插件行 + 工具行） | `$PKG/dsh-agent-preset-registry/src/index.ts:97`、`definition.ts:5` |
| QA 技能（Skill） | `ctx.skill.register({ name, description, content })` 或 `registerProvider()` | `$PKG/dsh-skill/src/index.ts:390,439` |
| 斜杠命令（`/qa-run`） | `ctx.commands.register({ name, description, execute })` | `$PKG/dsh-commands/src/index.ts:285` |
| 消息前后钩子 | `ctx.on('tools/pre-execute' \| 'tools/post-execute' \| 'session/event' \| 'agent/assistant-stream', …)`（waterfall 用 `next()`） | `$DSH/docs/cookbook/extension-cookbook.md` |
| 会话内发消息 | `ctx.agents.get(id)?.followup(createUserMessage({ content:[…], source:{kind:'user'} }))` / `agent.steer()` | 同上 |

---

## 7. 硬约束 / 权限 / 安全模型

1. **Node/React**：host 面跑在 Node 24/25，ESM；client 面跑在浏览器，React **18.3.1**（不要用 19 的 `use`/`ref` 新 API）。
2. **client bundle 共享依赖白名单固定**（§2.4 那 11 个），其余必须内联；单文件体积参考 dshmarket **806 KB**（未压缩），建议 gzip 前 < 2 MB，页面级动态 `import()` 也可（bundle 仍是单文件，但可延迟执行）。
3. **权限模型在此 profile 为 `danger-full-access`**（`$PROFILE/cordis.patch.yml` 的 `permission.defaultPreset`）；插件**不能**假设自己一直有写权限：读 `ctx.sandbox`/`ctx.fs.sandboxMode`，子进程也受沙箱策略约束。
4. **子进程环境被清洗**：所有 `DSH_*` 与 `*KEY|PASSWORD|SECRET|TOKEN*` 默认不继承；要传凭据必须显式 `spec.env`。
5. **不要**在插件里改 profile 文件（`package.json`/`cordis.patch.yml`）；安装/启停一律走 `plugin_manager`。
6. **替换已安装包的 JS 需要宿主重启**；新增 bundle 可能 HMR 直接生效（client HMR 接收器已在运行）。
7. **as ar 不可 shell 读取**：读宿主内部源码请用 `$DSH`（/opt 安装树）；`$ASAAR` 只能用 read 工具逐文件读。
8. **一个包名只能有一个 loader source**，否则组合失败（`client-modules.md:94`）。
9. 工具 schema 受限 JSON Schema；工具必须提供 `output.render`；名字 `run_code` 保留。
10. 客户端插件**没有 URL 路由**（刷新回当前 panel），深链可自己用 `location.hash` 做。

---

## 8. 推荐架构骨架（AI 测试平台）

```
dsh-qa-suite/
├─ package.json                # dsh.bundle.patch + dsh.client（见 §2.1）
├─ cordis.patch.yml            # insert: [{ id: qa-suite, name, config }]
├─ src/host/                   # 编译到 lib/（tsc 或 tsdown，ESM）
│  ├─ index.ts                 # apply(ctx, config)：装配所有服务
│  ├─ http.ts                  # /qa/api/* REST + /qa/api/runs/:id/events SSE
│  ├─ domain.ts                # storageDomain: projects/cases/envs/runs/results/defects
│  ├─ runner/
│  │   ├─ playwright.ts        # ctx.subprocess.spawn → npx playwright test（JSON reporter）
│  │   ├─ http.ts              # node fetch/undici 跑接口用例
│  │   └─ db.ts                # 可选 pg/mysql2 客户端（打进 node_modules 依赖）
│  ├─ ai.ts                    # ctx.llm.stream 生成用例 / 失败归因（取 agentDefaultModel）
│  ├─ tools.ts                 # ctx.tools.register(qa.*)：ai 会话可调用；agent.ctx 作用域 + when
│  ├─ schedule.ts              # ctx.schedule 定期回归
│  └─ presets.ts               # agentPresets + systemPrompt.section + skill.register
├─ src/client/                 # 编译到 client/client.js（tsdown，react external）
│  ├─ index.ts                 # apply：6× main keyed + 6× sidebar.panellist + shell.overlay
│  ├─ pages/{Projects,Api,WebApp,Perf,Db,Defects}.tsx
│  ├─ components/…             # 用 primitives(Button/Modal/Toast) + --dsw-* token
│  └─ api.ts                   # fetch(new URL('qa/api/…', document.baseURI).pathname)
└─ research/                   # 本目录
```

数据流：`client fetch → /qa/api → storageDomain(JSON) → ctx.jobs 后台跑 → SSE 回推`；
AI 流：`agent 会话（preset/skill/tool）→ ctx.llm.stream`，或面板内「AI 生成」按钮 → `/qa/api/ai/*` → `ctx.llm.stream`（SSE 转给前端）。

安装（本机）：
1. `pnpm build`（host: tsc/tsdown；client: tsdown → 生成 `window.__ModuleLoader__.load` 包装）
2. `plugin_manager install_bundle`，`target` = 本目录绝对路径（如 `/Users/poco/Projects/ai/dsh-qa-suite`）
3. 新版可能 HMR；不生效则重启 DSH；成功后左侧出现 6 个入口。

---

## 9. 已知坑（按踩中概率排序）

1. **client factory 抛错 = 整个 Web app 白屏**（`dshmarket/src/client/index.ts:130-139`）。`apply` 必须 try/catch，并把错误显示成一个面板而不是抛出。
2. **`selectPanel` 对未注册 key 抛错**：侧栏条目与 `main` 注册顺序/命名必须一致（先注册 main，再注册 panellist；id 完全相同）。
3. **面板常驻不卸载**：6 个重页面会同时驻留内存；页面内必须用 `usePanelInfo` 只在 active 时轮询/渲染重组件。
4. **React 双实例**：把 react/react-dom/primitives 打进 client.js → hooks 报错；必须标 external。
5. **API 路由无鉴权**：不要暴露危险操作（删库/跑脚本）到无校验路由；至少校验 `req.socket.remoteAddress` 是回环 + 一次性 token。
6. **storage 大文档**：`layout:'single'`（默认）每次 put 重写整篇；runs/results 用 `'per-record'`。
7. **子进程拿不到 API key**（env 被 scrub），要在 `spec.env` 显式注入，且别把 key 写进日志（工具 `output.render` 里脱敏）。
8. **tool 必须声明 `output`**，否则注册直接 TypeError；schema 只支持受限 JSON Schema（无 `$ref` 环）。
9. **typert `@Remote` 无 codegen 不可用** → 第三方走 HTTP，别在 client 里 `ctx.remote.qa.x()`。
10. **本地目录安装是 link**：`files` 不过滤，别把 `node_modules`/`.git`/测试夹具带进去；产物要先构建好，安装不会帮你 build（除非 `prepare` 脚本，需要显式 `approvedBuilds` 批注）。
11. **替换已安装版本需重启**；调试期建议「新包名 / 新 id」迭代，或频繁重启。
12. **样式硬编码**：不跟主题切换会瞎眼；只用 `--dsw-alias-*`。
13. **`shell.bottom`/`sidebar`/`rightbar` 是 single 座位**：注册会替换官方内容，别误用。
14. **window.__DSH_BOOT__ 由宿主注入**，自己起服务器（vite preview）看不到插件页（`$ASAAR` 说明 + 运行时提示）。

---

## 10. 证据索引（可复核）

- 槽位/布局：`$PKG/dsh-client-ui-layout/src/client/index.ts:54-120,181-202,220`；`…/service.ts:16-36,72-77`；`…/registry.ts:120-260`
- 侧栏：`$PKG/dsh-client-ui-sidebar/src/client/index.ts:49-110`（`inject`、`syncPanels`、9 个子座位）
- 官方整页样例：`$PKG/dsh-client-ui-plugin-manager/src/client/index.ts:83,86,129-149,167-173`（= `$ASAAR` 同路径）
- 第三方整页样例（已启用）：`$PROFILE/node_modules/dshmarket/src/client/index.ts:233-245,265,308,213,130-139`；`src/client/market-data.ts:30-34`；`src/routes.ts:2068-2078`；`client/client.js`（产物头/尾）
- 静态模块表：`$PKG/dsh-web-frontend/dist/assets/index-Ciz7DZxv.js`（`function qJ()`，偏移 1060895；`__ModuleLoader__` 偏移 1063379）
- host 服务：`$PKG/dsh-tools/src/index.ts:100-160`；`$PKG/dsh-host-webserver/src/index.ts:49-82,445-520`；`$PKG/dsh-subprocess/src/index.ts`；`$PKG/dsh-storage/src/index.ts`；`$PKG/dsh-storage-domain/src/index.ts,spec.ts`；`$PKG/dsh-jobs/src/index.ts`；`$PKG/dsh-schedule/src/index.ts:351-495`、`types.ts:335-343,478-487`；`$PKG/dsh-commands/src/index.ts:285`；`$PKG/dsh-skill/src/index.ts:390,439`；`$PKG/dsh-agent-preset-registry/src/index.ts:97`、`definition.ts:5`；`$PKG/dsh-system-prompt/src/index.ts:485,520,568`；`$PKG/dsh-fs/src/index.ts`；`$PKG/dsh-api-workspace-files/src/index.ts:247-400`
- LLM：`$PKG/dsh-llm/src/*`；调用样例 `$PKG/dsh-compaction-basic/src/summarizer.ts:120-179`；默认模型 `$PKG/dsh-agent-default-model/src/index.ts:67,82`；OpenAI-compatible `$PKG/dsh-llm-pi-ai/src/index.ts:16-34,160,213`
- 持久化后端装配：`$PKG/dsh-base/cordis.patch.yml:179-191`（`storage-json` root `dshHomePath('storages')`）
- 文档：`$DSH/docs/user/develop/{basic,framework,practice}/*.md`、`$DSH/docs/subsystems/{client-modules,client-resources,jobs,schedule,persistence,llm-streaming}.md`、`$DSH/docs/cookbook/{extension-cookbook,adding-a-tool,adding-an-llm-adapter}.md`、`$DSH/docs/api-gateway.md`
- 技能参考：`$DSH/skills/dsh-doc/references/{host-plugin,plugin-development,practices}.md`
