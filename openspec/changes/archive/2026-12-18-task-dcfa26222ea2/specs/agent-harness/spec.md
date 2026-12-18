# Spec Delta

## MODIFIED Requirements

### Requirement: Roles select their own Harness package

系统 SHALL 为 Main、TaskLead 和 Worker 提供分别对应的默认 Harness package，并允许这三个角色选择各自主 Harness 来源。Harness SHALL 使用原生 Pi package 的本地、npm 和 Git 来源；主 Harness 与通用补充 packages SHALL 保持明确配置归属。项目所有 Worker SHALL 使用同一 Worker 角色的 Harness 与补充指令，同任务所有 Worker 共用该任务的 Worker 模型与 Skill 选择，实际分工由任务说明表达。选择一个角色的包 MUST NOT 将其他角色的常驻认知一起注入该 Agent。可用 Skills SHALL 服从该角色在当前项目范围内适用的明确选择，包来源不自动扩大此清单。

#### Scenario: Create agents with different Harness packages
- **WHEN** Main、TaskLead 和 Worker 分别选择不同的有效 Harness package 并启动
- **THEN** 各角色使用自己的默认方法与独立会话，同项目创建的所有 Worker 使用 Worker 角色的 Harness
- **AND** 任一 Agent 不自动加载其他角色的 Harness 指令

#### Scenario: Keep supplemental resources when replacing a Harness
- **WHEN** 用户更换某角色的主 Harness，保留其补充 packages 和在当前项目已选择的全局 Skills
- **THEN** 新加载的 Agent 使用新 Harness，原有 extensions、提示模板和项目指令继续可用，Skills 仍限于该角色适用的任务选择或项目分配
- **AND** 被替换的默认角色指令不与新 Harness 同时生效

### Requirement: Roles expose only their selected project Skills

Main、TaskLead、Worker SHALL 各自维护一份在当前项目所选的自管、已加载全局外部及本项目外部 Skills。Main 与无任务选择的角色使用项目分配；已有任务选择的 TaskLead、Worker SHALL 各自仅索引该任务为其选择且仍有效的资源，空选择 SHALL 表示没有额外可用 Skills。发现或全局加载 MUST NOT 自动授权角色，不设全局角色默认 Skills。同一任务所有 Worker SHALL 共用该任务 Worker 角色的选择，MUST NOT 按代码编写、审查等分工建立 Worker 预设或在委派时选择另一套资源。未选择的用户、项目和包内 Skills MUST NOT 自动进入可用 Skill 清单。该范围 SHALL 限定资源发现，不将其表述为对完整文件工具的安全隔离。

#### Scenario: Workers share one selected set across assignments
- **WHEN** 本任务为 Worker 同时选择 implementation 和 code-review，TaskLead 分别安排编写代码与审查两个分工
- **THEN** 两个 Worker 拥有相同的所选可用 Skills，各自按任务决定读取内容，Main 和 TaskLead 的选择不变

#### Scenario: An installed but unselected Skill remains unavailable in the catalog
- **WHEN** 用户或项目目录中另有未分配 Skill，或者补充包声明了其他 Skills
- **THEN** 它们不自动进入角色清单；规定目录下发现的外部项无需导入；全局外部项须先加载入库、再明确分配给角色，本项目发现项也必须明确分配，包声明本身不构成选择

#### Scenario: Distinguish copies of the same name
- **WHEN** Main 选择 Claude 版本，Worker 选择同名 PiDone 版本，TaskLead 未选择
- **THEN** Main 和 Worker 各自只索引所选的实际目录，TaskLead 不索引该名称

#### Scenario: Use a task-specific catalog without injecting it
- **WHEN** 项目默认 Worker 有 A，任务甲为 Worker 改选 B、C，任务乙清空清单，甲的 TaskLead 仅为其中一个分工指定 B
- **THEN** 甲的 Worker 索引只有 B、C，乙的为空；仅指定的分工按已有规则首轮收到 B 的主说明，不自动注入 C 或支持文件
- **AND** 仅勾选或出现在索引中不计为使用证据；项目指令、角色补充、Harness、原生工具与既有思考档位选择边界不变
