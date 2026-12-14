# Design

## Context

现有 npm 打包任务在 Linux x64 构建一次，Windows x64 和 Linux x64 下载同一个归档验收。发行清单由 `scripts/package-npm.mjs` 生成，`pidone` 直接进入现有 CLI。系统 Git 的版本检查在服务启动前执行，已安装的 PiDone 使用本机用户数据目录。

临时分支曾用同一个 macOS 候选包在 macOS 15.8.3 的 Intel 和 Apple Silicon 上通过 Node.js 24 的空缓存验收。这份证据覆盖两种 Mac，正式发行的四组合成品仍需重新验收。[macOS 验收](https://github.com/pphboy/pidone/actions/runs/49256947179)

## Goals / Non-Goals

本设计沿用一个 npm 包、一个命令和现有服务端运行路径。支持范围由 [npm 发行规格](specs/npm-distribution/spec.md) 定义。

Windows 和 Linux 的原生归档使用独立的现有打包流程。macOS 原生归档、DMG、签名以及 Windows 和 Linux 的新增架构属于独立交付项。

## Decisions

### 单一 npm 成品

在发行清单中允许 `linux`、`win32`、`darwin` 及 `x64`、`arm64`。复用现有的单次应用构建、锁定依赖、`npm-shrinkwrap.json` 和包文件清单检查。npm 继续在目标系统上安装与 Node.js 运行架构匹配的依赖。独立架构包会增加包名、发布流程和版本协调成本，而两种 Mac 的验证已表明应用主体可使用同一归档。[npm 平台字段](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#os)

### 在 npm 启动入口校验实际组合

npm 独立比较 `os` 与 `cpu`，因此上述声明也允许 Linux arm64 和 Windows arm64 尝试安装。用一个随 npm 包交付的轻量入口承接公开的 `pidone` bin，在加载服务 CLI 前按 `process.platform` 与 `process.arch` 校验四个明确支持的组合。发行清单与启动校验取自同一份支持矩阵。遇到未支持组合时输出当前组合和支持范围，再以非零状态退出。

校验通过后在同一 Node.js 进程加载现有 CLI，保留参数、信号处理、系统 Git 校验和本机数据路径。npm 专用入口使源码启动与原生归档继续直接使用服务 CLI。安装阶段只能应用 npm 自身的字段和依赖规则。对于已经成功安装到额外组合的情况，诊断由 PiDone 启动入口提供。

### 在现有工作流增加两个 npm 验收环境

保留 Linux 上的单次打包任务，扩展 `npm-install` 矩阵并在每个任务核对实际系统和 Node.js 架构。

| 系统与架构 | GitHub Actions runner |
| --- | --- |
| Linux x64 | `ubuntu-22.04` |
| Windows x64 | `windows-2022` |
| macOS Intel x64 | `macos-15-intel` |
| macOS Apple Silicon arm64 | `macos-15` |

四个任务下载同一个 npm artifact，并继续执行 `node scripts/verify-package.mjs <tarball> --npm`。验收从包的真实 bin 入口覆盖默认启动、帮助、替代端口、停止、网页、SQLite、项目登记及重启读取。现有受控 SDK 检查继续验证宿主 Git 及锁定的 OpenSpec。每个任务记录 runner 的实际系统、Node.js 架构和包摘要。未支持组合的启动诊断用定向回归覆盖。

## Risks / Trade-offs

- npm 接受某个组合不等于该组合能完成依赖安装。Linux 和 Windows 的 arm64 只在依赖安装成功并进入 CLI 后收到 PiDone 的平台诊断。
- Git 版本取决于用户的 PATH。保留 Git 2.43.0 的检查和诊断，并在中英文 README 清楚标注。macOS 15.8.3 是实测版本，最低支持的 macOS 版本遵循 Node.js 24 和运行依赖的环境要求。
- Intel 试验中，自动会话标题的独立模型请求曾与受控 SDK 验收的对话阶段交错。复用试验中已验证的固定测试会话名称，让验收保持可重复。该处理只用于验收会话。

## Migration Plan

四种环境都通过后，保留一致的 SHA-256 和对应的工作流证据。获得发布授权后，将该归档作为新的 npm 版本发布，再从公开 registry 核对 `latest` 和默认启动命令。已有项目在新版本下继续从同一个用户数据目录加载。需要回退 npm 默认版本时，`latest` 可指向上一个已验收版本。
