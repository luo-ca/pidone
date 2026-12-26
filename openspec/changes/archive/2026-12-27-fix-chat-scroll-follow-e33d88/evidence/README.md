# 工作台 Chat 滚动验证

## 当前性能结论

当前隔离构建 C `DpnqxqkJ/Bb1NfhtT` 与工作区生产源码匹配，以 [A/C 生产构建与结构复验](native-reflow.md) 为准。[原 stock 正反序](stock-controls.md) 的正常 CPU 工作台缓存切换中位数分别增加 9.10 / 7.10 ms；[1× 交错对照](phase-balanced-switch.md) 同版本也有 7–10 ms 波动，未插桩两窗 C−A 为 −0.75 / +0.35 ms，合并 +0.35 ms，未稳定复现原增幅。该切换阶段未见 ≥50 ms 长任务，交错未插桩忙时两窗分别减少 14.32 / 16.94 ms；4× 小幅切换信号及纯／混合键入、前台忙时并未在同版及正反序对照中建立新的明显、稳定退化。当前结构复验中，稳定／增长／回看／仅后台更新的自动写入与真实位移分别是 0/0、1/1、0/0、0/0；长回复按夹具节奏完整显示。

逐轮数据、环境、资源、输入和切换绘制机会、忙时与长任务的统计和复跑入口均保留于上述报告。[切换时序诊断](normal-switch-phase.md) 和交错诊断未看到目标多等一次检查；双 rAF 不代表物理呈现，[合成图像诊断](composited-history.md) 在切换点有 64–66 ms 无图空窗，不能确认性能慢档的实际合成时间或成因。按更新后的 3.2，不把这些采样限制作为待补的性能验收项，不追加缓存切换跑分，也不声称绝对没有差异。候选和合入后的正式浏览器验证仍分别完成，首帧是否已到底仍须按功能断言独立验证。

后附早期构建和调试记录；其中旧放行判断仅适用于当时的方案和口径，不作为当前状态。资源 `B9KTKByx/Bb1NfhtT` 的 [大幅重排修复、回归与配对样本](layout-intent.md) 单列，以下另保留 `DW8zE0WF/BPtDosVH` 及更早试验，不以历史数据替代当前生产构建。

## 历史版本夹具与复跑

- 改前：干净检出 `4995a719b4731687f7f9a795fc17d4bdd7a630ae`，仅移植测试。生产资源 `index-Cp4jqEGH.js` / `index-BO9Le3QG.css`，JS SHA-256 `0e269ec984763a8a0ef328669ab9972b3d5fe8c9915b2b5171f306dc8d3ea148`，CSS SHA-256 `cb33cf4c2571ca3a155ef21e7d68ba219f906fad2dad0fe694e5764e77f3e1ae`。
- 本轮改后：相同 HEAD 加工作区实现；生产资源 `index-DW8zE0WF.js` / `index-BPtDosVH.css`，JS SHA-256 `bef292ff77609d53eb63ab82105073a7dbb1b9e22d5a700bd58b31b10edcaa2d`，CSS SHA-256 `93296159b63eea7788927600934ede2c534d88136a75d75cf79fc8f42f15a564`。
- 上轮未通过的候选：`index-CZ3KPFsr.js` / `index-DmOURSGS.css`（`after-*`、`reverse-after-*`，不含 `resolution-*`）。本轮保持原业务布局，让内容包装层独自承担 flex 排版，固定视口隔离尺寸和布局；仅在确有变化的历史或输入区状态，以及首开、重新显示、来源或发送确认时在提交阶段读位置，其他尺寸变化由观察器处理。回调复用已读位置，写后不再重读；草稿提交复用未变的消息子列表。
- 计时：同机 Ryzen 9 9900X / Linux x86_64，Node 24.20.0、pnpm 10.29.2、Playwright 1.65.0 / Chromium 158.0.8127.18，无头 1440×1000、zh-CN，每轮新浏览器上下文与查询缓存、禁用 HTTP 缓存，分别正常及 CDP 4 倍 CPU 降速。同机串行；无正式数据或外部模型。结构写入探针与计时分开。
- 安装使用 `pnpm install --frozen-lockfile --offline`。两边通过 `pnpm build` 独立构建。用 `PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.ts --workers=1` 跑原有后台更新与工作台负载；用 `PIDONE_CHAT_SCROLL_BENCH=1 pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.ts --grep 'chat foreground' --workers=1` 单独复跑前台跟随、回看追加和切换（90 片段 / 3 秒）。两边均不设历史用的 `PIDONE_WORKBENCH_BENCH_BASELINE`。完整性比较逐段正文；计时夹具不模拟上游网络。原始逐轮 JSON 在 [`raw/`](raw/)。输入与切换以页面绘制机会而非显示器呈现为准；忙时为 CDP `TaskDuration` 差值；长任务为浏览器 ≥50 ms。正文增长的写入证据另走 Store → 原生 SSE。
- 试用：本机先运行 `export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"` 并核对 `node -v`（Node 24.2.0 可能报 `Unexpected module status 3`）。构建后用 `PIDONE_CHAT_SCROLL_PREVIEW=1 HOST=127.0.0.1 PORT=4410 pnpm exec tsx tests/e2e-server.ts`（受管预览以同一 PATH 启动，沿用分配的回环 HOST/PORT），访问 `/__test/chat-scroll/preview`。从 A 上翻，选择 B 又切回 A；上翻后输入并发送 `fixture:chat-scroll:stream`，回复期间上翻并用箭头或手动到底，看到 `SCROLL-STREAM-END`。消息铃铛的 `Scroll A 12` 打开准确原消息；切到 Task 分类的 C，试并排和 390px 窄屏。夹具是临时项目，不公开绑定，不用该手动流测量性能。

## 功能测量方法

