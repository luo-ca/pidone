# Spec Delta

## MODIFIED Requirements

### Requirement: Main conversations remain independent and correctly routed

用户 SHALL 能创建和切换多路独立 Main 对话，各自连接使用 Main Harness 的完整 Agent。Main SHALL 负责需求理解、项目变更目标确认、创建 Task 及汇报，实施由 TaskLead 组织 Workers 完成。切换 SHALL 不停止后台对话或 Task。Task 进展、暂停原因和交付消息 MUST 仅自动投递给发起 Main。其他 Main 可主动查询当前事实。进展、运行和入口回复 SHALL 依据本次实际操作或查询。

用户明确要求运行既有项目或启停、重启指定服务时，Main SHALL 沿用当前会话的输入、反馈与回复路径，先说明将执行的操作，再直接执行并反馈实际状态及适用的访问入口。临时运行 SHALL 使用普通操作反馈，MUST NOT 添加模式选择、目标确认卡或任务卡，亦不得生成正式交付或替换原交付卡片。需要用户判断的修复目标或实际歧义 SHALL 依现有流程沟通。明确的运行指令无需再次确认。

#### Scenario: Delivery returns to the initiating conversation
- **WHEN** 会话 A 创建 Task，用户切到会话 B，而该 Task 完成交付
- **THEN** 交付消息属于会话 A；会话 B 仍保留独立上下文，并可主动查询该 Task

#### Scenario: Another conversation asks for the current result
- **WHEN** 会话 B 曾讨论某 Task，之后该 Task 已在会话 A 完成交付，用户又在 B 请求查看或运行成果
- **THEN** B 能查询最新状态并检查实际入口；若用户明确要求运行且需要启动，B 直接执行该次运行操作，不继续把旧进度当作当前事实，也不要求先切回 A

#### Scenario: Start a project within the current Main conversation
- **WHEN** 用户在 Main 中明确输入“运行 TODO Demo”，现有项目可直接启动
- **THEN** Main 在原对话说明正在执行的操作，实际检查运行状态后返回可用入口，过程无需重复确认
- **AND** 其他 Main 的会话、草稿和 Task 状态不因该次运行操作改变

#### Scenario: Show an actual runtime failure
- **WHEN** 用户要求运行项目，但启动命令失败或入口未就绪
- **THEN** 当前 Main 说明实际失败原因，MUST NOT 声称运行成功或返回不可用入口。若需修改项目，先明确修复目标供用户确认

#### Scenario: A restart request reports a new runtime result
- **WHEN** 用户在当前 Main 要求将指定项目服务停掉并重新启动
- **THEN** 同一对话反馈实际停止与启动结果，返回经过本次检查的入口，而不是只展示原服务链接或要求创建 Task

### Requirement: Task reminder preference persists within the browser origin

工作台 SHALL 在浏览器本地保存用户明确选择的“任务提醒”开关。在存储可用时，刷新或重新打开同一浏览器配置及同一源（协议、主机、端口）的工作台 SHALL 恢复最后一次成功保存的选择。设置页 SHALL 说明选择保存在该浏览器和访问地址，MUST NOT 将其描述为跨项目、浏览器或设备共享的服务端配置。没有有效记录时 SHALL 默认关闭。浏览器已授权通知也须遵守开关选择。

偏好记录 SHALL 仅保存开关选择及必要格式元数据，MUST NOT 保存通知权限、声音可用性、准备状态、音频对象、消息正文、去重记录或凭据。提醒能力 SHALL 按本次页面的浏览器状态判断。存储失败时，通知设置 SHALL 提供简短、可访问的说明，MUST NOT 阻断聊天或任务、自动重试或转存服务端。

#### Scenario: Remember an enabled preference across refresh and reopen
- **WHEN** 用户开启任务提醒，浏览器保存成功，随后刷新或在同一浏览器重新打开同源工作台
- **THEN** 开关恢复为开启，不要求用户再次切换开关
- **AND** 新消息的实际提醒方式按本次页面能力判断，读取历史不会补发提醒

#### Scenario: Remember a disabled preference despite existing permission
- **WHEN** 用户关闭任务提醒并保存成功，随后在通知权限已授权的浏览器中刷新或重新打开同源工作台
- **THEN** 开关保持关闭，后续消息不产生系统通知或提示音

#### Scenario: Start without a valid saved choice
- **WHEN** 浏览器没有提醒偏好记录、用户清除了网站数据，或已有记录无法解析为有效的开启或关闭选择
- **THEN** 页面正常打开，开关默认关闭，不申请权限或播放声音

#### Scenario: Another browser or origin has an independent preference
- **WHEN** 用户保存开启后使用另一浏览器配置，或用另一协议、主机名或端口访问工作台，且新访问范围没有有效偏好记录
- **THEN** 新访问范围仍默认关闭，不从此前地址或服务端复制该选择

