# 架构决策记录（ADR）

> 状态：持续维护｜规则：影响架构 / 范围 / 数据模型 / 安全的决定必须登记。
> 简化流程：小决策直接加行；大决策（涉及推翻已接受决策、引入新依赖、改变范围）另开编号文件。

## 索引

| ID | 决策 | 理由 | 状态 | 日期 |
|---|---|---|---|---|
| ADR-0001 | 产品形态：DSH 纯插件（host + web client 单包双面），无独立服务端 | DSH 槽位/服务已支持整页与运行期能力；个人自用无多端需求 | Accepted | 2026-12-02 |
| ADR-0002 | v1 范围：纵向闭环（项目/用例 + 接口 + Web + 缺陷）；APP/性能/数据库移出 v1 | 6–8 周工时预算下闭环优先；三大模块依赖缺失 | Accepted | 2026-12-02 |
| ADR-0003 | 前端：原生 React 18 client + DSH primitives + 主题 token，不用 iframe | 主题/布局/常驻面板一致；iframe 割裂且调试链路长 | Accepted | 2026-12-02 |
| ADR-0004 | 数据：`storageDomain` JSON per-record 为唯一真相；SQLite 推迟 | DSH 已内置存储服务；Electron Node 24.21 对原生模块有兼容风险 | Accepted（推翻早期 SQLite 决定） | 2026-12-02 |
| ADR-0005 | AI：独立「测试模式」preset + `qa.*` 工具 + host 侧 `ctx.llm.stream` | 工具 schema 不污染普通会话；页面按钮不依赖会话 | Accepted | 2026-12-02 |
| ADR-0006 | 执行：host 通过 `ctx.subprocess` 拉起 runner 子进程，`ctx.jobs` 后台任务 + SSE 进度 | 隔离崩溃；取消/超时可控；与 UI 解耦 | Accepted（接口调试改由 ADR-0014 在 host 内 fetch；子进程保留给 M3 Web 执行） | 2026-12-02 |
| ADR-0007 | 靶场：`examples/target` 自建 Node 单进程电商 API + 极简 Web，一键启动 | 零外部依赖、可故意造缺陷、可复现 | Accepted | 2026-12-02 |
| ADR-0008 | 接口场景：用例节点流（前置→主接口→后置，串行），不做通用编排 | 覆盖主流接口用例形态；分支/循环推迟 v1.2 | Accepted | 2026-12-02 |
| ADR-0009 | 文档与仓库规范：docs 分区 + ADR + roadmap 登记推迟项 + Conventional Commits；GitHub 仓库 `koco-co/dsh-qa-suite`（private，后续可转 public） | 防止资料乱放与推迟功能丢失；便于后续开源 | Accepted | 2026-12-02 |
| ADR-0010 | 验收：两条端到端闭环 + 16 页工作台 + 3 个视频场景的可见能力 | 以可演示、可复现为验收口径 | Accepted | 2026-12-02 |
| ADR-0011 | AI 产出写入门控：一律先 draft，人工确认后生效；禁止 AI 覆盖已确认资产 | 防止 AI 幻觉污染资产；保持可追溯 | Accepted（Round 3 确认） | 2026-12-02 |
| ADR-0012 | 密钥与接口鉴权：密钥只存 DSH credentials 引用；自定义路由仅 127.0.0.1 + 本机令牌 | 无内建鉴权；密钥不得落库/落日志 | Accepted（Round 3 确认） | 2026-12-02 |
| ADR-0013 | M0 用纯 JS 直出版本（无构建链）；M1 起引入 TS 构建到 `dist/` | 最快验证安装/槽位/存储/路由链路；避免 M0 就搭构建脚手架 | Accepted | 2026-12-02 |
| ADR-0014 | M2 接口执行器在 host 内 `fetch` 同步执行（超时/上限/5 断言/提取），仅回环地址；不做队列/SSE；runner 子进程只留给 M3 Web 执行 | 接口调试需要低延迟与变量链，子进程/队列在 M2 是过度设计；回环限制闭合本地安全红线 | Accepted | 2026-12-02 |
| ADR-0015 | 信息架构复刻视频：7 个平级 `sidebar.panellist` 模块入口（项目测试管理 / 接口自动化测试 / web自动化测试 / APP自动化测试 / 性能测试 / 数据库测试 / 缺陷管理）+ 模块内二级导航，取代原「AI 测试平台」单入口 + 顶部页签 | 用户明确要求先复刻视频插件功能与文案，模块名沿用视频通俗叫法；单入口页签与视频结构差异大，不利于对照复刻 | Accepted（用户指令 m00781） | 2026-12-02 |
| ADR-0016 | 节点流执行语义：串行步骤（request/wait）、变量在步骤间传递、遇到首个失败即停、整体 passed/failed/error，逐节点结果写 `Run.steps[]` | 与视频演示的「前置→主接口→后置」串行用例一致；失败即停避免后续步骤基于错误状态继续跑；v1 不做分支/循环 | Accepted（执行器/API/节点流页面已实现） | 2026-12-02 |

## 模板（新增大决策时复制）

```markdown
### ADR-00XX <标题>

- 状态：Proposed / Accepted / Superseded by ADR-00YY
- 日期：YYYY-MM-DD
- 背景：<为什么需要决定，事实与约束>
- 决策：<一句话>
- 备选：<选项 A/B/C 及被放弃原因>
- 后果：<正面/负面/需要跟进的事>
```
