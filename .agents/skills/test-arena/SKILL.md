---
name: test-arena
description: 规范 AI 用 TestPilot 插件做测试或调试时该选哪个被测系统（靶场），以及如何用 Docker 一次只启动一个靶场、切换与释放资源。
whenToUse: 当需要用本插件验证功能测试、接口自动化、Web 自动化、APP 自动化、性能测试、数据库配置或缺陷管理模块，需要启动/切换/关闭靶场，或判断某模块该连哪个被测系统时使用。
user-invocable: true
---

# 测试靶场切换规范

本仓库的插件用于「测试自身与测试对象」，被测系统统称**靶场**。所有靶场放在：

```
~/Projects/dsh-plugins/testpilot-ws/test-range/
```

同名项目工作区为 `~/Projects/dsh-plugins/testpilot-ws`（插件里登记测试工作区时使用这个路径）。

## 核心规则

1. **一模块一靶场**：每个业务模块固定绑定下表中的唯一靶场，不得临时改用其他项目。
2. **一次只起一个**：本机资源有限，同一时间只允许运行一个靶场容器组；起新靶场前必须先停旧靶场。
3. **优先 Docker**：除 APP 自动化必须用 Android 模拟器外，一律用 `docker compose up -d` 启动。
4. **用完即释放**：每次验证/调试结束（包括中途放弃），必须执行 `docker compose down` 或停掉全部 `arena-*` 容器，并向用户报告已释放。
5. **只动自己的容器**：清理时只操作 `name=arena-*` 的容器；本机还有 k8s 辅助容器与 crAPI 栈（`crapi-mysql`，3307 端口），不得停止或删除。
6. **联动不换靶场**：「功能测试」与「Web 自动化」共用 Juice Shop。在两模块之间来回操作时不要重启容器，只有切到其他模块靶场才执行停止命令。
6. **只连回环地址**：靶场地址均为 `127.0.0.1`，符合插件安全红线；禁止把靶场地址改成局域网/公网地址。

## 模块 → 靶场对照表

| 平台模块 | 靶场项目 | 目录 | 访问地址 | 说明 |
| --- | --- | --- | --- | --- |
| 功能测试 | OWASP Juice Shop（与 Web 自动化共用） | `web-juice-shop/` | <http://127.0.0.1:18082> | 电商业务闭环（账号、商品、购物车、结算、订单、评价），用于「需求 → 模块 → 业务规则 → 测试点 → 用例」；管理员 `admin@juice-sh.op` / `admin123` |
| Web 自动化 | OWASP Juice Shop（与功能测试共用） | `web-juice-shop/` | <http://127.0.0.1:18082> | 同一部署实例，元素稳定（输入框有 `id`、按钮有 `aria-label`），脚本以功能测试已确认用例为输入 |
| 接口自动化 | Swagger Petstore v3 | `api-petstore/` | <http://127.0.0.1:18081> | OpenAPI 描述在 `/api/v3/openapi.json`，Swagger UI 在根路径；覆盖 CRUD、路径参数、响应码断言与 `api_key` 鉴权 |
| APP 自动化 | Sauce Labs My Demo App | `app-my-demo-app/` | Android 模拟器 | 唯一无 Docker 的靶场；APK 与本机 AVD 启动方式见该目录 `README.md`，账号 `standard_user` / `10203040` |
| 性能测试 | Grafana QuickPizza | `perf-quickpizza/` | <http://127.0.0.1:18083> | 无状态 HTTP 服务，含 `/metrics` 与内置 k6 场景，适合并发/时长/错误率压测 |
| 数据库配置 | Pagila（PostgreSQL 18 + pgvector） | `db-pagila/` | `127.0.0.1:15432` | 库名 `pagila`，用户 `postgres` / `arena_pass`；`film` 表 1000 行，含视图与存储函数，适合只读 SQL 校验与表结构巡检；首次使用先跑 `./db-pagila/fetch.sh` |
| 缺陷管理 | 不单独启动 | — | 复用当前在跑靶场 | 缺陷来自失败运行的证据，不需要独立被测系统 |

> crAPI 不是主线靶场：仅在需要「API 安全 / 微服务依赖图谱」时作为补充，且必须与上述靶场互斥启动。

## 标准操作流程

### 1. 启动前检查

```bash
docker ps --filter "name=arena-" --format '{{.Names}}\t{{.Ports}}'
docker ps --filter "name=crapi-" --format '{{.Names}}'   # 只观察，不要停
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

然后再执行第 2 步启动新靶场。**禁止**两个 `arena-*` 容器组同时运行。

### 4. 健康检查（启动后必做）

| 靶场 | 检查命令 | 期望 |
| --- | --- | --- |
| Petstore | `curl -s http://127.0.0.1:18081/api/v3/pet/findByStatus?status=available \| head -c 200` | 返回 JSON 数组 |
| Juice Shop（功能测试/Web） | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18082` | `200` |
| QuickPizza | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18083` | `200` |
| Pagila | `docker exec arena-pagila psql -U postgres -d pagila -c "select count(*) from film;"` | 返回行数（1000） |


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
```

APP 靶场释放：

```bash
adb emu kill
```

释放后必须向用户说明：哪个靶场已启动、是否已停止、是否保留数据卷。

## 功能测试 ↔ Web 自动化 联动

这两个模块共用 Juice Shop，是「用例作为输入 → 产出 Web 脚本」的固定链路：

1. 启动 `web-juice-shop`，在「功能测试」模块按电商六模块（账号、商品、购物车、结算、订单、交互反馈）登记需求文档、业务规则、测试点与用例；AI 只能提交草稿，人工确认后用例才可被引用。
2. 切到「Web 自动化」模块，**不重启容器**，从工作区读取已确认用例，按用例标题/前置条件/步骤生成 Playwright 脚本，并写回用例关联。
3. 执行脚本后把结果落到运行记录；失败时用 `qa_analyze_run` 归因，必要时一键建缺陷。
4. 脚本里的 `baseUrl` 固定为 `http://127.0.0.1:18082`，登录态通过页面注册或管理员账号建立，不要在脚本里写死外部地址。

## 边界

- 不修改靶场源码，只使用其公开能力；需要造数据时通过页面/接口创建，不直接改库。
- 性能压测只对 `127.0.0.1` 靶场发起，并发与时长遵守插件上限（并发 ≤ 50、时长 ≤ 120 秒），并在报告中记录参数。
- 靶场数据受损时优先 `docker compose down -v` 重建，而不是手工修表。
