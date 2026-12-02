# 环境与先例审计 — AI 测试平台 DSH 插件

审计时间：2026-12-02 20:07–20:30（Asia/Taipei）。审计者：env-priorart（子代理，只读）。
范围：本机工具链、DSH 运行时、用户既有 DSH 插件/测试领域先例、演示站可达性、本地数据库服务。
约束：不 sudo、不全局安装、不修改 ~/.dsh 配置；未登录演示站、未探测数据库、未爆破。

结论速览：

- **机器具备开发 AI 测试平台 DSH 插件的条件**（Node/pnpm/DSH 0.2.2-rc.5/Playwright CLI/Appium/JMeter/ab/Lighthouse/Midscene/newman 都在）。
- **Web 自动化可用**（系统 Chrome 158 + Playwright 已验证可跑通；Playwright 自带浏览器 1208 与 CLI 期望的 1219 不匹配，需 `npx playwright install chromium` 或直接用系统 Chrome）。
- **API 自动化可用**（Node/pytest 双路线均可；本地无 API 被测服务，需 Docker 或远程环境）。
- **APP 自动化当前不可直接执行**：Appium + uiautomator2 已装，但 **adb 与 Android SDK/emulator 缺失**（AVD 镜像在，工具链不在）；iOS 模拟器也不可用（仅 CLT，无 Xcode）。
- **性能测试可用**：JMeter 5.6.3、ab 2.3 已装；k6/autocannon 缺失（可用 JMeter/ab 替代或临时装）。
- **数据库测试部分可用**：MySQL/PostgreSQL/Redis 客户端与服务均未安装、无本地监听；Docker 已装但 daemon 未运行；**SQLite 3.51 可用**。
- **用户此前确实写过 DSH 插件**：`@koco-co/dsh-build-goals` v1.9.1（host-only 技能 provider 型 bundle）。源码仓库 `~/Projects/build-goals` 已删除，但包快照仍存于 pnpm store tmp，可恢复；web/headless profile 仍引用其 `link:` 路径（断链）。
- **无现成用户自研客户端 UI 插件**；最佳 UI/宿主先例是已安装的 `dshmarket`（host + web client 全栈）、`dsh-whale-widget`（最简 host）、`ds-harness-remote`（manifest + 多 slot）。
- 演示站 `https://shop.mstest.vip` 可达（HTTP 200，nginx，SPA 标题「MuSen商城」），可作 Web/接口演示环境（未登录）。

---

## 1. 能力矩阵（可用 / 缺失 / 需安装）

图例：✅ 已装可用；🟡 已装但需配置/有坑；❌ 缺失；🔧 缺失但可低成本安装。

### 1.1 运行时与包管理

| 能力 | 状态 | 版本 / 路径 |
|---|---|---|
| Node.js | ✅ | v25.8.1 `/opt/homebrew/bin/node` |
| npm | ✅ | 11.11.0；registry = `https://registry.npmmirror.com/`（国内镜像，装机快） |
| pnpm | ✅ | 10.33.0 `/opt/homebrew/bin/pnpm` |
| npx / corepack | ✅ | 随 node |
| uv / Python | ✅ | uv 0.11.28；python3 3.13.12 `/Users/poco/.local/bin/python3`（uv-managed；另装有 3.14.6） |
| Bun | 🟡 | PATH 有 `~/.bun/bin`，版本未验证；部分用户项目（kata/roguent）依赖 Bun |
| Java | 🟡 | 默认 1.8.0_451；`openjdk@21` 已装（JMeter 5.6.3 自带 JRE 可跑） |
| macOS | ✅ | 26.5.2 (25F84) arm64 |

### 1.2 浏览器 / UI 自动化

