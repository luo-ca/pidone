## MODIFIED Requirements

### Requirement: Usage is loaded on demand and expanded in place
用量 SHALL 在进入时按需读取，区分加载、无记录、读取失败和手动重新读取。成功时 SHALL 突出项目已记录总 Token，按总 Token 降序展示模型的总量与缓存命中率，保留连接标识并标记仅历史记录。项目总 Token 大于零时 SHALL 展示各模型用量占比条和一位小数的百分比，明确区别于缓存命中率。模型行 SHALL 可通过键盘和指针切换展开，至多一项；Task 按总 Token 降序，Main 单独列出，两者明细展示总 Token、缓存读写及命中率。

#### Scenario: Compare model shares against the project total
- **WHEN** 已记录项目总量为 1600 Token，某模型总量为 1200 Token 且缓存命中率为 50%
- **THEN** 该模型行显示用量占比条及 75.0% 占比，命中率单独展示，不用格式化后的 Token 数值计算占比

#### Scenario: No denominator for a share
- **WHEN** 项目总量为零或缺失
- **THEN** 不绘制占比条也不显示占比百分比，不以零代替缺失总量

#### Scenario: Compare consumption on a narrow screen
- **WHEN** 用户在桌面或 360px 窗口激活另一个模型行
- **THEN** 原行收起，新行在原处展开，不跳页、不撑宽并保留可见焦点和可读明细

#### Scenario: Refresh a successful result
- **WHEN** 用量读取成功（包括无记录）
- **THEN** 提供「刷新 / Refresh」重新读取，不显示「重试 / Retry」

#### Scenario: Recover from a read failure
- **WHEN** 用量请求失败而用户使用「重试 / Retry」重新读取并成功
- **THEN** 从错误转到实际结果，不将错误展示成零或无记录
