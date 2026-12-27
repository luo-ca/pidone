# 柔和悬停：改前对照

这组证据来自真实工作台 `77b22ea98a0730adeb10ef8a27d0b8147558c65e`，不是原型。运行前 `src/web` 未修改；在 Node 24.20.0、pnpm 10.29.2 与 Chromium 158.0.8127.18 下，用锁定依赖构建。浏览器访问回环隔离服务和合成长会话／团队数据，没有发送模型请求。

在改前独立检出中只带入候选的 `tests/browser/soft-hover-evidence.spec.ts`（不带入生产源码或构建）：

```sh
pnpm install --frozen-lockfile
pnpm build
SOFT_HOVER_EVIDENCE_DIR=/绝对路径/改前 pnpm test:e2e tests/browser/soft-hover-evidence.spec.ts --workers=1
```

五项均通过。逐帧 JSON 在 [改前测量压缩包](interaction-frames.zip) 中，文件名如下。

| 场景 | 复现与样本 |
| --- | --- |
| 1440×900 简中独立 Chat | 打开受控会话，移动到左栏、会话标题、长标题行和行内按钮；进入项目设置停留在关闭按钮。[截图](desktop-zh-navigation.png) · `desktop-zh.json` |
| 1440×900 简中实际并排 | 并排看板和 Chat，以相同指针步骤展开会话列表；实测 Chat 与看板分别占 x=54–434 和 434–1440。[截图](split-zh-sessions.png) · `split-zh.json` |
| 390×900 简中／英文独立 | 同一长标题场景；英文用设置切换语言后重复步骤。[英文设置截图](narrow-en-settings.png) · `narrow-zh.json`、`narrow-en.json` |
| 1440×1000 简中团队 | 从看板打开「团队观测端到端」，到「团队」，移入成员及漏斗，点漏斗后停在首条日志。[截图](team.png) · `team.json` |

导航表面为 7px，导航、Chat 标题和设置关闭的提示在首个采样帧即已可见。会话顶栏触发器 6px、行内按钮 5px、设置关闭 5px、团队筛选 6px。桌面独立会话的复制提示约 281ms，团队成员及筛选约 447–449ms（首个有效帧，不是标称延迟）。团队日志按钮为 7px，实际着色 `::before` 为 9px，过渡为 `opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1)`。

`phases.enter/leave.frames` 以浏览器实际移入／移出事件为零点，记录真实表面与伪元素、提示有效可见性、目标与邻项矩形、焦点、滚动和命中。会话操作按钮离开时正常卸载，不把卸载后的空矩形算作位置抖动。可见性以 display、visibility 和有效透明度为准，裁剪和遮挡需结合截图与命中判断。所附截图按移出后的观察步骤保存；指针停留时的状态以逐帧记录为准。键鼠切换和触控由定向行为测试另验。