#### Scenario: A preference read fails
- **WHEN** 浏览器拒绝读取提醒偏好
- **THEN** 页面以提醒关闭继续运行，通知设置说明无法读取保存的选择，聊天和任务仍正常可用

#### Scenario: A preference write fails
- **WHEN** 用户切换任务提醒，但浏览器拒绝保存此次选择
- **THEN** 当前页面按用户本次选择开启或关闭，设置中说明选择未保存且刷新可能恢复此前选择
- **AND** 不自动重试或发送服务端配置请求，任务与消息继续正常工作

### Requirement: Browser alert controls reflect notification and sound capability

工作台 SHALL 在设置的通知分类内以单一开关控制系统通知与提示音，分别只读展示通知权限和声音能力。查看、展开、收起或切换设置 MUST NOT 改变开关、申请权限、播放声音、保存或测试模型。开关按当前浏览器保存的有效选择恢复，缺失时关闭。关闭状态 SHALL 说明开启后的效果，MUST NOT 把尚未启用显示为失败。

用户明确开启或重试时 SHALL 申请所需通知权限、启用声音并短试听一次，准备时显示等待并防止重复启用。恢复已开启选择时 SHALL 独立读取通知权限和声音能力，MUST NOT 请求权限或试听。整体状态 SHALL 依据实际能力显示“已开启”“仅系统通知”“仅提示音”或“暂不可用”。能力被拒绝、不支持或执行失败时 SHALL 在对应方式旁说明原因，并保持其他可用方式及聊天和任务运行。通知被拒绝时 SHALL 指引浏览器网站权限。

关闭开关 SHALL 立即停止后续通知与提示音，保留历史及任务运行。通知 SHALL 即时生效，独立于模型保存。设置 SHALL 说明选择保存在当前浏览器及访问地址，提醒在工作台页面打开期间工作。

#### Scenario: The user enables alerts for the first time
- **WHEN** 用户从设置进入通知并开启任务提醒，允许通知且浏览器允许声音播放
- **THEN** 界面等待后显示两种方式可用并播放一次试听，此前页面加载和查看设置未弹出权限请求

#### Scenario: Notification permission is denied
- **WHEN** 用户拒绝系统通知权限，但声音已成功启用
- **THEN** 整体显示“仅提示音”，系统通知说明未授权并指引网站权限，新符合类型消息仍播放提示音，正文保留在会话

#### Scenario: Sound is unavailable while notifications are allowed
- **WHEN** 通知已授权但声音被阻止、不受支持或无法播放
- **THEN** 整体显示“仅系统通知”，声音状态及原因如实显示，新符合类型消息仍显示系统通知

#### Scenario: The user disables alerts and later refreshes
- **WHEN** 用户关闭提醒并成功保存，继续接收消息并刷新页面
- **THEN** 消息和任务继续更新，不播放提示音或显示新通知；刷新后仍保持关闭，不因已有通知授权自动启用

#### Scenario: Inspect reminder details without enabling them
- **WHEN** 没有已保存的开启选择，用户只打开设置、切换模型与通知并关闭，没有开启任务提醒
- **THEN** 提醒仍关闭，界面说明开启后的效果，未开启状态不作为失败。过程无权限请求、试听、模型写入或测试，关闭后焦点返回设置入口

#### Scenario: Retry unavailable channels explicitly
- **WHEN** 开启后存在可重试的能力失败或声音等待用户激活
- **THEN** 工作台 SHALL 为该能力提供用户触发的“重新尝试”。用户点击后复用启用动作，显示等待并防止并行重试，按当前浏览器权限准备能力及试听，反馈实际可用性及失败原因
- **AND** 系统 MUST NOT 自动重试、绕过被拒绝的权限或为不支持的方式提供重试

#### Scenario: Model settings cannot be read
- **WHEN** 模型配置查询失败，用户切换通知分类
- **THEN** 用户仍可查看、开启和关闭提醒并保存其浏览器偏好，通知不依赖模型查询或保存成功

#### Scenario: Restore allowed channels without a permission prompt or preview
- **WHEN** 已保存开启选择，用户重新打开页面，当前通知已授权且浏览器允许本页声音
- **THEN** 开关保持开启，两种能力可用，不申请权限、不播放试听或历史提醒
- **AND** 之后新到达的完整 Main `attention` 或 `completion` 消息仍按原规则提醒

#### Scenario: Restore while audio requires a user gesture
- **WHEN** 已保存开启选择，通知已授权，但重新加载后浏览器要求用户操作才能启用声音
- **THEN** 开关保持开启，整体显示“仅系统通知”，声音说明需要用户启用并提供“重新尝试”，不持续等待或自动试听
- **AND** 后续新符合类型消息可显示系统通知，点击“重新尝试”并成功启用声音后，两种方式都可工作

