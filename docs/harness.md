# Harness packages

[返回 README](../README.zh-CN.md) · [使用指南](usage.md) · [验证指南](validation.md)

Agent 的默认工作方法在 Pi package 内维护。Main 直接完成明确要求的项目运行操作，对新实施需求先探索范围，再编写供用户评审的 OpenSpec 工件。TaskLead 核对 Main 交接的计划，组织 AgentTeam 并复核成果；Workers 按计划实现、测试和修复。各角色使用同一 Pi SDK 底座，均具备文件读取、编辑、创建和命令执行能力，Task 协作工具在此基础上追加。SDK 基础提示、Pi 用户配置、项目通用指令、extensions 和提示模板继续保留。

每个打开的项目有独立的 Main Layer、Task Layer、SDK 会话、角色配置及工作区上下文。项目之间共享既有用户级模型配置、全局 Skills 与 Global 记忆，不跨项目复用 Actor、Task Scope 或项目级资料；关闭某项目的 Runtime 不改变其他项目的执行。

新委派要求 TaskLead 提供简短功能名、独立一句话 `objective` 和完整 `assignment`；批量分工还声明依赖、责任路径、验收标准与预期产物。公开分工按任务、目标版本和执行身份保存，历史执行可能没有此快照。执行摘要不包含 Worker 内部提示或 Skill 正文。

## 自动加载与按需记忆

默认角色先看本组资料，适用偏好以项目优先，当前用户明确要求与已确认任务边界优先于记忆。只有标题时按 ID 读回所需细节。Main 将交付相关要求列入待审设计或验收条件，确认后由 TaskLead 分工、Worker 自检。后续记忆修改不改变已确认目标。自定义包可采用自己的工作方法，自动资料仍按实际角色选择。

SDK 在工作调用的 `context` 阶段给请求副本加入一段临时资料。新会话、排队输入、工具续接、重建、目标更新和压缩后继续都会重新选择。空库不附加内容，读取失败时不沿用旧正文，下次调用重新尝试。传输重试沿用该次输入。独立摘要、压缩、连接测试和预热不会触发额外加载。自动资料不追加到 SDK 历史，历史工具结果和已经发出的请求保留原样。

每次工作请求按执行角色先读 Project，再读同组 Global，同一范围按更新时间倒序、ID 升序。已有 Preference 在 3,000 个估算 token 内给出完整正文，放不下的偏好与 Fact、Decision、Procedure 共用 1,000 个估算 token 的标题索引。合计上限为 4,000，含转义、格式和遗漏提示。估算只用于选取资料，未列出的条目仍可搜索。未保存内容与待确认提案不参与加载，Main 跨组维护权限不扩大自动加载范围。

Runtime 为三个角色提供 `search_memory` 和 `read_memory`。搜索默认当前角色组，仅 Main 可在维护时显式指定其他组。TaskLead 和全部 Worker 各自只读取对应角色组，Worker 共用一组。Main 可用 `propose_memory` 提出具体修改，当前 Main 会话中用户明确确认后服务端执行，拒绝、过期、重复或版本冲突均不写入。TaskLead 和 Worker 不注册记忆写工具。角色约束仅适用于记忆服务，原生工具能力不变。

接收项目的 `pidone.sqlite` 按执行保存自动资料的来源、实际版本和首次及最近时间，包括该项目使用的 Global 条目。SDK 扩展可复制上下文或返回只读请求体。系统在扩展转换后核对本次自动资料的来源标记与完整内容，发送前只复制并清理带标记的字段路径。Responses 的字符串 `input` 和用户消息数组适用同一规则。确认资料存在且收到成功响应头或有效模型流事件才记为已发送。用户粘贴的相同正文不计为自动加载。

相同执行连续携带的同一组资料合并，索引只存元数据。主动读取按执行 ID 和 SDK 成功接收的消息条目 ID 去重，保留提供方原始工具调用 ID。跨轮复用调用 ID 不会合并独立读取。搜索不记正文。Main 证据只在该会话查询，Task 证据只归该任务和实际执行者。彻底删除 Task 同步清除其新记录。

升级时自动增加证据表，原有 `memory.sqlite` 条目、提案和主动读取快照保留。Task 查询合并两个来源，旧记录不推断执行 ID 或回填自动加载。回退需一起恢复服务、角色包和前端并保留新表。旧版本仅见旧格式，重新升级后可继续读两段历史。

## Main 的运行与实施边界

