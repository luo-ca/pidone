# Spec Delta

## ADDED Requirements

### Requirement: Main shares actual files through ordinary replies

默认 Main 在需要把图片或文件直接给用户时 SHALL 通过当前会话的普通消息发送可用材料，而非只给本机路径。Main MUST 依据实际发件结果反馈，不把普通附件当成已验证交付、验收批准或任务目标采纳。

#### Scenario: Send the requested report alongside the screenshot
- **WHEN** 用户希望拿到本会话生成的报告和一张可分享的截图
- **THEN** Main 在同一条有正文的普通回复中附上两项材料，成功时不再重复发一条相同回复

#### Scenario: A requested file cannot be shared
- **WHEN** 发件因材料无效、超限、无权访问或原版不可用而失败
- **THEN** Main 说明实际问题，不把失败说成已发，不提供本机绝对路径充当下载地址，也不擅自改发其他版本

#### Scenario: Preserve distinct communication channels
- **WHEN** 需要发布交互原型、展示说明图或宣布已验证的正式交付
- **THEN** Main 仍使用对应的既有预览或交付流程，普通发件不替代这些操作
