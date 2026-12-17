# Harness packages

[返回 README](../README.zh-CN.md) · [使用指南](usage.md) · [验证指南](validation.md)

Agent 的默认工作方法在 Pi package 内维护。Main 直接完成明确要求的项目运行操作，对新实施需求先探索范围，再编写供用户评审的 OpenSpec 工件。TaskLead 核对 Main 交接的计划和实际代码，组织 Worker 实施，并对独立复核和正式交付负责。各角色使用同一 Pi SDK 底座，均具备文件读取、编辑、创建和命令执行能力，Task 协作工具在此基础上追加。SDK 基础提示、Pi 用户配置、项目通用指令、extensions 和提示模板继续保留。

每个打开的项目有独立的 Main Layer、Task Layer、SDK 会话、角色配置及工作区上下文。项目之间共享既有用户级模型配置、全局 Skills 与 Global 记忆，不跨项目复用 Actor、Task Scope 或项目级资料；关闭某项目的 Runtime 不改变其他项目的执行。

新委派要求 TaskLead 提供简短功能名、独立一句话 `objective` 和完整 `assignment`；批量分工还声明依赖、责任路径、验收标准与预期产物。公开分工按任务、目标版本和执行身份保存，历史执行可能没有此快照。执行摘要不包含 Worker 内部提示或 Skill 正文。

## 自动加载与按需记忆

默认角色先看本组资料，适用偏好以项目优先，当前用户明确要求与已确认任务边界优先于记忆。只有标题时按 ID 读回所需细节。Main 将交付相关要求列入待审设计或验收条件，确认后由 TaskLead 按本版策略实施和复核。后续记忆修改不改变已确认目标。自定义包可采用自己的工作方法，自动资料仍按实际角色选择。

SDK 在工作调用的 `context` 阶段给请求副本加入一段临时资料。新会话、排队输入、工具续接、重建、目标更新和压缩后继续都会重新选择。空库不附加内容，读取失败时不沿用旧正文，下次调用重新尝试。传输重试沿用该次输入。独立摘要、压缩、连接测试和预热不会触发额外加载。自动资料不追加到 SDK 历史，历史工具结果和已经发出的请求保留原样。

每次工作请求按执行角色先读 Project，再读同组 Global，同一范围按更新时间倒序、ID 升序。已有 Preference 在 3,000 个估算 token 内给出完整正文，放不下的偏好与 Fact、Decision、Procedure 共用 1,000 个估算 token 的标题索引。合计上限为 4,000，含转义、格式和遗漏提示。估算只用于选取资料，未列出的条目仍可搜索。未保存内容与待确认提案不参与加载，Main 跨组维护权限不扩大自动加载范围。

Runtime 为三个角色提供 `search_memory` 和 `read_memory`。搜索默认当前角色组，仅 Main 可在维护时显式指定其他组。TaskLead 和全部 Worker 各自只读取对应角色组，Worker 共用一组。Main 可用 `propose_memory` 提出具体修改，当前 Main 会话中用户明确确认后服务端执行，拒绝、过期、重复或版本冲突均不写入。TaskLead 和 Worker 不注册记忆写工具。角色约束仅适用于记忆服务，原生工具能力不变。

接收项目的 `pidone.sqlite` 按执行保存自动资料的来源、实际版本和首次及最近时间，包括该项目使用的 Global 条目。SDK 扩展可复制上下文或返回只读请求体。系统在扩展转换后核对本次自动资料的来源标记与完整内容，发送前只复制并清理带标记的字段路径。Responses 的字符串 `input` 和用户消息数组适用同一规则。确认资料存在且收到成功响应头或有效模型流事件才记为已发送。用户粘贴的相同正文不计为自动加载。

相同执行连续携带的同一组资料合并，索引只存元数据。主动读取按执行 ID 和 SDK 成功接收的消息条目 ID 去重，保留提供方原始工具调用 ID。跨轮复用调用 ID 不会合并独立读取。搜索不记正文。Main 证据只在该会话查询，Task 证据只归该任务和实际执行者。彻底删除 Task 同步清除其新记录。

