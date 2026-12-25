# Spec Delta

## MODIFIED Requirements

### Requirement: Chat displays actual per-reply execution activity

Main 与 TaskLead Chat SHALL 在回复署名之后、正文之前用一行展示本轮已确认的实际 Thinking 档位及最新公开执行动态，不重复显示处理占位。动态 MUST 按会话和回复归属，由实际公开事件推进；没有事件 MUST NOT 轮播，未知档位或进度 MUST NOT 猜测。服务端 MUST NOT 向 Chat 发送私有推理、服务端认证字段或未经批准的原始参数和输出。上下文压缩开始、成功和失败 SHALL 沿用该行与本轮日志，Worker 沿用所属 Task 的公开执行记录。记录 SHALL 区分已确认的断流、摘要超限、其他压缩失败、生成空间不足和实际发生的重试或续接，不把中间失败当作整轮终态。界面 MUST 区分回复完成、回复失败和已停止，失败时明确反馈可公开的原因，MUST NOT 展示私有摘要。

#### Scenario: An event arrives during a reply
- **WHEN** 当前回复收到新的公开执行动态
- **THEN** 该回复的单行动动态向上切换到新内容，其他回复不受影响，流式正文继续显示
- **AND** 无新动态时内容保持不变，减少动态效果偏好下不使用滚动过渡

#### Scenario: Read the activity log and revisit it after the reply
- **WHEN** 用户用键盘或指针激活状态行
- **THEN** 同一回复内展开或收起可滚动的本轮日志，键盘焦点可见，上翻时新日志不强拉到底
- **AND** 回复结束自动收成一行且可重新展开，停止或失败如实标识且无进行中动画

#### Scenario: Use either existing Chat layout
- **WHEN** 用户在桌面或窄屏使用独立或并排 Chat
- **THEN** 状态行及原有输入、正文、历史和停止或暂停操作仍可用，既有无动态数据的历史保持可读

#### Scenario: Task Chat reports the adopted level independently of settings changes
- **WHEN** 一轮 TaskLead 回复采用的档位与之后保存的偏好不同，或模型能力使该轮采用了不同于已保存偏好的档位
- **THEN** 该回复中只读的 `Thinking` 信息显示该轮采用的档位，包括 `off`，不随当前设置重写，不把未记录的旧回复猜测成默认档位
- **AND** 后续从空闲开始的回复各自显示其实际采用的档位

#### Scenario: Show a compaction while continuing the same reply
- **WHEN** 正在生成的回复开始压缩上下文，随后压缩成功并继续生成
- **THEN** 回复动态显示“正在压缩上下文”，成功后显示压缩完成，实际续接时继续显示后续动态，不在压缩期间提前显示已停止或回复完成
- **AND** 用户可在压缩期间使用已有停止或暂停操作，回复结束后仍可展开查看公开事件

#### Scenario: Explain a failed recovery
- **WHEN** 截断后恢复失败或因上下文预算耗尽不能继续
- **THEN** 本轮显示“回复失败”，保留已经显示的正文并说明已知原因，未知具体错误时不猜测提供商故障或用户操作
- **AND** 确认本轮被中断时显示“已停止”，重新打开历史仍能区分上述状态

#### Scenario: An interruption or capped summary is followed by a successful reply
- **WHEN** 断流后实际重试，或自动摘要达到输出上限后普通请求安全继续，最终回复成功
- **THEN** 在原回复展开日志能核对中间原因与后续生成，最终为回复完成；没有完整摘要时不显示压缩成功，不新增聊天消息或要求用户发送“继续”
- **AND** 简中与英文固定提示含义一致，不显示请求正文、上游原始错误或凭据

#### Scenario: A scheduled recovery is cancelled
- **WHEN** 用户在恢复请求发出前停止，或已完成的回复仅在事后预防性压缩时收到错误
- **THEN** 前者按实际停止结算，后者保留完成结果；均不显示未发生的重试或续接
