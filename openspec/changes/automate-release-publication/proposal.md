# Proposal

## Why

PiDone 现有 GitHub Actions 能构建两个原生包，并把同一 npm tarball 交给四个平台验收。实际发布还需要手工升级版本、等待 CI、下载并核对三个附件、建立 GitHub Release、再经历 npm 登录和发布验证；此前多次遇到下载中断和授权超时。

## What Changes

- 建立发布入口 `Publish release`。拟采用在 GitHub Actions 手动填写版本号的方式发起一次发布，沿用 main 上的现有版本提交方式，由工作流更新版本、固定候选提交，并复用现有打包验收。
- 三个产物通过本次对应提交的检查后，自动创建或补完 GitHub Release，核对附件 SHA-256，并提供英文发布说明及完整变更链接。
- 发布时可选择同步 npm，默认包含 npm。通过 npm Trusted Publishing（OIDC）授权工作流，发布同一份已经四平台验收且已上传 GitHub 的 tarball。稳定版使用 latest，预发行沿用 next。
- 发布状态可独立核验与恢复。网络中断、产物不一致、CI 失败或 npm 暂未公开时，记录具体状态，安全重试已授权的未完成步骤。
- 日常 push / PR 保留当前打包检查。官网有独立仓库与部署流程，本次先保持独立。

## Capabilities

### New Capabilities

- `release-publication`：维护者显式发起版本发布，自动核对候选、产物和各发布渠道状态，并使中断后的发布可以续接。

### Modified Capabilities

无。复用 `npm-distribution` 中同一归档四平台验收要求，以及现行原生包检查方法。

## Impact

- GitHub Actions 发布入口及现有原生打包工作流的复用接口。
- 版本维护、产物校验、GitHub Release 创建与 npm 发布的自动化步骤。
- 中英文验证指南、发布维护说明和定向自动化测试。
- npm 侧需要包维护者一次性在网页授权 GitHub 工作流。方案阶段仅准备流程设计，不触发真实发布。
