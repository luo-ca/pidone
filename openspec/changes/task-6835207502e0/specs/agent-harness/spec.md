# Spec Delta

## MODIFIED Requirements

### Requirement: Roles select their own Harness package

系统 SHALL 为 Main、TaskLead 和 Worker 提供分别对应的默认 Harness package，并允许这三个角色选择各自主 Harness 来源。Harness SHALL 使用原生 Pi package 的本地、npm 和 Git 来源；主 Harness 与通用补充 packages SHALL 保持明确配置归属。所有 Worker SHALL 使用同一 Worker 角色的 Harness 与资源选择，实际分工由任务说明表达。选择一个角色的包 MUST NOT 将其他角色的常驻认知一起注入该 Agent。可用 Skills SHALL 服从该角色在当前项目对自管与可见外部资源的明确选择，包来源不自动扩大此清单。

#### Scenario: Create agents with different Harness packages
- **WHEN** Main、TaskLead 和 Worker 分别选择不同的有效 Harness package 并启动
- **THEN** 各角色使用自己的默认方法与独立会话，同项目创建的所有 Worker 使用 Worker 角色的 Harness
- **AND** 任一 Agent 不自动加载其他角色的 Harness 指令

#### Scenario: Keep supplemental resources when replacing a Harness
- **WHEN** 用户更换某角色的主 Harness，保留其补充 packages 和在当前项目已选择的全局 Skills
- **THEN** 新加载的 Agent 使用新 Harness，原有 extensions、提示模板和项目指令继续可用，Skills 仍限于该角色的项目选择
- **AND** 被替换的默认角色指令不与新 Harness 同时生效

### Requirement: Roles expose only their selected project Skills

Main、TaskLead、Worker SHALL 各自维护一份在当前项目所选的自管、已加载全局外部及本项目外部 Skills，只索引有效的明确角色选择，空选择 SHALL 表示没有额外可用 Skills。发现或全局加载 MUST NOT 自动授权角色，不设全局角色默认 Skills。所有 Worker SHALL 共用 Worker 角色的选择，MUST NOT 按代码编写、审查等分工建立 Worker 预设或在委派时选择另一套资源。未选择的用户、项目和包内 Skills MUST NOT 自动进入可用 Skill 清单。该范围 SHALL 限定资源发现，不将其表述为对完整文件工具的安全隔离。

#### Scenario: Workers share one selected set across assignments
- **WHEN** Worker 同时选择 implementation 和 code-review，TaskLead 分别安排编写代码与审查两个分工
- **THEN** 两个 Worker 拥有相同的所选可用 Skills，各自按任务决定读取内容，Main 和 TaskLead 的选择不变

#### Scenario: An installed but unselected Skill remains unavailable in the catalog
- **WHEN** 用户或项目目录中另有未分配 Skill，或者补充包声明了其他 Skills
- **THEN** 它们不自动进入角色清单；规定目录下发现的外部项无需导入；全局外部项须先加载入库、再明确分配给角色，本项目发现项也必须明确分配，包声明本身不构成选择

#### Scenario: Distinguish copies of the same name
- **WHEN** Main 选择 Claude 版本，Worker 选择同名 PiDone 版本，TaskLead 未选择
- **THEN** Main 和 Worker 各自只索引所选的实际目录，TaskLead 不索引该名称

### Requirement: Skills use native task-driven progressive loading

所选 Skills SHALL 复用 Pi 原生的名称、描述、路径与元数据语义。系统 MUST NOT 因选择某 Skill 就把其完整正文或整个 references 目录自动拼入系统提示。未显式调用时，Agent SHALL 在任务需要时通过原生读取能力加载正文及所引用的资料，并相对该 Skill 目录解析路径。系统 MUST NOT 新增任务分类器或按任务类型强制开关 Skill。Worker 与其他角色沿用同一按需机制。

用户在 Chat 显式引用的 Skill SHALL 按实际接收消息的角色清单解析。每个所选 Skill 的主说明及其目录信息 SHALL 进入该消息的模型输入。支持文件 SHALL 继续按需读取，以所选自管副本或外部原目录为基准。显式调用 SHALL 使用本轮输入，MUST NOT 写入常驻系统提示或修改角色的 Skill 选择。

#### Scenario: A coding Worker reads a review Skill when useful
- **WHEN** code-review 在 Worker 所选清单中，当前编写任务需要自检
- **THEN** Worker 可以自行读取该 Skill，不要求切换预设、重新分配权限或由用户逐次批准

#### Scenario: References stay lazy and relative paths remain valid
- **WHEN** Agent 仅发现一个所选 Skill，随后任务要求使用其 references/guide.md
- **THEN** 初始提示仅提供原生 Skill 索引信息，实际读取主说明与参考文件时，路径指向同一已选目录中的相应内容，外部项不复制到自管库或工作区

#### Scenario: Explicitly invoke two available Skills in one message
- **WHEN** 用户在 Main 或 Task 的一条正文中选择该角色启用的两个 Skill
- **THEN** 两个主说明都随同一消息进入 Agent 上下文，各自的支持文件仍从各自目录按需读取
- **AND** 新一轮普通消息不因此新增常驻指令或改变角色可用清单