| 能力 | 状态 | 说明 |
|---|---|---|
| Playwright CLI | ✅ 0.1.5 | `/opt/homebrew/bin/playwright-cli`（全局 `@playwright/cli`） |
| Playwright 浏览器缓存 | 🟡 | `~/Library/Caches/ms-playwright` 仅 `chromium-1208`、`chromium_headless_shell-1208`、`ffmpeg-1011`；**无 firefox/webkit** |
| Playwright 版本匹配 | ❌ | CLI 内置 playwright `1.60.0-alpha-1775237291000` 期望 chromium **1219**。启动报错（原文）：`browserType.launch: Executable doesn't exist at /Users/poco/Library/Caches/ms-playwright/chromium_headless_shell-1219/chrome-headless-shell-mac-arm64/chrome-headless-shell`。修复：`npx playwright install chromium`（需联网，约 150MB） |
| 系统 Chrome | ✅ | 158.0.8127.91 `/Applications/Google Chrome.app`；**实测** Playwright `executablePath` 指向系统 Chrome 可正常加载站点 |
| Puppeteer | ❌ | 未装（可用 playwright-core/CDP 代替；Chrome 在） |
| Midscene（AI UI 自动化） | ✅ | `@midscene/cli@0.30.4` 全局安装 |
| Lighthouse | ✅ | 12.5.1（Web 性能/质量审计） |
| Appium | ✅ 3.1.2 | `/opt/homebrew/bin/appium`；driver `uiautomator2@4.1.5` 已装；插件 `images`/`appium-dashboard` 有 peer 警告 |
| adb | ❌ | `which adb` 空；无 `~/Library/Android/sdk`，无 `sdkmanager/emulator/avdmanager` |
| Android 模拟器 | ❌ | AVD 已存在但无法启动：`~/.android/avd/Medium_Phone.avd`（2.8G，android-36、google_apis_playstore、arm64-v8a、1080x2400）、`Small_Phone.avd`（1.8G） |
| iOS 模拟器 | ❌ | 仅 CommandLineTools（`/Library/Developer/CommandLineTools`），无 Xcode；`xcrun simctl` 无设备 |
| scrcpy | 🟡 | 3.3.3 已装，但依赖 adb |
| 真机 | ❌ | 无法确认已连接设备（缺 adb） |

### 1.3 接口 / 性能

| 能力 | 状态 | 说明 |
|---|---|---|
| newman | ✅ 6.2.1 | Postman collection 路线；`newman-reporter-html@1.0.5`、`-allure@3.2.1` 已装 |
| JMeter | ✅ 5.6.3 | `/opt/homebrew/bin/jmeter`（brew formula 5.6.3） |
| ApacheBench | ✅ 2.3 | `/usr/sbin/ab` |
| k6 | ❌ | 未装（brew/npm 可低成本装；当前无 `k6` 二进制） |
| autocannon | ❌ | 未装（npm 可低成本装） |
| wrk / hey / vegeta / locust | ❌ | 均未装 |
| curl | ✅ 8.7.1 | `/usr/bin/curl` |
| sqlite3 | ✅ 3.51.0 | `/usr/bin/sqlite3` |

### 1.4 数据库

| 能力 | 状态 | 说明 |
|---|---|---|
| MySQL 客户端/服务 | ❌ | `mysql/mysqld` 不存在；3306 无监听 |
| PostgreSQL | ❌ | `psql/postgres` 不存在；5432 无监听 |
| Redis | ❌ | `redis-cli/redis-server` 不存在；6379 无监听 |
| MongoDB | ❌ | `mongosh/mongod` 不存在；27017 无监听 |
| 本地 DB 服务 | ❌ | `lsof -nP -iTCP -sTCP:LISTEN` 对 3306/5432/6379/27017/1433/1521/9200/8086/3000/9090 均无结果；`ps` 无 mysqld/postgres/redis-server/mongod |
| Docker | 🟡 | CLI 29.1.3 `/usr/local/bin/docker`；`/Applications/Docker.app` 已装；**daemon 未运行**：`failed to connect to the docker API at unix:///Users/poco/.docker/run/docker.sock`；无 colima |
| SQLite | ✅ | 唯一开箱即用 DB |
| Node DB 驱动 | 🟡 | 仅 DSH desktop profile 内 hoist 了 `mysql2@3.24.6`（不是项目依赖，插件应自行声明）；无 pg/redis 包 |
| Python DB 驱动 | ❌ | pymysql/psycopg2/psycopg/redis/sqlalchemy 均无 |

