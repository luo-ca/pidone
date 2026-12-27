# Spec Delta

## MODIFIED Requirements

### Requirement: Settings success messages share a nonblocking toast

设置中已由确认值、选中态、开关或列表变化明确表达的成功结果 SHALL 直接用该状态反馈，不重复弹 Toast、插入成功行或留空占位。模型、Skills、Agent、MCP 等操作完成后，若当前界面不能表达必要的简短结果，SHALL 使用同一种底部居中悬浮 Toast，支持简中和英文，作为状态可被辅助技术感知，约 3.2 秒自动消失。提示 MUST NOT 抢焦点、阻挡操作、增加底栏、在标题旁插入状态或改变内容布局。

#### Scenario: Observe a successful deletion
- **WHEN** 服务端确认删除模型连接，用户仍能在列表看到指定连接被移除
- **THEN** 浮层关闭，列表和分配候选更新，不再额外显示「模型已删除」；除列表删除本身外，窗口、标题、加号与分配区布局保持稳定，焦点落在可用位置

#### Scenario: Reuse feedback without changing existing flows
- **WHEN** 模型连接保存或分配变更成功，或用户完成 Skills、Agent 保存
- **THEN** 当前已能辨明的结果不另提示；首次保存仍按原入口关闭或返回，若已离开可观察结果的页面且缺少确认，则只短暂反馈一次
- **AND** 取消、测试连接、写入失败或冲突不触发写入成功提示，保留独立测试结果、表单验证、错误及恢复入口

#### Scenario: Distinguish an effective level from a save notification
- **WHEN** 在项目设置里更改 TaskLead 的思考强度
- **THEN** 保存成功仅用确认的档位表示，不另设已保存行或弹出成功提示；仍能了解项目共用、仅对从空闲开始的新调用生效、模型限制或不可用的事实
- **AND** 保存失败保留此前确认值和就近失败原因，不影响其他角色、Skills 或角色指令

#### Scenario: Keep consequential information in a filtered list
- **WHEN** 用户启停 MCP 服务器或导入资源，当前列表带有筛选条件
- **THEN** 已明确变化的普通状态不再另占一行；有独立意义的导入数量、测试结果或范围说明仍可感知，反馈显隐不挤压列表或重置筛选

## ADDED Requirements

### Requirement: Identifier copies acknowledge the actual write at the source

看板、任务详情、回收站、会话列表与团队日志筛选处的现有 ID 复制操作 SHALL 仅写入所选对象的完整原值。写入完成后原按钮短暂变勾并对辅助技术反馈一次，随后恢复；不可用或写入失败 SHALL 在所属区域可见且可被辅助技术感知，可用原操作重试。复制 MUST NOT 导航、修改选择、增加全局提示或挤动相邻控件。

#### Scenario: Copy a task or execution from its current surface
- **WHEN** 用户以键盘、鼠标或触屏在卡片、详情、回收行或已按成员过滤的日志处复制 ID
- **THEN** 写入未完成时不显示成功，完成后剪贴板是原 Task ID 或对应执行 ID，只有该入口反馈；任务、页签、筛选、展开与阅读位置不变

#### Scenario: Recover after denied clipboard access
- **WHEN** 剪贴板接口缺失或写入遭拒，随后恢复可用并重试
- **THEN** 失败没有成功勾，当前上下文和原有可选文本保留；会话列表的错误仍在列表下方，其他入口在所属区域说明，重试成功不再显示本次旧错误

#### Scenario: Copy again before earlier feedback settles
- **WHEN** 用户快速重复操作、切换日志成员、收起再展开会话行或切换任务，旧写入或旧计时稍后完成
- **THEN** 旧结果不冒充当前对象的结果，旧计时不截断后一次反馈；列表内同一会话行重新展开时，仍在有效期的反馈只属于该行，不强制展开其他行

### Requirement: Transient outcomes share one unobtrusive presentation

工作台 SHALL 对确需短暂告知的普通结果采用与设置相同的单一展示与播报方式，底部居中为默认位置，普通提示约 3.2 秒。文案、图标和视觉强调 SHALL 表达实际语义。提示显隐不得抢焦点、改变滚动范围、阻挡输入、确认操作或活动弹层；重复投递的同一结果不得重复显示或播报。具有操作、风险、未决状态或持续阅读价值的信息 MUST NOT 仅依赖此通道。

#### Scenario: Make the outcome clear after leaving the original object
- **WHEN** 任务移入回收站、恢复或彻底删除已经确认，原行或详情消失
- **THEN** 用户得到一次对应结果，移入时获知可从设置恢复；在回收站和详情操作时均可感知，不跳转或关闭后来打开的其他任务

#### Scenario: Resolve overlapping results
- **WHEN** 不同操作接连完成，或同一操作的完成同时通过多个界面更新反映
- **THEN** 同一结果只通知一次，不叠出多个遮挡性提示；后一次独立结果可以辨认且不被前一个到期误清，必要的恢复去向和所属对象不混淆

