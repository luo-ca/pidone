# Spec Delta

## MODIFIED Requirements

### Requirement: Proposal review reads the exact associated change version

新 Task 提案 MUST 绑定发起会话、实际 Change 和选定原型的评审版本。读取和确认 SHALL 使用同一绑定。新提案快照 SHALL 包含 Change 根内允许列出的完整文件目录，包括 `.openspec.yaml`、嵌套及附加文件，并固定可预览内容；不支持、过大或读取失败时如实报告。系统 MUST NOT 因路径或文件内容与模型 Key 的值重合而排除评审材料或拒绝创建快照。审批校验、安装交接及待办来源 MUST 仍由实际 schema 与已审工件决定，不使用仅供预览的附加文件。旧快照 SHALL 仅显示已保存且允许读取的内容，不补读活目录。

#### Scenario: Reopen a historical proposal
- **WHEN** Main 发布修订版，或 Task 执行中更新待办和添加证据，用户刷新或回看已替换的提案
- **THEN** 历史提案仍读到原发布版本，不能用于创建；新提案显示其自身版本，Task 后续变动不改写任何历史评审正文
- **AND** 旧格式缺少完整目录时如实说明其保存范围，不从工作区或归档回填

#### Scenario: A wrong session or mismatched material cannot be reviewed
- **WHEN** 从无归属会话请求提案正文，或请求快照之外、不可读取或受保护的文件
- **THEN** 系统拒绝请求，不返回该文件或其他会话的原型内容

#### Scenario: Extra preview files do not change the approved plan
- **WHEN** 用户确认一个含非规划文件的当前提案
- **THEN** 只按既有规则验证并安装绑定的 schema 工件与元数据，额外文件的预览状态不改变待办、创建授权或执行调度

#### Scenario: Review ordinary text after configuring a model
- **WHEN** 合法工件的相对路径或正文含有与模型 Key 相同的普通字符
- **THEN** 提案可创建和读取，已跟踪的任务清单与其他允许列出的文件都能按评审版本定位

### Requirement: Main owns reusable visual previews in its conversation

Runtime SHALL 允许 Main 在调用者自己的会话发布带标题的预览，承载一份或多份具备稳定标识的可独立运行的原型目录或图片方案。系统 SHALL 将同一预览的后续修订绑定到首次发布的消息，保留其位置、归属和历史回答。会话历史与独立窗口 SHALL 能读取当前已保存的内容。新原型的文件 SHALL 保存在磁盘，Card 仅持轻量引用；原有说明图和既有单文件预览仍可读取。读取和修订必须校验预览归属，参数无效时不得部分发布或覆盖上一份有效内容。预览准备、发布、修订、读取与单独下载 MUST NOT 按模型 Key 子串筛选元数据、路径或内容。

#### Scenario: Publish and revisit discussion material
- **WHEN** Main 在会话 A 发布说明图或两个可比较的原型，用户刷新或正常重启后重新打开 A
- **THEN** 原消息仍可定位同一预览并读取内容，其他会话的消息中没有这张卡片
- **AND** 发布不要求存在 Task、项目修改或运行中的项目预览服务

#### Scenario: Revise one artifact while preserving other messages
- **WHEN** 同一会话有多份预览，Main 针对用户反馈更新其中一份
- **THEN** 只有指定原消息的预览内容变化，用户回答与 Main 的后续文字仍按时间记录
- **AND** 修改没有新增一份原型，也没有重写已提交的选项与补充文字

#### Scenario: Reject invalid content or ownership
- **WHEN** 发布内容不受支持、方案标识重复，或通过会话 B 尝试读取或更新属于 A 的预览
- **THEN** Runtime 拒绝相应操作；读取不返回越权内容，失败的发布或更新不改变有效记录

#### Scenario: Keep a reviewable directory independent of the workbench

- **WHEN** Main 发布一个可交互的草稿并在同一轮继续调整样式
- **THEN** 同一草稿目录内的 index.html 可通过相对路径加载 style.css、必要的 app.js 和 assets/，独立打开可试用；讨论不创建 Task
- **AND** 首次进入正式评审或被目标卡引用的版本保留可复核内容；其后的修改，或用户明确要求大方向重构、留版对比时，使用同一 slug 的下一整数版本

#### Scenario: Publish and revise a valid prototype after a connection test
- **WHEN** Main 在同一服务中准备并发布 A/B 交互原型，标题、方案描述、资源路径或文件内容中出现和测试或已保存的短 Key 相同的普通字符
- **THEN** 合法预览出现在所属 Chat，用户可实际切换方案并操作原型，刷新、修订和独立读取仍指向正确版本
- **AND** 相同条件下，既有单文件原型和图片方案也按各自的格式与归属规则处理

### Requirement: Task change reading is bound to its registered source

任务 Change 只读查询 MUST 以当前项目内该 Task 记录的工作区与实际 Change 根为来源。已归档时 SHALL 使用该 Task 的实际归档位置。客户端只传归属标识和 Change 相对路径，不选择任意磁盘根。系统 MUST 限制在该根内的允许内容，拒绝越界、符号链接、非普通文件及受保护内容，保留本机访问限制。受保护范围由访问权限、路径和文件规则确定，系统 MUST NOT 按模型 Key 子串过滤目录、路径或正文。预览 MUST NOT 修改文件、执行任务或回退到其他来源。

#### Scenario: Read during execution and after archival
- **WHEN** 用户查看正在执行的 Task，随后从同一 Task 查看已交付的 Change
- **THEN** 系统分别读取已登记的工作区 Change 和实际归档 Change，包含各来源中可用的隐藏、嵌套及附加文件，不读取同名的其他 Task 或提案快照

#### Scenario: Do not cross ownership or protected file boundaries
- **WHEN** Task 或其 Change 不可用，或读取请求不属于该项目、越过 Change 根或涉及被保护内容
- **THEN** 返回不可用或拒绝结果，不公开受保护的路径或正文，不尝试其他根

#### Scenario: Read an allowed file whose path or text overlaps a model key
- **WHEN** 用户在所属 Task 查看允许访问的 Change 文件，文件名或文本与当前或曾经使用的模型 Key 局部文字重合
- **THEN** 文件按现有目录、格式与容量规则列出和读取，正文中的普通文字可见