### 1.5 OCR / 媒体 / 其他

| 能力 | 状态 | 说明 |
|---|---|---|
| tesseract | ✅ 5.5.1 | `/opt/homebrew/bin/tesseract`，语言包含 `chi_sim`、`eng`、`osd`、`snum` |
| ffmpeg | ✅ | `/opt/homebrew/bin/ffmpeg`（brew 另装 ffmpeg@6） |
| whisper / mlx_whisper | ❌ | 均未装（brew 亦无 whisper/mlx formula） |
| Python 常用测试/AI 库 | ❌ | requests/httpx/aiohttp/pytest/playwright/selenium/pymysql/PIL/numpy/pandas 全无（裸 3.13）；可用 uv 建 venv 安装 |
| 既有 Python venv | 🟡 | kata/.venv、argus/.venv、alea/{api,cli}/.venv、wasteland-helper/.venv、xmind2cases/.venv、playwright-learning/.venv（内容未逐一核实） |
| DSH | ✅ 0.2.2-rc.5 | `/opt/homebrew/bin/dsh`；`dsh plugin --profile <name> <pnpm args>` 转发到 profile 目录的 pnpm |

### 1.6 DSH 运行时（只读盘点，未改动）

- `~/.dsh` 总量 635M：`profiles/{desktop,headless,web}`、`sessions/`（52M，zstd 压缩会话）、`storages/`、`skills/`（8 个用户 Skill）、`dsh-runtimes/`、`dsh-market/`、`guardian/`、`logs/`。
- **desktop profile**（当前 GUI 运行的）：deps = `billion-context ^0.1.218`、`ds-harness-remote 0.6.9`、`dsh-whale-widget ^0.4.2`、`dshmarket ^1.66.37`；`dsh.profile.bundles` 含 `@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`@deepseek-ai/dsh-cua-bundle`、`@deepseek-ai/dsh-experimental-forge-bundle`、`-session-titles-bundle`、`-badge-skill-bundle` 等。desktop 的 `cordis.patch.yml`：defaultPreset `danger-full-access`、locale zh、模型 `deepseek-flash`。
- **web profile**：deps 含 `@linxin666/dsh-web-ui-all ^0.1.10` 与 **断链**的 `@koco-co/dsh-build-goals`（`link:/Users/poco/Projects/build-goals/packages/dsh-build-goals`，目标已删除）；bundles = base + web-app + web-ui-all + build-goals。
- **headless profile**：同样引用已删除的 `build-goals` link。
- **workspace.json** 仅登记 5 个工作区：career-hub、wasteland-helper、ai/skills、`/Users/poco`、ai/dsh-qa-suite；**没有** build-goals 工作区。
- 会话标题（44 个）中与插件相关：`如何安装dsh插件`、`安装 Market 等四个插件`、`适配到deepseek harness中`、`全局适配并安装技能到dsh`、`升级更新Tide插件`、`AI测试插件开发规划`、`DSH 插件 API 侦察`；**没有**「dsh插件开发」「缺陷管理插件与菜单入口」这两个会话——它们来自参考视频/演示，不是本机真实会话（`research/gemini-report.md:332` 亦如此记载）。

---

## 2. 先例调查：用户既有 DSH 插件代码（可复用）

### 2.1 用户自研插件（已删除，可恢复）：`@koco-co/dsh-build-goals` v1.9.1

证据：`~/.dsh/profiles/web/node_modules/@koco-co/dsh-build-goals -> ../../../../../Projects/build-goals/packages/dsh-build-goals`（断链），web/headless profile 的 `package.json` 与 `pnpm-lock.yaml:11-13` 仍引用它。源码目录 `~/Projects/build-goals` 已不存在，但 **pnpm store 临时目录保留了完整包快照（1.0M，唯一副本）**：

`/Users/poco/Library/pnpm/store/v10/tmp/_tmp_21557_c0a27a00fafb88a1e0945a10ef9ca9a8/packages/dsh-build-goals/`

结构（host-only bundle，无 client UI）：

```
package.json          # name @koco-co/dsh-build-goals, version 1.9.1, type module, exports "./lib/index.js"
cordis.patch.yml      # - insert: [{id: build-goals-skill-provider, name: '@koco-co/dsh-build-goals'}]
lib/index.js          # Cordis 插件：export name / inject / apply
lib/skills.generated.js  # 由 scripts/sync_skills.py 生成，8 个 skill 的 name/description/invocation
scripts/sync_skills.py   # 从仓库根 skills/ 同步 assets（零构建安装）
assets/skills/{shape-idea,build-skill,build-plugin,build-prd,vibe-coding,build-readme,build-agents-md,handoff}/SKILL.md
README.md
```

关键代码（恢复副本路径上文 + 行号）：

- `package.json`：`"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` —— **宿主插件只需 dsh.bundle.patch + lib 入口**。
- `cordis.patch.yml:7-9`：`- insert:\n    - id: build-goals-skill-provider\n      name: '@koco-co/dsh-build-goals'`。
- `lib/index.js:69` `export const name = "build-goals-skill-provider"`；`:71` `export const inject = ["skills"]`；`:73-75` `export function apply(ctx) { ctx.skills.registerProvider(() => provider) }`；`:24` 内联 `BUNDLED_SKILL_RANK = 600`；`:26-46` 构造 8 个 skill candidate（`source: "bundled"`、`rank: 600`、`resourceBase` 指向 `../assets/skills/<name>/`）；`:48-66` provider 的 `list/get` 懒读 `SKILL.md`。
- `README.md` 安装命令：`dsh plugin --profile web add 'github:koco-co/build-goals#path:packages/dsh-build-goals'`；本地开发 `dsh plugin --profile web add /path/to/build-goals/packages/dsh-build-goals`；安装后重启 profile。用户可在 `~/.dsh/skills/<name>/` 用同名 skill 覆盖（filesystem rank 400 高于 bundled 600）。
- 意义：这就是本机唯一的「用户自己写的 DSH 插件」，证明了 **host bundle + cordis.patch insert + 官方 provider 模式** 的完整可行路径；但**它没有 client 页面/菜单**，UI 部分需参考 dshmarket。
- 风险提示：web/headless profile 的断链会导致这两个 profile 的 `pnpm install/plugin add` 失败或需先移除 `@koco-co/dsh-build-goals`；desktop profile 不受影响。恢复源码时可将上述快照复制回 `~/Projects/build-goals/packages/dsh-build-goals`（需用户确认归属，本审计未复制）。

