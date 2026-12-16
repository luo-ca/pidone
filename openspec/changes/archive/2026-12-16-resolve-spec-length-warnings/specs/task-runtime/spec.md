# Spec Delta

## MODIFIED Requirements

### Requirement: Confirmed goals create stable tasks

系统 MUST 在 Main 理解并与用户明确确认当前项目变更目标后创建正式 Task。默认 Main SHALL 调查并澄清影响结果的需求，整理目标和验收条件。讨论、确认事实和认可方案 MUST NOT 自动启动实施。调查需求、查询事实或提供已有入口 MUST NOT 创建 Task。Task SHALL 具有稳定身份并唯一对应一个 Scope。切换会话、替换模型或重建上下文 MUST NOT 改变 Task 身份。确认范围内的实施、测试和修复 SHALL 由 TaskLead 组织 Workers 自动推进，无需逐步骤审批。

用户明确要求运行既有项目或启停、重启指定服务时，默认 Main SHALL 直接执行并核对结果。该指令 SHALL 授权本次运行操作。运行 MUST NOT 创建正式 Task、change、worktree 或实施 Workers。运行 SHALL 保持源码、依赖声明、锁文件、项目配置和规格工件不变，停止或重启前 SHALL 核对进程与目标项目的关联。失败 SHALL 如实报告。Task 正式交付中的启动与行为验收 SHALL 由团队按原流程完成。

#### Scenario: Discussion alone does not start work
- **WHEN** 用户仍与 Main 讨论需求、文档或方案，尚未明确确认实施
- **THEN** Main 可以调查现状并保存讨论和候选目标，项目实施不开始，不创建正式 Task 或启动实施 Workers

#### Scenario: Confirmed work continues after the browser disconnects
- **WHEN** 用户确认持续交付目标后关闭 Web UI，而 Server 仍在运行
- **THEN** Task 继续执行并记录真实状态；重新连接后用户能读取同一 Task 的进展

#### Scenario: A direct instruction needs no formal delivery task
- **WHEN** 用户明确要求运行既有项目，或启动、停止、重启指定项目服务
- **THEN** Main 直接处理该次运行并检查实际结果，无需再次确认目标，过程沿用 Main 的命令工具能力
- **AND** 普通启动可以复用已核对的运行服务。用户要求保持服务运行时，正常回复结束后入口仍可访问，Main 仍可处理后续消息
- **AND** Main MUST NOT 将角色分工解释为缺少命令工具权限

#### Scenario: Acknowledging understanding does not authorize execution
- **WHEN** 用户确认 Main 对需求理解正确，但未确认开始实施当前候选项目变更目标
- **THEN** 对话继续保持需求沟通，不把一句普通确认直接转换为创建 Task

#### Scenario: Query a running application
- **WHEN** 用户询问已有成果的当前状态或入口
- **THEN** Main 查询当前事实并返回真实结果，查询本身不创建 Task 或修改项目

#### Scenario: A confirmed project change uses the delivery team
- **WHEN** 用户提出新增功能、修改源码、功能修复或其他需要实施交付的项目变更，Main 已对齐目标且用户明确确认实施
- **THEN** 系统创建 Task 交给 TaskLead 组织 Workers，Main 不直接修改项目完成需求
- **AND** 对已确认的同一目标不重复索取普通工程操作许可

#### Scenario: Prepare an existing project without changing its definition
- **WHEN** 用户明确要求运行既有项目，本次运行需安装依赖或构建
- **THEN** Main 按项目已有脚本、依赖声明和锁文件完成必要准备并尝试运行
- **AND** 运行日志、进程信息、依赖安装目录和构建产物属于本次运行，MUST NOT 作为新项目变更需求创建 Task

#### Scenario: Restart an explicitly identified project service
- **WHEN** 用户明确要求停止并重新启动已有项目服务
- **THEN** Main 核对并停止该目标服务，再执行启动和可访问性检查，返回实际结果，不以“已经运行”代替重启，也不停止无关服务
- **AND** 停止或重启服务时，端口相同不足以确认进程属于目标项目

