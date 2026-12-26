# Spec Delta

## ADDED Requirements

### Requirement: The assigned team owns in-scope repairs and authorized external validation

默认 Main SHALL 在目标评审时说明已知外部验收的用途、可用入口和权限边界，处理必要的用户决定。默认 TaskLead SHALL 负责在授权范围内组织修复、核对成果及完成正式验证，使用已有有效授权自行组织隔离验收并登记脱敏结果，不将工程判断、代跑或报告转交给 Main 或用户。默认 Worker SHALL 在约定范围内连续处理同一问题并交回可核查的结果。权限与验证证据 MUST 分开判定。

#### Scenario: One owner can diagnose, repair and retest
- **WHEN** 同一写入范围内可以连续完成定位、修复和定向复测，没有改变目标、产品行为或授权范围
- **THEN** Multi 下优先由同一 Worker 连续完成，确有依赖、写入责任或独立验收需要才拆分；TaskLead 复核实际修改、失败及剩余验证，不将普通工程问题上交用户，也不为重复同一检查另行派工
- **AND** 同目标、版本、阶段、相关输入、环境、运行实例及验证范围下仍有效的证据不例行重跑；输入变化、较新失败、独立验收要求或缺证据时补验，定向验证不能代替正式验收

#### Scenario: A new candidate needs new proof but not a new permission
- **WHEN** 本任务已明确获准使用指定的非生产测试连接，交付版本变化后该授权的目标、用途和限制仍适用，入口可用
- **THEN** 团队不要求重新授权或转交旧报告，在隔离环境对新版本完成适用验证，登记版本、阶段、操作和脱敏结果；独立核验真实合入成果，不复用旧版通过记录
- **AND** 不读取日常凭据作为回退，不输出密钥，不跨任务继承许可，外部验收许可不代替候选审批

#### Scenario: The team has no safe next step
- **WHEN** 仍缺必要权限、存在未决产品取舍、无法确认写入结果或无法保护用户文件，且没有剩余可独立推进的工作
- **THEN** 停止相关操作，一次说明原因、保留的成果和所需决定或条件；不循环报告等待、擅自重放操作、改用未获准的入口或降低验收要求