`PIDONE_CHAT_SCROLL_BASE=1 pnpm test:e2e tests/browser/chat-scroll-follow.spec.ts --grep 'desktop|sse-first|follow writes' --workers=1` 在旧资源记录旧行为（三项通过，最终复核在 Node 24.20.0；不是计时对照）。旧构建偶尔在初次合成输入区时即离底；为继续测量切换，只在旧版的起始会话显式置底。冷开 B 首帧距底 0 px，暖缓存 B 508 px、切回 A 526 px。历史处成功发送后，滚动仍在 4235 px、底部已增长到 5189 px，距底 954 px。稳定同一行的 14 个片段产生 **14 次写入、0 次位移**；增高对照为 1 次写入/1 次位移；回看及无关会话更新 0/0，见 [旧构建日志](raw/before-functional.log)。

`DW8zE0WF/BPtDosVH` 的桌面独立、并排和 390px 触屏模拟中，冷 B、暖 B 和切回 A 各八帧距底均为 0 px；成功发送后距底 0 px。稳定片段 **0 次写入/0 次位移**、增高 1/1、回看和后台各 0/0，见 [本轮功能日志](raw/resolution-after-functional.log)。功能套件验证 HTTP 与 SSE 的两个顺序、失败、等待期间继续上翻/切走再返回/定位原消息，及滚轮、键盘、触屏、手动与按钮恢复、晚到高度变化。实际附件缩略图预留高度；晚到变化用测试专用样式取消预留来触发，未改变生产样式。

实装画面：[桌面回看与箭头](screenshots/chat-scroll-desktop-reading.png)、[390px 触屏回看与箭头](screenshots/chat-scroll-touch-reading.png)、[桌面原消息焦点](screenshots/scope-1440-focus.png)、[390px 原消息焦点](screenshots/scope-390-focus.png)。另从本地预览入口实际发送了受控回复，验证回复中用箭头继续跟随、末段可见及消息铃铛精确聚焦。

## 本轮生产构建性能复测

以下每项为三轮，括号为中位数，左侧改前、右侧为 `DW8zE0WF/BPtDosVH`。忙时和耗时单位 ms；缺项表示该阶段未测该指标。键入列中每轮取 12 或 14 次键入的中位数，再计算三轮中位数。其他阶段、实际投递节奏、分片/网络统计及原始长任务见 [`raw/resolution-*`](raw/)。