升级时自动增加证据表，原有 `memory.sqlite` 条目、提案和主动读取快照保留。Task 查询合并两个来源，旧记录不推断执行 ID 或回填自动加载。回退需一起恢复服务、角色包和前端并保留新表。旧版本仅见旧格式，重新升级后可继续读两段历史。

## Main 的运行与实施边界

启动、停止、重启指定项目服务，以及查询端口、日志和入口，都沿用当前 Main 对话直接执行；明确运行指令已经授权该次操作，无需再确认目标或创建 Task。Main 可按已有脚本、依赖声明和锁文件完成必要安装或构建，保持源码、依赖声明、锁文件、项目配置与规格工件不变。普通启动可以复用有效服务，明确重启则必须执行并核对重启结果，停止前确认目标进程的项目归属。

运行失败如实反馈；若需要修改项目，另行明确修复目标并等待 Task 执行确认。临时运行不恢复旧 Task、不改写旧交付版本或验收依据，不调用正式交付发布；正式 Task 的启动、整合和行为验收仍由团队完成。试用人工待审候选时，Main 引导用户在提醒指定的原版本验收页运行或向原 TaskLead 请求，不用普通运行代替正式检查。这些方法只在 Main Harness 维护，不在 Runtime 添加另一套关键词分流或权限判断，也不增加运行模式开关。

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

结构化 WorkItem 的 Worker 单独调用 `submit_work_item_result`。参数与 `worker_assignment.resultSchema` 共用严格契约，只允许 `status`（`completed`、`failed`、`blocked`）和去除首尾空白后非空的 `summary`。调用方无需也不能指定项目、任务、目标版本、分工或执行。与其他工具混排、同轮多份或参数无效时，在同一会话按反馈重新单独提交。

摘要开头先交代已完成工作或阻塞、产物及证据位置，再补上关键决策、修改范围、被测版本与环境、验证结果、未解决问题和后续所需上下文。普通单项也用简短文本交代这些事实，无需逐栏填表。需要扩大写入范围时，Worker 在写入前主动交回。例如，分工只允许修改预览，排查发现下载也需修改。

```json
{
  "status": "blocked",
  "summary": "下载仍丢失零值。已改 preview.ts，按约定仅将未知耗时留空。当前工作区运行 node --test export.test.mjs，预览通过，下载断言失败。已排除数据源，需修改范围外的 export.ts 并复测下载。"
}
```

`{"accepted":true}` 表示候选已受理，Worker 正常结束本轮生成。收尾扩展仍可记录事实，排队消息及扩展要求的继续生成均不会启动新的模型请求。若收尾期间仍试图启动请求，执行将拒绝请求并丢弃候选。调度器在收尾停写、复核版本后保存结算，再释放占用。只有已结算的 `completed` 能满足该项依赖。受理后取消、失效或收尾失败均不采用候选。未尝试工具的旧包仍可按原契约返回一份 JSON，支持单个 Markdown 围栏和既有单行前缀 `JSON final report:` 或 `Done. Final structured result.`。尝试过工具后，正文不能替代回执。非结构化单项分工保留文本结果，不注册提交工具。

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
| `task_start` / `task_continue` | 当前后台任务及真实目标、工件、结果和检查记录。默认启动输入的 `workerSkills` 为空数组表示没有有效候选，`null` 表示读取失败，需按需重查 |
| `worker_assignment` | TaskLead 给出的 assignment 与所属 scope，有指定时另含本次 skills 的 ID、名称、目录及主说明 |
| `task_paused` / `task_failed` | 实际状态及 reason / error |
| `task_delivered` | 已验证成果及 result |
| `lead_request` | TaskLead 提交的 message，供 Main 对齐 |
| `goal_update` | 已确认的新 goal、oldScope 和材料引用 |
| `goal_update_failed` | 未生效的 proposal、当前 scope 和 error |
| `question_answer` | 用户回答的问题标识、原问题正文和可读回答正文 |

