# Spec Delta

## ADDED Requirements

### Requirement: Project dashboard provides a global settings entry
项目控制面板右上角 SHALL 常驻仅显示齿轮图标的全局设置按钮，提供本地化悬停提示、可访问名称和键盘操作。弹窗 SHALL 以「全局设置」为标题，当前只提供「模型」分类，不展示项目级用量、其他项目设置或未来分类占位。

#### Scenario: Reach settings without opening any project
- **WHEN** 用户在空项目列表或已有项目的控制面板点击齿轮，或通过键盘激活它
- **THEN** 在当前页面打开全局设置的模型分类，按钮没有常显文字，桌面和窄屏均可使用
- **AND** 关闭后可继续使用项目管理，手动打开的弹窗将焦点还给触发入口或仍可用的齿轮

### Requirement: First model setup is dismissible and absent after configuration
首次进入控制面板并确认用户尚无模型配置时，系统 SHALL 自动打开全局设置的首个模型表单。用户 SHALL 能跳过并继续管理项目。已配置时 MUST NOT 自动弹窗或在首页保留任何模型提示区域。

#### Scenario: Skip once and return
- **WHEN** 无配置的用户首次看到弹窗并选择「稍后设置」或关闭
- **THEN** 首页显示未配置提示和「连接模型」入口，允许添加或打开项目；该入口和齿轮均能重新打开设置
- **AND** 在可保存偏好的同一浏览器同源刷新或回访时不再自动弹出；若浏览器阻止保存偏好，当前页面仍可关闭并继续操作

#### Scenario: Save or return with a configured model
- **WHEN** 首个默认模型保存成功，或进入首页时已经有全局配置或可用的既有用户级模型
- **THEN** 首页不显示引导、未配置提示、成功条、模型名或相应占位，齿轮仍可用；保存后不自动进入添加项目流程

#### Scenario: Unknown state is not an empty configuration
- **WHEN** 初始读取尚未完成，或配置读取失败
- **THEN** 不自动打开首次表单，不显示未配置提示；读取失败时可从设置查看错误并重试，项目管理仍可用
