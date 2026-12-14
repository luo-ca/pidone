# Spec Delta

## MODIFIED Requirements

### Requirement: Model settings use the selected refined B1 dialog

首页和项目的设置 SHALL 共享紧凑的居中弹窗外观、标题栏和关闭控件，受可用视口限制；切换范围或分类时标题栏、关闭按钮、导航区域及窗体边界保持稳定。桌面为左侧分类、右侧内容区，模型页的模型库及添加或编辑区域旁统一呈现默认、Main、TaskLead、Worker 四行分配。分类 SHALL 仅显示图标、名称与选中高亮，MUST NOT 显示“编辑中”“未配置”等状态标签。模型页 SHALL 说明共享范围，通知页 SHALL 明确偏好在浏览器和访问地址的范围，回收站 SHALL 明确只属于当前项目。

连接详情 SHALL 集中在模型库，分配区不重复地址和模型编辑入口。显式覆盖角色 SHALL 显示“单独指定”，恢复继承后移除此标记。添加和编辑 SHALL 提供接口类型、API 地址、API Key、模型 ID、可选的上下文窗口及测试、保存、适用的取消操作，不增加其他高级选项或模型能力开关。编辑期间保存模型 SHALL 是唯一主操作。切换分类或范围 SHALL 保留未保存模型表单、临时 Key 和测试状态；关闭设置丢弃未保存模型草稿。通知页 SHALL 仅呈现通知相关内容，用户通过「模型」分类返回原表单。除首页首次模型引导成功后沿用现有结束行为外，保存模型成功后 SHALL 返回模型库并留在设置，允许继续配置通知，并由用户自行发送后续消息。非编辑状态 SHALL 可用关闭按钮结束设置，角色选择提交后以服务端确认结果为准。

窄屏模型内容 SHALL 为可滚动单列，长名称和地址不侵入相邻区域或撑宽页面。表单标签、测试反馈及 Escape 关闭 SHALL 可访问；关闭控件仅显示图标并提供本地化说明及可访问名称，关闭后焦点返回可用入口。原型的方案切换工具、示例数据及模拟测试 MUST NOT 成为正式界面内容。

#### Scenario: Configure one default model first
- **WHEN** 用户首次打开设置并保存默认模型
- **THEN** 只需填写原四项模型信息，上下文窗口预选自动，三个角色自动继承，无需逐角色操作
- **AND** 保存前没有与保存竞争的完成主按钮
- **AND** 项目工作台内保存后仍在设置中，用户可继续配置通知或主动关闭

#### Scenario: Identify and remove a Worker override
- **WHEN** 用户为 Worker 单独选择模型，随后恢复使用默认模型
- **THEN** Worker 行先显示所选模型及单独指定标记，恢复后显示使用默认模型并移除标记
- **AND** Main 和 TaskLead 的设置不因该操作改变

#### Scenario: Keep add and edit actions distinct
- **WHEN** 用户打开添加或编辑表单，进行测试后选择取消或保存
- **THEN** 测试不自动保存，取消不保存草稿，保存成功后模型库才更新，未保存值不能显示为已保存配置

#### Scenario: Use long connection details on narrow and desktop screens
- **WHEN** 用户在 1280×720 桌面或 360×720 窄屏使用包含长名称、长地址的设置
- **THEN** 模型库、四行分配、测试和保存均可访问，内容在所属区域换行或截断，页面不横向溢出

#### Scenario: Keep a model draft while checking notifications
- **WHEN** 用户已输入未保存的模型信息，切换通知、操作提醒，再通过「模型」分类返回
- **THEN** 通知页没有模型草稿状态或返回表单按钮，原四字段、窗口草稿、临时 Key 和模型测试状态在返回后保留
- **AND** 未保存草稿未进入模型库，分类导航只有图标、当前范围的分类名称及选中高亮

#### Scenario: Visit the recycle bin without losing a model draft
- **WHEN** 用户编辑模型时切换到项目设置的回收站，查看任务后返回全局模型
- **THEN** 原模型表单、临时 Key 和测试状态保留，回收站不要求先配置或保存模型

#### Scenario: Edit a connection window without changing its assignment
- **WHEN** 选择已有模型连接，修改其窗口并保存
- **THEN** 返回模型库，该行显示已保存的有效窗口和来源，默认和角色分配保持不变
- **AND** 取消对另一连接的窗口修改后，模型库仍显示原值

### Requirement: Chat displays actual per-reply execution activity