### 2.2 全栈先例：`dshmarket`（已安装，最佳「客户端页面 + 左侧菜单 + 设置页」样例）

位置：`/Users/poco/.dsh/profiles/desktop/node_modules/dshmarket`（v1.66.37，源码含 `src/`、构建产物 `lib/`、`client/`）。

| 关注点 | 做法 | 路径:行号 |
|---|---|---|
| Bundle 声明 | `dsh.bundle.patch` + `dsh.client.inject` 平台 web | `package.json:47-58` |
| 挂载 | `- insert: [{id: dsh-market, name: 'dshmarket'}]` | `cordis.patch.yml` |
| 客户端入口 | `window.__ModuleLoader__.load({ id: "dshmarket", factory: (require) => {...} })` | `client/client.js:1` |
| Client 插件 | `export const inject = ['slots','locale','theme']`；`export function apply(ctx)` | `src/client/index.ts:110-111` |
| 国际化 | `ctx.effect(() => ctx.locale.register(NS, {zh,en}), ...)` | `src/client/index.ts:157` |
| 设置页 section | `ctx.slots.register({name:'settings.section', id:'market', order:40, label, locale:NS, inject:()=>({t})}, render)` + `ctx.slots.inject('settings.section', ...)` | `src/client/index.ts:202-209, 223` |
| **左侧菜单入口 + 主页面** | 同时注册 `{name:'main', key:SIDEBAR_PANEL_ID}` 与 `{name:'sidebar.panellist', id, order, label}`（这就是「菜单项」注册方式），再 `ctx.slots.inject('sidebar.panellist', ...)` | `src/client/index.ts:233-239, 260` |
| 浮层 | `ctx.slots.inject('shell.overlay', () => ctx.slots.register({name:'shell.overlay'}))` | `src/client/index.ts:382-383` |
| Host 插件 | `ctx.inject(['webServer','loader'], (hostCtx) => {...})` | `src/index.ts:208-209` |
| Host HTTP 桥 | `src/routes.ts`（同源 POST 校验，浏览器→host 调用的安全模式） | `src/routes.ts` |
| UI 风格 | React + CSS Modules（`Market.module.css`）+ 官方 primitives：`Button`（primary/ghost/outline/toolbar）、`Pill`、`Input`、`Modal` 等，来自 `@deepseek-ai/dsh-client-ui-primitives` | `src/client/primitives.d.ts:1-40` |
| 构建 | `tsc` 编 host + `tsdown` 打包 client：`"build": "tsc -p tsconfig.json && npm run build:client"`, `"build:client": "tsdown && node scripts/normalize-client-banner.mjs"`, `"check": "typecheck && build && restart-smoke"` | `package.json` scripts |
| 安装 | `dsh plugin --profile web add dshmarket`（README:21）；desktop 用应用内 Settings→Plugins | `README.md:21-32` |