| 数据 / CPU | 阶段 | 键入 → 绘制 ms | 切换 → 历史 ms | 主线程忙时 ms | ≥50 ms 次数 | 最长 ms |
|---|---|---|---|---|---|---|
| workbench-updates/1× | task-tab-search-switch | — | — | 165.7/156.9/161.9 (**161.9**) → 157.5/156.1/151.0 (**156.1**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | text-30hz-3s | — | — | 27.3/33.4/47.6 (**33.4**) → 31.5/39.7/32.1 (**32.1**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | task-burst-with-workers | — | — | 18.0/19.8/20.6 (**19.8**) → 24.4/25.7/25.0 (**25.0**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | foreground-keys-during-30hz | 17.8/23.9/17.7 (**17.8**) → 16.9/20.4/15.4 (**16.9**) | — | 128.7/136.6/137.1 (**136.6**) → 119.5/131.3/125.5 (**125.5**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | keyboard-switch-during-30hz | — | 18.8/10.8/11.6 (**11.6**) → 11.1/18.9/10.7 (**11.1**) | 221.9/204.7/223.3 (**221.9**) → 216.1/214.6/205.7 (**214.6**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | visible-tool-ends-paced | — | — | 258.1/253.6/260.3 (**258.1**) → 269.9/251.4/217.4 (**251.4**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | task-tab-search-switch | — | — | 609.2/622.2/621.9 (**621.9**) → 527.0/575.7/591.4 (**575.7**) | 1/1/1 (**1**) → 1/1/1 (**1**) | 76/86/95 (**86**) → 76/81/77 (**77**) |
| workbench-updates/4× | text-30hz-3s | — | — | 67.5/67.7/63.7 (**67.5**) → 57.2/63.4/63.9 (**63.4**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | task-burst-with-workers | — | — | 60.0/62.8/54.8 (**60.0**) → 58.6/53.9/72.1 (**58.6**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | foreground-keys-during-30hz | 18.8/16.5/17.4 (**17.4**) → 17.8/19.5/17.1 (**17.8**) | — | 382.0/375.8/394.7 (**382.0**) → 404.5/378.5/408.1 (**404.5**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | keyboard-switch-during-30hz | — | 36.9/39.1/38.7 (**38.7**) → 38.5/36.1/39.7 (**38.5**) | 650.8/625.4/605.1 (**625.4**) → 632.2/591.8/628.4 (**628.4**) | 2/2/2 (**2**) → 2/2/2 (**2**) | 90/94/91 (**91**) → 86/85/92 (**86**) |
| workbench-updates/4× | visible-tool-ends-paced | — | — | 1612.1/1620.4/1514.5 (**1612.1**) → 1613.0/1557.4/1598.0 (**1598.0**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/1× | foreground-follow-30hz-3s | 27.4/25.5/23.7 (**25.5**) → 25.6/24.3/24.4 (**24.4**) | — | 296.1/306.0/294.7 (**296.1**) → 289.5/286.3/295.8 (**289.5**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/1× | foreground-reading-30hz-3s | — | — | 412.9/432.5/416.9 (**416.9**) → 398.7/394.5/403.2 (**398.7**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/1× | foreground-switch-during-30hz | — | 29.7/21.5/26.6 (**26.6**) → 22/32.1/25.6 (**25.6**) | 60.4/66.7/60.0 (**60.4**) → 45.9/43.9/44.9 (**44.9**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/4× | foreground-follow-30hz-3s | 25.8/23.4/26.3 (**25.8**) → 26.1/26.5/27.6 (**26.5**) | — | 1038.9/1043.6/1029.1 (**1038.9**) → 991.5/958.4/1016.1 (**991.5**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/4× | foreground-reading-30hz-3s | — | — | 1195.3/1187.0/1214.6 (**1195.3**) → 1185.5/1177.2/1195.4 (**1185.5**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/4× | foreground-switch-during-30hz | — | 46.2/42.4/42.1 (**42.4**) → 45.4/43.4/42.3 (**43.4**) | 143.2/142.3/143.6 (**143.2**) → 140.0/122.1/153.2 (**140.0**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |

4× 跟随忙时先跑新后跑旧 1038.9 → 991.5 ms（−4.6%），倒序 993.2 → 983.5 ms（−1.0%，[旧](raw/resolution-reverse-before-chat-foreground-4x.json)、[新](raw/resolution-reverse-after-chat-foreground-4x.json)）。两组 90 片段完整、末段距底均为 0 px，无新增 ≥50 ms 长任务。回看忙时首组 1195.3 → 1185.5 ms，倒序 1166.2 → 1178.1 ms；切换忙时首组 143.2 → 140.0 ms，倒序 119.8 → 130.8 ms。倒序另测得键入绘制机会 27.2 → 26.6 ms，历史可见 43.6 → 45.0 ms。忙时变化在回看与切换未同向复现。

**原始 stock 对照仍有异常。** 下文的「混合键入：Playwright 快照反事实」区分了其中的测试开销和未消除的输入延迟差异；没有替换原始对照。工作台 4× 的 `foreground-keys-during-30hz` 忙时 382.0 → 404.5 ms（+5.9%），额外两组三轮同条件复测为 388.7 → 393.9 ms（+1.3%，两边逐轮有重叠），键入→绘制为 17.4 → 17.8 ms 与 19.2 → 22.3 ms，无新增 ≥50 ms 长任务。`foreground-keys-only` 两组忙时 221.0 → 221.9 ms、205.5 → 226.8 ms；可见工具日志阶段的复测 1748.8 → 1657.6 ms，未见增加。原始复测：[改前](raw/resolution-retest-before-workbench-updates-4x.json)、[改后](raw/resolution-retest-after-workbench-updates-4x.json)。

[初次工作台键入 CDP 诊断](raw/resolution-cdp-workbench-keys-4x.json) 中，单轮混合键入的 14 次带布局输入任务合计 93.19 → 93.87 ms，纯键入的五次 34.00 → 32.30 ms；两版 `ScrollLayer` 都为 0。两阶段 `EvaluateScript` 和无已分类子事件的浏览器任务解释了这组 Trace 大部分 `RunTask` 增幅，但单轮 Trace 无法排除产品路径影响。下面的高度对照验证了能否通过省去键入的预测量解决该异常。

此前 `DOGpSDNl/BPtDosVH` 仅在挂载和显式操作时预定位，虽降低 4× 跟随忙时，但普通父提交完全依赖观察器会在暖切换第二帧漏出 54 px（触屏 58 px），故未采用：[失败的首帧记录](raw/rejected-ro-only-first-frames.log)、[正序计时](raw/rejected-ro-only-after-chat-foreground-4x.json)、[反序计时](raw/rejected-ro-only-reverse-after-chat-foreground-4x.json)。没有调整首帧采样方式或基准负载。

**定位诊断（非计时验收）：** 同机单轮 4× CDP Trace，[事件摘要](raw/resolution-cdp-diagnostic-4x.json)。旧实现、上轮失败候选、仅 viewport 改 block（内层仍用 flex）的跟随 `Layout` 分别 89.4 / 100.4 / 93.2 ms，回看 62.3 / 79.8 / 66.6 ms，说明嵌套 flex 成本有贡献。只加 `contain:size` 的尝试仍有较多 Paint（125.9 ms）；`DOGpSDNl/BPtDosVH` 加 layout 边界、合并位置读取、去掉普通提交的预测量并复用消息子列表后，跟随 `UpdateLayoutTree` / `Paint` 从上轮的 43.0 / 118.2 ms 到 37.2 / 105.8 ms，仍真实滚动 90 次（旧版也是 90 次）。该诊断版本未通过首帧，最终只恢复可能改变几何的父提交预测量，按未插探针的生产配对数据验收。

<details>
<summary>上轮诊断和未通过结果：CZ3KPFsr/DmOURSGS</summary>

以下旧表仅用于保留回归追溯，括号为当时三轮中位数。

| 数据 / CPU | 阶段 | 键入 → 绘制 ms | 切换 → 历史 ms | 主线程忙时 ms | ≥50ms 次数 | 最长 ms |
|---|---|---|---|---|---|---|
| workbench-updates/1× | task-tab-search-switch | — | — | 173.1/161.0/155.6 (**161.0**) → 147.9/153.4/138.9 (**147.9**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | text-30hz-3s | — | — | 39.6/45.9/46.0 (**45.9**) → 30.3/34.5/32.3 (**32.3**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | foreground-keys-during-30hz | 20.1/21.5/21.9 (**21.5**) → 24.2/22.0/22.6 (**22.6**) | — | 134.8/143.8/141.7 (**141.7**) → 135.8/124.9/135.4 (**135.4**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | keyboard-switch-during-30hz | — | 18.2/11.2/20.6 (**18.2**) → 10.6/11.5/14.5 (**11.5**) | 242.7/212.2/236.3 (**236.3**) → 205.7/216.1/200.9 (**205.7**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/1× | visible-tool-ends-paced | — | — | 250.1/257.4/266.9 (**257.4**) → 263.1/243.1/257.7 (**257.7**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | task-tab-search-switch | — | — | 589.8/612.3/610.3 (**610.3**) → 571.4/580.0/585.7 (**580.0**) | 1/1/1 (**1**) → 1/1/1 (**1**) | 79/79/77 (**79**) → 86/78/82 (**82**) |
| workbench-updates/4× | text-30hz-3s | — | — | 66.4/63.7/67.9 (**66.4**) → 66.2/61.9/60.9 (**61.9**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | foreground-keys-during-30hz | 18.0/19.2/21.4 (**19.2**) → 17.2/18.4/18.9 (**18.4**) | — | 403.4/375.2/386.7 (**386.7**) → 410.9/395.4/419.3 (**410.9**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| workbench-updates/4× | keyboard-switch-during-30hz | — | 40.1/38.4/38.6 (**38.6**) → 38.1/41.2/42.2 (**41.2**) | 630.1/678.1/652.8 (**652.8**) → 641.7/606.4/632.3 (**632.3**) | 2/2/2 (**2**) → 2/2/2 (**2**) | 93/95/95 (**95**) → 95/89/91 (**91**) |
| workbench-updates/4× | visible-tool-ends-paced | — | — | 1706.9/1672.0/1618.5 (**1672.0**) → 1520.6/1646.6/1698.8 (**1646.6**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/1× | foreground-follow-30hz-3s | 25.5/25.0/24.1 (**25.0**) → 24.2/25.2/25.2 (**25.2**) | — | 282.9/289.7/287.4 (**287.4**) → 286.5/299.9/293.9 (**293.9**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/1× | foreground-reading-30hz-3s | — | — | 426.9/412.6/420.3 (**420.3**) → 412.3/431.2/404.4 (**412.3**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/1× | foreground-switch-during-30hz | — | 20.5/24/26.5 (**24**) → 21.8/20.3/26.8 (**21.8**) | 59.3/70.2/58.5 (**59.3**) → 61.5/55.2/55.4 (**55.4**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/4× | foreground-follow-30hz-3s | 27.5/26.9/26.5 (**26.9**) → 26.5/24.9/25.4 (**25.4**) | — | 968.2/1001.4/981.4 (**981.4**) → 1031.6/1011.0/1028.1 (**1028.1**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/4× | foreground-reading-30hz-3s | — | — | 1160.9/1166.4/1197.6 (**1166.4**) → 1190.0/1195.6/1205.4 (**1195.6**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |
| chat-foreground/4× | foreground-switch-during-30hz | — | 44.8/44.4/50.1 (**44.8**) → 42.7/45.7/46.6 (**45.7**) | 142.5/139.9/151.8 (**142.5**) → 157.3/152.4/157.7 (**157.3**) | 0/0/0 (**0**) → 0/0/0 (**0**) | 0/0/0 (**0**) → 0/0/0 (**0**) |

异常复测：

- 初版 block 布局未采用（[原始样本](raw/rejected-block-wrapper-chat-foreground-4x.json)）。改回原滚动容器的 flex 格式后，单跑前台的 4× 跟随 / 回看忙时中位数降到约 993 / 1189 ms（[样本](raw/flex-retest-chat-foreground-4x.json)）。相同候选资源在六项联合运行中曾测出 1588 / 1563 ms（[1×](raw/combined-after-chat-foreground-1x.json)、[4×](raw/combined-after-chat-foreground-4x.json)）；旧版不具备这批前置测例，该结果不与旧版单跑数据直接比较。重新单独运行同一候选后 4× 为 1020 / 1197 ms、无长任务（[样本](raw/matched-retest-chat-foreground-4x.json)）。
- 最终 4× 跟随忙时两次配对均略增：表中 +46.7 ms（+4.8%），反序复测 +29.3 ms（约 +3%），每轮 3 秒流均完整、没有新增 ≥50 ms 长任务，键入到绘制未变慢。4× 切换忙时表中 +14.8 ms，反序为约 −11 ms，未复现该增幅；反序的切换到历史中位数 43.0 → 44.5 ms（[旧](raw/reverse-before-chat-foreground-4x.json)、[候选](raw/reverse-after-chat-foreground-4x.json)）。另试过跳过由自身滚动写入触发的 `scroll` 回调；虽使该次 4× 跟随忙时中位数降到 1001 ms，但同次回看增至 1227 ms，切换有一轮长任务，未采用（[尝试样本](raw/rejected-scroll-event-dedupe-4x.json)）。报告保留差异，不将零重复写入等同于零计算开销；4× 跟随忙时仍有小幅可复现增量，不据此宣称性能条件已经无保留通过。
- 早期 1× 切换计时只判断文章与浏览器窗口相交；也可能计入被输入区或消息视口边界裁掉的正文。按消息实际视口裁剪后两边各重跑三轮，以上表为准。另等待明确末段绘制，再逐段校验完整正文；初始化显式将两端带到底部后才计时，首帧问题由功能用例独立验证。

</details>

## 4× 混合键入：高度对照未解决异常（不通过）

保留 `DW8zE0WF/BPtDosVH`；未改生产代码或工作台基准。试验 `BSgFkT1G/BPtDosVH`（JS SHA-256 `aac4a04bc79ab125e0afcc7b67a847c16bba17e531da4a71fff3fb9ced0ff026`）只在现有输入测量得出的最终像素高度变化时恢复草稿提交预测量，不引入新几何读取、写入或父级 state，且保留其余预测量与显式定位。它通过了独立、并排、390px 暖切换的 [三组八帧采样](raw/mixed-typing-height-first-frames.log)，但未被采纳，未用该资源重跑正式 1×/4× 对照或全套功能测试。保留既有未插探针的正式三轮报告，候选仍不满足性能条件。

- **可区分因果的对照：**每组新浏览器上下文，完整跑 stock 工作台的一轮（只改外层轮数，不改 `runRound`、夹具、90 片段/3 s、14 键及 600 ms 尾部）。顺序为现有→高度 / 高度→现有 / 现有→高度 / 改前→改前。混合键入忙时现有 376.71/400.66/404.82（**400.66**）→ 高度 397.18/410.41/397.75（**397.75**）ms，按对差值 +20.47/+9.75/−7.07 ms。旧版 A/A 为 373.32/378.06 ms（两点中值 375.69 ms，仅诊断，不替代正式三轮）；诊断的三个高度变体样本仍均高于两轮旧版。每轮 90 片段、14 次草稿持久化，混合阶段均无 ≥50 ms 长任务。现有→高度键入绘制机会的三轮中位数 18.50→18.10 ms，切换至历史 38.10→39.10 ms；纯键入忙时 215.04→208.27 ms。每键、各轮侧项及顺序见 [样本](raw/mixed-typing-diagnostic-4x.json)。没有因为计时波动或无长任务而判通过。
- **独立几何/Trace 探针（不计入上表）：**纯键入前还有一次清空，分开记录。三版混合 14 键、纯键入 5 键的输入区内联最终高度均为 24 px；每键 `scrollHeight`/`clientHeight` 消息区读取在现有资源均为 3（14 键共 42），旧版和高度试验均为 0。探针仅在可信输入事件的冒泡过程中计数，不异步归集其他帧、不主动触发布局，[逐键记录](raw/mixed-typing-height-probe-4x.json)。混合阶段 14 个原生输入主线程任务总耗时旧版 / 现有 / 高度为 95.50 / 106.09 / 94.97 ms；纯键入为 35.38 / 32.69 / 34.90 ms。混合的 24 个带 `EvaluateScript` 的顶层任务为 207.79 / 235.78 / 221.15 ms；渲染类（排除输入、求值类）122.40 / 121.55 / 126.98 ms，未分类 51.14 / 64.57 / 61.98 ms。`Layout` 各 42 次，三版 `ScrollLayer` 皆为 0。这说明高度对照确实去掉目标读取、本次带探针的混合输入任务也下降，但未在无探针配对中稳定消除整个窗口的增幅。`EvaluateScript` 类含浏览器执行 Playwright 测量脚本等求值，不能凭该事件断言全部是测试常数开销；不从正式 `TaskDuration` 扣除。剩余原因未定，无充分依据推广诊断路径或通过验收。
- **建议接手：**若继续追因，先识别高耗时的 `EvaluateScript` 是否来自固定的 Playwright 调用（例如加载注入脚本、测量/断言调用），对浏览器任务分组的同期旧/现有资源复测，同时保留未插探针的生产比较；不要再扩大全局布局改动或放松负载、门槛。

复跑上述小对照：同上隔离环境（Node `~/.asdf/installs/nodejs/24.20.0/bin/node`，Playwright 1.65.0 默认无头 `~/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell`、Chromium 158.0.8127.18）。每个检出准备好 `pnpm build`；复用相同测试夹具。仅在隔离副本中可用 [`mixed-typing-height-diagnostic.patch`](mixed-typing-height-diagnostic.patch) 对 `DW8zE0WF` 的源应用 `git apply` 并重建诊断版本。下列 `EVIDENCE` 是此目录的绝对路径；串行按上面的顺序在各检出运行，两类探针不混跑。将打印的输出目录中 `workbench-updates-4x.json` 按顺序另存；`--probe` 时在隔离副本根额外生成 `trace-wb-{mixed,only,geometry}.json`，用同一脚本汇总，几何 `only[0]` 是清空，非五次键入的一部分。

```sh
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
python3 "$EVIDENCE/prepare-mixed-typing-diagnostic.py"  # 加 --probe 才采 CDP 和几何
PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.height-paired.spec.ts --grep 'workbench production measurement at 4x CPU' --workers=1
python3 "$EVIDENCE/mixed-typing-diagnostic.py" /path/to/workbench-updates-4x.json # 可重复添加 --trace /path/to/trace-wb-mixed.json
```

## 4× 混合键入：Playwright 快照反事实

本轮只增加诊断及取证，没有修改生产文件、stock 基准或阈值。对照仍用 `Cp4jqEGH/BO9Le3QG` 与 `DW8zE0WF/BPtDosVH`，沿用上文环境，并由隔离 Playwright 运行器分配回环端口和逐次输出。证据在 [`raw/mixed-typing-attribution/`](raw/mixed-typing-attribution/)：压缩原始 CDP trace、只摘出用于关联的原始协议时标、可重算的关联结果、每轮各阶段原始计时。未同时运行两个浏览器负载。原功能和 1×/4× 基准仍绑定相同资源。

**按时间和命令归因。** 在 `sample` 外添加两个 CDP `Performance.Timestamp` 时钟标记，用命令往返与 `Date.now()` 的取整界定 trace/epoch 偏移；按 Playwright 的 `Runtime.evaluate` 请求 ID、响应中的页面 `wallTime`/`collectionTime` 和 renderer 时间交叉校验。旧、新各 24 个 `EvaluateScript` 全部逐一对应 Playwright 的 `captureSnapshot`（与页面报告时间的最大误差 <1.6 ms），不是 Chat 代码、`measureKeys` 内的应用渲染或假定的采样误差。24 个覆盖计数器读取、回放/聚焦/事件监听设置、键入后的断言与帧计时结果读取、回放结束及尾部读数；只有 **18 个**落在 `TaskDuration` 的实际采样差值内，不能把 24 个都从 stock 数值里扣掉。

| 4× 同期 trace | 旧 | 现有 |
|---|---:|---:|
| stock `TaskDuration` ms | 423.06 | 437.92 |
| 18 个全页快照任务 ms（含外层任务） | 153.60 | 163.43 |
| 14 个带原生 `input` 的顶层任务 ms | 94.32 | 99.07 |
| 渲染类任务 ms（不含快照、原生输入） | 129.31 | 122.54 |
| 含 `TimerFire` 的其余任务 ms（含尾部定时器） | 13.60 | 12.52 |
| 其他任务 ms | 32.38 | 41.60 |

同一对中，整窗增加 **14.87 ms**，仅已证实的快照顶层任务增加 **9.83 ms**；原生输入增加 **4.75 ms**，独立渲染减少 **6.76 ms**。完整 trace 的 `Layout` 各 42 次、21.80/24.80 ms；`Paint` 各 30 次、47.46/44.93 ms；`ScrollLayer` 各 0。旧版 3 次 Minor GC / 2.85 ms，新版 2 次 Minor GC / 3.65 ms、1 次 Major GC / 5.27 ms（位于打字过程中、独立于快照执行区间）。不能将这个 GC 记为快照本身，也不能用单次 GC 推断是 Scroll 定位引起。顶层分类按任务开始落在采样区间统计，给的是 trace 区间壁钟时长，和 CDP 累计数不做代数扣减。

**反事实。** 在双方诊断副本中只禁用 Playwright DOM 快照（保留 `retain-on-failure` 和截图），其余混合期调用照常执行。另有 `lean` 对照：在计时外准备聚焦、计时监听和读取/断言，保留可信 14 键、90 片段 / 3 秒、600 ms 尾部及原始 CDP/长任务指标。各轮都以回放后的会话正文**精确等于预期全文**收尾（校验放在混合窗口之外），并校验 14 次实际草稿写入，保留相同切换检查。下表顺序即实际运行次序；不是重定义工作台基准或阈值。括号为中位数，单位 ms，键入是每轮 14 键的中位数。此表每轮混合长任务均为 0 / 最长 0；其他阶段的长任务含原始条目，见逐轮 JSON。

| 4× 条件（快照关闭、无 CDP trace） | 混合忙时 | 键入 → 绘制 | 切换 → 历史 | 纯键入忙时 |
|---|---|---|---|---|
| A/A，两次旧版 | 219.96 / 224.80 (**222.38**) | 17.20 / 20.20 (**18.70**) | 43.60 / 40.50 (**42.05**) | 71.75 / 74.88 (**73.31**) |
| AB / BA / AB，旧 | 225.72 / 206.84 / 223.80 (**223.80**) | 19.90 / 18.90 / 18.90 (**18.90**) | 40.30 / 41.80 / 39.80 (**40.30**) | 77.16 / 67.42 / 78.04 (**77.16**) |
| AB / BA / AB，现有 | 197.62 / 217.28 / 226.74 (**217.28**) | 20.50 / 21.45 / 22.65 (**21.45**) | 39.40 / 34.50 / 32.80 (**34.50**) | 79.38 / 73.70 / 71.69 (**73.70**) |
| lean AB / BA，旧 | 196.98 / 192.76 (**194.87**) | 19.15 / 22.45 (**20.80**) | 33.50 / 42.20 (**37.85**) | 80.11 / 68.92 (**74.51**) |
| lean AB / BA，现有 | 173.34 / 198.06 (**185.70**) | 21.10 / 23.45 (**22.28**) | 34.30 / 35.30 (**34.80**) | 78.20 / 73.30 (**75.75**) |

无快照下，三对混合忙时差是 −28.10 / +10.44 / +2.94 ms；lean 两对是 −23.64 / +5.29 ms，不再出现 stock 的同向中位数忙时增量。反序（现有→旧）再采 CDP 的无快照单对中，两边 `EvaluateScript` 均为 0，`TaskDuration` 260.26 → 263.77 ms，14 个原生输入任务 96.43 → 96.28 ms，独立渲染任务 126.30 → 125.89 ms，`Layout` 27.05 → 27.76 ms，`Paint` 48.36 → 50.07 ms，Minor GC 0 → 4.48 ms、两边无 Major GC，均无滚动合成记录。这是反事实的事件级正对照：快照执行确实消失，原生输入任务本身未复现带快照 trace 的差异；不将 GC 的增量自动当成产品开销或噪音。

**键入分段。** 无 CDP/协议插桩的五对中，14 键到绘制中位数全较旧版高（+0.60 / +2.55 / +3.75 / +1.95 / +1.00 ms）；无快照 CDP 单对相反（22.70 → 20.25 ms）。在无快照 lean 窗口再加按键分段，每组 AB / BA：`keys-*` 只在现有两个 rAF 中读取浏览器帧参数，加可信 `input` 及其在 `document` 冒泡后的时间（包含同步根处理，不是 React commit 完毕时刻）；`key-callback-*` 还显式测首个回调入口的 `performance.now()`。帧参数可早于事件，也可有两个回调报相同帧参数（八轮中有七轮出现），不能把帧参数当作回调执行时间或实际呈现。两组都是诊断，不能并入上一表或互相抵扣。侧项和逐键值在原始 JSON；八轮 90 片段完整、14 键、混合阶段无 ≥50 ms 长任务。

| 4× 分段 AB / BA，旧 → 现有 | 混合忙时 ms | 键入 → 二次回调 ms | `input` 的同步根处理区间 ms |
|---|---|---|---|
| `keys-*` | 206.82 / 221.24 (**214.03**) → 190.96 / 199.76 (**195.36**) | 19.40 / 19.15 (**19.28**) → 19.30 / 19.65 (**19.48**) | 3.65 / 3.60 (**3.63**) → 3.40 / 3.45 (**3.43**) |
| `key-callback-*` | 156.25 / 201.14 (**178.69**) → 207.69 / 209.63 (**208.66**) | 18.50 / 17.70 (**18.10**) → 21.00 / 23.80 (**22.40**) | 2.60 / 3.55 (**3.08**) → 3.70 / 3.55 (**3.63**) |

又读一次回调执行时钟的两对里，候选的二次回调更晚，但不集中于同一阶段：`input` 的同步处理区间差 +1.10 / 0 ms、到第一次回调的后续区间差 +0.35 / +1.10 ms、两次回调入口间的差 −0.45 / +4.20 ms（各段独立取中位数，不可加总）；不额外读回调时钟的 `keys-*` 两对中，同步区间未变长。不能推出已有产品几何读取或单次 scroll 是后续开销的因。该负载更新的是**非选中**会话；关联 trace 没有 `ScrollLayer`，此前另有独立写入/位移探针。上轮高度试验省去了同步读取，但也没有消除 stock 全窗差异。

**尚不能进入正式验证。** 快照解释已关联的 stock trace 中大部分忙时增量；不带分段探针的无快照和 lean 中位数没有该忙时增加，但侧项和额外时钟探针仍有反例。未找到可直接修复且能复现消除差异的产品路径，未做生产修改或扣减 stock。若继续，需同一渲染时序下关联原生按键的实际 `BeginFrame`/呈现机会与 React 提交或几何读取，分别从干净帧及输入跨帧样本复核；本次 headless 双 rAF 或额外时钟不能提供该归因，也不能当物理屏幕证据。不再试换滚动或布局策略来碰数值。

复跑：`EVIDENCE` 为本目录绝对路径，在各自已构建的隔离检出中执行。无诊断时仍照上文运行原 stock 测试。改用 `PIDONE_ATTRIBUTION_SNAPSHOTS=0` 可关掉快照，另设 `PIDONE_ATTRIBUTION_MODE=lean` 可移动测量驱动；加 `PIDONE_ATTRIBUTION_KEY_PHASES=ticks` 或 `=1` 可分别复跑两种按键分段。非 trace 轮不设 `DEBUG` 或 `PIDONE_ATTRIBUTION_TRACE`。副本每次默认一轮，输出后按表中顺序保留；启用 trace 时每轮先另存 `trace-attribution-mixed.json` 防覆盖。

```sh
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
python3 "$EVIDENCE/prepare-mixed-typing-attribution.py"
DEBUG=pw:api,pw:protocol DEBUG_COLORS=0 PIDONE_ATTRIBUTION_TRACE=1 PIDONE_WORKBENCH_BENCH=1 \
  pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.attribution.spec.ts \
  --grep 'workbench production measurement at 4x CPU' --workers=1 > /path/to/run-protocol.log 2>&1
python3 "$EVIDENCE/mixed-typing-attribution.py" trace-attribution-mixed.json /path/to/run-protocol.log
```

## 输入区观察器去重：试验未保留

生产资源仍为 `DW8zE0WF/BPtDosVH`（SHA-256 与本页开头一致）；旧基线仍为 `Cp4jqEGH/BO9Le3QG`。隔离试验 `Dvpa4O4t/Bb1NfhtT` 的 JS SHA-256 `c7d05a098e4f7dc8a0f0b511111803e97e84d00a8263d803a943651da90be5c9` / CSS `0babf48899b8453940c69ebe762ae2b3fe690a096fcb076caa8c64e3cc86b8f4`。试验只按编辑器挂载条件及会话绑定宽度观察器，通过 `borderBoxSize` 使用观察结果；草稿、展开、会话和窗口高度仍在提交时实测 `scrollHeight` 后写回，不延后换行或收缩。只在草稿提交的最终测得像素高改变时才同步测消息区，其他预测量条件不变；另验证提示框圆角令牌 `--aw-radius-md`。可从现有候选在隔离副本应用 [试验补丁](composer-observer-diagnostic.patch)，不把补丁视为合并建议。

**同机配对（诊断，不替代上面的 stock 报告）。** Node 24.20.0 / pnpm 10.29.2 / Playwright 1.65.0 / Chromium 158.0.8127.18、Linux / Ryzen 9 9900X。生产资源分别构建，真实浏览器在隔离项目串行执行。每种条件实际顺序旧→试验、试验→旧，每次新浏览器上下文，外层一轮；完整跑工作台 4× 轮次。快照关闭仅复验已归因的测试开销，不改 14 键、90 片段/3 秒、600 ms 尾部或原指标，不加几何、分段或 CDP trace 插桩。八轮各 14 次草稿写入，重放接收 90，耗时 2999.2–3000.1 ms；切换阶段检查到后台会话的完整正文。表内两轮按配对顺序列出，括号为两点中位数（毫秒），逐键、完整分阶段指标与环境见 [`raw/composer-observer/`](raw/composer-observer/)。

| 4× 条件 | 指标 | 旧 | 试验 |
|---|---|---|---|
| stock | 混合忙时 | 391.14 / 381.15 (**386.15**) | 381.43 / 413.03 (**397.23**) |
| stock | 混合键入至绘制机会 | 18.65 / 25.95 (**22.30**) | 19.00 / 24.20 (**21.60**) |
| stock | 切换至历史可见 | 43.40 / 42.70 (**43.05**) | 34.30 / 34.30 (**34.30**) |
| 关快照 | 混合忙时 | 223.62 / 205.18 (**214.40**) | 210.51 / 221.92 (**216.22**) |
| 关快照 | 混合键入至绘制机会 | 23.40 / 19.55 (**21.48**) | 20.50 / 18.20 (**19.35**) |
| 关快照 | 切换至历史可见 | 32.70 / 32.70 (**32.70**) | 41.70 / 41.60 (**41.65**) |

stock 混合忙时配对差为 −9.72 / +31.88 ms，关快照为 −13.10 / +16.74 ms，没有同向的整窗改善；两对关快照键入有所改善，但切换反而慢 +9.00 / +8.90 ms，不将相反侧项或双 rAF 当作真实呈现或通过依据。混合及纯键入各轮均为 0 个 ≥50 ms 长任务；切换每轮均 2 个，最长分别为 stock 82/94→81/82 ms、关快照 85/84→82/84 ms。先前快照的命令归因仍成立；这些新样本没有把剩余延迟归因于产品的宽度观察器。小样本未确立可保留改进，没有用试验跑完整 1×/4× 与前台计时验收，也没有覆盖旧报告。

**独立功能探针。** [`15`/`16` 的几何和重挂日志](raw/composer-observer/)记录了同负载 14 个可信键均为 24 px：现有→试验 `observe` 14→0、`disconnect` 14→0、输入区 `getBoundingClientRect` 28→0、消息区 `clientHeight`/`scrollHeight` 42→0、消息滚动写入 0→0。两版最后稳定的并排列 339→499 px 时输入高 609→436 px、编辑器清空/展开/收起 24/96/24 px、390px 下同段草稿高度 392 px；附件可加删。试验在同一 Task 的已暂停→待审核→已暂停，借实际重连重新读隔离的快照：观察/断开依次 1/0、1/1、2/1，154px 草稿复挂且文字不丢。记录模式在观察到离底后才点箭头继续后续操作，不能算全部功能通过。

**另外发现现有候选的可复现功能缺口。** 并排、正在跟随且输入框 45 px 时，通过真实剪贴板 `Ctrl+V` 粘贴三段（含长折行）后，输入框同帧已增到 609 px，但两版消息 `top/end` 从 `6864/6864` 变为 `6843/7428`，箭头出现、焦点仍在编辑器，稳定距底 **585 px**。诊断中加宽并排也观察到两版离底 292 px，试验的窄屏长草稿另有一次 368 px 离底；后两者没有独立的无探针重复证据。[无原型/尺寸探针的可信剪贴板反例](composer-paste-counterexample.spec.ts) 在现有和试验各重复两次，结果均为 585 px 及箭头可见（[现有](raw/composer-observer/20-paste-current.log)、[试验](raw/composer-observer/21-paste-trial.log)）。排除了仅合成粘贴、仅诊断包裹或此轮观察器修改才引起该现象。它与浏览器/布局在上次记录后把 `scrollTop` 变小、控制器将其视为上翻一致，尚未对浏览器内部位置变更做事件级归因。勿用恢复箭头掩盖此处应保持跟随的缺口，也勿为修复关闭真实滚轮、键盘、触摸及滚动条上翻。生产不改动，交回两个未通过点：整窗性能无充分改善；输入区大幅增高时错误退出跟随。

复跑时先在已构建隔离副本按上节命令生成 attribution 测试（默认外层一轮）。用 stock 模式分别 AB/BA，再将双方 `PIDONE_ATTRIBUTION_SNAPSHOTS=0` 复验；不启用 `lean`、trace 或按键分段。功能探针和反例文件只临时复制到 `tests/browser/` 才运行，不在真实项目会话执行：

```sh
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
EVIDENCE=/absolute/path/to/fix-chat-scroll-follow-e33d88/evidence
python3 "$EVIDENCE/prepare-mixed-typing-attribution.py"
PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.attribution.spec.ts --grep 'workbench production measurement at 4x CPU' --workers=1
cp "$EVIDENCE/composer-observer-diagnostic.spec.ts" tests/browser/
PIDONE_COMPOSER_REPORT_ONLY=1 PIDONE_COMPOSER_TRUSTED_PASTE=1 pnpm test:e2e tests/browser/composer-observer-diagnostic.spec.ts --workers=1
# 试验资源的诊断另加 PIDONE_COMPOSER_OBSERVER_TRIAL=1 执行重挂分支；反例不用此变量。
cp "$EVIDENCE/composer-paste-counterexample.spec.ts" tests/browser/
pnpm test:e2e tests/browser/composer-paste-counterexample.spec.ts --workers=1 --repeat-each=2
```

## 检查和未测边界

输入区试验轮在保留的 `DW8zE0WF/BPtDosVH` 上重新核对：`pnpm typecheck`、i18n 5 项、严格规格及 `git diff --check` [通过](raw/composer-observer/22-checks.log)，隔离 `pnpm build` [复现同一组 SHA](raw/composer-observer/24-current-build.log)。`chat-scroll-follow` [11 项通过](raw/composer-observer/17-functional-current.log)，暖/冷首帧均 0 px，稳定／增长／回看／无关更新的写入与位移仍为 0/0、1/1、0/0、0/0。`{chat-initial-scroll,chat-column,message-center,reply-activity,delivery-review}.spec.ts` [46 项通过](raw/composer-observer/18-regression-current.log)，包含阅读列与正式绑定版本审核。`z-chat` 定向 [21 通过 / 4 失败](raw/composer-observer/19-z-current.log)，四处全页 `alert` 定位受既有 MCP 错误提示影响（具体 grep 在日志开头）。仅在隔离测试副本用[诊断补丁](z-chat-composer-alert-diagnostic.patch)将这些断言限定于输入区错误；不改产品或共享用例。四项复测 [3 通过 / 1 失败](raw/composer-observer/23-z-alert-retest.log)；剩余「拒绝发送及迟到成功」在打开工作台时等导航超时，单跑同资源、同断言范围 [通过](raw/composer-observer/25-z-delayed-retest.log)。新的可信粘贴用例仍独立失败，不能由现有功能矩阵通过覆盖。

以下为上轮同资源的历史验证：

- `pnpm typecheck`、`pnpm build`、`pnpm exec vitest run tests/i18n.test.ts`（5 项）、`pnpm exec openspec validate fix-chat-scroll-follow-e33d88 --strict`、`git diff --check` 通过；[工作树构建](raw/resolution-after-build.log) 与隔离构建的 JS/CSS SHA-256 一致。`pnpm test:e2e tests/browser/chat-scroll-follow.spec.ts --workers=1` 11 项通过。
- `pnpm test:e2e tests/browser/{chat-initial-scroll,chat-column,message-center,reply-activity,delivery-review}.spec.ts --workers=1` [45 通过 / 1 失败](raw/resolution-after-regression.log)，包括绑定版本验收。失败项为主会话阅读列夹具等待「停止生成」消失超时；同资源单跑 `chat-column.spec.ts --grep 'main standalone reading column' --workers=1 --repeat-each=3` [三次通过](raw/resolution-after-column-retest.log)，未改产品或该用例。
- `z-chat` 的原消息、草稿、附件、输入、预览等定向检查 [22 通过 / 1 失败](raw/resolution-after-z-chat.log)；失败为历史错误断言误选同时存在的 MCP 错误提示。将测试仅限定历史错误和对应重试按钮，不改生产行为；`z-chat.spec.ts --grep 'complete history retains read failure feedback and retry' --workers=1 --repeat-each=3` [三次通过](raw/resolution-after-z-chat-retest.log)。本轮预览入口由 Playwright 实际操作：[初始最新、A→B→A、发送、上翻和恢复、准确原消息焦点](raw/resolution-after-preview.log)。

- 功能以 Chromium 桌面、CDP 触屏/390px 为证；没有替代真实手机、其他浏览器、OS 输入法或外部模型实测。旧构建标识与候选资源分开；受管候选与合入后的正式入口、复验和最终版本绑定由 TaskLead 完成。
- README 的既有入口和功能摘要没有陈述旧滚动行为，由中英使用指南和验证指南承载本次说明。