#### Scenario: Separate team changes from preset feedback
- **WHEN** 用户在交接或团队页切换、另存个人方案，或只应用任务的其中一组调整
- **THEN** 不重复显示同一结果；保留适用的撤销、冲突核对、实际保存对象和生效时点，未提交组仍为草稿；不把个人库写入说成已应用到任务

### Requirement: Problems remain with the affected object

字段、表单、条目、任务或项目的问题 SHALL 在用户仍可看到的所属区域说明实际结果及可行的恢复方式，只有系统性问题使用全局错误。失败、未确认或部分成功 MUST NOT 使用完整成功的勾或措辞；需要用户处理的问题不得定时消失或被无关成功覆盖。诊断遵守原有凭据保护边界。

#### Scenario: Open a missing conversation or review version
- **WHEN** 会话或验收深链已失效，或从消息打开的目标不可用
- **THEN** 对应入口或回退后的工作区明确说明不可用，不显示成功勾；正常回退不冒充找到原对象，不将旧版本指向新版，不丢草稿和附件

#### Scenario: Delete a managed resource but fail disk cleanup
- **WHEN** 删除自管 Skill、子目录或支持文件已生效，但服务端报告磁盘清理失败
- **THEN** 按已提交的范围更新清单、文件及选择，警告在删除后仍可见的资源区域标明对象、删除已生效及清理未完成，提供现有可用原因；没有详情时仍有明确的双语提示
- **AND** 即使列表已空、普通提示已过期或下一次保存成功，警告仍可阅读并可主动关闭；不提示重新删除、不自动重发，不把刷新失败混同为删除被拒绝

#### Scenario: Distinguish no data from a failed read
- **WHEN** 回收站等列表首次读取中、读取失败、成功返回空集合，或有数据但查无匹配
- **THEN** 各状态可区分；失败显示原因与适用的重读入口，不同时显示空库或断言数量为零；有效数据后台刷新时不先清空阅读区，筛选无匹配可调整或清除条件

### Requirement: Comparable controls preserve context through interaction

工作台同语义的操作 SHALL 有一致且可辨的悬停、键盘焦点、激活、禁用、等待及错误表现。新增或调整的常规工具操作 SHALL 使用纯图标，提供中英文可访问名称、悬停和键盘提示、可见焦点及独立可点按区域。身份、选择标签、必要风险和明确审批文字不得因精简而丢失。普通等待、成功和提示显隐 MUST NOT 通过新增行或占位推移相邻控件；必要错误可就地展开。

#### Scenario: Inspect controls without disturbing reading
- **WHEN** 在独立或并排 Chat 的顶栏、会话列表、设置工具栏、任务抽屉等位置悬停或依次键盘聚焦图标
- **THEN** 每次只有对应操作的提示，Chat 新建提示仍包含平台快捷键；不撑高顶栏或遮住相邻操作，窄屏、长文本及浏览器缩放后仍可辨认和操作

#### Scenario: Edit, cancel and leave nested surfaces
- **WHEN** 编辑名称、选择下拉项或在弹窗及抽屉内打开菜单、确认或搜索候选
- **THEN** 单行改名按 Enter 确认、Escape 取消，组字时不误提交；多行输入与原快捷键保留；Escape 先处理最内层，外部点击仅按已有关闭约定处理，不触发确认或穿透操作
- **AND** 关闭后焦点回到有效原入口，原入口消失时落到就近可用位置，异步回焦不得覆盖用户后续移焦

#### Scenario: Keep search and drafts independent
- **WHEN** 用户搜索后清词、切换对象、查看文件并返回，期间出现后台刷新或旧查询结果
- **THEN** 清词不等于清除全部筛选；旧响应不替换当前查询，返回保留适用的筛选、滚动、选择、草稿与附件，不擅自改变当前任务或会话

### Requirement: Async actions reflect only confirmed changes

保存、改名、启停、选择、删除、恢复、重试或确认等操作 SHALL 在所属对象上反映等待并防止相同在途提交。即时生效的选择、显式保存的草稿、可逆移除和不可逆操作 SHALL 分别遵守原业务契约；只有实际完成才反馈完成。失败保留可修正输入和上次确认值，未确认的写入不得自动重发。后到的结果 MUST NOT 覆盖后续用户选择或打断无关工作。

#### Scenario: Wait, reject and retry an edit
- **WHEN** 用户连续提交同一改名或保存，服务端延迟后拒绝，用户修正并再次提交
- **THEN** 每次有效提交只发生一次写入，等待中不会冒充已保存，错误和草稿在原处，成功后仅更新对应对象；不阻塞业务上独立的操作

#### Scenario: Cancel or confirm a destructive operation
- **WHEN** 用户移入回收站、恢复，或打开不可逆删除、权限变更及交付审批的既有确认
- **THEN** 可逆移除不新增永久删除确认；不可逆操作仍须核对目标和影响并明确确认，取消不写入，关闭界面不冒充取消已受理操作，响应不确定时提示核对而不重复提交