### 2.3 最简宿主先例：`dsh-whale-widget` v0.4.2

位置：`/Users/poco/.dsh/profiles/desktop/node_modules/dsh-whale-widget`（GitHub MeteorNOX/DeepSeek-Balance-Whale-Widget）。

- `package.json` 仅 `dsh.bundle.patch`，无 client 段；`cordis.patch.yml` 注释给出安装命令 `dsh plugin --profile web add dsh-whale-widget` 与本地开发 `dsh plugin --profile web add link:<abs path>`。
- `lib/index.js:723` `export default { name: 'whale-balance-widget', apply(root) { ... } }`（**default 导出 + apply 的另一种写法**）。
- `lib/index.js:735` `root.on('webserver/index-inject', (table) => table.push({kind:'script', placement:'body', text: ...}))`：**向 Web GUI 注入 HTML/脚本**，适合轻量悬浮组件，不适合完整 React 页面。
- `lib/index.js:748-749` `root.inject(['webServer','credentials','connection'], (ctx) => ...)`；用 `ctx.credentials`、`ctx.on('session/event')`、`ctx.get('deepseekAccount')`；浏览器端为独立 JS 资产 `/dsh-whale/widget.js`；22 条 `/dsh-whale/*` 路由带 Host/Origin 校验。

### 2.4 插件清单（manifest）先例：`ds-harness-remote` v0.6.9

- `dsh-plugin.json`：`{"id":"com.r2049.ds-harness-remote","manifestVersion":"0.15","facets":{"host":{"entry":"dist/index.js","apiVersion":"v1alpha1"}}}`。
- `package.json` 的 `dsh.client.inject` 列 `@deepseek-ai/dsh-client-{connection,file-upload,locale,ui-sidebar,ui-slots,ui-settings,ui-settings-general,ui-plugin-manager}`，platform web。
- client 使用 slot：`sidebar.footer.action`、`shell.overlay`、`plugins.detail.actions`、`plugins.row.config`、`plugins.bundle.config`；`cordis.patch.yml` insert 项带 `inject: [webServer]` 与 config。

### 2.5 测试领域先例（非 DSH，但可移植）

