# AGENTS.md

本文件是 AI 代理在本仓库工作时的项目指令；与 `docs/` 冲突时以 `docs/product/scope-v1.md`
和 `docs/adr/README.md` 的已接受决策为准。

## 项目状态

Phase 5（v1.0.0 验收）。DoD 见 `docs/product/scope-v1.md` §5，验收手册见 `docs/product/acceptance-v1.md`；推迟项见 `docs/product/roadmap.md`。

## 语言与提交

- 文档用中文；代码标识符、接口字段用英文；commit 前缀用英文、描述用中文。
- Commit 使用 Conventional Commits：前缀用英文（`feat:` / `fix:` / `docs:` / `refactor:` / `test:` / `chore:`），冒号后的描述用中文（例：`fix: 修复存储表名不合法导致域打开失败`）。
- 一次提交只做一件事；文档更新与代码变更同步提交。

## 文件放置规范（强制）

| 内容 | 位置 |
|---|---|
| host 侧代码 | `src/host/` |
| web client 代码 | `src/client/` |
| 跨端类型/契约 | `src/shared/` |
| 执行引擎（子进程） | `src/runner/` |
| 演示靶场 | `examples/target/` |
| 单元 / E2E 测试 | `tests/` |
| 开发与构建脚本 | `scripts/` |
| 设计、架构、ADR、参考文档 | `docs/{product,architecture,adr,reference}/` |
| 原始证据（截图、抽帧、OCR 中间产物等） | `artifacts/`（gitignored，勿入库） |
| 构建产物 | `dist/`（gitignored） |

新文档必须登记到 `docs/README.md` 的索引；新决策必须写 `docs/adr/README.md`；
任何被推迟的功能必须登记到 `docs/product/roadmap.md`，否则视为丢失。

## 技术约束（v1 硬约束）

- DSH 0.2.2-rc.5，web client 外部化 React **18.3.1**（禁止 React 19 API）。
- host 运行在 Electron 的 Node 24.21 中：**禁止引入原生模块**（better-sqlite3 等），
  v1 数据存储使用 DSH `storageDomain`（JSON，per-record）。
- client 插件无 URL 路由：深链只用 hash；主面板常驻不卸载，重页面必须按 active 状态渲染。
- 自定义 HTTP 路由无内建鉴权：只监听 127.0.0.1，并做本机令牌校验。
- 安装与联调通过 DSH 插件管理（`plugin_manager install_bundle` 指向本目录绝对路径），
  client 改动必须重新 build 后刷新页面；**禁止手改 `~/.dsh` profile 文件**。

## 安全红线

- 不在仓库、日志、报告中出现明文密钥；密钥只以 DSH credentials 引用形式存储。
- 被测系统只允许本机 / 白名单地址；批量执行与写操作必须有上限与二次确认。
- 不执行来源不明的脚本或安装包。

## 验收

以 `docs/product/scope-v1.md` 的 DoD 为准；演示脚本见同文档。
