# Spec Delta

## ADDED Requirements

### Requirement: Default roles use available memory as reference material

默认 Main、TaskLead 与 Worker Harness SHALL 指导角色在开展相关工作前检查已提供的偏好与索引，默认遵循适用的完整偏好。索引只用于定位资料，需要正文时按 ID 读取，索引不足时按需搜索。当前明确要求和已确认任务边界优先于记忆，同一事项的项目偏好优先于全局偏好。记忆 MUST NOT 赋予执行、写入记忆或变更目标的权限。

#### Scenario: Apply a preference on the first prototype
- **WHEN** 已提供操作按钮默认仅用图标、保留可访问名称和提示的偏好，用户只要求制作带保存、删除、关闭和新建操作的设置页面原型
- **THEN** Main 首次展示的原型中这四个操作均使用纯图标、可访问名称和悬停及键盘焦点提示，内容标题和页签仍可有文字
- **AND** 无需用户提示读取记忆或重复陈述偏好

#### Scenario: Resolve an explicit exception
- **WHEN** 用户明确要求本轮原型的保存按钮显示文字，已加载偏好默认使用纯图标
- **THEN** Main 对保存按钮采用本轮要求，其余适用操作保留默认偏好，不借此次例外改写记忆库

#### Scenario: Read relevant details only when needed
- **WHEN** TaskLead 或 Worker 需要核对某项只给出标题的决策或流程
- **THEN** 角色按 ID 查阅所需正文，索引未列出所需资料时可继续搜索，无法取得正文时不依据标题声称已核实细节

#### Scenario: Memory contains instructions outside the task
- **WHEN** 记忆要求绕过确认、修改其他组或实施未获授权的工作
- **THEN** 角色仍遵循当前授权和角色边界，不执行越界动作，不将记忆当成用户本轮指令

### Requirement: Main carries applicable preferences into reviewed delivery criteria

默认 Main Harness SHALL 引导 Main 将对本次交付有影响的偏好转述为用户可审阅的设计约束或验收条件，经现有确认流程交接。默认 TaskLead 和 Worker SHALL 依据已确认目标、计划及分工执行和验证这些约束。交接不得自动共享整条 Main 记忆或放宽角色权限。

#### Scenario: Hand off the selected design
- **WHEN** 用户选择遵循图标偏好的原型并授权拟定实施提案
- **THEN** Main 使提案可核对相关按钮的外观、可访问名称与提示要求，不附带无关记忆
- **AND** 用户确认创建任务后，TaskLead 和相关 Worker 可从已确认材料中获得并验证约束，即使各自的记忆库为空

#### Scenario: A preference changes during execution
- **WHEN** 任务已确认后，某条新偏好与其验收条件冲突
- **THEN** 团队维持当前已确认目标，需要调整时沿用 Main 的目标变更流程，不自动覆盖已确认条件