- `~/Projects/testing/kata` v4.0.0（koco-co/kata）：AI-native QA CLI + Open Agent Skills；`.claude-plugin/plugin.json` 声明 `"skills": "./skills/"`；`skills/` 含 `test-case`、`defect-analyze`、`automation`、`domain-knowledge`、`infra-diagnose`、`workspace-management`、`setup-kata`；Python 3.12+（pytest/playwright）、Bun/Node>=22；有 `cli/`、`automation/`、`workspace/`、`tests/`。**缺陷管理（defect-analyze）与用例生成（test-case）可直接作为 dsh-qa-suite 的 Skill 蓝本**（DSH 读取 `~/.dsh/skills/`，格式兼容 SKILL.md）。
- `~/Projects/testing/tide` v2.0.18：HAR → pytest 接口测试，纯 Skills 插件（`.claude-plugin`、`skills/`、`assets/`），可作「接口录制→用例生成」技能蓝本。
- `~/Projects/testing/argus`：含 `plugins/{api-sources,requirement-sources,_interface,registry.yaml}`、`adapters/`、`automation/`，可参考其测试源适配器抽象。
- `~/Projects/ai/digital-grandpa`（Python 数字人）、`deepseek-vision-bridge`（Claude Code/Codex 插件，非 DSH）、`alea`、`roguent`（TS/Bun 游戏）：与测试平台相关度低；`~/Projects/build-goals` 已删除（见 2.1）。
- `~/.dsh/skills/` 已有 8 个用户 Skill（build-plugin、build-skill、build-readme、build-agents-md、audit-agent-setup、build-dev-docs、handoff、rename-codex-sessions），其中 build-plugin/SKILL.md 明示 DSH 的 Skill 不经 Plugin 分发——与 `dsh-build-goals` 的 bundled provider 做法互补。

**先例结论**：本机可复用的 DSH 插件范例 = `dshmarket`（全栈+菜单+设置页+primitives 风格）+ `dsh-whale-widget`（最小 host/index-inject）+ `ds-harness-remote`（manifest/slot 清单）+ 用户自研 `dsh-build-goals`（官方 bundle/provider 结构，镜像恢复）。没有「用户自己写的带客户端 UI 的 DSH 插件」可直接抄；需按 dshmarket 模式新建。

---

## 3. 可达性与本地服务抽查（轻量）

- `curl -I -m 12 https://shop.mstest.vip` → `HTTP/1.1 200 Connection established` + `HTTP/1.1 200 OK`；`Server: nginx`；`Content-Type: text/html`；`Content-Length: 398`；`Last-Modified: Sat, 21 Nov 2026 04:03:06 GMT`。
- Playwright（系统 Chrome 158，headless）实测：`TITLE: MuSen商城`，`URL: https://shop.mstest.vip/`；未发现 h1/h2 文本（SPA，内容由 JS 渲染）→ 可作为 **Web/API 演示与 E2E 冒烟目标**；未登录、未做任何写操作。
- 本地 MySQL/PostgreSQL/Redis/Mongo：**均无服务在跑、无客户端**（见 1.4）。若数据库测试需要真实 MySQL/PG，需启动 Docker Desktop 后 `docker run`，或安装 brew mysql/postgresql@16（二者均属「需安装」）。
- Docker daemon 未运行是当前唯一「装上但不可用」的较重组件；启动 `/Applications/Docker.app` 即可（无需 sudo），但拉镜像需网络。
- 其他端口 3000/9090/8086 等也无服务；机器上未见本地被测后端。

---

## 4. 环境缺口清单（按 AI 测试平台开发所需优先级）

### P0（不补则核心功能无法在本机验证）

1. **Playwright 浏览器版本匹配**：`npx playwright install chromium`（或统一使用系统 Chrome `executablePath`/`channel: 'chrome'`；建议插件默认 `channel: 'chrome'` 并允许配置）。当前 CLI 缓存 1208 与内置 1.60-alpha 期望 1219 不一致。
2. **Android 工具链**：安装 Android SDK platform-tools（提供 **adb**）+ emulator/命令行工具，或连接真机；否则 Appium 只能空转。AVD 镜像已有（Medium_Phone API 36 / Small_Phone），补 SDK 后即可启动。
3. **被测后端/数据库环境**：本地无任何 API/DB 服务。二选一：启动 Docker Desktop 并 `docker compose` 起 mysql/postgres/redis + 被测服务；或使用远程测试环境（如 `shop.mstest.vip` 的后端）。数据库测试需至少一个 MySQL 或 PG 实例。
4. **修复 web/headless profile 的断链** `@koco-co/dsh-build-goals`（或在恢复源码后重新 link），否则这两个 profile 的插件管理会报错。desktop 不受影响；若只面向 desktop GUI 开发可暂缓。

