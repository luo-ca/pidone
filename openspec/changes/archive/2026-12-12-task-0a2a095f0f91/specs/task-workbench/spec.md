# Spec Delta

## ADDED Requirements

### Requirement: Chat session picker copies the session ID from each row

Chat 会话列表的 Main 和 Task 每行 SHALL 常驻轻量的独立复制图标，支持鼠标、触屏和键盘，并提供符合界面语言的可访问名称和可见键盘焦点。复制 SHALL 仅写入该行的完整 `S-…`，不切换会话、不关闭列表，不改变分类、搜索、滚动位置或草稿。列表上方 MUST NOT 显示复制相关提示；成功 SHALL 仅在对应行短暂显示勾并提供非视觉播报；失败 SHALL 在列表下方提供本地化重试提示，并允许使用同一按钮重试。

#### Scenario: Copy the exact ID of a Main or Task conversation
- **WHEN** 用户对当前或未选中的 Main 或 Task 行使用复制按钮，且剪贴板写入成功
- **THEN** 剪贴板内容恰为该行完整的会话 ID，不含任务 ID、名称或链接
- **AND** 对应行短暂显示勾并播报成功，原对话、草稿、分类、搜索和滚动位置不变，列表保持打开

#### Scenario: Retry when clipboard writing fails
- **WHEN** 用户激活复制按钮，但剪贴板不可用或写入被拒绝
- **THEN** 列表下方提示复制失败并可重试，不显示成功勾，也不切换会话或关闭列表
- **AND** 用户可用同一按钮再次尝试复制

#### Scenario: Keep the compact row usable
- **WHEN** 用户在桌面或窄栏浏览含长标题的会话列表，并悬停或键盘聚焦复制按钮
- **THEN** 列表上方不显示复制提示，标题仍单行省略，时间、当前标记、回复状态和复制入口保持可用，不发生横向溢出
- **AND** 激活行的会话打开区域仍按既有方式进入会话