Runtime 按 Task ID 调度，每个 Scope 同时最多运行一个后台 job。新建和获准继续的 Task 可与所有其他 Task 并行执行。结构化问题的回答交给提问的 TaskLead 一次，暂停只停止指定 Scope 的活动。

默认后台输入按每次实际加载的主包分别选择。默认 `task_start` 带实际 TODO、工件、证据索引和 `scope.workerSkills`（相同 Worker 选择下与概览一致，只有 ID、名称、描述，空选择为数组，发现失败时标为不可用），`task_continue` 保留目标、状态、待复核写入和当前分工，`changedWorkItemIds` 标出上次接收输入后发生变化的分工。首次、恢复、换目标或无法确认游标时按完整索引核对。SDK 接收后才消费复核事实，前台插入不会提前清空。默认 `worker_assignment` 保留顶层 assignment、写入范围、验收与产物、前置报告、结果契约和选定 Skill 主说明。显式配置主包的角色保留原输入，另一个角色独立选择。

| `read_scope` 参数 | 可见内容 |
| --- | --- |
| `{}` | 保留原完整返回，结果和检查各最近 12 项 |
| `{"view":"summary"}` | 目标、材料及索引。TaskLead 还可查看实际 TODO、分工、Worker Skills |
| `{"view":"result","workerId":"W-…"}` | 该 Worker 的公开结果前 10,000 字符、执行状态及可确认的分工状态 |
| `{"view":"check","checkId":"check-…"}` | 该检查的名称、命令、版本、退出码及输出末 5,000 字符 |

ID 取自同一 Task 当前可见的索引。详情和索引用 `truncated` 标明展示截断，`goalState` 为 `current`、`historical` 或 `unknown`，只描述目标版本关系。缺少可信代码版本时 `codeSha` 为空。检查版本仍须与实际候选和最新检查核对。记录不再可见时返回不可取得，不能按名称替换。Worker 不读取其他成员的私有会话。

scope 含 task、attachments、results、checks；目标更新时还含 `control: { kind: "goal_update", goal, attachments }`。该控制工作使用同一个 Task 的工作区和停止信号，由 TaskLead 亲自修订规划工件，复核后提交 `complete_plan_update`。旧后台执行保持停止。Runtime 按当前 schema 的 `artifacts[].generates` 和 `apply.tracks` 比较文件路径和内容，确认计划已有变化且校验通过后才更新目标版本并恢复执行。指向同一文件的符号链接只计一次。已有 Task 在确认请求的模型预检期间被暂停时，该请求取消，用户可以重新确认原提案。暂停也覆盖工件准备、模型解析、TaskLead 编写、等待回答和最终校验。提交新版本前停止，任务保留旧版本及已写工件；提交后、重新启动前停止，任务保留新版本并保持暂停。同一 Task 在停止时已排队的目标更新也一并取消。

目标更新从准备到收尾完成期间，外部“继续执行”请求返回 `GOAL_UPDATE_IN_PROGRESS`，不会打断正在修订计划的 TaskLead。成功后按新目标自动调度；操作失败或旧版本请求被拒绝后会释放该保护，未完成工件仍按现有规则保持暂停。多个目标变更排队时，前一个完成不会提前解除后一个的保护。

### 实施策略与开工

默认 TaskLead 在新目标首次实施前核对计划、代码和验收条件，使用已有 Multi 委派。运行详情中的 MULTI 表示委派，一人也适用。对于依赖紧密或共享大量上下文的工作，TaskLead 优先交给一人连续处理，按新事实增减分工，无需改选策略或填满槽位。

策略与首动作合为一次 `report_progress` 调用。例如下列请求把排查和定向验证交给一名 Worker。