#### Scenario: Restore after notification permission changes
- **WHEN** 已保存开启选择，但重新打开页面时通知未授权、已拒绝或浏览器不支持通知
- **THEN** 开关仍保持开启。系统在通知方式旁说明本次权限或不支持的原因，加载、查看设置或收到消息时 MUST NOT 自动申请权限
- **AND** 可用的声音仍按原规则工作。用户明确触发“重新尝试”时才申请适用权限。已拒绝的权限仍指引浏览器设置

### Requirement: Model settings use the selected refined B1 dialog

首页和项目的设置 SHALL 共享紧凑、受视口限制的居中弹窗。切换范围或分类时，标题栏、关闭按钮、导航区域和窗体边界 SHALL 保持稳定。桌面为左侧分类、右侧内容区，窄屏模型内容为可滚动单列。分类 SHALL 仅显示图标、名称与选中高亮。回收站 SHALL 标明其范围仅限当前项目。模型库及添加或编辑区域旁 SHALL 呈现默认、Main、TaskLead、Worker 四行分配。模型库集中呈现连接详情，分配区 MUST NOT 重复地址和模型编辑入口。角色选择以服务端确认结果为准，显式覆盖 SHALL 显示“单独指定”，恢复继承后移除标记。

编辑期间保存模型 SHALL 是唯一主操作。切换分类、范围或首次引导面板 SHALL 保留未保存表单、临时 Key 和测试状态。关闭所属弹窗 SHALL 丢弃草稿。非编辑状态 SHALL 支持用关闭按钮结束设置。表单标签、测试反馈和 Escape 关闭 SHALL 可访问。关闭控件 SHALL 仅显示图标，提供本地化说明及可访问名称，关闭后焦点返回可用入口。正式界面 MUST NOT 呈现原型的方案切换工具、示例数据或模拟测试。

#### Scenario: Configure one default model first
- **WHEN** 用户首次打开设置或引导的模型面板并保存默认模型
- **THEN** 只需填写原四项模型信息，上下文窗口预选自动，三个角色自动继承，无需逐角色操作
- **AND** 保存前没有与保存竞争的完成主按钮
- **AND** 项目内首次保存在设置中返回模型库。首页手动进入设置保存首个默认模型后关闭弹窗。首次引导内保存后返回 Skills 并保留待选项

#### Scenario: Identify and remove a Worker override
- **WHEN** 用户为 Worker 单独选择模型，随后恢复使用默认模型
- **THEN** Worker 行先显示所选模型及单独指定标记，恢复后显示使用默认模型并移除标记
- **AND** Main 和 TaskLead 的设置不因该操作改变

#### Scenario: Keep add and edit actions distinct
- **WHEN** 用户打开添加或编辑表单，进行测试后选择取消或保存
- **THEN** 表单提供接口类型、API 地址、API Key、模型 ID、可选上下文窗口、测试、保存及适用的取消操作。表单字段限于这些连接选项
- **AND** 测试不自动保存，取消不保存草稿，保存成功后模型库才更新，未保存值不能显示为已保存配置
- **AND** 普通保存成功后回到模型库并留在设置，用户可以继续配置通知，自行发送后续消息

#### Scenario: Use long connection details on narrow and desktop screens
- **WHEN** 用户在受支持的桌面或窄屏尺寸使用包含长名称或长地址的设置，例如 1280×720 或 360×720
- **THEN** 模型库、四行分配、测试和保存均可访问。长名称和地址在所属区域换行或截断，MUST NOT 侵入相邻区域或撑宽页面

#### Scenario: Keep a model draft while checking notifications
- **WHEN** 用户已输入未保存的模型信息，切换通知、操作提醒，再通过「模型」分类返回
- **THEN** 通知页仅呈现通知相关内容，MUST NOT 显示模型草稿状态或返回表单按钮。原四字段、窗口草稿、临时 Key 和模型测试状态在返回后保留
- **AND** 未保存草稿未进入模型库，分类导航只有图标、当前范围的分类名称及选中高亮
- **AND** 模型页说明共享范围，通知页说明偏好由当前浏览器和访问地址记住

#### Scenario: Visit the recycle bin without losing a model draft
- **WHEN** 用户编辑模型时切换到项目设置的回收站，查看任务后返回全局模型
- **THEN** 原模型表单、临时 Key 和测试状态保留，回收站不要求先配置或保存模型

#### Scenario: Edit a connection window without changing its assignment
- **WHEN** 选择已有模型连接，修改其窗口并保存
- **THEN** 返回模型库，该行显示已保存的有效窗口和来源，默认和角色分配保持不变
- **AND** 取消对另一连接的窗口修改后，模型库仍显示原值
