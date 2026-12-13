## MODIFIED Requirements

### Requirement: Project dashboard provides a global settings entry
项目控制面板右上角 SHALL 常驻仅显示齿轮图标的全局设置按钮，提供本地化悬停提示、可访问名称和键盘操作。弹窗 SHALL 以「全局设置」为标题，提供模型、Skills、通知、语言与服务日志，不展示范围切换或任何项目级设置。全局设置的读写与下载 MUST NOT 要求登记、打开或启动项目，也不得因操作而启动项目 Runtime。

#### Scenario: Reach settings without opening any project
- **WHEN** 用户在空项目列表或已有项目的控制面板点击齿轮，或通过键盘激活它
- **THEN** 在当前页面打开全局设置的模型分类，按钮没有常显文字，桌面和窄屏均可使用
- **AND** 关闭后可继续使用项目管理，手动打开的弹窗将焦点还给触发入口或仍可用的齿轮

#### Scenario: Manage global settings before adding any project
- **WHEN** 项目列表为空，用户从全局设置管理 Skills、配置浏览器偏好或读取和下载可用的服务日志
- **THEN** 各操作按原业务校验工作，不创建默认项目、项目数据或 Runtime，不要求模型已经配置
- **AND** 浏览器提醒偏好可以设置和检查，但首页不接收或路由任何项目的任务提醒事件
