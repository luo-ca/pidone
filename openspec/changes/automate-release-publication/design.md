# Design

## Context

现行 native-package.yml 包含 npm-pack、四平台 npm-install 和两平台 native 验收。scripts/package-npm.mjs 生成带 shrinkwrap 的公开包，scripts/verify-package.mjs 输出各运行环境及实际归档的 SHA-256。公开 npm 包和源码根目录的 private package 是不同的安装入口。

过去的 0.7.0、0.8.0 发布通过现有 CI，手工核对后上传到 GitHub，再发布完全相同的 npm tarball。最新一次普通 README 更新的 CI 因 macOS 验收取消而未全绿，因此发布应关联明确候选并独立判断全部实际结果。

## Goals / Non-Goals

- 让维护者只输入一次发行版本，之后可以从 GitHub Actions 追踪版本准备、验收、GitHub 和 npm 发布状态。
- 保留单次构建的 npm tarball 和实际平台检查证据，支持已发行 GitHub 版本的 npm 单独续发。
- 本变更沿用产品运行时、现有打包脚本、支持矩阵及验收门槛。官网在独立仓库部署，本次先保持独立。

## Decisions

### 1. 显式启动，固定候选

新增 .github/workflows/prepare-release.yml，显示名 Publish release。使用 workflow_dispatch，输入 version、可选的 release_notes、publish_npm（默认 true）。版本号支持现有稳定版和预发行格式。维护者可用 gh workflow run 或 Actions 页面触发一次入口。

- 从 main 的已提交快照发起。没有对应发行时，由维护命令更新 package.json 的版本并创建版本提交，普通 Git 推送处理并发变更。将双语指南中的固定版本示例改成版本占位，避免以后每次附带修改历史证据。
- 将版本标签固定于候选提交，以上述 SHA 为本版身份。此时只有候选标签，公开 Release 在完整验收后建立。
- 入口使用 workflow_dispatch 触发新增 .github/workflows/publish-npm.yml，并将 ref 指向候选版本标签。让后续各 Job 的 GitHub ref、SHA、实际检出提交及 npm 发布身份一致，避免工作流开头创建版本提交后，可信发布的来源记录仍指向原提交。GitHub 明确支持 GITHUB_TOKEN 触发 workflow_dispatch。
- 如标签已存在，核对标签和 manifest 版本并沿用该候选。若已有同版公开 Release，走核对和续发路径。普通 push 和 pull_request 继续走只读打包流程。有权限的维护者也可直接从本版标签手动触发第二个工作流续发。

实现时保留初次入口与后续发布两段的 run URL。在候选准备、打包及发布 Job 中确认实际 SHA 一致。

### 2. 复用现有验收

令现有 native-package.yml 支持作为可复用工作流接收候选 SHA，并在现有推送、PR 场景保持默认的检出逻辑。发布工作流调用该流程，待所有矩阵任务完成后继续。

在 npm-pack 输出 tarball 摘要，并在四个 npm-install 环境下载后用对应摘要显式比较，再运行现有 verify-package.mjs。两个 native job 继续在各自平台构建和验收。产物文件名与归档 manifest 版本按已选版本核对。

每个发布批次保留候选 SHA、CI run URL、实际通过的七个 Job ID、三个文件名及摘要。Job ID 用于避免 rerun 执行状态遮盖原合格验收。使用 GitHub 附件摘要和实际文件摘要核对。确保验收证据与实际要发布的三个文件相匹配。

### 3. GitHub Release 与 npm 分步推进

GitHub job 需要 contents: write。创建绑定候选 SHA 的草稿，提供英文说明及验证链接，上传三个附件并读回核对摘要。齐全后公开，稳定版设为 latest，预发行设为 prerelease。

