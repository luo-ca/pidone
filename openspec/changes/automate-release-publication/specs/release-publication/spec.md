# Spec Delta

## Purpose

为 PiDone 维护者提供可重复执行的 GitHub Release 与 npm 公开发布流程，将指定版本、实际源码提交、跨平台验收及发布附件关联起来，并在网络、权限或局部发布失败后保留可核实的续接依据。

## ADDED Requirements

### Requirement: Publication starts from an explicit version request

维护者 SHALL 能在 GitHub Actions 显式选择发行版本和是否同步 npm。日常分支推送与拉取请求继续执行打包检查。发布流程 SHALL 将请求绑定到被选定的 main 提交和对应版本清单，禁止自动移动已有发布标签。

#### Scenario: Start a new version
- **WHEN** 维护者在 main 上主动输入尚未发行的合法版本并运行发布
- **THEN** 工作流更新必要的版本记录，将候选标签绑定到实际 SHA，并在该版本身份下构建和发布
- **AND** main 在准备版本时被其他提交推进且无法正常推送时，报告冲突并保留现场

#### Scenario: Ordinary CI event
- **WHEN** 用户推送普通分支提交或发起拉取请求
- **THEN** 只执行现有适用的构建与验收，GitHub Release 和 npm registry 不发生写入

#### Scenario: Version already exists
- **WHEN** 维护者再次发起已有版本
- **THEN** 核对已公开的标签、候选提交和附件，按实际缺项收尾
- **AND** 不移动标签、不覆盖已公开附件，也不重新构建已发布版本

### Requirement: Release attachments come from the qualified candidate

GitHub Release MUST 使用与候选版本及 SHA 匹配，并已通过对应平台验收的 Linux x64、Windows x64 和 npm 三个归档。npm 归档 SHALL 满足 npm-distribution 指定的四平台同一归档验收要求。工作流 SHALL 对上传前后的文件摘要进行核对，保留用于追溯的 CI 记录。

#### Scenario: Publish verified artifacts
- **WHEN** 候选提交对应的两个原生验收和四平台 npm 验收全部通过
- **THEN** 仅把该批次的三个归档上传到绑定同一提交的 Release，并核对附件名、版本和 SHA-256
- **AND** 发布说明链接对应验收记录和版本变更

#### Scenario: Candidate or verification does not match
- **WHEN** 检查失败、归档缺失、摘要不同、版本或 Git 提交不匹配
- **THEN** 停止不符合条件的公开发布，指出具体缺项
- **AND** 已有的有效公开版本仍可正常获取

### Requirement: GitHub publishes a complete release

GitHub Release SHALL 在目标标签、发布说明、三个附件均核对有效后公开。稳定版本采用正式 Release，明确的预发行版本采用 prerelease。维护者提供发布说明时 SHALL 使用该文本，缺省时可从实际提交生成英文概要。

#### Scenario: Release ready
- **WHEN** 已验证的草稿附件齐全且摘要一致
- **THEN** 公开该 Release 并记录其 URL、标签及源码提交

#### Scenario: Draft upload interrupted
- **WHEN** 上传过程中网络中断或已有同名附件
- **THEN** 复核当前草稿及本次产物，续传缺失文件或明确处理摘要冲突
- **AND** 未核对完整之前不公开草稿

### Requirement: npm publishes the same authorized archive

选中同步 npm 时，工作流 SHALL 使用维护者在 npm Trusted Publishing 中授权的 GitHub Actions 身份和已核对的 Release tarball。稳定版默认发布到 latest，预发行默认发布到 next。系统 SHALL 等到公开 registry 可读后核对版本、dist.integrity、下载文件 SHA-256 与相应标签。

#### Scenario: Publish using trusted GitHub identity
- **WHEN** GitHub Release 已公开、同步 npm 已被选择、且 npm 信任配置有效
- **THEN** 从该 Release 的 npm 归档发起发布，公开 registry 所提供的 tarball 与 GitHub 附件字节一致

#### Scenario: npm publication not selected
- **WHEN** 维护者运行只发布 GitHub 的流程
- **THEN** GitHub Release 可正常完成，npm 发布阶段跳过

#### Scenario: Registry is processing the publish
- **WHEN** npm 接受发布请求，但公开 registry 尚未列出版本或新标签
- **THEN** 工作流在限定时间内等待并重读公开状态，报告处理中或已验证发布
- **AND** 未确认发布结果期间避免盲目再次提交

### Requirement: Partial publication can resume

工作流 SHALL 在 GitHub 与 npm 分别记录已确认的发布状态，并允许显式重试此前未完成的阶段。已公开的版本以正式标签、验收记录和附件摘要为依据，现有公开资产不得因续发被替换。

#### Scenario: GitHub succeeded but npm failed
- **WHEN** GitHub 已公开，npm 因权限、网络或服务问题未完成
- **THEN** 保留 GitHub 发布，报告 npm 的缺项及续发入口
- **AND** 续发时复用已验收的同一 tarball

#### Scenario: A repeat observes a fully published version
- **WHEN** GitHub 和 npm 已有同版且摘要一致的产物和预期标签
- **THEN** 报告发布已完成，不创建重复版本

#### Scenario: Existing version conflicts
- **WHEN** 已有标签或任一渠道公开同版文件的身份、提交或摘要不同
- **THEN** 报告实际冲突并停止该版本的自动写入