启动、停止、重启指定项目服务，以及查询端口、日志和入口，都沿用当前 Main 对话直接执行；明确运行指令已经授权该次操作，无需再确认目标或创建 Task。Main 可按已有脚本、依赖声明和锁文件完成必要安装或构建，保持源码、依赖声明、锁文件、项目配置与规格工件不变。普通启动可以复用有效服务，明确重启则必须执行并核对重启结果，停止前确认目标进程的项目归属。

运行失败如实反馈；若需要修改项目，另行明确修复目标并等待 Task 执行确认。临时运行不恢复旧 Task、不改写旧交付版本或验收依据，不调用正式交付发布；正式 Task 的启动、整合和行为验收仍由团队完成。这些方法只在 Main Harness 维护，不在 Runtime 添加另一套关键词分流或权限判断，也不增加运行模式开关。

## 默认包和配置

三个默认包分别位于 `src/harness/main/`、`src/harness/task-lead/`、`src/harness/worker/`。每个包包含独立 `package.json`、extension `index.ts` 和认知正文 `instructions.md`。维护角色行为时修改包内正文；需要独立复用的 Skill 可导入全局库并在项目中为角色选择，包内声明不会自动扩大可用清单。

`roles.<role>.harness` 选择该角色的主包，支持 Pi 已有的本地路径、npm 和 Git 来源。未配置时采用对应默认包；只有 Main、TaskLead、Worker 三套配置，所有 Worker 共用 Worker 配置。`packages` 仍是补充资源来源，可为角色提供 extensions、提示模板和其他 package 资源；包内声明的 Skills 不再绕过项目选择自动进入可用清单。旧 `skillPaths` 和包内 skill 声明保留原配置文本，但只有角色在当前项目明确选择且有效的全局或项目 Skill 目录才会被 Agent 发现。模型采用用户级默认和 Main/TaskLead/Worker 覆盖。尚未启用全局模型配置时，受支持的旧模型配置继续有效，原文件不自动改写。

