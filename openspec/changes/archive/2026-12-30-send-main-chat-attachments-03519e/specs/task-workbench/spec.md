# Spec Delta

## ADDED Requirements

### Requirement: Main replies show a compact list of shared materials

工作台 SHALL 在 Main 普通消息正文下逐行呈现所附材料，每行显示图片缩略图或文件图标、名称、大小及来源。验收条目 SHALL 标明所属 Task 和验收版本，并保留进入该版验收页的操作。清单在桌面和窄屏均可识别和操作，不改变用户上传、说明图或交互原型的使用方式。

#### Scenario: Mixed items remain identifiable in a narrow conversation
- **WHEN** 用户在桌面或窄屏查看含截图、报告和项目文件的一条 Main 回复
- **THEN** 同一消息内的材料按发送顺序紧凑排列，能区分来源和版本，长名称不挤掉操作或撑宽聊天区域

#### Scenario: Inspect the original review
- **WHEN** 用户从一条历史消息打开验收来源，且该任务已有更新版本
- **THEN** 进入原任务的指定版本；原入口不可用时就地说明，不跳到其他版本，不在消息内提供审批操作

### Requirement: Users can inspect and download the shared copy from chat

用户 SHALL 能在聊天内放大图片、下载对应文件，并按现有材料支持范围只读查看文本或报告、播放录屏。关闭查看后 MUST 保留原聊天位置和输入草稿。不可用的内容 MUST 明确提示，不以空白预览或错误下载冒充成功。

#### Scenario: Read an item without abandoning a draft
- **WHEN** 用户留有未发送草稿，打开图片、可读报告或录屏后关闭查看
- **THEN** 回到原消息所在位置，草稿不变，焦点回到原操作入口

#### Scenario: Download the exact file or report its absence
- **WHEN** 用户刷新聊天后下载一项材料
- **THEN** 可用时得到该项原文件；不可用时明确指出该项无法取得，不把错误响应保存为文件或改用其他版本
