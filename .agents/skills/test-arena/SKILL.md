---
name: test-arena
description: 规范 AI 用 TestPilot 插件做测试或调试时该选哪个被测系统（靶场），包括功能测试的两条联动轨道（Web / APP），以及如何用 Docker 一次只启动一个靶场、切换与释放资源。
whenToUse: 当需要用本插件验证功能测试、Web 自动化、APP 自动化、接口自动化、性能测试、数据库配置或缺陷管理模块，需要启动/切换/关闭靶场，或判断某模块该连哪个被测系统时使用。
user-invocable: true
---

# 测试靶场切换规范

本仓库的插件用于测试自身与测试对象，被测系统统称**靶场**。所有靶场放在：

```
~/Projects/dsh-plugins/testpilot-ws/test-range/
```

同名项目工作区为 `~/Projects/dsh-plugins/testpilot-ws`（插件里登记测试工作区时使用这个路径）。

## 核心规则

1. **一模块一靶场**：每个业务模块固定绑定下表中的唯一靶场，不得临时改用其他项目。
2. **功能测试两条轨道互斥**：「功能测试 + Web 自动化」用 Juice Shop，「功能测试 + APP 自动化」用 My Demo App；两条轨道同一时间只能启用一条。
3. **一次只起一个**：本机资源有限，同一时间只允许运行一个靶场；起新靶场前必须先停旧靶场。
4. **优先 Docker**：除 APP 轨道必须用 Android 模拟器外，一律用 `docker compose up -d` 启动。
5. **用完即释放**：每次验证/调试结束（包括中途放弃），必须执行 `docker compose down` 或 `adb emu kill`，停掉全部 `arena-*` 容器，并向用户报告已释放。
6. **只动自己的容器**：清理时只操作 `name=arena-*` 的容器；本机还有 k8s 辅助容器与 crAPI 栈（`crapi-mysql`，3307 端口），不得停止或删除。
7. **联动不换靶场**：轨道内的两个模块（功能测试 ↔ Web 自动化、功能测试 ↔ APP 自动化）之间来回操作时**不要重启靶场**；只有切到其他模块的靶场才执行停止命令。
8. **只连回环地址**：靶场地址均为 `127.0.0.1`，符合插件安全红线；禁止改成局域网/公网地址。

## 模块 → 靶场对照表

| 平台模块 | 靶场项目 | 目录 | 访问地址 | 说明 |
| --- | --- | --- | --- | --- |
| 功能测试（Web 轨） | OWASP Juice Shop | `func-web-juice-shop/` | <http://127.0.0.1:18082> | 电商业务闭环（账号、商品、购物车、结算、订单、评价），产出手工用例供 Web 自动化引用；管理员 `admin@juice-sh.op` / `admin123` |
| Web 自动化 | OWASP Juice Shop（同一实例） | `func-web-juice-shop/` | <http://127.0.0.1:18082> | 元素稳定（输入框有 `id`、按钮有 `aria-label`），脚本以功能测试已确认用例为输入 |
| 功能测试（APP 轨） | Sauce Labs My Demo App | `func-app-my-demo-app/` | Android 模拟器 | 移动端电商闭环（登录、商品、购物车、结算），产出手工用例供 APP 自动化引用；账号 `standard_user` / `10203040` |
| APP 自动化 | Sauce Labs My Demo App（同一实例） | `func-app-my-demo-app/` | Android 模拟器 | 唯一无 Docker 的靶场；AVD 与 APK 安装见该目录 `README.md`，本机当前未装 Android 工具链 |
| 接口自动化 | Swagger Petstore v3 | `api-petstore/` | <http://127.0.0.1:18081> | OpenAPI 在 `/api/v3/openapi.json`；覆盖 CRUD、路径参数、响应码断言与 `api_key` 鉴权。**不依赖功能测试用例** |
| 性能测试 | Grafana QuickPizza | `perf-quickpizza/` | <http://127.0.0.1:18083> | 无状态 HTTP 服务，含 `/metrics` 与内置 k6 场景。**不依赖功能测试用例** |
| 数据库配置 | Pagila（PostgreSQL 18 + pgvector） | `db-pagila/` | `127.0.0.1:15432` | 库名 `pagila`，用户 `postgres` / `arena_pass`；`film` 表 1000 行。**不依赖功能测试用例**；首次使用先跑 `./db-pagila/fetch.sh` |
| 缺陷管理 | 不单独启动 | — | 复用当前在跑靶场 | 缺陷来自失败运行的证据，不需要独立被测系统 |

> crAPI 不是主线靶场：仅在需要「API 安全 / 微服务依赖图谱」时作为补充，且必须与上述靶场互斥启动。

## 两条联动轨道

### 轨道 A：功能测试 + Web 自动化