#### Scenario: A runtime failure requires a project fix
- **WHEN** 运行失败，继续需要修改源码、依赖声明、锁文件、项目配置或规格工件
- **THEN** Main 报告具体阻塞，明确需要的修复目标并等待用户确认执行。运行指令仅授权该次运行，修复 Task 仍须按确认流程创建

#### Scenario: Run existing code without resuming a historical task
- **WHEN** 项目存在历史 Task，用户在 Main 中明确要求运行既有项目或启停、重启指定服务
- **THEN** Main 直接处理该次运行操作。已暂停 Task 继续暂停，已完成 Task 保有完成状态，保留原目标、版本和验收证据
- **AND** 正式交付验收沿用原流程及对应版本的验证记录

### Requirement: Three fixed roles share current resource configuration

每个项目 SHALL 维护 Main、TaskLead、Worker 三套角色配置，同一项目的 Worker 共享 Worker 配置。模型 SHALL 按用户级默认值及角色覆盖解析，全局模型设置未启用时沿用受支持的既有解析。主 Harness 和补充 packages 沿用原配置归属，补充 AGENTS.md 按项目和角色加载。可用 Skills SHALL 限于当前项目为该角色选用的自管或外部 Skills。旧配置文本 SHALL 保留，旧非空内联 prompt 须明确迁移，MUST NOT 自动改写用户内容。

新建、恢复及空闲后的新调用 SHALL 使用当前适用的资源。进行中、初始化和已排队续接 SHALL 保留已接受的配置，结束或停止后采用更新，MUST NOT 虚报热切换。更新 MUST NOT 改变 Task、Scope、会话身份或清空上下文。系统 SHALL 保留完整 SDK 基础能力、项目指令、正常 extensions 和提示模板。Skill 发现范围不构成不可信代码隔离。MUST NOT 提供每 Task 的安装或配置快照。

#### Scenario: A paused task resumes with updated configuration
- **WHEN** 用户保存角色 Skills 或补充 AGENTS.md，再恢复已暂停的 Task
- **THEN** 后续调用使用当前角色配置并保持 Task、Scope 和会话历史
- **AND** 当前调用尚未结束或中止时，不虚报配置已切换生效

#### Scenario: Preserve extensions while limiting Skill discovery
- **WHEN** 正常用户 extension 与提示模板可用，而某角色只选择一个全局 Skill
- **THEN** 该角色保留基础工具、扩展注册及提示模板，其可用 Skill 清单仅包含当前项目角色已选的全局资源
- **AND** 限定 Skills 不降低普通读写、搜索与命令能力
- **AND** Skill 清单以当前项目对该角色的实际选择为准。旧 skillPaths、用户与项目扫描及包来源 MUST NOT 混入未选资源

#### Scenario: Role instructions preserve the normal agent foundation
- **WHEN** 系统创建或恢复任一角色的 Agent
- **THEN** 基础系统提示、工具说明、项目指令、对应 Harness 和该角色补充文件按规则组合
- **AND** 应用不追加另一份默认角色认知

#### Scenario: Different Worker assignments use one shared configuration
- **WHEN** TaskLead 委派 Worker 负责编写、测试、审查或其他分工
- **THEN** Workers 使用本项目同一 Worker 模型、Harness、所选 Skills 与角色补充指令。委派使用名称、assignment 和 ThinkingLevel 表达工作，TaskLead 选择当次档位，系统按模型能力采用
- **AND** 委派可用 `skillIds` 指定本次显式载入的 Worker Skills。工具 MUST NOT 提供 Worker profile 选择或返回可选预设清单
- **AND** 即使多项分工采用不同档位，每个 Worker 仍保存本次分工和实际 ThinkingLevel

#### Scenario: Resource changes wait for an idle call boundary
- **WHEN** Main 正在回复且有续接，用户修改其 Skills 选择或补充指令
- **THEN** 原调用及续接采用此前已接受的配置，下一次空闲新调用采用更新，不要求新建会话或重启 Server
