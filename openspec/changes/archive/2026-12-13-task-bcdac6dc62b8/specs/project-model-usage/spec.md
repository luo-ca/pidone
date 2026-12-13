## MODIFIED Requirements

### Requirement: Usage stays within the existing settings dialog
系统 SHALL 在当前「项目设置」提供独立的「模型用量」分类，项目齿轮每次打开默认进入该分类；「全局设置 → 模型」只提供共享配置，不展示项目用量。两侧读取失败 MUST NOT 阻断另一侧；配置、测试和保存沿用原行为，模型用量仅查询当前项目。

#### Scenario: Navigate without losing dialog state
- **WHEN** 用户在全局模型填写配置草稿和临时 Key，再切换项目模型用量、展开模型、滚动并暂离该分类
- **THEN** 同次弹窗内分别返回时保留草稿、Key、测试状态、展开项和滚动位置
- **AND** 导航不保存、不测试、不调用模型，关闭沿用取消草稿和焦点返回语义