项目数据目录中的 `config.json` 继续保存 Main 思考强度、package 来源和角色配置。模型选择与旧 provider/model 字段的关系见 [模型设置](usage.md#模型设置)；省略 provider/model 不会覆盖全局选择，尚未启用全局设置时沿用明确配置的 Pi 默认模型。

例如，在数据目录的 `config.json` 中指定：

```json
{
  "roles": {
    "main": { "harness": "./harnesses/main", "packages": [], "thinkingLevel": "low" },
    "taskLead": { "packages": [] },
    "worker": { "packages": [] }
  }
}
```

`./harnesses/main` 相对于该配置文件所在目录解析，不是目标项目目录。显式选择主包会替换默认主包；正常用户及项目配置发现的 extensions、提示模板和项目指令继续加载。所有 Worker 共用 Worker 角色的模型、Harness、项目 Skills 和补充指令。TaskLead 委派每个 Worker 时提供名称、assignment 和 ThinkingLevel。单项委派和每个 WorkItem 都可通过 `skillIds` 指定首轮需要的主说明，ID 来自 `read_scope.workerSkills`。多项工作由 TaskLead 自主判断产物依赖与文件归属，通过 delegate_worker 的 workItems 一次提交，每项附 id、dependencies、acceptanceCriteria、ownedPaths 和 expectedArtifacts。Worker 按自己的范围实施，遇到额外写入需求先交回 TaskLead。旧单项委派仍可用，携带 profile 会被拒绝。安装资源在 Server 端共享，不复制到每个 Task。

应用不设置模型轮数、连续执行时间或命令执行总额度；旧配置中的 limits 字段仍能读取，但不再触发自动暂停或中断。用户可主动停止当前执行或暂停后台 Task。

后台调度的 TaskLead 和受委派 Worker 在单次流式响应开始后连续 90 秒未产生有效进展时结束该次尝试。新的非空推理、正文、实质工具参数和有效块边界会刷新计时。单个正文或参数块在至少 32 KiB 内逐字节重复至少四轮时也会结束该尝试，检测的周期最长 8 KiB。仅在收尾时给出或替换的正文和参数按各自完整块复核，快照不会与先前增量拼接计数。命中时只保留已发布的正文，工具与分工报告均不派发。响应头前的等待、HTTP 503 退避、工具执行、独立压缩、Main、Task 前台对话和目标更新使用各自原有的等待与停止规则。

流干预使用尝试级取消信号。原流退出后，停滞和可重试断连沿用会话有限重试，从已确认的工具结果继续。后台派发前统一核对原始参数 JSON 与 SDK 待执行对象。OpenAI Responses 还会按调用身份核对参数结束事件、输出项及最终响应里提供的参数，允许无增量的完整调用。普通工具的参数残缺或不一致会使该次响应以 `invalid_arguments` 失败，整轮不执行工具。报告工具单独返回纠错反馈，未通过校验的报告不能解锁依赖。原始参数只在本次尝试内用于校验，不进入诊断。明确重复的响应按失败处理，不触发恢复。用户和生命周期取消优先于恢复，停止等待并保留工程占用至旧执行清理完成。推理只记录进展类别和时间，模型诊断不保存请求载荷。参见[任务执行记录导出](usage.md#导出可观测数据)。

组委派的每个 Worker 在当前分工单独调用 `submit_work_item_result`，例如 `{"status":"completed","summary":"修复定位，定向测试通过，见 tests/position.test.ts"}`。参数与 `worker_assignment.resultSchema` 共用严格契约，只允许 `status`（`completed`、`failed`、`blocked`）和去除首尾空白后非空的 `summary`。调用方无需也不能指定项目、任务、目标版本、分工或执行。与其他工具混排、同轮多份或参数无效时，在同一会话按反馈重新单独提交。普通工具仍按原规则执行。

`{"accepted":true}` 表示候选已受理，Worker 正常结束本轮生成。收尾扩展仍可记录事实，排队消息及扩展要求的继续生成均不会启动新的模型请求。若收尾期间仍试图启动请求，执行将拒绝请求并丢弃候选。调度器在收尾、释放写入和复核版本后发布结算。只有已结算的 `completed` 能满足该项依赖。受理后取消、失效或收尾失败均不采用候选。未尝试工具的旧包仍可按原契约返回一份 JSON，支持单个 Markdown 围栏和既有单行前缀 `JSON final report:` 或 `Done. Final structured result.`。尝试过工具后，正文不能替代回执。非结构化单项分工保留文本结果，不注册提交工具。

Runtime 在开工前有限检查声明的目录。目录存在写入别名或范围无法核对时，分工独占工作区。TaskLead 续接时可从 `read_scope.workItems` 读取当前目标版本已保存的逐项状态、执行 ID 和原因。未结算且已失去活跃调度的分工显示为 `interrupted`，应先核对现场。

Main、TaskLead 和 Worker 的命令工具、SDK 的 Git 包加载以及扩展子进程继承 PiDone 服务的系统 Git 环境。PiDone 保留宿主 Git 查找顺序，将 SDK 工具目录放在宿主工具之后；内置 OpenSpec 命令仍优先，并在 Agent 的 Bash/PowerShell 中直接使用当前 Server 的 Node 和随包 CLI 入口，不受 PATH 上其他 Node 版本影响。服务启动时清除继承的 `BASH_ENV` 及导出的 `git()` 函数。Windows 的 SDK Bash 工具使用 Pi 原生的 Git for Windows Bash 查找；显式的 Pi `shellPath` 和命令前缀仍可自定义 Shell，命令也可明确选择其他程序。相关前提见 [系统 Git](usage.md#系统-git)。

## 项目 Skill 资源

项目根目录的 `AGENTS.md` 提供共同的项目开发指引，应用保存的角色 `AGENTS.md` 则只补充当前角色；它们都不替代所选 Harness 的默认职责。设置中的通用项目指令用于查看当前项目的指令文件，三个角色的编辑内容分别保存到下列角色目录。

Skill 使用原生目录资源。PiDone 自管库与已加载的外部全局目录由同一系统用户的项目共享；项目外部目录只属于绑定的当前项目。全局加载选择与项目角色选择互相独立，不存在全局角色默认值。角色选择和指令保存在各自的项目数据目录：

```text
~/.pidone/agent-resources/
  skills/S-<id>/
    resource.json
    content/<native-skill-name>/
      SKILL.md
      references/...
  .staging/
  .removed/
  external-selection.json
<dataDir>/agent-resources/
  skill-selections.json
  instructions/<role>/AGENTS.md
```

`resource.json` 只记录稳定 ID、原生名称、导入目录名、元数据修改版本；角色选择另存于项目数据目录；名称和描述以主说明解析为准。应用元数据位于内容目录之外，导入内容保持原样，SDK 读取的目录 basename 与原生名称相符，内部相对路径不变。不要把文件另存到 SQLite 或为每个 Task 复制目录，SDK 必须读取这份原生目录。

Daemon 从 `os.homedir()` 出发发现 `.claude/skills`、`.codex/skills`、`.agents/skills`、`.config/agents/skills`；`CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`XDG_CONFIG_HOME` 分别替代 `.claude`、`.codex`、`.config` 的默认基目录，Shared 的 `.agents` 不受覆盖。项目初始化仅追加绑定根下 `.claude/skills`、`.codex/skills`、`.agents/skills`，手动刷新对应范围。只发现有效 `SKILL.md` 目录并读取元数据，不预载正文或支持文件；同作用域合法根内的链接按真实路径去重并保留来源，越界、循环、失效和内部、依赖或缓存目录跳过。发现不执行脚本、不安装依赖，也不扫描整个主目录。

`external-selection.json` 保存用户确认的全局外部加载选择，不复制源内容。外部身份以作用域、项目归属及真实目录区分，而非名称；读取时重新验证归属与路径，外部资源管理只读。取消加载不改项目选择：引用保留为不可用并可解除，只有重新加载同一身份才能恢复；搬迁或改指不按同名替换。资源 API 的路径校验不限制 Agent 原生文件或命令工具，也不能阻止其他本机进程并发修改源文件。

打开旧项目时仅迁移该项目：同名同内容复用全局资源，同名不同内容保留旧文件和选择并提示冲突，不扫描其他项目。

新建 Skill 生成最小有效 `SKILL.md`；目录导入按浏览器提供的完整文件集合写入 `.staging`，校验路径、根 `SKILL.md` 和原生解析结果后再以目录 rename 发布。缺少主说明、重名、编码无效或超过有限请求体时整体拒绝，不覆盖既有资源。导入、编辑和删除只修改全局副本，不修改所选来源目录，也不执行其中的脚本、安装依赖或加载扩展。所有文件按原字节保存；文本可逐文件编辑，二进制保留并标明类型。

文件操作只接受资源 ID 和 Skill 内相对路径，拒绝绝对路径、越界、目录/文件冲突和符号链接逃逸。保存和删除带已读取版本，较旧写入返回冲突并保留新值。根 `SKILL.md` 不能单独删除，保存不能隐式更改 Skill 名称。

删除整个 Skill 时，校验版本和使用状态后把外层管理目录原子移入 `.removed`，这一步使所有项目无法再列出或加载该资源；重新导入不会恢复旧分配，随后清理文件；删除参考文件或子目录采用同样的移出方式，角色引用保留。移出前失败则原条目仍有效；移出后清理失败时接口明确报告“删除已生效，清理失败”，以当前目录查询为准。`.staging` 和 `.removed` 不作为可用库，也不通过资源 API 访问；本次不提供回收站、版本历史或后台恢复器。

三个角色各自在当前项目从全局库和本项目资源中选择 Skill 并保存补充 `AGENTS.md`。每角色同名仅启用一份，换源须核对来源和路径并确认，由服务端原子替换；取消或版本冲突不改选择。选择只引用整个目录，创建或导入不会自动分配。角色选择或指令保存后，下一次空闲调用读取当前值并比较资源 key（所选目录、主说明内容、角色指令）；正在初始化、执行、处理工具或已排队续接的调用保留已接受配置。若某个自管 Skill 正被任一项目的活动调用引用，通过设置修改或删除其目录内容会返回忙碌错误；仅修改选择或指令不触发该保护。该保护属于资源管理 API，不是对完整文件工具的安全沙箱。

SDK 保持 `includeDefaults: false`，只有角色明确选择且有效的目录会进入原生 Skill 索引；用户、项目或包内未选择的 Skills 不自动加入。系统提示只含名称、描述和路径。委派显式指定的不同 ID 按首次出现顺序各传入一次主说明和目录。Runtime 在创建 Worker 前按本次快照校验全部 ID，继续为自管项保留租约。选择失效或主说明不可读时，显式引用返回错误，不改读同名项。带 Skill 正文的委派发生模型调用失败时，TaskLead 和公开日志收到带 Worker ID 的失败摘要。省略字段或传空数组时照常按需读取，支持文件始终按需从对应源目录读取。聊天 `$` 和显式委派按 ID 校验，不以同名项替代失效引用；使用记录指向对应资源。外部内容可能被其他进程修改，已受理调用不热切换选择，但按需读取不保证冻结字节。角色 `AGENTS.md` 在正常项目/用户共同上下文之后追加，仅当前角色生效，不逐轮累加；空内容表示无额外补充，旧内联 `prompt` 不会恢复为另一份默认认知。

任务标签的自动分类方法属于所选 Main Harness，应用只提供标签数据、`set_task_tags` 工具和校验。默认 Main 包会查询已有名称并优先复用，通常为新目标给出 2–3 个简短标签；自定义 Main 包可以替换分类习惯，不会被追加默认分类。用户可以在 Main 对话中直接要求增删标签，Main 通过 `set_task_tags` 提交完整列表并保存，不需要创建工程 Task。

## 编写一个主 Harness

主包必须声明至少一个启用的 extension，让默认认知自动进入模型上下文。最小目录：

```text
my-harness/
  package.json
  index.ts
  instructions.md
```

`package.json`：

```json
{
  "name": "my-harness",
  "type": "module",
  "pi": { "extensions": ["./index.ts"] },
  "peerDependencies": { "@earendil-works/pi-coding-agent": "*" }
}
```

`index.ts` 可以沿用默认包的加载方式：

```ts
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  const text = readFileSync(new URL("./instructions.md", import.meta.url), "utf8").trim();
  if (!text) throw new Error("Harness instructions are empty");
  pi.on("before_agent_start", (event) => {
    event.systemPromptOptions.sections.pidone_harness = text;
  });
}
```

正文在扩展初始化时读取，缺失或空正文直接报告加载错误。固定 section 保留基础系统指令和其他资源，也避免每轮重复追加角色正文。不要仅把默认认知放进 `pi.prompts`：它是按需调用的命令模板，默认不会自动应用。extensions、prompts 等其他资源仍通过原生 `pi` 清单提供；可用 Skills 的发现范围遵循上述项目选择。

## 修改、生效和恢复

修改本地包正文后，重新创建或加载 Agent 才使用新内容；正在执行的调用和工厂缓存的 Actor 不热切换。当前调用先结束或中止，再重新装载配置。重启工作台会重建后续会话 Actor，原会话记录仍保留；Task 的中断状态按现有机制如实记录，不声称自动续跑。

维护默认包后运行 `pnpm build`，构建会将完整包资源复制到 `dist/harness/`；开发启动直接读取 `src/harness/`。默认来源相对于应用模块定位，因此打开 TODO 等其他项目时不需要把包复制到目标项目。构建产物部署时一并携带 `dist/harness/`。外部 npm/Git 包使用 Pi 原有安装与来源机制。

加载、构建包检查见 [Harness 加载检查](validation.md#harness-加载检查)。受控模型验证接线及生命周期；角色方法的真实协作、目标变更和恢复验收见 [Harness 协作与恢复](validation.md#harness-协作与恢复)，启动、复用、重启和停止的行为验收见 [Main 运行边界](validation.md#main-运行边界)。

## Runtime 输入事实

应用不维护另一份角色 Prompt，内部 JSON 输入提供事实：

| event | 含义 |
| --- | --- |
| `task_created` | 已确认目标创建了 Task，含当前 scope |
| `task_start` / `task_continue` | 当前后台任务及真实目标、工件、结果和检查记录 |
| `worker_assignment` | TaskLead 给出的 assignment 与所属 scope，有指定时另含本次 skills 的 ID、名称、目录及主说明 |
| `task_paused` / `task_failed` | 实际状态及 reason / error |
| `task_delivered` | 已验证成果及 result |
| `lead_request` | TaskLead 提交的 message，供 Main 对齐 |
| `goal_update` | 已确认的新 goal、oldScope 和材料引用 |
| `goal_update_failed` | 未生效的 proposal、当前 scope 和 error |
| `question_answer` | 用户回答的问题标识、原问题正文和可读回答正文 |

Runtime 按 Task ID 调度，每个 Scope 同时最多运行一个后台 job。新建和获准继续的 Task 可与所有其他 Task 并行执行。结构化问题的回答交给提问的 TaskLead 一次，暂停只停止指定 Scope 的活动。

默认后台输入按每次实际加载的主包分别选择。默认 `task_start` 带实际 TODO、工件和完整证据索引，`task_continue` 保留目标、状态、待复核写入和当前分工，`changedWorkItemIds` 标出上次接收输入后发生变化的分工。首次、恢复、换目标或无法确认游标时按完整索引核对。SDK 接收后才消费复核事实，前台插入不会提前清空。默认 `worker_assignment` 保留顶层 assignment、写入范围、验收与产物、前置报告、结果契约和选定 Skill 主说明。显式配置主包的角色保留原输入，另一个角色独立选择。

| `read_scope` 参数 | 可见内容 |
| --- | --- |
| `{}` | 保留原完整返回，结果和检查各最近 12 项 |
| `{"view":"summary"}` | 目标、材料及索引。TaskLead 还可查看实际 TODO、分工、Worker Skills |
| `{"view":"result","workerId":"W-…"}` | 该 Worker 的公开结果前 10,000 字符、执行状态及可确认的分工状态 |
| `{"view":"check","checkId":"check-…"}` | 该检查的名称、命令、版本、退出码及输出末 5,000 字符 |

ID 取自同一 Task 当前可见的索引。详情和索引用 `truncated` 标明展示截断，`goalState` 为 `current`、`historical` 或 `unknown`，只描述目标版本关系。缺少可信代码版本时 `codeSha` 为空。检查版本仍须与实际候选和最新检查核对。记录不再可见时返回不可取得，不能按名称替换。Worker 不读取其他成员的私有会话。

scope 含 task、attachments、results、checks；目标更新时还含 `control: { kind: "goal_update", goal, attachments }`。该控制工作使用同一个 Task 的工作区和停止信号，由 TaskLead 亲自修订规划工件，复核后提交 `complete_plan_update`。旧后台执行保持停止。Runtime 按当前 schema 的 `artifacts[].generates` 和 `apply.tracks` 比较文件路径和内容，确认计划已有变化且校验通过后才更新目标版本并恢复执行。指向同一文件的符号链接只计一次。已有 Task 在确认请求的模型预检期间被暂停时，该请求取消，用户可以重新确认原提案。暂停也覆盖工件准备、模型解析、TaskLead 编写、等待回答和最终校验。提交新版本前停止，任务保留旧版本及已写工件；提交后、重新启动前停止，任务保留新版本并保持暂停。同一 Task 在停止时已排队的目标更新也一并取消。

目标更新从准备到收尾完成期间，外部“继续执行”请求返回 `GOAL_UPDATE_IN_PROGRESS`，不会打断正在修订计划的 TaskLead。成功后按新目标自动调度；操作失败或旧版本请求被拒绝后会释放该保护，未完成工件仍按现有规则保持暂停。多个目标变更排队时，前一个完成不会提前解除后一个的保护。

`delegate_worker` 校验并登记分工后返回 `accepted`、`assignmentIds` 和 `goalRevision`，Worker 结算由 Task 后台管理。自定义 TaskLead Harness 通过 `read_scope` 的 `workItems` 读取当前版本的分工状态、关联 Worker ID 和实际结果或失败原因。首个 Worker 实际执行时才记录任务开工。普通 Worker 批次结算及单项撤销确认可以触发同一 TaskLead 续接，在途的聊天回合和有效答案沿用原会话处理。

`cancel_work_item` 使用同一 Task 下的 `assignmentId` 与 `goalRevision`。返回 `cancelling` 表示停止请求已受理。通过 `read_scope` 确认对应分工结算为 `cancelled` 后，再以新分工 ID 委派接手。批量分工的依赖属于同一次委派，写入范围用于调度互斥。

Harness 根据这些事实选择沟通、委派和交付方法；工具参数、返回值、状态前提以及真正的目标版本、停止和证据校验仍由代码保证。

## 完成判断与退出

默认 TaskLead 在委派说明中引用原 TODO，列明还有什么要验证、由谁修改哪些文件。局部修复和定向验证优先由一个 Worker 一起完成。按判断难度选档，偏离常规时写明依据。独立就绪项同批启动，串行交接应有真实依赖、写入冲突或独立验收要求。支持批量委派的版本可以同时核对固定基线、审查候选中的旧控件。若审查发现需要修改，同一 Worker 可在分配范围内修复并定向复测，等候选确定后再启动最终全量检查。

有直接后继时，TaskLead 在 WorkItem 中列明后继开工所需的产物、定向验证和其余检查的负责人。Worker 在取得当前版本所需证据后交回结构化结果并结束分工，其他线索随摘要交给 TaskLead。必要证据缺失或失效时仍须复测或如实报告受阻。收到写入复核时，TaskLead 根据实际证据核对后继还在等什么，需要换人时沿用原分工的撤销和停写流程。TaskLead 核对适用版本与原验收条件，覆盖完整才勾选 TODO，部分覆盖只补剩余缺口。

默认 TaskLead 在接收、续接任务及复核成果时，核对当前目标、实际检查项和正式交付证据；全部满足后调用 `finish_task`，结束该 Task 的工程工作。没有新动作、空 Todo 或模型自述不能单独证明完成，也不应为保持运行而制造新的分工或重复验收。

Runtime 在 TaskLead 整次调用结束、用户问题及回答已按原规则处理后，于自动续跑前调用同一完成入口核验。证据齐全且没有尚在初始化或执行的 Worker 时，即使 Agent 漏调完成工具，也会进入现有 `completed` 终态；证据未齐继续原有工作路径，真实核验错误及停止信号仍按原规则处理。应用只检查事实，不在续接输入里追加另一份角色工作指令。

同一目标分支的受控整合依次执行。轮到本次请求时，读取最新目标提交，在临时 Git Worktree 完成归档、准备或核对候选。快进前重新核对来源和目标，并在索引锁下保护项目工作区。确认项目已合入后，下一项即可整合；各 Task 独立将自己的工作区同步至本次合入的提交，并在该版本上验证。与交付无关的本地文件和暂存状态可以并存。

默认 TaskLead 根据已验证的改动撰写合并消息。自定义 TaskLead Harness 调用 `integrate` 也要传入完整的 `message`，例如 `{"message":"fix(storage): prevent deadlock"}`。Scope、正文及 footer 可选，subject 最多 50 字符且末尾无句号。Runtime 在停止预览前返回输入错误，TaskLead 可以修正参数继续。正式整合通过本次 Git 调用指定 UTF-8 编码与空白清理规则，保留非 ASCII 字符和以 `#` 开头的正文。仓库 Git hook 改写后的候选消息也会在应用到目标分支前接受格式检查。

参数通过校验后，正式 `integrate` 尝试从停止预览开始。运行中的 Task 遇到已知阻塞、未知异常或单次工具中断时，Runtime 记录已有事实和诊断。同一阻塞下重复调用直接返回记录。TaskLead 可在本轮说明方案、修改计划、委派修复或提问。缺验证证据时，同一提交补齐成功验证即可重试。实现冲突则依据通过验证的修复版本重试。用户问题沿用原会话的回答通道。

受调度的 TaskLead 通过 `ask_main` 转交当前工作需要的决定时，即使尚未调用 `integrate`，Runtime 也会在回合结束、在途 Worker 收尾后记录等待并停止该 Task 的自动续跑。同一等待只通知发起 Main 一次。仅转告事项可传 `waitForDecision: false`，允许当前工作继续。Main 用 `resume_task` 续接原 Task 时可通过 `decision` 传入用户的对应决定。仅要求继续时重新核对一次，若仍只汇报相同等待，该 Task 再次停下。

当前回合结束且阻塞仍待处理时，Runtime 保留原因和下一步，该 Task 停止自动续跑，卡片进入「需处理」。若项目已合入且 Task 索引被外部 Git 操作占用，用户明确继续后，AI 核对实际版本并续办同一候选的同步和验证。Task 暂停、删除与服务关闭继续使用各自的停止流程。

明确继续允许 Task 重核一次。仅查询状态，或在相同目标与提交上重复已有的成功检查时，Task 回到原等待。补齐缺失证据或核实修复后可以推进下一轮。

测试与浏览器检查分别采用当前目标和整合版本的最新结果，且在异步证据读取结束后选择。最新失败会阻止完成，复测成功后可以正常完成；旧目标或其他版本的失败不参与本次判断。验证历史保持完整，交付只引用本次生效的两条检查。

完成后，该 Task 退出自动续跑，保留交付记录、有效运行入口和会话历史。其他 Task 按各自进度执行。卡片进入现有“已完成”列，发起 Main 沿用 `task_delivered` / `publish_delivery` 汇报同一成果；通知后仍保持完成，无额外用户确认。这一机制补齐已验证目标的收尾，不把尚未达成目标的停滞或空计划直接标为完成，也不自动处理历史暂停任务。

## Main 会话预览

默认 Main 用 `publish_preview` 在自己的会话发布图解或原型。说明图可独立发布；需要可操作方案时先用 `prepare_prototype` 取得工作目录，用原生工具编写文件，再把目录引用传给 `publish_preview`。工具返回消息 ID；多个方案的 ID、名称与 `ask_user` 单选选项对应，回答事实会带回原预览 ID。调整目录后可定点更新原卡，单纯选择用文字确认。讨论可以在创建 Task 前结束。

用户明确采用某个方案时，Main 在目标卡的 `prototypes` 中列出对应版本。确认后 TaskLead 与 Worker 从任务共享信息里的实际路径按需读文件，普通任务沿用既有流程。 原型文件的 read 事件公开记录读取路径和结果状态；源码按需交给实际执行读取的 Agent。

HTML 试用位置通过 `window.piPreview.view` 读取初值，`setView` 接受带短标识符的局部视图对象，例如 `window.piPreview.setView({tab:"logs"})`。Main 的默认方法随 Harness package 加载，服务端负责归属与输入校验。

预览沙箱会阻止原生表单提交。输入待办等本地交互用普通按钮的点击事件和输入框的 Enter 按键直接调用本地处理函数，保留输入法组合确认行为。Server 会在发布前拒绝包含已登记凭据的预览。

## 结构化提问

Main 与 TaskLead 各自拥有会话绑定的 `ask_user`；Worker 没有此工具。它用于需要用户补充信息或作决定时发布一个内嵌聊天问题，不创建 Task、不修改目标，也不代表实施授权。

| 参数 | 含义 |
| --- | --- |
| `question` | 问题正文，必填且非空 |
| `kind` | `text`、`single`、`multi`、`confirm` 或 `action` |
| `description` | 可选简短说明 |
| `options` | 选择项或动作，`{ id, label, description?, recommended? }`；`single`/`multi` 至少一项，`confirm` 恰好两个命名操作，`action` 一至八项，`text` 不接受选项 |

工具返回 `{ questionId, sessionId, kind, awaitingAnswer: true }`，问题本身保存为当前 Agent 会话中的 assistant 消息。默认 Main 问题使用 `attention`，TaskLead 问题留在 Task 会话并使用 `normal`。同一会话同时最多一个可提交问题；新问题替换旧问题的待提交指针，旧记录和已有回答仍可读。

回答通过 `POST /api/projects/<ProjectID>/sessions/:id/answers` 提交，正文为 `{ questionId, optionIds?, text? }`。服务端按问题类型校验选项归属和数量，并把可读答案保存为一条关联 `replyToQuestionId` 的 user 消息；同一问题最多一条回答，重复、跨会话、失效或空答案返回明确 4xx。问题、答案和关联关系随历史查询、实时事件和正常重启保持一致。Agent 随后收到上文表中的 `question_answer` 事实，其中包含问题标识、原问题正文和回答正文。

回答保存后界面立即显示已回答；活动 TaskLead 或目标更新回合持有的 waiter 则保留到执行方消费答案后才释放。提前到达的回答同样只交接一次，新问题不会丢弃已有回答；尚有待交接的回答时不能完成 Task。暂停、失败及关闭仍清理该执行方的等待，历史记录保持可读，不自动重发或恢复任务。

普通沟通用 `send_message` 或普通聊天输入。默认 Main 进入新变更探索时读取自身 Harness 包内的 `openspec-explore`，并用 `review_task_scope` 发布范围卡。用户回答该卡后，Main 读取包内的 `openspec-propose`，用 `prepare_task_plan` 在 `sessions/<session-id>/planning/<scope-id>/<change-name>/` 取得候选 OpenSpec 根目录。两个阶段资源由默认 Main Harness 提供，项目可选 Skill 仍通过角色的原生 Skill 清单发现。

服务端准备草稿与 Agent 调查、校验所用的 `openspec` 来自同一 PiDone 生产依赖。SDK 原生 shell 通过固定的绝对路径调用随包启动器，调用时入口缺失会报告安装故障。Main 按返回的路径和项目实际 schema 写齐工件，再用 `propose_task` 发布。Runtime 从就绪工件固化评审版本，保存在该会话的 `proposal-reviews/<proposal-id>/`，历史提案按已发布版本读取。

用户点「创建任务」后，Runtime 将对应版本交接到正式 Worktree、校验工件和材料，再发布 Task。初次 `task_start` 含工作区、change 和实际 TODO，TaskLead 核对后开始委派。已有 Task 的目标变更继续使用 `propose_change` 和独立确认；普通问题的回答不会触发新 Task 或目标变更。

提问后提问 Agent 结束当前回合并等待回答：Main 的后台 Task 通知继续写入 Task/事件记录，但不自动启动等待中的 Main；运行中 TaskLead 的自动继续和 Worker 结果都不能越过待回答问题，已委派 Workers 仍正常完成。用户暂停或关闭服务会取消等待而不要求先回答；暂停后的回答只进入 Task 对话，不自动恢复交付。回答已被接收后模型调用失败，保留已保存的用户消息并按原会话报告真实失败，不自动重发。普通聊天消息不会因为文字相似而被猜作正式回答。

## 旧内联 prompt 迁移

旧配置缺少 `harness` 时继续采用默认包；空 `roles.<role>.prompt` 可读取为无内容。非空旧字段会阻止对应角色调用，并指出配置位置，原文件不会被重写。将原内容迁入自己包的认知正文或补充 package extension，配置主包来源，再清空旧字段；其他角色设置无需删除。验证加载成功后再清理自己的配置备份。
