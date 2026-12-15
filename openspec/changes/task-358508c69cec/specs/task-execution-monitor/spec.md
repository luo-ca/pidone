# Spec Delta

## MODIFIED Requirements

### Requirement: Delivery detail is a read-only projection of task evidence

监视器 SHALL 按需提供能够确认属于该 Task 的变更文件相对路径、实际检查结果和验收状态。文件范围 SHALL 依据该 Task 的可信工作区差异与正式整合引用，并保留对应代码或工作区来源；MUST NOT 将目标分支并入的其他 Task 文件当作本 Task 修改。检查 SHALL 保留其代码版本和目标版本归属，有记录时区分交付版本及来源、候选、合并后阶段；待审、已授权、已应用和已完成分别按事实呈现。旧检查不能宣称当前代码已通过。缺少或无法确认某部分证据时 SHALL 单独标记不可提供，不影响已保存用量的读取。查询 MUST NOT 提交、批准、整合、归档、运行或改变验收结果。

#### Scenario: Inspect files after another task advanced the target branch
- **WHEN** 本 Task 已整合，而目标分支同时包含另一个 Task 的独立文件修改
- **THEN** 只列出能由本 Task 的差异与整合记录确认的路径
- **AND** 不直接将旧任务起点到合并后仓库状态的全部差异作为本 Task 修改

#### Scenario: Existing check evidence is older than current changes
- **WHEN** 已有成功检查绑定较早代码版本，随后 Task 又产生修改
- **THEN** 监视器保留检查的真实结果与版本，不宣称新代码已经通过
- **AND** Task 的验收状态继续由正式交付规则决定

#### Scenario: A workspace is unavailable
- **WHEN** 无法读取工作区或确认文件边界，但用量和部分检查已保存
- **THEN** 用量和可确认检查仍可读，文件清单明确不可提供
- **AND** 不虚构文件清单或因查看而重建工作区

#### Scenario: Distinguish phases even on the same commit
- **WHEN** 同一提交的候选行为检查通过，实际合入后验证未执行或失败
- **THEN** 工程详情准确分别呈现候选结果、已知整合状态和缺失或失败的复验，不把候选通过解释为完成
- **AND** 旧记录无阶段时不补造，既有用量、执行归属、资料及唯一运行详情入口保持不变