```json
{
  "executionStrategy": "multi",
  "goalRevision": 1,
  "summary": "预览和下载共用字段来源，交给一人追踪。",
  "firstAction": {
    "name": "delegate_worker",
    "args": {
      "workItems": [{
        "id": "duration",
        "name": "导出耗时",
        "objective": "让预览与下载都保留耗时列。",
        "assignment": "核对 TODO 1 的字段来源，修复映射并验证两处输出。",
        "thinkingLevel": "medium",
        "dependencies": [],
        "ownedPaths": ["src/export", "tests/export"],
        "acceptanceCriteria": ["两处均保留零值，未知耗时为空"],
        "expectedArtifacts": ["映射修改和两处输出的定向验证结果"]
      }]
    }
  }
}
```

Pi SDK 在同一调用中校验并执行嵌套动作，返回实际输出。不能并列调用或把声明拆成单独一步。声明被拒时同回复后续动作停止。首项已登记后重复相同声明只返回 `alreadyStarted`，不重放动作。后续派工直接用 `delegate_worker`，普通进展只传 `summary`。策略回执含 `recorded` 和 `executionStrategy`，任务事件及 `scope.strategy` 保留版本、策略和公开理由 `strategyReason`。后台决定按目标版本幂等，同版不能改选。仅用于调查的命令和规划工件修订使用原工具，不放入首动作。

已选 Single 的目标或显式指定 Single 的对照包仍由 TaskLead 直接实施。Single 首动作可用 write、edit、bash 或 powershell，复用计划校验，在实际执行前记录开工，不创建 Worker。策略声明或查看资料本身不算开工。

暂停、故障或同目标退改后沿用决定，先检查真实文件及证据。前台讨论、计划更新和待审检查不能声明实施策略。新目标校验生效后再判断，旧版开工历史保留。已有分工的旧任务接续原分工，不补写历史策略。已有自定义包可继续按原委派契约工作。策略记录不改变基础工具权限。

### Multi 的委派与续接

默认 TaskLead 的增量 `task_continue` 在 `scope.results` 中仅为本次新结算、同一目标且仍可见的分工提供 `summary` 和 `summaryTruncated`。摘要每项最多 512 个字符，本轮合计 1536，沿用最近 12 条结果的索引窗口。缺失、截断或与现场不符时按 `workerId` 查证。没有可靠增量游标时使用原有索引。公开摘要不证明代码版本或交付通过，必须结合真实产物核对。普通读取、Worker 及自定义包不附加这些摘要。

续接时先核对 `changedWorkItemIds`、`workItems` 的结算状态和实际差异。即使会话正常结束，分工也可能受阻或失败。在下载受阻的示例中，TaskLead 可保留同一版本与环境下已验证的预览结果，核实下载缺口后用新 ID 委派修复，在 `assignment` 交代零值约定、已排除的数据源、原改动和待复测的下载行为。成功前置的结果由 `prerequisites` 传递，受阻项不能作为成功前置。若修复改变了共用映射，应重新验证受影响的预览和下载。定向测试不替代独立验收、正式候选验证或整合后复验。

`delegate_worker` 校验并登记分工后返回 `accepted`、`assignmentIds` 和 `goalRevision`，Worker 结算由 Task 后台管理。自定义 TaskLead Harness 通过 `read_scope` 的 `workItems` 读取当前版本的分工状态、关联 Worker ID 和实际结果或失败原因。Multi 在首个实施 Worker 实际执行时才记录任务开工。普通 Worker 批次结算及单项撤销确认可以触发同一 TaskLead 续接，在途的聊天回合和有效答案沿用原会话处理。

单项直接传 `name`、`objective`、`assignment`、`thinkingLevel` 和可选 `skillIds`。批量请求的顶层仅有 `workItems`，这些字段写在各个数组元素里。两种形式混用时 `MIXED_DELEGATION` 标出冲突字段，整批未受理，可修正后使用原分工 ID。

`cancel_work_item` 使用同一 Task 下的 `assignmentId` 与 `goalRevision`。返回 `cancelling` 表示停止请求已受理。通过 `read_scope` 确认对应分工结算为 `cancelled` 后，再以新分工 ID 委派接手。结构化分工可引用本批或同一 Task 当前目标版本此前已受理的结构化 ID。普通单项文本委派仍独占，不能作前置。缺项、重复、成环会整批拒绝。既有前置失败、受阻、撤销或中断时后继受阻。新 ID 不会自动替换旧依赖。

