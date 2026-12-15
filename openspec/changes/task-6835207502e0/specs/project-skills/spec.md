# Spec Delta

## ADDED Requirements

### Requirement: Discover existing external Skills in scoped roots

Daemon 启动 SHALL 发现用户级 `~/.claude/skills`、`~/.codex/skills`、`~/.agents/skills`、`~/.config/agents/skills`；设置对应覆盖时分别以 `CLAUDE_CONFIG_DIR/skills`、`CODEX_HOME/skills`、`XDG_CONFIG_HOME/agents/skills` 替代 Claude、Codex、Universal 默认路径，不改变 Shared。项目初始化 SHALL 仅追加当前项目根相对的 `.claude/skills`、`.codex/skills`、`.agents/skills`。手动刷新 SHALL 重扫当前入口可见范围。仅索引含有效根 `SKILL.md` 的 Skill 目录及名称、描述、路径、来源等元数据，不预载正文或支持文件、不复制、不自动加载到全局库、不自动分配。

#### Scenario: Discover before any project is open
- **WHEN** Windows、Linux 或 macOS 用户首次启动，设置了部分覆盖，尚无项目
- **THEN** 仅有效用户级入口产生全局外部候选，替代前的路径不额外扫描，缺失入口不阻断其他资源
- **AND** 首页无需项目即可发现和刷新候选，不启动项目或返回项目资料

#### Scenario: Keep project resources local
- **WHEN** 项目 A、B 均已打开，A 刷新其项目目录新加入的 Skill
- **THEN** A 看到该项目资源和全局库，首页与 B 均不能列出、预览或分配 A 的项目项，即使持有其 ID

### Requirement: Load discovered global Skills only by explicit user selection

同一系统用户的首次引导和全局设置 SHALL 读写同一份外部全局加载选择，按稳定 ID 保存，刷新和正常重启后保留。默认无外部全局加载选择。自动发现 SHALL 仅提供候选；明确提交并验证发现范围和身份后才引用原目录进入全局库。全局库 SHALL 包含 PiDone 自管项及明确加载的全局外部项；项目 SHALL 仅组合该库及本项目发现项，另可呈现该项目原有的不可用分配。未加载全局项不得通过直接角色写入或库详情接口绕过边界。加载 SHALL 不产生全局角色默认值或任何项目角色分配，且不得复制、写删源文件。

#### Scenario: Reopen the same global selection
- **WHEN** 用户在首次引导加载部分外部候选，重启并在 Settings 打开「管理全局加载」
- **THEN** 回读同一加载选择；未加载项可重新找到但不进入项目可分配库，且未新增任一角色选择

#### Scenario: Unload and later reload a selected Skill
- **WHEN** 用户从 Settings 保存取消加载，且多个项目原已分配该项
- **THEN** 该资源不再可新增分配，不写删原目录也不改写各项目选择；原引用仅在所属项目显示不可用并可解除
- **AND** 重新加载同一有效身份后仍保留的分配可恢复，另一同名目录不得继承旧引用；已解除的分配不恢复

#### Scenario: Protect previously saved loading choices
- **WHEN** 用户取消管理草稿，或提交已过期选择、跨作用域 ID 或刚失效的新增候选
- **THEN** 取消不写；无效或过期提交明确失败，不部分保存或覆盖较新的选择

### Requirement: External identity follows the allowed real directory

同一作用域内经符号链接、Windows Junction 等入口指向同一实际 Skill 目录的条目 SHALL 合并并保留全部来源。不同实际目录即使同名同内容也 SHALL 独立，包括与自管项同名的情况。身份 SHALL 在重扫、来源别名增减、内容更新和正常重启后保持稳定。系统 MUST NOT 因入口改指或出现另一同名目录而转移已有分配。

