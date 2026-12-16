# Tasks

## 1. 同步正式规格

- [x] 1.1 将 [task-runtime 增量](specs/task-runtime/spec.md) 同步到正式规格。对照两个原条款的标题、全部场景及适用条件，确认 500 字符限制和既有授权、任务身份、角色配置规则均满足。运行 `openspec validate task-runtime --type spec --strict --no-interactive`。
- [x] 1.2 将 [task-workbench 增量](specs/task-workbench/spec.md) 同步到正式规格。对照四个原条款的标题、全部场景及适用条件，确认 500 字符限制和会话归属、存储失败处理、权限恢复及模型设置流程均满足。运行 `openspec validate task-workbench --type spec --strict --no-interactive`。

## 2. 验证同步结果

- [x] 2.1 运行 `openspec validate --specs --strict --no-interactive` 和 `openspec validate --changes --strict --no-interactive`，确认六项长度告警均已消除且所有规格和活跃变更校验通过。核对正式规格差异仅覆盖这六项替换，并运行 `git diff --check`。
