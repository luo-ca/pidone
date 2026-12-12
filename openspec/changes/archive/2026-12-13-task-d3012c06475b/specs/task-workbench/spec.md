## MODIFIED Requirements

### Requirement: Chat session picker copies the session ID from each row

Chat 会话列表的 Main 和 Task 每行 SHALL 提供独立的纯图标复制按钮，支持鼠标、触屏和键盘，提供本地化可访问名称和可见键盘焦点。支持悬停时图标 SHALL 默认隐藏，在对应行悬停或复制按钮键盘聚焦时显示；无悬停设备 SHALL 常驻显示。复制 SHALL 仅写入该行完整 `S-…`，不切换会话、不关闭列表，不改变分类、搜索、滚动位置或草稿。列表上方 MUST NOT 显示复制相关提示；成功 SHALL 仅在对应行短暂显示勾并非视觉播报；失败 SHALL 在列表下方提供本地化提示，并允许用同一按钮重试。

#### Scenario: Reveal only the hovered or keyboard-focused action
- **GIVEN** 设备支持鼠标悬停，列表未显示复制成功反馈
- **WHEN** 鼠标悬停某行，或键盘聚焦该行的复制按钮
- **THEN** 该行行尾显示复制图标，不显示文字；键盘聚焦时有可见焦点框
- **AND** 其他未悬停且复制按钮未聚焦的行不显示图标；离开对应行且复制按钮未键盘聚焦时恢复隐藏

#### Scenario: Keep the action directly available on touch
- **WHEN** 用户在无悬停能力的触屏设备浏览会话列表
- **THEN** 行尾复制图标常驻，一次点按即可发起复制，无需先打开会话或唤出菜单

#### Scenario: Copy the exact ID of a Main or Task conversation
- **WHEN** 用户对当前或未选中的 Main 或 Task 行使用复制按钮，且剪贴板写入成功
- **THEN** 剪贴板内容恰为该行完整的会话 ID，不含任务 ID、名称或链接
- **AND** 对应行短暂显示勾并播报成功，原对话、草稿、分类、搜索和滚动位置不变，列表保持打开

#### Scenario: Retry when clipboard writing fails
- **WHEN** 用户激活复制按钮，但剪贴板不可用或写入被拒绝
- **THEN** 列表下方提示复制失败并可重试，不显示成功勾，也不切换会话或关闭列表
- **AND** 用户可用同一按钮再次尝试复制

#### Scenario: Keep the compact row usable
- **WHEN** 用户在桌面或窄栏浏览含长标题的会话列表，复制图标因指针或键盘操作显示或收起
- **THEN** 列表上方不显示复制提示，标题仍单行省略，标题、时间、当前标记和回复状态不跳位或产生横向溢出
- **AND** 激活行的会话打开区域仍按既有方式进入会话