### P1（影响功能完整度/体验）

5. Python 测试依赖（若走 pytest 路线）：`uv venv && uv pip install pytest pytest-playwright playwright requests httpx sqlalchemy pymysql psycopg[binary] redis allure-pytest`（同时需 `playwright install chromium`）。当前 Python 无任何测试库。
6. k6 或 autocannon（若性能测试要脚本化/CI 化）；否则用已装的 JMeter 5.6.3 / ab 2.3，或后续用 Node worker 自实现压测。
7. whisper/mlx_whisper（若 AI 测试平台包含「视频/语音用例生成」）；当前无语音转写能力，仅 tesseract OCR。
8. Playwright firefox/webkit（跨浏览器测试）；当前仅 chromium。

### P2（锦上添花/可选）

9. mysql2/pg/redis 的 Node 依赖应由插件 `package.json` 自行声明（desktop profile 的 hoisted `mysql2@3.24.6` 不可依赖）。
10. iOS 真机/模拟器（需完整 Xcode，>10GB）；可作为后续平台能力。
11. Allure 报告（newman-reporter-allure 已有，Python 侧需 allure-pytest + allure CLI）。
12. Docker 镜像预拉取（mysql:8、postgres:16、redis:7）以离线演示。

---

## 5. 五类测试在本机的执行可行性判断

| 测试类型 | 可行性 | 执行方式 | 关键依赖/风险 |
|---|---|---|---|
| **Web 自动化** | ✅ 可行（推荐先做） | Playwright（Node）或 playwright-cli；用系统 Chrome 或补装 chromium；目标 `https://shop.mstest.vip`（MuSen 商城，SPA） | 浏览器版本 1208/1219 不匹配（P0-1）；SPA 需等待渲染；截图/录屏需 ffmpeg（有） |
| **API 自动化** | 🟡 工具就绪，缺被测服务 | newman（Postman collection）或 pytest+requests/httpx 或 Node fetch；目标是内部/远程 API；也可对演示站后端接口做只读探测（需授权） | 本机无 API 服务（P0-3）；否则仅能验证脚本框架本身 |
| **APP 自动化** | ❌ 当前不可执行 | Appium 3.1.2 + uiautomator2 已有；补 adb/SDK 后可跑 Android（AVD 镜像已备）；iOS 需 Xcode | 缺 adb、缺 Android SDK emulator（P0-2）；无真机连接 |
| **性能测试** | ✅ 可行（HTTP 层） | JMeter 5.6.3（GUI/CLI）或 ab 2.3 对 HTTP 端点压测；Node 侧可补 k6/autocannon | 本机无被测后端（P0-3）；浏览器端性能可用 Lighthouse 12.5.1（对演示站可跑） |
| **数据库测试** | 🟡 仅 SQLite 即时可用 | SQLite 3.51 可做 SQL 校验/夹具；MySQL/PG 需 Docker 或 brew 安装后才有 | MySQL/PG/Redis 服务与客户端全缺（P0-3）；Docker daemon 未启动 |
| （缺陷管理/用例生成） | ✅ 无需重型依赖 | 纯 DSH 插件 host 服务 + 文件/DB 存储（SQLite 起步）；可复用 kata 的 `defect-analyze`/`test-case` skills 与 tide 的 HAR→pytest 思路 | 需先定存储（SQLite vs 外部 DB）；UI 侧参考 dshmarket 的 main+sidebar.panellist 注册 |

---

## 6. 对「AI 测试平台」DSH 插件的落地建议（基于先例）