npm job 在本次选中同步 npm 且 GitHub 阶段成功时执行。仅该 job 需要 id-token: write。使用 GitHub-hosted runner、Node 24 及符合 OIDC 要求的 npm 版本，从已验证的 GitHub Release 下载同一 tarball，核对摘要，调用 npm publish，显式指定公开访问和 dist-tag。

维护者在 npm 包 Settings → Trusted publishing 新增 GitHub Actions 身份，填写 pphboy、pidone、publish-npm.yml，允许 npm publish。配置后在规定时间内完成首次发布，详见 [npm 官方说明](https://docs.npmjs.com/trusted-publishers/)。

英文 Release 说明优先使用维护者输入。缺省时根据上次公开版本至当前候选的第一父提交生成简短变更列表，过滤项目的机械验证及归档记录，提供完整 compare 链接。摘要发生冲突时依据公开记录核对，保留用户此前上传的说明和附件。

### 4. 可恢复的发布边界

| 已确认状态 | 允许的下一步 |
| --- | --- |
| 版本准备或 CI 尚未成功 | 重试相应检查 |
| CI 通过，草稿缺附件 | 用原批次合格归档补齐 |
| GitHub 已公开，npm 未选择或失败 | 选择续发 npm，复用同一附件 |
| npm 发起发布后正在处理 | 核对 registry 版本、标签、实际文件，等待结果 |
| 两渠道均已核对 | 报告成功，结束 |
| 任何已有公开内容与请求冲突 | 停止该版本的自动写入，显示实际冲突 |

同一 workflow 的失败 job 可按 GitHub 原有 rerun 机制复跑。独立续发入口根据已有正式标签、Release 记录、合格 CI 与附件摘要确认真实身份。在已有公开版本的情况下，优先下载和核对 Release 附件，避免重新生成可能不同的 npm shrinkwrap。公开 npm 已接受但暂未可读时，仅根据真实状态决定后续操作。

### 5. 授权和失败保护

日常 CI 使用现有 contents: read。版本准备与 GitHub 发布 job 才获得必要的仓库写权限；版本准备需要 actions: write 以发起候选标签上的工作流。仅 npm job 需要 OIDC 权限。公开发布由维护者手动触发，输入作为独立参数传给脚本，避免直接插入 shell 程序文本。保留候选版本、归档内容、旧标签及附件的核对和普通 Git 推送保护。

工作流选择可恢复的等待窗口处理 npm 异步发布，过期时输出版本、CI 链接与各渠道观察状态。npm job 在可能发送写入请求前持久化 intent Artifact，明确未提交或被拒绝时保留相应记录，其他不确定状态在续发时仅观察 registry。续发同时核对历史 Job 的提交步骤，即使 intent Artifact 丢失或过期，已有开始记录且无明确拒绝的请求也按未确认处理。发布流程串行执行；已有较新渠道版本时报告冲突，避免旧候选回退标签。网络下载失败时重试传输并核对摘要。

## Risks / Trade-offs

- GitHub Actions 的权限与 npm 可信身份需要在真实仓库和 npm 包侧配置。首次使用单独验收工作流身份，配置成功后再触发公开发布。
- CI 网络波动或 runner 取消。保留真实失败状态并复用可验证产物。
- npm 接受发布和 registry 公开之间存在间隔。限定时间等待，记录处理中状态，使用续发入口重新核对。
- 当前 main 可能在发布期间继续前进。候选 SHA 在准备后固定，普通推送失败时报告并发冲突。
- npm 和 GitHub Release 已成功公开同一版本时，后续修订使用新的版本号。续发复用原版本附件。

## Migration Plan

1. 完成工作流、相应验证脚本、受控测试和中英文文档。
2. 在本地和不写入公开发布目标的 CI 路径验证输入、同批摘要、权限和失败续接，进入主分支后完成 npm 一次性可信发布配置。
3. 选定下一次实际发行版本，主动触发工作流。用真实 GitHub Release、npm registry、附件 SHA-256 核对端到端效果。只有真实公开成功的记录才算发行验收。