Main 与 TaskLead Chat SHALL 在回复署名之后、正文之前用一行展示本轮已确认的实际 Thinking 档位及最新公开执行动态，不重复显示处理占位。动态 MUST 按会话和回复归属，由实际公开事件推进；没有事件 MUST NOT 轮播，未知档位或进度 MUST NOT 猜测。服务端 MUST NOT 向 Chat 发送私有推理、服务端认证字段或未经批准的原始参数和输出。上下文压缩开始、成功和失败 SHALL 沿用该行与本轮日志，Worker 沿用所属 Task 的公开执行记录。界面 MUST 区分回复完成、回复失败和已停止，失败时明确反馈可公开的原因，MUST NOT 展示私有摘要。

#### Scenario: An event arrives during a reply
- **WHEN** 当前回复收到新的公开执行动态
- **THEN** 该回复的单行动动态向上切换到新内容，其他回复不受影响，流式正文继续显示
- **AND** 无新动态时内容保持不变，减少动态效果偏好下不使用滚动过渡

#### Scenario: Read the activity log and revisit it after the reply
- **WHEN** 用户用键盘或指针激活状态行
- **THEN** 同一回复内展开或收起可滚动的本轮日志，键盘焦点可见，上翻时新日志不强拉到底
- **AND** 回复结束自动收成一行且可重新展开，停止或失败如实标识且无进行中动画

#### Scenario: Use either existing Chat layout
- **WHEN** 用户在桌面或窄屏使用独立或并排 Chat
- **THEN** 状态行及原有输入、正文、历史和停止或暂停操作仍可用，既有无动态数据的历史保持可读

#### Scenario: Task Chat reports the adopted level independently of settings changes
- **WHEN** 一轮 TaskLead 回复采用的档位与之后保存的偏好不同，或模型能力使该轮采用了不同于已保存偏好的档位
- **THEN** 该回复中只读的 `Thinking` 信息显示该轮采用的档位，包括 `off`，不随当前设置重写，不把未记录的旧回复猜测成默认档位
- **AND** 后续从空闲开始的回复各自显示其实际采用的档位

#### Scenario: Show a compaction while continuing the same reply
- **WHEN** 正在生成的回复开始压缩上下文，随后压缩成功并继续生成
- **THEN** 回复动态显示“正在压缩上下文”，成功后显示压缩完成，实际续接时继续显示后续动态，不在压缩期间提前显示已停止或回复完成
- **AND** 用户可在压缩期间使用已有停止或暂停操作，回复结束后仍可展开查看公开事件

#### Scenario: Explain a failed recovery
- **WHEN** 截断后恢复失败或因上下文预算耗尽不能继续
- **THEN** 本轮显示“回复失败”，保留已经显示的正文并说明已知原因，未知具体错误时不猜测提供商故障或用户操作
- **AND** 确认本轮被中断时显示“已停止”，重新打开历史仍能区分上述状态

## ADDED Requirements

### Requirement: Global context settings expose the effective window and compression policy

首页和项目内的「全局设置 → 模型」SHALL 共享同一上下文设置区域，说明跨项目范围及下一次空闲调用生效。默认窗口 SHALL 仅提供 128K、256K、512K、1M、自定义，初值 256K。连接窗口 SHALL 在同一组选项前提供默认的「自动」。模型库 SHALL 显示有效窗口及来源，区分自动识别、全局默认和单独指定。全局自动压缩默认开启，触发比例 SHALL 仅提供 80%、90%、自定义，初值 80%。固定文案 SHALL 支持简中与英文。

#### Scenario: Preview global and connection-specific thresholds
- **WHEN** 自动压缩开启，用户将默认窗口设为 256K、比例设为 80%
- **THEN** 界面即时显示预计在 204.8K tokens 触发，明确以实际连接窗口为准，预算不足时可能提前压缩
- **AND** 当连接单独选用 1M 时，该连接的预计位置为 800K，预览不改变已保存的设置

#### Scenario: Enter custom values and preserve input on errors
- **WHEN** 用户选择自定义窗口或自定义触发比例
- **THEN** 仅对应自定义项出现标明 tokens 或百分比的数字输入框，输入变化后更新有效预览，无效值在字段附近说明原因且不能提交
- **AND** 保存冲突或写入失败保留输入，取消或关闭放弃未保存修改，不影响服务器已确认值

#### Scenario: Toggle compression without losing the selected percentage
- **WHEN** 用户选择 90% 后关闭自动压缩
- **THEN** 隐藏触发比例、自定义比例输入和压缩位置预览，保留窗口设置可用，重新开启显示先前的 90% 和更新后的预览

#### Scenario: Use context controls with a keyboard on a narrow screen
- **WHEN** 用户在 360×720 窄屏通过键盘选择自定义值、保存或取消
- **THEN** 控件有可访问名称，焦点可到达输入、反馈及操作，内容在原设置窗体内滚动，无横向溢出，退出后焦点回到可用入口
