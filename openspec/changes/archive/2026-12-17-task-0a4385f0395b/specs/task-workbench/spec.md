# 设置弹窗与模型配置布局

## MODIFIED Requirements

### Requirement: Model settings use the selected refined B1 dialog

首页与项目设置 SHALL 共用受视口限制的居中弹窗。项目内的标题、范围切换和关闭控件 SHALL 位于同一固定顶栏，不另设重复的范围说明行。切换范围或分类时顶栏、导航及窗口边界 SHALL 保持稳定。桌面为左侧分类与右侧内容，窄屏分类可横滑；分类只显示图标、名称和选中高亮。回收站 SHALL 标明仅限当前项目。

桌面模型页 SHALL 按 A v1 左右并排显示模型库和四行分配；窄屏 SHALL 先库后分配，纵向滚动。模型库集中显示连接详情；分配区 MUST NOT 重复地址或模型编辑入口。角色选择以服务端确认结果为准，显式覆盖 SHALL 显示“单独指定”，恢复继承后移除标记。

编辑期间保存模型 SHALL 是唯一主操作。切换分类、范围或首次引导面板 SHALL 保留未保存表单、临时 Key 和测试状态。关闭所属弹窗 SHALL 丢弃草稿。非编辑状态 SHALL 支持用关闭按钮结束设置。表单标签、测试反馈和 Escape 关闭 SHALL 可访问。正式界面 MUST NOT 呈现原型的方案切换工具、示例数据或模拟测试。

#### Scenario: Switch scope without moving the dialog chrome
- **WHEN** 分别从首页与项目内齿轮打开设置，再在项目内切换范围或分类并滚动长内容
- **THEN** 首页以「全局设置」为标题并直达模型，不提供范围切换；项目齿轮默认进入「项目设置 → 模型用量」
- **AND** 项目范围切换与标题和关闭同排，切换或滚动不会移动顶栏、关闭、导航与窗口边界；分类仍可键盘导航
- **AND** 关闭为有本地化提示和可访问名称的纯图标；下拉打开时 Escape 先收起下拉，关闭设置后焦点回到可用入口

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
- **THEN** 添加位于模型库标题旁，编辑位于对应模型行尾；两者为纯图标，提供本地化可访问名称、悬停和键盘焦点提示、可见焦点及可点热区
- **AND** 表单提供接口类型、API 地址、API Key、模型 ID、可选上下文窗口、测试、保存及适用的取消操作。表单字段限于这些连接选项
- **AND** 桌面上已有配置的添加或编辑区域旁仍呈现四行分配，编辑期间不可改变分配
- **AND** 测试不自动保存，取消不保存草稿，保存成功后模型库才更新，未保存值不能显示为已保存配置
- **AND** 普通保存成功后回到模型库并留在设置，用户可以继续配置通知，自行发送后续消息

#### Scenario: Use long connection details on narrow and desktop screens
- **WHEN** 用户在受支持的桌面或窄屏尺寸使用包含长名称或长地址的设置，例如 1280×720 或 360×720
- **THEN** 模型库、默认及 Main、TaskLead、Worker 四行分配、测试和保存均可访问。长名称和地址在所属区域换行或截断，MUST NOT 侵入相邻区域或撑宽页面
- **AND** 模型库可以区分默认模型与上下文窗口来源；分配控件收起时优先显示模型名，展开时可查看完整模型名并辨别同名连接

#### Scenario: Keep a model draft while checking notifications
- **WHEN** 用户已输入未保存的模型信息，切换通知、操作提醒，再通过「模型」分类返回
- **THEN** 通知页仅呈现通知相关内容，MUST NOT 显示模型草稿状态或返回表单按钮。原四字段、窗口草稿、临时 Key 和模型测试状态在返回后保留
- **AND** 未保存草稿未进入模型库，分类导航只有图标、当前范围的分类名称及选中高亮
- **AND** 模型页说明共享范围与下次从空闲开始的调用生效；通知页说明偏好由当前浏览器和访问地址记住

#### Scenario: Visit the recycle bin without losing a model draft
- **WHEN** 用户编辑模型时切换到项目设置的回收站，查看任务后返回全局模型
- **THEN** 原模型表单、临时 Key 和测试状态保留，回收站不要求先配置或保存模型

#### Scenario: Edit a connection window without changing its assignment
- **WHEN** 选择已有模型连接，修改其窗口并保存
- **THEN** 返回模型库，该行显示已保存的有效窗口和来源，默认和角色分配保持不变
- **AND** 取消对另一连接的窗口修改后，原值保留
