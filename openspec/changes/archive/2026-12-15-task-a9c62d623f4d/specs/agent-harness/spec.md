# Spec Delta

## ADDED Requirements

### Requirement: TaskLead names the function and states the deliverable

TaskLead SHALL 在原单项及批量委派中为每项分别给出与任务语言一致的简短功能名（建议 2–5 个英文单词或相当的中文短语）、独立的一句话交付目标和完整可公开分工。名称应区分并行职责，不使用序号、人格、模型、即时动作或整段分工代替。已有公开分工关系与交付报告引用成员时 SHALL 沿用该执行的名称，有歧义时用 ID 区分。不得引入额外命名请求或角色配置。

#### Scenario: Distinguish functions in one delegation
- **WHEN** 任务要求一人实现筛选、一人验证键盘操作
- **THEN** 两项使用能区分职责的名称，如「日志筛选」「键盘回归」，分别说明要交付的行为或证据，具体步骤留在完整分工中

#### Scenario: Retry the same work
- **WHEN** TaskLead 重新委派同一职责
- **THEN** 允许沿用功能名，不因重试或后续动作改写上次执行名称，也不按名称合并结果
