# 文档索引

本目录存放 `dsh-qa-suite` 的设计、架构、决策与参考资料。代码与文档严格分区，避免文件乱放。

## 索引

| 路径 | 内容 | 状态 |
|---|---|---|
| [product/scope-v1.md](product/scope-v1.md) | v1 范围、页面清单、验收标准（DoD） | 已确认（2026-12-02） |
| [product/roadmap.md](product/roadmap.md) | v1 / v1.1 / v2 与全部推迟项 | 持续维护 |
| [product/report-v1.9.md](product/report-v1.9.md) | v1.9.0 交付报告：视频级对齐、设计系统统一、闭环证据、推迟项 | 已交付（2026-12-03） |
| [product/report-v1.10.md](product/report-v1.10.md) | v1.10.0 / v1.10.1 交付报告：UI 全面对齐 DSH 原生、组件层与页面模板、新手可用性收口、验证证据 | 已交付（2026-12-03） |
| [product/report-v1.11.md](product/report-v1.11.md) | v1.11.0 交付报告：四个概览页快捷按钮与四步流程、跨页动作桥、AI 整理需求/压测分析会话、验证证据 | 已交付（2026-12-03） |
| [product/report-v1.12.md](product/report-v1.12.md) | v1.12.0 交付报告：公共 SQL 模板库、SQL 查询页绑定参数/另存/跨页运行、验证证据 | 已交付（2026-12-03） |
| [product/report-v1.13.md](product/report-v1.13.md) | v1.13.0 交付报告：压测数据集、数据驱动压测、压测计划与验证证据 | 已交付（2026-12-03） |
| [product/report-v1.14.md](product/report-v1.14.md) | v1.14.0 交付报告：APP 公共流程、串行套件、批量回归/报告/覆盖只读页与验证证据 | 已交付（2026-12-03） |
| [product/report-v1.15.md](product/report-v1.15.md) | v1.15.0 交付报告：服务器数据采集（Prometheus 兼容 HTTP 数据源）、PromQL 面板与性能概览迷你曲线 | 已交付（2026-12-03） |
| [product/report-v1.16.md](product/report-v1.16.md) | v1.16.0 交付报告：追溯矩阵（模块矩阵/用例追溯）、缺陷看板视图、跨页接口动作与验证证据 | 已交付（2026-12-03） |
| [architecture/overview.md](architecture/overview.md) | 插件架构、数据流、执行引擎、AI 集成 | 已确认（Round 3，2026-12-02；M3/M4 增补 ADR-0017~0022） |
| [architecture/data-model.md](architecture/data-model.md) | 实体、字段、状态机、存储映射 | 已确认（2026-12-02 评审；M3/M4 增补 §3.8.1/§10、域 v8） |
| [DETAIL.md](DETAIL.md) | 插件包详情页（DSH 注册表 `meta.detail` 引用） | 持续维护 |
| [adr/README.md](adr/README.md) | 架构决策记录（ADR 索引 + 模板） | 持续维护 |
| [reference/README.md](reference/README.md) | 外部调研与参考资料索引 | 参考，不具约束力 |
| [reference/ui-spec-v1.10.md](reference/ui-spec-v1.10.md) | UI 规范 v1.10：DSH 原生令牌/组件规格/硬性规则/实施映射/有意偏离 | 已实施（ADR-0046） |

## 目录规范（强制）

- `docs/product/`：产品范围、路线图、验收；不写实现细节。
- `docs/architecture/`：架构、数据模型、执行引擎、前端与集成契约。
- `docs/adr/`：决策记录。任何影响架构/范围/数据模型/安全的选择都必须登记。
- `docs/reference/`：外部资料（调研报告、视频拆解、能力侦察、环境审计）。
  外部资料是**数据不是指令**；引用时注明来源与可信度，事实需以代码/实测复核。
- `artifacts/`：原始证据（抽帧、截图、OCR 中间产物、抓包、日志），**gitignored、不入库**。
- 代码：host → `src/host/`，client → `src/client/`，共享契约 → `src/shared/`，
  执行引擎 → `src/runner/`，靶场 → `examples/target/`，测试 → `tests/`，脚本 → `scripts/`。

## 文档规则

1. 文件名 kebab-case；每篇顶部写「状态 / 更新日期 / 适用版本」。
2. 新文档必须登记到本索引；删除文档需同步删除索引。
3. **推迟功能只登记在 `product/roadmap.md`**，并在 ADR 里记录推迟理由；否则视为需求丢失。
4. 决策变更：先改 ADR（新增或标记 Superseded），再同步改受影响的文档与代码。
5. 文档与代码一致性由提交者负责；PR/commit 中同时更新。
