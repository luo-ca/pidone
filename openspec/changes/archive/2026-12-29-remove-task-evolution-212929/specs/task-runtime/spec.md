# Spec Delta

## MODIFIED Requirements

### Requirement: Recycle membership controls collections without removing ID access

常规任务集合、看板统计及任务会话选择列表 SHALL 排除回收站任务。回收站查询 SHALL 限于当前项目。按 ID 读取已删除 Task 的详情、材料、检查和监视信息 SHALL 继续可用，并明确其回收站归属；该读取不自动恢复或执行。已有 Main 消息中的任务引用和其他 Task 的关联身份 SHALL 保留，不因普通删除变成未知任务。任务隐藏 MUST NOT 改写已合入项目的真实成果历史。

#### Scenario: Hide from ordinary collections while reading by ID
- **WHEN** 一个 Task 移入回收站
- **THEN** 它退出正常列表、正常任务统计和任务会话选择列表
- **AND** 用户从回收站打开详情或让 Main 按原 ID 查询时，仍取得该 Task 的实际信息
