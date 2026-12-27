# Tasks

## 1. 版本准备和触发

- [x] 1.1 添加手动 Publish release 入口及候选标签上的发布入口，按输入准备版本提交并使用正常 Git 推送。验证普通分支、PR、无效版本、已存在标签、版本不一致与并发更新的行为。候选标签的工作流 SHA 与实际检出提交一致。
- [x] 1.2 更新中英文验证指南，写清手动入口、版本号、发行说明、是否发 npm、首次授权和候选身份。核对命令与仓库真实文件。

## 2. 复用现有打包验收

- [x] 2.1 扩展 native-package.yml 的可复用入口，在指定候选提交上执行两个原生包及四平台 npm 验收。检查 GitHub Actions 语法，并覆盖日常 push / PR 和可复用调用。
- [x] 2.2 将 npm-pack 生成的归档摘要传给四个平台，在使用现行安装验收前比对真实文件。增加针对错误版本、错误 SHA、缺失附件和摘要不匹配的定向测试。

## 3. GitHub Release 与 npm 发布

- [x] 3.1 处理 GitHub 草稿、英文说明、附件上传与读回校验，通过后公开。以受控接口响应验证首发、网络中断、部分附件、已有匹配和已有冲突，并核对稳定版与预发行。
- [x] 3.2 使用候选标签上的 npm Trusted Publishing 身份发布已验收的同一 tarball。检查 workflow 权限与官方 npm 版本要求；受控验证 npm 未选择、EOTP/ENEEDAUTH、202 处理中、版本可读及完整 registry 摘要校验。
- [x] 3.3 提供已公开 GitHub Release 的 npm 续发路径。测试已有一致产物的幂等确认、标签冲突、npm 中断后的续接，并在双语维护指南说明实际处理。

## 4. 集成验证

- [x] 4.1 执行工作流语法检查、所增自动化定向测试、适用的 package 既有回归和 OpenSpec 严格校验，验证发布过程中未使用未验收归档。
- [x] 4.2 在独立候选或演练输入上检查普通 CI 无公开写入，并核对准备入口、候选 run、三个附件和两个渠道的失败状态可定位。

## 验证记录

- Node 24.2.0、pnpm 10.29.2，所有三个 GitHub Actions 工作流通过 Actionlint 1.7.12 校验。14 项现有 OpenSpec 规格及本变更严格校验通过。
- pnpm typecheck、pnpm build 通过。release-prepare、release-publication、release-workflows、npm-cli、git-execution、git-cli 共六个测试文件、43 项通过。
- 临时 bare Git 仓库完成候选版本提交、原子推送、标签复用、并发更新拒绝及限定标签的模拟 workflow dispatch。受控 GitHub/npm 响应验证草稿续传、七个实际验收 Job 的归属、摘要冲突、较新渠道版本保护、明确拒绝及处理中续接。
- 只读复核既有 v0.8.0 的三个正式 CI 归档及公开 npm 版本。实际 npm 下载包与 GitHub 附件 SHA-256 一致，为 0b4477586c76b38a1fb9be0d1a3073b24ddf9c9f47c5538c1bf1ae4b8428b8f9，历史 CI 49995665588 的七项验收通过。新程序的真实 GitHub API 读取、归档 manifest 和 registry 字节校验正常。
- 本轮使用临时 Git 仓库、受控发布接口及已有公开发行物进行验证。新工作流首次实际触发和 npm OIDC 绑定属于后续真实发布验收。

### 验证反馈后的修复

- gh workflow run --json 的输入按字符串传递，包括 publish_npm。临时 Git/gh 夹具按真实 CLI 的字符串契约校验 true 和 false，并核对派发 ref。
- GitHub 草稿在公开前重新读回标签、记录和所有附件。模拟最后一次检查之后附件被移除、摘要改变或记录被修改，均保持草稿未公开。
- npm 续发同时核对每次历史 Job 里的提交步骤。intent Artifact 缺失时，已开始的历史提交没有明确拒绝记录即按结果未确认处理；排除本次尚未进入提交的步骤。
- 重新执行 6 个定向测试文件，49 项通过。三个 GitHub Actions 工作流 Actionlint 1.7.12、pnpm typecheck、pnpm build、14 项正式规范及本变更 OpenSpec 严格校验通过。

### 首次实际发布（v0.9.0）

- 发布准备 [run 50297781271](https://github.com/pphboy/pidone/actions/runs/50297781271) 成功，自动创建版本提交 `e1217ca951aac674e9c3dccf1539968abab83ac6`、标签 `v0.9.0` 并派发候选发布。
- 候选发布 [run 50297838953](https://github.com/pphboy/pidone/actions/runs/50297838953) 成功，七项打包及安装验收、GitHub Release 和 npm 发布 Job 全部通过。
- [GitHub Release v0.9.0](https://github.com/pphboy/pidone/releases/tag/v0.9.0) 已公开，两个原生包及 npm tarball 的归档归属与摘要通过读回验证。
- npm Trusted Publishing 首次实际发布成功，registry 的 `latest` 指向 `0.9.0`。实际下载的 npm tarball 与 GitHub 附件摘要一致，SHA-256 为 `066b312b807b7a107d2f7dd0964900c1228091565a35a2fdb21d62dffe271532`。
- 发布前全量测试发现四项旧测试夹具与当前模型 ID、会话命名契约不一致。修复后 harness-benchmark 和 model-runtime 两个完整测试文件分别 44 项、34 项通过，相关浏览器用例共 13 项通过。修复后未重新运行全部单元测试。

## Workflow follow-up

- 候选完成后合并维护工作流，在 npm 包设置一次性信任 publish-npm.yml 并允许 npm publish。
- 由维护者明确指定下一次实际发行版本，触发真实 GitHub/npm 发布并检查本版 GitHub Release、npm dist-tag 及公开下载包的摘要。两种渠道的状态均应准确显示。
- 根据实际验收记录同步及归档本变更。完整实际发布记录与本地受控演练分别说明。
