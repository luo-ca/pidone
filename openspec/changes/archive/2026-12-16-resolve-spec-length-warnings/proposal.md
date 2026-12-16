# Proposal

## Why

OpenSpec 在 `task-runtime` 和 `task-workbench` 的六项正式条款中发现正文超过 500 字符，导致 `openspec validate --specs --strict` 返回失败。本地 `main` 与当前分支触发相同告警。

## What Changes

- 缩短六项条款的正文，将适用于具体条件的细节移入对应场景。保留条款标题、通用约束和所有既有行为覆盖。
- 逐项核对目标确认、角色资源生效、会话路由、浏览器提醒及模型设置的原有义务，以同步后的正式规格严格校验通过为验收条件。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-runtime` — 整理 Task 创建与临时运行、三角色资源配置两项条款。
- `task-workbench` — 整理 Main 会话、同源提醒偏好、通知与声音能力、模型设置弹窗四项条款。

## Impact

涉及 `openspec/specs/task-runtime/spec.md` 和 `openspec/specs/task-workbench/spec.md` 的正式条文。两份增量规格给出可逐项评审的替换内容，沿用现有产品和工程契约。