#### Scenario: Merge aliases but not names
- **WHEN** Claude 链接至 Shared 的同一 Skill，Codex 和 PiDone 另有同名目录
- **THEN** 发现视图中的 Claude 与 Shared 别名合并，和 Codex 保持独立；明确加载后与 PiDone 自管项仍是三个独立条目
- **AND** 移除 Claude 别名不移除仍由 Shared 发现的既有加载与角色选择

#### Scenario: Ignore unsafe and invalid entries
- **WHEN** 存在无效说明、无法访问的目录、循环或失效链接、指向允许范围外的链接或内部目录
- **THEN** 跳过异常项继续发现；不得跨作用域或跨项目追踪链接，不扫描 `.system`、`.git` 等内部目录、npm 缓存、node_modules 或整个用户主目录
- **AND** 不执行 npx、安装依赖、运行 Skill 脚本或额外加载插件、指令文件

### Requirement: Enable only one Skill per name for a project role

系统 SHALL 按当前项目、角色和稳定资源标识持久保存选择；同一角色同一原生名称至多启用一份。切换同名资源 SHALL 以明确确认的新旧对象为准，一次完成替换；未确认、版本冲突或目标不可用 MUST NOT 造成原选择丢失或部分替换。不同项目、不同角色可选择不同版本。失效或取消全局加载的已选外部项 SHALL 保留分配、标明不可用并允许解除，同一资源恢复有效且仍属于可用库后仍遵循现存选择。

#### Scenario: Change exactly one role
- **WHEN** Main 和 Worker 已选自管版本，用户仅为 Main 确认换用同名项目版本后重启
- **THEN** Main 只选项目版本，Worker 仍选自管版本，其他项目不变

#### Scenario: Refuse stale switches
- **WHEN** 确认切换前另一入口已改变该角色同名分配，或新目标失效
- **THEN** 服务端拒绝过期切换并反馈原因，保留最新已提交的选择，不按名称挑选替代项

#### Scenario: Preserve or remove a missing assignment
- **WHEN** 已分配外部项消失后刷新并重启，随后原资源恢复
- **THEN** 缺失时当前项目可看到原分配但不能新增启用，恢复后仍选中的角色可再次加载，期间已解除的角色不再启用

## MODIFIED Requirements

### Requirement: Resource operations are confined to managed project paths

资源读取和写入 SHALL 沿用工作台现有本地访问来源限制，验证自管资源属于 PiDone 全局库、外部资源属于该入口允许的发现范围（全局外部库的文件读取还须验证明确加载），角色配置属于当前项目。文件操作 SHALL 只接受有效资源标识和资源内相对路径；绝对路径、越界路径、重复路径以及通过符号链接逃逸的访问 MUST 被拒绝。外部资源每次读取主说明或附属文件前 SHALL 验证目录归属和真实路径仍在对应 Skill 内；资源管理 MUST NOT 对外部源新增、编辑或删除文件、目录或整个 Skill。导入的内容 SHALL 作为文件数据保存，管理操作 MUST NOT 执行其中的脚本、安装依赖或加载其为扩展。资源保存或删除的并发旧值冲突 SHALL 明确拒绝，保留已确认的新值与客户端草稿，不自动重放写入。

#### Scenario: Reject a path outside the Skill
- **WHEN** 请求引用未授权资源、绝对路径、上级目录或逃逸链接
- **THEN** 服务端拒绝读取或修改，不返回或改写允许范围外的内容

#### Scenario: Preserve a newer file after a stale save
- **WHEN** 文件已被另一次成功保存更新，用户随后提交基于旧内容的草稿
- **THEN** 旧保存被拒绝，较新文件保留，草稿和冲突原因可供用户核对

#### Scenario: Reject external mutations and changed links
- **WHEN** 客户端在全局或项目资源接口直接提交外部 ID 写入或删除，或发现后的主说明、支持文件被换成越出本 Skill 的链接
- **THEN** 服务端拒绝对应操作，不返回越界内容、修改源文件或误作用于同名自管项