在所有前置成功且路径可用的项中，Runtime 按受理先后和原数组顺序预约。等待前置不丢排位，路径冲突允许独立项先行。预约包含复检和初始化，收尾确认停写并处理完结算后才补位。直接前置结果按身份交接，不受近期概览窗口限制。排队或在途时正式检查仍返回 `WORKERS_ACTIVE`。

交付相关输入和工具回执应能区分任务来源、隔离候选与实际同步后的版本，并提供当前目标修订、交付版本、阶段及受管证据引用。审核内按需处理须绑定原 TaskLead 会话、指定交付版本与本次用户请求；明确的对话退改须关联本次真实用户消息。审核提醒携带原 Task、版本、摘要和代表证据，不为发送提醒唤起 Main 模型，不携带决定凭据。Harness 根据这些事实选择沟通、委派和交付方法；工具参数、返回值、状态前提以及真正的目标版本、停止和证据校验仍由代码保证。

## 交付方法与验收

TaskLead 在委派说明中引用原 TODO，列明还有什么要验证、由谁修改哪些文件。局部修复和定向验证优先由一个 Worker 一起完成。按判断难度选档，偏离常规时写明依据。独立就绪项同批启动，串行交接应有真实依赖、写入冲突或独立验收要求。支持批量委派的版本可以同时核对固定基线、审查候选中的旧控件。若审查发现需要修改，同一 Worker 可在分配范围内修复并定向复测，等候选确定后再启动最终全量检查。

例如创建接口依赖策略的持久化，先安排真实写入、重开和读回，再让创建接口依赖该分工；独立页面可同批实施。完整审批事务有单独的交回条件。若接口曾因字段缺失失败，明确上游修改者，并只指派一名负责人在修复后复测同一范围。交接接口位置、调用约定和验证结果。输入变化、独立验收及正式检查仍需核对，不能凭相同 Git 提交认定未提交的代码未变。

有直接后继时，TaskLead 在 WorkItem 中列明后继开工所需的产物、定向验证和其余检查的负责人。Worker 在取得当前版本所需证据后交回结构化结果并结束分工，其他线索随摘要交给 TaskLead。必要证据缺失或失效时仍须复测或如实报告受阻。收到写入复核时，TaskLead 根据实际证据核对后继还在等什么，需要换人时沿用原分工的撤销和停写流程。TaskLead 核对适用版本与原验收条件，覆盖完整才勾选 TODO，部分覆盖只补剩余缺口。

Main 在已审目标中明确成果与可核对的验收条件。默认 Web（包含混合或未明确分类的目标）；只有明确仅交付文件、文档、报告或命令的目标可声明 `verification: "non_application"`，并写明实际打开、执行或检查交付物的方式。取证类型不改变该约束。仅在有效新提案评审页，用户可在创建前选择人工验收；确认需求、改变目标或回答问题都不是批准合并。

Runtime 在 TaskLead 整次调用正常结束、用户问题及回答已按原规则处理后，于自动续跑前调用同一完成入口核验。证据齐全且没有尚在初始化或执行的 Worker 时，即使 Agent 漏调完成工具，也会进入现有 `completed` 终态；证据未齐继续原有工作路径，真实核验错误及停止信号仍按原规则处理。应用只检查事实，不在续接输入里追加另一份角色工作指令。

正常交付的后台 TaskLead 在已有恢复策略结束后仍遇到最终模型错误或阻止生成完成的压缩失败时，若已结束调用、工具副作用可确认且工作区仍有效，Runtime 关闭本轮准入，撤销未实际开工的分工，允许已开工的 Worker 按真实结果结算。收尾期间保留运行计时、原会话消息和回答，禁止新增派工、正式操作和自动完成。全部释放后保留故障原因，进入需处理。已经交付的结果保持原状。

