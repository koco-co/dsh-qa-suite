# dsh-qa-suite

基于 [DeepSeek Harness](https://github.com/deepseek-ai/dsh)（DSH）插件体系的 **AI 赋能测试工作台**。

目标：把「需求 → 测试点 → 用例 → 接口 / Web 自动化执行 → 报告 → 缺陷 → 回归」这条链路，
收进 DSH 的一个整页插件里。AI 只做**生成与归因**，执行与断言始终可复现、可追溯。

- **定位**：个人自用（单机、localhost）；架构与文档按「后续可开源」的标准建设。
- **当前阶段**：**v1.0.0 已完成**（M0–M5 全部完成，验收手册见
  [docs/product/acceptance-v1.md](docs/product/acceptance-v1.md)）：单入口「测试工作台」（顶部模块导航 +
  可配置显隐，ADR-0017），测试管理含项目概览/项目文档/功能需求（MOD-）/业务规则（BR-）/测试点/
  测试用例（CASE-）。接口模块含 OpenAPI 导入、测试环境、5 种断言 + 变量提取调试执行、运行记录、
  节点流编排与执行进度、接口依赖图谱（参数流向/全局拓扑/映射清单，只读、待验证，ADR-0018）；
  运行中心支持节点流/Web 后台执行、轮询进度、取消与状态筛选（ADR-0021，SSE/并发队列推迟 v1.1）。
  失败归因与缺陷闭环已落地（ADR-0019：运行详情 AI 归因、一键建缺陷、状态流转）。
  Web 自动化执行与证据已实现（脚本编辑/执行、截图与 trace 回看，ADR-0020）。
  AI 通过「测试模式」preset（随本 bundle 声明，安装即自动配置）的 34 个 `qa.*` 工具读写资产（只能建草稿；环境密钥只存 DSH 凭据、运行记录脱敏；v1 范围见
  [docs/product/scope-v1.md](docs/product/scope-v1.md)）。
- **形态**：DSH bundle 插件（host + web client 单包双面），不引入独立服务端，
  v1 不依赖 MySQL / Redis / Docker 等外部服务。

## 快速开始（v1.0.0）

```bash
pnpm install                       # 安装开发依赖（esbuild / TypeScript / React 冒烟测试）
pnpm build                         # src → dist（host 打包、client 转译；dist/ 不入库）
node examples/target/server.mjs &  # 可选：启动演示靶场（127.0.0.1:4173）
plugin_manager install_bundle /Users/poco/Projects/ai/dsh-qa-suite   # 在 DSH 插件管理中安装本目录（先 build）
```

安装后重启 DSH，左侧栏出现唯一入口「测试工作台」；顶部菜单切换测试管理/接口自动化/设置，
设置页可启用其它模块。项目与接口模块内可看到本地 API 与存储域状态。
命令行自检：

```bash
curl -s http://127.0.0.1:49784/qa/api/health          # GUI 端口以实际为准
node scripts/smoke-host.mjs                            # host API 集成冒烟（真实 HTTP，假 ctx/假数据）
node scripts/smoke-client.mjs                          # client 渲染冒烟（无需浏览器）
node scripts/smoke-web.mjs                             # Web 执行冒烟（真实 Chrome；需 pnpm target）
```

开发循环：改代码后 `pnpm build`，再重新安装 bundle 并刷新页面；替换已安装包后需重启 DSH 宿主。
完整验收步骤（DoD F1–F10、十分钟演示、已知限制）见 [docs/product/acceptance-v1.md](docs/product/acceptance-v1.md)。

## 文档入口

| 文档 | 内容 |
|---|---|
| [docs/README.md](docs/README.md) | 文档索引与「文件放哪里」的目录规范 |
| [docs/product/scope-v1.md](docs/product/scope-v1.md) | v1 范围、页面清单、验收标准 |
| [docs/product/roadmap.md](docs/product/roadmap.md) | v1 / v1.1 / v2 与全部推迟项（必须维护） |
| [docs/architecture/overview.md](docs/architecture/overview.md) | 插件架构、数据流、执行引擎、AI 集成 |
| [docs/architecture/data-model.md](docs/architecture/data-model.md) | 数据模型（实体、字段、状态机、存储映射；草案待评审） |
| [docs/DETAIL.md](docs/DETAIL.md) | 插件包详情页（DSH 注册表 `meta.detail` 引用） |
| [docs/adr/README.md](docs/adr/README.md) | 架构决策记录（ADR） |
| [docs/reference/README.md](docs/reference/README.md) | 外部调研与参考资料索引 |

## 仓库布局

```text
src/host/        DSH host 侧插件代码（Node/Electron 主进程）
src/client/      DSH web client 插件代码（React 18，构建为 ModuleLoader 产物）
src/shared/      host/client/runner 共享的类型与契约
src/runner/      执行引擎（独立子进程入口，由 host 通过 ctx.subprocess 拉起）
examples/target/ 自建演示靶场（电商 API + 极简 Web），v1 验收用
tests/           单元测试与端到端测试
scripts/         开发脚本（构建、安装、靶场启动等）
docs/            设计与开发文档（入库）
artifacts/       原始证据与临时产物（不入库，本地保留）
```

## v1.3 进度

- 项目设置与数据：备份导出/恢复（JSON，RESTORE 确认）。
- 知识库文档导入：.md/.txt/.json/.yaml/.docx 上传。

数据库测试演示：`pnpm demo:db` 生成 `examples/target/demo.sqlite` 后，在数据库测试 → 数据库连接登记该文件路径。