1. **形态**：采用 `dshmarket` 式 **host + web client** 双端插件（而非 whale 的 index-inject）：host 负责执行引擎（Playwright/Appium/JMeter/newman 子进程、用例/缺陷存储、报告），client 负责用例管理/执行/缺陷看板页面。左侧菜单用 `ctx.slots.register({name:'sidebar.panellist', ...})` + `{name:'main', ...}`；设置项用 `settings.section`；执行日志/抽屉用 `shell.overlay`。UI 直接复用 `@deepseek-ai/dsh-client-ui-primitives`（Button/Pill/Input/Modal）保持 DSH 视觉一致。
2. **bundle 声明**：`package.json` 加 `"dsh": {"bundle":{"patch":"./cordis.patch.yml"},"client":{"inject":[...],"platform":"web"}}`；`cordis.patch.yml` 用 insert 挂载；本地开发安装 `dsh plugin --profile web add <abs path>` 或 `link:<path>`（参考 whale/dsh-build-goals README）。
3. **宿主能力**：`ctx.inject(['webServer','loader'], ...)` 注册同源 HTTP 路由（参考 dshmarket `src/routes.ts` 的 Host/Origin 校验）；用 `ctx.inject(['skills'])` 注册测试类 Skill（参考 dsh-build-goals `lib/index.js:69-75`）——这样「用例生成/缺陷分析」可作为用户 `/skill` 调用，复用 kata/tide 的 SKILL.md。
4. **依赖策略**：插件自己声明 `playwright`（browser 通过 `channel:'chrome'` 复用系统 Chrome，避免 150MB 下载）、`mysql2`/`pg`/`redis`、`newman`、`k6` 按需；appium/jmeter/ab 通过检测系统二进制 + 可配置路径调用，缺失时在 UI 显示安装引导。
5. **环境探测**：开发期先做「能力探测」服务：node/pnpm/playwright browsers/adb/appium/k6/jmeter/mysql/pg/redis/docker/sqlite 的探活与版本，供 UI 展示（本报告 1.x 表格即接口清单）。

---

## 附录 A：本次审计执行的关键命令（可复现）

```bash
node -v; npm -v; pnpm -v; dsh --version
ls ~/Library/Caches/ms-playwright
node /tmp/pwtest2.mjs   # playwright chromium.launch({executablePath:'/Applications/Google Chrome.app/...'}) 打开 shop.mstest.vip
curl -I -m 12 https://shop.mstest.vip
lsof -nP -iTCP -sTCP:LISTEN | awk '/:(3306|5432|6379|27017)\b/'
which adb sdkmanager emulator mysql psql redis-cli k6 autocannon ab jmeter
appium driver list --installed
brew list --formula | grep -E 'ffmpeg|tesseract|jmeter|openjdk|node'
tesseract --version; tesseract --list-langs
find ~/Projects -maxdepth 4 -name package.json | grep -v node_modules   # 查 dsh/cordis 字段
grep -n '"dsh"' -A8 ~/.dsh/profiles/desktop/node_modules/dshmarket/package.json
grep -rl --binary-files=text 'build-goals' ~/.dsh/sessions | head
mdfind -name 'dsh-build-goals'
```

## 附录 B：来源与证据

- DSH CLI：`/opt/homebrew/bin/dsh` 0.2.2-rc.5；`dsh plugin --help` 输出。
- 插件代码：`~/.dsh/profiles/desktop/node_modules/{dshmarket,dsh-whale-widget,ds-harness-remote}`；`~/.dsh/profiles/{web,headless}/package.json`；pnpm store tmp 的 `dsh-build-goals` 快照。
- 演示站：`https://shop.mstest.vip`（HTTP 200；Playwright 标题「MuSen商城」）。
- 视频/设计输入：`research/gemini-report.md`（Gemini 设计稿提取）、`~/Downloads/dsh测试插件.mp4`（120MB，未分析）。
- 说明：本报告所有版本/路径均为 2026-12-02 当日只读实测；`~/.dsh` 未做任何写入；`~/Projects/build-goals` 删除原因未知，恢复前需用户确认。