前台对话、目标更新、单 Worker 失败、仍在重试或等待 HTTP 503、正常回复后的预防性压缩失败不触发上述隔离。来源未知、工程操作结果未确认或工作区失效时沿用停止和核对路径。用户暂停、删除、目标变更和停服优先。恢复原 Task 时由默认 TaskLead 核对计划、结算、文件、Git 和实际证据。已撤销或中断的分工也可能留下修改，先确认已有副作用，再用新 ID 补缺。服务重启和普通讨论不会自行恢复交付。

### 来源、候选与提交

1. TaskLead 核对实际目标、原型和非空且已完成的 TODO，用 `run_check` 验证任务来源，再用 `prepare_delivery` 准备隔离的实际候选，不更新目标分支。自定义包也应迁移到此入口，传入完整 Conventional Commits `message`，例如 `{"message":"fix(storage): prevent deadlock"}`。Scope、正文及 footer 可选；subject 最多 50 字符且末尾无句号。Git 提交保留 UTF-8 和以 `#` 开头的正文；候选消息经 hook 改写后仍须通过格式检查。
2. 在实际候选上做正式检查。Web 使用真实测试、受管 `start_preview` / `inspect_preview` 和实际 `browser_check` 交互；非应用实际核实成品或执行结果。Worker 可交回真实材料和定向检查，注明来源、版本、环境和限制；这不能替代 TaskLead 的正式验证。工具报告 `WORKERS_ACTIVE` 时，结束自动调用，等待分工解除或有效复核事实。
3. TaskLead 选择与目标相关且用户能核实的证据，用 `submit_delivery` 提交摘要、用法、真实限制、未验证项及非空证据。引用受管检查、预览或材料，不自行填造路径、记录或通过结果。原型仅用于目标对照，前后材料明确标注各自版本。业务取证方法在 Harness 中维护，Runtime 校验状态、版本、引用及可访问性，不替 Agent 判断证据对业务目标是否充分。

后台 TaskLead 可以使用 `run_delivery` 连续验证来源、准备和验证隔离候选。传当前 `goalRevision`、来源及候选用的 `candidateCheck`、正式复验用的 `mergedCheck` 和合并 `message`。Web 提供 `preview.command`，已知页面操作可加 `browser` 的名称和断言。待观察时根据回执用 `inspect_preview` 和 `browser_check`。非应用省略预览和浏览器参数。回执给出当前阶段、版本、检查引用及下一步，TaskLead 仍用 `submit_delivery` 冻结证据。

当定向检查已过、其余功能或验证仍未完成时，TaskLead 继续已确认的工作。遇到项目原有的检查失败，先分清与本次改动的关系，完成能独立推进的部分，再对缺少的授权、输入或范围决定请求澄清。仍未通过的验收项保持未完成。

`checks` 是操作记录。成功回执中的 `submissionRefs` 仅列本次适用引用，TaskLead 选取能证明成果的项并补上 `title` 和 `description`。例如来源测试 A、候选测试 B、浏览器检查 C 和对应实例 P，候选可用 `{"kind":"test","checkRef":"B"}` 和 `{"kind":"run","checkRef":"C","instanceId":"P"}`。仅预览无浏览器引用。误交来源 A 会整次拒绝，确认 B 和 C 仍有效后修正引用，不重做已有候选。正式同步后按 `integrated` 新结果追加证据。非应用成品、合法对比基线和单步检查仍按原规则使用，回执不授予批准或合并资格。出现失败后根据当前记录用单步工具补缺。

### 审核中的原会话

自动和人工共享交付路径，仅授权来源不同。收到人工待审回执后停止自主推进，不轮询、不继续计执行时间、不保留普通 Worker 占用或整合锁。发起 Main 按独立提醒引用原 Task 和交付版本，不能代批、不另问审批问题。人工授权只来自当前有效验收页的「验收通过并合并」，与聊天、普通回答、已读或「继续」无关；原生工具也不应用于绕开受管路径。

