# Spec Delta

## ADDED Requirements

### Requirement: Exported work events distinguish scheduling waits

当前 Task 的导出 SHALL 为新增采集的分工提供可按目标版本和分工 ID 对齐的调度事实，能够区分受理、等待依赖、写入范围阻塞、等待执行槽位、取得占用、实际开工与最终结算。有执行后 SHALL 能关联其执行身份。仅记录可确认的时间边界、身份和受控原因，MUST NOT 从历史缺口补造耗时或通过诊断输出私有输入、工具参数、凭据和推理内容。

#### Scenario: A dependent waits for both a path and a slot
- **WHEN** 同一分工先等前置，随后写入路径被占用，路径可用时仍无空槽，取得槽位后再初始化
- **THEN** 导出能够按发生顺序还原各段，依赖已满足后的等待不包含初始化，同一段时间只归入一个主要等待原因
- **AND** 在前置已完成后才登记的分工从本项受理起算，本项登记前的时间不计作排队

#### Scenario: An assignment never starts
- **WHEN** 排队分工被撤销或受阻，或执行槽位已预约但初始化失败
- **THEN** 分工保留可确认的调度边界和终止原因，不能把获得预约报告成 Worker 实际开工，也不虚构执行身份或用量

#### Scenario: History lacks a timing boundary
- **WHEN** 导出旧版分工、异常中断或采集不完整的记录
- **THEN** 缺失时段可识别为未知，不能按零补齐、把停服时长算成等待或改变原任务累计时长
