## MODIFIED Requirements

### Requirement: Skills are durable project directory resources

系统 SHALL 为同一机器同一系统用户维护一个独立于 Pi CLI 的 PiDone 全局 Skill 库。一个 Skill SHALL 包含根目录 SKILL.md 及其支持文件，保留内部相对路径与文件内容；references、scripts、assets 等子目录 SHALL 属于同一个 Skill。全局库 SHALL 独立于各角色的选择，创建或导入 MUST NOT 自动分配给任何角色。保存的目录、文件及使用关系 SHALL 在刷新和正常重启后恢复，不同数据目录的 PiDone 项目共享同一安装。全局库操作 SHALL 不依赖项目且不返回项目私有选择、指令或迁移警告。

#### Scenario: Reopen a complete Skill after restart
- **WHEN** 用户保存包含 SKILL.md、references/guide.md 和 assets 中原文件的 Skill，随后正常重启
- **THEN** 全局库恢复同一 Skill、内部层级和原文件，角色仍只引用此前明确选择的 Skills

#### Scenario: Add a resource before any Agent selects it
- **WHEN** 用户新建或导入一个有效 Skill
- **THEN** 该 Skill 进入全局库，三个角色原有选择均不改变

#### Scenario: Manage the library without a project
- **WHEN** 用户从首页列出、新建、导入、读取、编辑或删除全局 Skill 库中的资源
- **THEN** 不需登记或打开项目，仍按现有本机访问、路径、版本、活动引用与删除校验操作同一份安装库
- **AND** 操作不启动或迁移任何项目，之后从项目的全局设置可重读已提交结果，项目角色选择与指令仍按当前项目验证归属