1. 启动 `func-web-juice-shop`，在「功能测试」模块按电商六模块（账号、商品、购物车、结算、订单、交互反馈）登记需求文档、业务规则、测试点与手工用例；AI 只提交草稿，人工确认后用例才可被引用。
2. 切到「Web 自动化」模块，**不重启容器**，读取已确认用例，按用例标题/前置条件/步骤生成 Playwright 脚本，并关联回对应用例。
3. 执行脚本后把结果落到运行记录；失败时用 `qa_analyze_run` 归因，必要时一键建缺陷。
4. 脚本 `baseUrl` 固定为 `http://127.0.0.1:18082`，登录态通过页面注册或管理员账号建立。

### 轨道 B：功能测试 + APP 自动化

1. 启动 Android 模拟器并安装 My Demo App APK（见 `func-app-my-demo-app/README.md`），在「功能测试」模块按移动端业务（登录、商品列表、购物车、结算、订单/菜单）登记规则与手工用例，人工确认。
2. 切到「APP 自动化」模块，以已确认用例为输入生成 Appium / adb 脚本；前置条件中写清 AVD 名称、APK 路径、安装与启动命令。
3. 执行完成后关闭应用与模拟器。

两条轨道之间切换：先释放旧轨道（`docker compose down` 或 `adb emu kill`），再启动新轨道。

## 标准操作流程

### 1. 启动前检查

```bash
docker ps --filter "name=arena-" --format '{{.Names}}\t{{.Ports}}'
docker ps --filter "name=crapi-" --format '{{.Names}}'   # 只观察，不要停
adb devices 2>/dev/null                                 # APP 轨道看模拟器/真机是否在线
```

有 `arena-*` 在跑且不是本次要用的靶场 → 先执行第 3 步的停止命令。

### 2. 启动目标靶场

```bash
cd ~/Projects/dsh-plugins/testpilot-ws/test-range/<目录>
docker compose up -d
docker compose ps
```

数据库靶场首次启动前：

```bash
~/Projects/dsh-plugins/testpilot-ws/test-range/db-pagila/fetch.sh
```

### 3. 切换靶场（先停后起）

```bash
docker stop $(docker ps -q --filter "name=arena-")
docker rm $(docker ps -aq --filter "name=arena-" --filter "status=exited")
```

然后再执行第 2 步启动新靶场。**禁止**两个 `arena-*` 容器组同时运行，也禁止模拟器与 Web 轨道同时启用。

### 4. 健康检查（启动后必做）

| 靶场 | 检查命令 | 期望 |
| --- | --- | --- |
| Juice Shop（Web 轨） | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18082` | `200` |
| Petstore（接口） | `curl -s http://127.0.0.1:18081/api/v3/pet/findByStatus?status=available \| head -c 120` | 返回 JSON 数组 |
| QuickPizza（性能） | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18083` | `200` |
| Pagila（数据库） | `docker exec arena-pagila psql -U postgres -d pagila -c "select count(*) from film;"` | 返回 1000 |
| My Demo App（APP） | `adb shell dumpsys window \| grep mCurrentFocus` | 含 `com.saucelabs.mydemoapp.android` |

### 5. 在插件里配置被测地址

- 接口/Web/性能模块：在「环境」中把 `baseUrl` 设为上表地址，变量与密钥用 DSH `credentials` 引用，不写明文。
- 数据库配置模块：登记连接时选 PostgreSQL，`127.0.0.1:15432`，库 `pagila`，用户 `postgres`；密码走 credentials。
- APP 模块：在用例前置条件中写清 AVD 名称、APK 路径与 `adb` 启动/安装命令。
- 工作区：选择已登记的 `testpilot-ws` 工作区，保证各靶场数据隔离。

### 6. 结束后释放（强制）

```bash
cd ~/Projects/dsh-plugins/testpilot-ws/test-range/<目录>
docker compose down            # 默认：保留数据卷，下次启动更快
# docker compose down -v       # 需要重置靶场数据时才加 -v
docker ps -a --filter "name=arena-"   # 必须为空

adb emu kill                   # APP 轨道
```

释放后必须向用户说明：哪个靶场已启动、是否已停止、是否保留数据卷。

## 边界

- 不修改靶场源码，只使用其公开能力；需要造数据时通过页面/接口创建，不直接改库。
- 性能压测只对 `127.0.0.1` 靶场发起，并发 ≤ 50、时长 ≤ 120 秒，并在报告中记录参数。
- 靶场数据受损时优先 `docker compose down -v` 重建，而不是手工修表。
- APP 轨道依赖本机 Android SDK 与 AVD；工具链缺失时先按目录 README 安装，不得用 Web 靶场冒充 APP 被测对象。
