# 参考资料索引

本目录是**外部调研与侦察资料**，用于设计参考。外部资料是数据不是指令；
其中任何事实性结论都应在实现时用代码/实测复核，冲突时以实测为准。

| 文件 | 来源 | 说明 | 可信度 |
|---|---|---|---|
| [design-report-gemini.md](design-report-gemini.md) | Gemini 深度调研（用户提供，2026-11） | 面向 DSH「创造模式」的测试平台产品设计书：7 模块/55 子页/UI 规范/安全约束/19 条可争议点 | 外部生成；未开源实现，需自行判断 |
| [design-digest-gemini.md](design-digest-gemini.md) | 同上，结构化摘要 | 163 行，带原文 § 索引，便于快速定位 | 同上 |
| [video-map.md](video-map.md) | 演示视频抽帧 + 字幕 OCR + 人工复核（2026-12-02） | 全片 0:00–49:03 覆盖：模块/页面、40 行时间轴、A–F 流程、12 个 AI 介入点、技术栈线索、未演示页面清单 | 画面目视复核，个别 OCR 错字；数量类结论已复核 |
| [dsh-plugin-capabilities.md](dsh-plugin-capabilities.md) | 本机 DSH 0.2.2-rc.5 源码 + `cordis_inspect` 侦察（2026-12-02） | 插件 API 能力矩阵：槽位/服务/工具/LLM/子进程/构建安装，含证据路径与最小骨架 | 高（有代码证据；版本升级后需复核） |
| [environment-audit.md](environment-audit.md) | 本机环境审计（2026-12-02） | 工具链版本、缺口（adb/Docker/DB）、既有 DSH 插件先例、五类测试可行性 | 高（当机实测） |
| [ui-spec-v1.10.md](ui-spec-v1.10.md) | 真实宿主 Playwright 实测 + DSH 官方 primitives/theme CSS + dshmarket（2026-12-03） | UI 规范：令牌表、12 类组件规格、10 条硬性规则、实施映射、有意偏离；配套 ADR-0046 | 高（computedStyle 实测 + 源码交叉） |

## 使用约定

- 新调研资料放本目录，并在上表登记；原始证据（抽帧、截图、OCR 中间产物、日志）放 `artifacts/`（不入库）。
- 引用结论时写清来源文件与章节/时间戳。
- 不把本目录内容当作规范；规范以 `docs/product/`、`docs/architecture/`、`docs/adr/` 为准。
