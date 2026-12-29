# Spec Delta

## ADDED Requirements

### Requirement: Main sends a bounded set of materials in one ordinary message

系统 SHALL 允许 Main 在当前项目、当前 Main 会话的一条有非空正文的 `normal` 消息中混发本会话生成的文件、当前项目文件列表可见的文件和本会话发起 Task 的已发布验收材料。Server MUST 在确认发送前核实全部来源和实际内容，完整保存消息与有序材料，拒绝越权或无效输入。发件 MUST NOT 自动加入任务目标、更改验收决定或触发交付。

#### Scenario: One reply includes three sources
- **WHEN** Main 发送一份本会话生成的报告、一份可见项目文件和本会话关联任务的验收截图
- **THEN** 所属会话收到一条包含正文及三个有序条目的普通消息，刷新或正常重启后仍可找到同一条消息和材料
- **AND** 既有任务目标材料、任务状态和验收版本不变

#### Scenario: Reject an invalid set before publishing
- **WHEN** 一项超限、格式无效、无法读取或归属不符，或者发件未能完整保存
- **THEN** 不发布部分消息或成功结果，反馈具体原因，不暴露本机绝对路径

#### Scenario: Existing sender and message type restrictions still apply
- **WHEN** 调用者试图指定其他会话、使用空正文、以其他角色发送，或把材料附到提醒或完成消息
- **THEN** 拒绝该发件；无附件的既有普通消息、提醒和正式交付入口行为不变

### Requirement: Ordinary outbound files are scoped snapshots

Server SHALL 仅从本会话受管生成位置或当前项目文件列表允许的范围取得普通文件，按聊天现有 PNG、JPEG、WebP、UTF-8 文本及代码规则和附件限额校验，保存发送时内容。查看和下载 MUST 使用所属消息的副本，遵守既有项目、会话和访问来源校验，不接受任意本机路径。

#### Scenario: Source changes after publication
- **WHEN** 同名文件被覆盖、改名或移除后用户打开原消息
- **THEN** 可读取和下载的仍为原发送文件，文件名、大小和内容与发送时一致

#### Scenario: Reject out-of-scope reads
- **WHEN** 请求涉及绝对路径、目录越界、链接逃逸、项目列表不可见文件、其他会话生成位置，或从错误的项目、会话或访问来源读取消息附件
- **THEN** 服务端拒绝该操作，不提供文件内容或真实存储位置

### Requirement: Shared review materials stay bound to the exact published evidence

Server SHALL 仅允许分享当前项目中由本会话发起的 Task 已发布验收版本里的截图、录屏和报告。标识 MUST 精确绑定任务、验收版本及对应证据，遵守原验收材料可用性、完整性、大小和展示限制，不把验收材料重新上传为普通文件。普通发件 MUST NOT 暴露审核凭证或提供审批动作。

#### Scenario: A new revision does not replace earlier evidence
- **WHEN** 同一任务有更新的验收版本，用户查看并下载之前分享的材料
- **THEN** 只返回原版本中选定的证据，区分对比中的基线和本版；原件缺失或完整性不符时明确返回不可用，不回退到新版或同名文件

#### Scenario: Unrelated or mismatched evidence is refused
- **WHEN** 请求指向其他项目、其他会话发起的任务、未发布的材料或与指定版本不符的证据
- **THEN** 不接受该项用于发件，不通过消息读取入口返回对应材料
