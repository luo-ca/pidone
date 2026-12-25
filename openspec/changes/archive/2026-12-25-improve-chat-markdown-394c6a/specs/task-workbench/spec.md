# Spec Delta

## ADDED Requirements

### Requirement: 独立 Chat 助手正文按 Markdown 结构分层排版

Main 和 Task 的独立 Chat SHALL 让助手普通 Markdown 正文左对齐并使用现有居中阅读列的全部可用内宽，不再按 72ch 二次限宽。生成中的回复与历史消息对相同正文 SHALL 呈现一致的阅读层级。排版 MUST NOT 改写消息、改变 Markdown 解析规则，或影响用户气泡、系统消息、卡片、输入框和并排聊天的样式与操作。

#### Scenario: 从长回复中查找章节和列表
- **WHEN** 用户在桌面独立会话中阅读含多级标题、段落、加粗、分隔线及有序和无序列表的助手回复
- **THEN** 正文和列表为 15px，二级标题为加粗的 18px，主标题与小节层级可辨；章节间距大于相邻正文段落间距，分隔线不紧贴文字
- **AND** 列表圆点、序号与嵌套关系可见，换行文字对齐本项正文；会话栏开合后正文仍用足消息内宽，不改变原有阅读列与输入框对齐关系

#### Scenario: 对照流式回复和刷新后的表格、引用及代码
- **WHEN** 助手分段输出带列对齐的合法竖线表格、引用、行内代码及带缩进的代码块，用户在生成中查看已形成的内容，并在完成后刷新回看
- **THEN** 表头与数据行可区分，行间使用轻横线而非全网格，各列保持原文指定的对齐方式
- **AND** 引用有左侧引导线，行内代码与普通文本可区分，代码块独立呈现且保留缩进和换行；相同内容在生成中和回看时使用相同排版

#### Scenario: 窄屏阅读包含宽内容的回复
- **WHEN** 用户在 360px 或 390px 独立 Chat 查看包含长路径、多列表格和长行代码块的助手回复
- **THEN** 正文和行内长路径可换行，超宽表格和代码块各自可以横向滚动至末端，消息区及页面不产生横向溢出
- **AND** 消息可纵向滚读，输入框仍可操作

#### Scenario: 在同一会话切换阅读布局
- **WHEN** 用户查看包含用户消息、助手回复和评审卡的独立会话，再切换到并排布局并返回
- **THEN** 仅独立会话的助手普通正文采用上述排版；用户气泡仍靠右且正文不超过 72ch，评审卡沿用各自排版，并排聊天保持原样


## MODIFIED Requirements

### Requirement: Chat presents a compact integrated composer

Main 和 Task Chat SHALL 保留 D1 一体输入框，包含附件、独立多行展开、发送及适用的停止或暂停；Main 保留思考设置。会话身份与布局动作在 Chat 头部，不重复在输入框。正文与输入 SHALL 保持 14px 阅读基线、完整圆角、清晰焦点与错误反馈，独立 Chat 的普通助手 Markdown 正文按「独立 Chat 助手正文按 Markdown 结构分层排版」要求例外；思考菜单焦点不冒充编辑焦点。

#### Scenario: Open an empty compact composer
- **WHEN** 用户在 1280×720 或 360×720 视口、100% 缩放和默认字体下，打开模型设置已加载且可调整、无附件、无错误、无执行中回复且输入区未展开的空 Chat
- **THEN** 输入区以紧凑的输入行和工具行呈现，高度不超过既有 84px 上限，文字保持可读，四角完整圆润
- **AND** 附件、输入区展开及发送入口可见，当前会话在头部可见

#### Scenario: Keep actions usable with long content and running work
- **WHEN** 用户在长文字和多个附件存在时展开输入区，Main 正在回复或所选 Task 正在运行
- **THEN** 发送、多行展开/收起以及对应的停止生成或暂停任务操作仍可访问
- **AND** 长文件名、Thinking 档位和文字不会撑宽整个页面

#### Scenario: Distinguish editor focus from tool focus
- **WHEN** 文字输入框没有焦点，用户通过鼠标或键盘操作思考菜单
- **THEN** 整个输入组件不出现或闪现文字编辑焦点边框，思考控件的键盘焦点仍可识别
- **AND** 用户进入文字输入框后，输入组件提供持续、清楚的编辑焦点指示

#### Scenario: Toolbar order follows the selected D1 grouping
- **WHEN** 用户查看Chat并从输入框开始依次用 Tab 访问工具栏
- **THEN** 编辑发送操作依次可达，与视觉顺序一致
- **AND** 发送保持在编辑发送组最右侧

#### Scenario: A narrow running conversation retains its stop action
- **WHEN** 在 360px 宽视口中，Main 正在回复，当前工具栏同时存在思考、停止生成和发送操作
- **THEN** 必要时编辑发送组换行，停止生成与发送仍在输入组件和可用视口内
- **AND** 不为保持空闲态高度而隐藏动作、缩小输入文字或撑宽页面
