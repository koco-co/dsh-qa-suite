# Android 运行环境探测与引导安装

> 状态：现行（v1.19 #108）｜更新日期：2026-12-05

APP 自动化的「环境与模拟」页通过「运行环境能力」面板展示本机 Android 工具链的真实状态，并在缺失时提供官方命令行工具的一键引导安装。本文说明探测顺序、安装流程、接口契约与故障排查方式。

## 1. 适用范围

- 覆盖：JDK 探测与选择、Android SDK 根目录、`cmdline-tools`（`sdkmanager` / `avdmanager`）、`platform-tools`（`adb`）、`emulator`、`scrcpy`。
- 不覆盖：Android Studio 的完整安装、内置 JDK、系统镜像下载与 AVD 生命周期（分别由 #109–#111 承接）、真机投屏与触控（#43）。
- 安装的 SDK 由插件自管于 `~/.cache/dsh-qa-suite/android-sdk`，不写入系统目录，也不需要 `sudo`。

## 2. 探测顺序

### JDK

1. 环境变量 `JAVA_HOME`
2. 插件设置中保存的 `javaPath`（「安装指引」抽屉可一键切换）
3. Homebrew keg-only JDK：`/opt/homebrew/opt/openjdk*` 与 `/usr/local/opt/openjdk*`（取最高版本）
4. `/Library/Java/JavaVirtualMachines/*/Contents/Home`
5. `PATH` 中的 `java`

执行 `java -version` 解析主版本；低于 17 视为不兼容（`emulator` 与新版 `sdkmanager` 要求 JDK 17+）。兼容的候选优先、同兼容性下版本高者优先。macOS 系统自带的 `java` 1.8 通常会被识别为不兼容，页面会列出本机 Homebrew JDK 候选并支持一键切换。

### Android SDK 根目录

1. `QA_ANDROID_SDK_ROOT`
2. `ANDROID_HOME`
3. `ANDROID_SDK_ROOT`
4. 插件设置中保存的 `androidSdkRoot`
5. `~/Library/Android/sdk`（Android Studio 默认位置）
6. 插件自管目录 `~/.cache/dsh-qa-suite/android-sdk`

优先选择已含 `cmdline-tools/*/bin/sdkmanager` 的目录；否则选择已存在的目录；都不存在时由插件自管目录承接。探测结果会标注来源（环境变量 / 插件设置 / Android Studio / 插件自管），安装完成后仍显示「插件自管」。

## 3. 引导安装流程

用户在页面勾选「已阅读并同意 Android SDK 许可协议」后才能开始安装。宿主按 6 个阶段执行，页面抽屉实时展示阶段、百分比与日志，可随时取消：

| 阶段 | 内容 |
|---|---|
| 检查本机 Java 与 SDK 目录 | 校验 JDK 兼容性与磁盘余量（≥ 2 GB），确定 SDK 根目录 |
| 下载 Android 命令行工具 | 读取 `https://dl.google.com/android/repository/repository2-3.xml` 取最新 `commandlinetools-mac-<build>_latest.zip`，失败时回退内置常量地址；流式写入插件下载目录 |
| 解压并校验 cmdline-tools | 解压到 `<sdk>/cmdline-tools/latest` 并校验 `bin/sdkmanager` |
| 接受 Android SDK 许可 | 向 `sdkmanager --licenses` 写入确认（仅此前用户已勾选许可时） |
| 安装 platform-tools 与 emulator | `sdkmanager --sdk_root=<sdk> platform-tools emulator`，逐行解析进度 |
| 校验并保存运行环境配置 | 复核 `sdkmanager` / `adb` / `emulator` 并写入插件设置 |

安装命令的 `JAVA_HOME` 指向探测到的兼容 JDK；所有命令行参数固定、资源 ID 白名单校验，不接受任意用户输入拼接。

## 4. 接口契约

所有接口仅监听 `127.0.0.1` 并强制校验 `X-QA-Token`（与其他 `/qa/api/*` 一致）。

| 方法与路径 | 说明 |
|---|---|
| `GET /qa/api/android/toolchain` | 同步探测并返回 `{ ok, toolchain }`：平台、架构、JDK 候选、SDK 组件、scrcpy、磁盘余量、许可时间、中文提示 |
| `POST /qa/api/android/toolchain/preferences` | 保存 `javaPath` / `androidSdkRoot`（仅接受绝对路径，路径必须存在且包含 `bin/sdkmanager`） |
| `POST /qa/api/android/sdk/bootstrap` | 启动安装任务，`{ acceptLicense: true, javaPath?, sdkRoot? }`，返回 `202 { ok, job }`；未确认许可、JDK 不兼容、磁盘不足或已就绪时返回 422，已有任务进行中返回 409 |
| `GET /qa/api/android/jobs/:id` | 查询任务：`status`（pending / running / succeeded / failed / canceled）、`stage`、`percent`、`message`、`logs`（最多 400 行）、`stages`、`result` |
| `POST /qa/api/android/jobs/:id/cancel` | 取消任务并清理本次安装产生的半成品 `cmdline-tools/latest` 与下载临时文件 |

任务记录保存在宿主内存（最多 20 条，重启后过期），SDK 配置与许可时间持久化在全局 `settings` 表 key `android-toolchain` 中，随 DSH storageDomain 保存。

## 5. 安全边界

- 不引入原生编译模块，全部通过子进程调用官方 `sdkmanager` 与系统 `unzip`/`ditto`。
- 下载地址固定为 Google 官方域名，文件名与资源 ID 经白名单正则校验。
- 不在仓库、日志或页面中出现密钥材料；Android SDK 安装本身不涉及凭据。
- 取消与失败时清理半成品，避免留下不可用的 `cmdline-tools/latest`。

## 6. 故障排查

| 现象 | 处理 |
|---|---|
| 页面提示「未检测到 Java」或「版本过低」 | 安装 JDK 17+（如 `brew install openjdk@21`），在「安装指引」中选择候选 JDK |
| 下载失败 | 检查本机网络与代理；可先手动配置 `ANDROID_HOME` 复用已有 SDK 后刷新 |
| 安装成功但页面仍显示缺失 | 点击面板「刷新」重新探测；检查 SDK 根目录是否被其他任务占用 |
| `emulator` 无法启动（后续 #111） | 确认 `kern.hv_support`（Apple Silicon 需开启虚拟化）与 AVD 系统镜像架构匹配 |

安装完成后 `~/.cache/dsh-qa-suite/android-sdk` 内应包含 `cmdline-tools/latest/bin/sdkmanager`、`platform-tools/adb` 与 `emulator/emulator`；`~/.cache/dsh-qa-suite/downloads` 存放下载的压缩包缓存。