用户请求在原 TaskLead 会话按该版本处理。询问只分析；运行时按需准备同版候选；新的 Web 实例需实际执行浏览器行为并追加绑定该实例的运行证据，不能只在聊天贴 URL。非应用给出实际打开或执行方式。只按需要临时分工检查，同版补证通过 `submit_delivery` 追加，不覆盖原证据，不恢复后台推进；最新必需检查失败会阻止批准，真实复测通过后可继续判断。明确要求修改时引用本次真实用户消息走受管退改，随后在原 Task 复工并重送更高交付版本。历史消息、证据正文或单纯发现问题不触发退改；含糊先问，改变目标仍交 Main 确认。

### 应用、复验与退出

Runtime 根据持久授权依次取得同一目标分支的整合权。写入前重新核对获准候选、来源和目标，并保护用户的本地文件和暂存内容；版本漂移不继承授权。确认实际应用后释放整合权，各 Task 独立同步及复验。受阻时分别报告是否已发生写入、是否同步、复验是否通过；续接时先核对 Git，只处理尚未完成的步骤，不重合已应用版本。

TaskLead 可用 `ask_main` 转交阻碍执行的决定；Runtime 在回合及在途 Worker 收尾后停止自动续跑。同一等待只通知发起 Main 一次。仅转告可传 `waitForDecision: false`。Main 可用 `resume_task` 的 `decision` 交回相应决定，但不能代替人工批准。收到相同阻塞且没有新事实时结束本轮，不重复尝试或汇报。

在实际同步后的版本用 `run_check` 或再次调用 `run_delivery` 独立复验。Web 在固定检出上核实正式入口及浏览器行为，正式检查生成的构建产物可供同版预览使用。非应用重新核实并追加实际交付证据。即使 SHA 相同，候选记录也不能替代合并后检查；按目标、交付版本和阶段采用最新必需结果，避免旧成功遮住失败。全部正式条件满足后用 `finish_task` 收尾；回合结束的自动收尾共用同一核验，不准备候选、不授权、不合并。空计划、无新动作和模型自述均不能证明完成。

完成后保留版本证据、实际结果和会话历史，退出自动续跑。发起 Main 沿用 `task_delivered` / `publish_delivery` 汇报实际成果，无需再次确认完成。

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

默认 Main 只把整合前可验证的实施和定向验证列为 TODO。整合后的点击操作和预期结果保留在验收条件与交付说明中。旧混合项由 TaskLead 在当前工作区按原目标拆清，保留已核实成果和原验收要求，必要时交给 Main 更新目标。

用户点「创建任务」后，Runtime 将对应版本交接到正式 Worktree、校验工件和材料，再发布 Task。初次 `task_start` 含工作区、change 和实际 TODO，TaskLead 读回真实工件后可直接派工。无需为了重复信息额外请求概览，资料缺失或可能失效时补查。简单串行的契约、存储和调用方可由同一人实现和定向验证，契约能解锁多个模块时优先交回契约，登记真实后继，同时推进独立工作。已有 Task 的目标变更继续使用 `propose_change` 和独立确认；普通问题的回答不会触发新 Task 或目标变更。

提问后提问 Agent 结束当前回合并等待回答：Main 的后台 Task 通知继续写入 Task/事件记录，但不自动启动等待中的 Main；运行中 TaskLead 的自动继续和 Worker 结果都不能越过待回答问题，已委派 Workers 仍正常完成。用户暂停或关闭服务会取消等待而不要求先回答；暂停后的回答只进入 Task 对话，不自动恢复交付。回答已被接收后模型调用失败，保留已保存的用户消息并按原会话报告真实失败，不自动重发。普通聊天消息不会因为文字相似而被猜作正式回答。

## 旧内联 prompt 迁移

旧配置缺少 `harness` 时继续采用默认包；空 `roles.<role>.prompt` 可读取为无内容。非空旧字段会阻止对应角色调用，并指出配置位置，原文件不会被重写。将原内容迁入自己包的认知正文或补充 package extension，配置主包来源，再清空旧字段；其他角色设置无需删除。验证加载成功后再清理自己的配置备份。
