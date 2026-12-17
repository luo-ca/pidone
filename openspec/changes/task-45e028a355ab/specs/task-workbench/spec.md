# Spec Delta

## ADDED Requirements

### Requirement: Global settings show PiDone product and version information
「关于 / About」SHALL 在同一只读面板展示 PiDone 现有图标与名称、一句产品简介、当前运行的 PiDone 构建或发行包版本，以及「使用指南」和「GitHub 仓库」两条官方文字链接。面板 SHALL 使用当前界面语言，不依赖模型配置或项目运行；查看时 MUST NOT 自动访问外部网站或查询更新。

#### Scenario: Identify the installed version before setting up a project
- **WHEN** 用户在尚无项目或模型配置的首页打开「全局设置 → 关于」
- **THEN** 可看到完整产品信息，版本与正在提供该工作台的构建或发行包相符，不显示项目版本或远端最新版本
- **AND** 不需要启动项目或访问外网；项目内进入该分类时看到同一份信息

#### Scenario: Follow an official link without leaving the workbench
- **WHEN** 用户通过键盘或指针激活「使用指南 / User guide」或「GitHub 仓库 / GitHub repository」
- **THEN** 对应的 PiDone 官方指南或仓库在新标签页打开，原工作台、设置窗口及已有草稿保留

## MODIFIED Requirements

### Requirement: Gear settings use responsive category navigation
项目弹窗 SHALL 以文字标明并支持切换「项目设置」与「全局设置」。项目范围只包含模型用量、Agent、回收站、任务执行记录；全局范围在两个入口中均为模型、Skills、通知、语言、服务日志、关于。切换范围或分类不离开弹窗；长内容可滚动。导航与正文 SHALL 共用弹窗白底，以留白分隔，不用整块灰底或贯穿竖线；只有当前分类常驻浅灰蓝高亮，范围选中态及各控件悬停和键盘焦点可辨。

#### Scenario: Desktop settings
- **WHEN** 用户在桌面以中文或英文打开或切换设置分类
- **THEN** 左侧导航图标等宽且不被挤压，完整标签单行显示，模型列表与分配区双栏对齐，模型配置作用范围可见

#### Scenario: Narrow settings
- **WHEN** 用户在 360px 窄屏打开设置并浏览分类
- **THEN** 分类维持单行横向滚动，键盘聚焦屏外分类时自动使其可见，模型列表与分配区上下排列，弹窗不超出视口且关闭与内容控件可达
- **AND** 范围切换可用键盘操作，方向键与 Home/End 可访问当前范围全部分类

#### Scenario: Switch categories while editing
- **WHEN** 用户带着未保存的表单或聊天草稿切换范围或分类，或在语言页更改语言
- **THEN** 切换不提交且未保存内容不丢失；关闭设置后焦点返回原入口或仍可用的齿轮

#### Scenario: Read the same global settings from each entry
- **WHEN** 用户从首页或项目成功保存共享配置，之后从另一入口打开相同分类并读取
- **THEN** 入口读取同一份已保存值，不创建或覆盖项目副本；浏览器偏好仍按浏览器和访问地址，服务日志仍按 PiDone 进程

#### Scenario: Reach About from either settings entry
- **WHEN** 用户从首页齿轮进入全局设置，或从项目齿轮进入后切到全局设置
- **THEN** 「关于 / About」是「服务日志 / Service logs」之后的最后一个全局分类，可用指针或键盘选中；360px 下正文不产生横向溢出
- **AND** 不新增其他入口；首页仍默认打开「模型」，项目齿轮仍默认打开「项目设置 → 模型用量」
