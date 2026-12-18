# Spec Delta

## ADDED Requirements

### Requirement: Task Skill selections use the current project library without changing assignments

用户 SHALL 能为本次 TaskLead 或 Worker 增减当前项目允许的全局库和本项目专属 Skills，即使相应项目角色原来未勾选。服务端 MUST 按实际稳定 ID、范围、来源有效性和同角色同原生名称至多一份的约束校验。共享方案只接受自管全局项及明确加载的全局外部项。任务选择、保存方案和创建任务均 MUST NOT 写入项目角色分配、全局加载或原始目录。

#### Scenario: Choose locally without changing settings
- **WHEN** 用户给本次 TaskLead 增选一个可用的本项目 Skill，给本次 Worker 增选一个尚未分配但已加载的全局 Skill，并移除一项默认分配
- **THEN** 只有本任务相应角色的清单变化，项目与全局设置保持原状；新的默认提案仍从项目分配开始

#### Scenario: Refuse a forged scope or a duplicate native name
- **WHEN** 直接请求把项目资源写入共享方案，把另一个项目或未全局加载的外部资源交给任务，或在同一角色选择两个原生名称相同的资源
- **THEN** 拒绝本次不合法保存或创建，不采信客户端声明的范围、名称或路径，不隐式替换或合并两个来源
- **AND** 方案与目标项目专属项重名时可看到冲突并手动保留其中一份；不同角色可各自选不同来源

### Requirement: A saved selection is not a permanent grant or a copy of Skill contents

每次接受新的空闲调用时 SHALL 用本任务选择在原归属范围内重新校验身份、可用性和当前内容，沿用已有调用期保护。项目角色分配变化不等于资源失效。已删除、取消全局加载或越界的资源 MUST NOT 继续进入新索引或按同名资源替补，实际问题须在该任务中向用户明确提示。普通按需清单保留其余有效项；显式引用或委派指定不可用项时拒绝该请求并指出该项。

#### Scenario: Change the assignment, then unload the resource
- **WHEN** Worker 所选 A 被从项目默认分配中取消，但仍在全局库；之后全局取消加载 A
- **THEN** 仅取消项目分配时该任务仍可用 A；取消全局加载后不切换进行中的调用或已接受续接，之后新调用提示 A 不可用并排除 A，不撤销任务已保存的选择
- **AND** 重新加载同一有效身份后下一次新调用可使用它，另一份同名资源不能恢复旧引用

#### Scenario: Update files between calls
- **WHEN** 任务暂停期间更新了已选 Skill 的说明，未改变其身份和归属，随后用户恢复任务
- **THEN** 后续调用使用当前有效内容，活跃使用保护及外部目录读取校验仍有效，任务未另存一份文件或长期占用资源
