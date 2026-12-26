# 完整 Chromium：并排调宽不冒充上翻

## 反例与修复

在 1440×1000 的并排 Main Chat，保留原生滚动条，输入 `first line`、换行与 52 个 `中`。长历史已在底。按住分隔条，分四步加宽约 185 px，每步取绘制后的状态。原保留实现 B 两轮都在**第二步加宽**首次退出跟随（非草稿填入、按下或松开）：

| 检查点 | 编辑宽×高 px | 消息视口高 px | B：top / end；跟随、箭头 | 修复 C：top / end；跟随、箭头 |
| --- | --- | --- | --- | --- |
| 填入草稿、按下分隔条 | 339×89 | 748 | 6908 / 6908；是、无 | 6908 / 6908；是、无 |
| 加宽第 1 步 | 386×67 | 770 | 6339 / 6339；是、无 | 6339 / 6339；是、无 |
| 加宽第 2 步 | 432×67 | 770 | 5772 / 5815；否、有 | 5815 / 5815；是、无 |

[原 B 完整序列](raw/native-reflow/step-B.log) 用密集采样重复定位；[隔离诊断](raw/native-reflow/order-B.log) 两轮相同：第 2 步消息区先读取 `top=end=5815`、`height=770`，随后输入区宽度 `ResizeObserver` 执行现有的临时归零测高并恢复至同样的 `67px`，浏览器已把 `top` 钳制为 `5772`。排队的 `scroll` 读取到相同的最终 `end/height`，误判为上翻；最终视口高度未改，没有另一条消息区尺寸通知来补位置。诊断只在隔离副本记录已有读写，没有采集到 stock 计时窗口，不是红绿依据。

只在既有输入区**宽度变化测量完成**后通知 `useChatScroll`，若当前可见、已定位且仍跟随、无原消息目标，复用布局路径检查实际底距。仍在拖原生滚动条时先让布局路径识别真实上移；若已读历史，宽度观察不发起自动滚动。没有修改输入区测量本身、草稿、布局/样式、手势过滤、源消息和发送确认。普通首帧仍用原同步定位；没有新增观察器、帧回调或轮询。使用指南与验证说明已覆盖同一行为（尺寸变化继续跟随、回看不重置），不需另改文案。

## 版本和复跑

Linux x64（Ryzen 9 9900X），Node `24.20.0`、pnpm `10.29.2`、Playwright `1.65.0`、Chromium `158.0.8127.18`。独立回环项目与受控回复，不读写日常会话，无外部模型。A 是干净 `4995a719b4731687f7f9a795fc17d4bdd7a630ae` 的生产前端（与历史基线相同，仅用同一测试夹具）；B 是 `B9KTKByx/Bb1NfhtT`，C 是 [隔离 `pnpm build`](raw/native-reflow/build-C.log) 的 `DpnqxqkJ/Bb1NfhtT`，两者 CSS 字节相同。见 [A](raw/native-reflow/assets-A.sha256)、[B](raw/native-reflow/assets-B.sha256)、[C](raw/native-reflow/assets-C.sha256) 资源校验。工作区 `dist/` 未覆盖；本地副本 `/tmp/pidone-native-reflow.yRmqsa/{A,B,app}` 分别对应 A、B、C。

在 B、C 的隔离副本使用同一最新 `tests/browser/chat-scroll-follow.spec.ts`；用例自身启动完整 Chromium 并移除 `--hide-scrollbars`：

```sh
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
env -u PIDONE_E2E_PORT -u PIDONE_E2E_HTTPS_PORT HOST=127.0.0.1 \
  pnpm test:e2e tests/browser/chat-scroll-follow.spec.ts --grep 'native scrollbar' --workers=1 --repeat-each=2
```

同一用例 [B 两次失败](raw/native-reflow/final-B.log)、[C 两次通过](raw/native-reflow/final-app.log)，两版原生 thumb 对照均通过；C 两轮缩回后 `6908/6908`，从历史处再调宽后 `3403/5268` 且后续回复不移动 `top`。对照覆盖相同草稿的来回重排、独立 360 px、在历史位置重新调宽并继续输出、真实原生 thumb 拖动期间回复增长。滚轮、键盘、触屏、成功及迟到确认、原消息定位和晚到图片在同构建的主回归覆盖。结构记录分别统计程序写入和实际位移，稳定片段／真实增长／回看／无关会话为 **0/0、1/1、0/0、0/0**；真实长粘贴后底距仍 0，原生 thumb 按住时回复增长没有写入。C 的 [桌面](screenshots/native-reflow-desktop-reading.png) 与 [390 px](screenshots/native-reflow-touch-reading.png) 回看画面来自实际构建。

[组合回归](raw/native-reflow/regression.log) 同跑 `chat-initial-scroll`、`chat-scroll-follow`、`chat-column`、`message-center`、`reply-activity`、`delivery-review`（均为 `tests/browser/*.spec.ts`，`--workers=1`）。59 通过、1 失败：交付生命周期等候 `pending_review v1` 超时，当时仍为 `running`，发生在进入版本绑定验收页之前；同一 C 构建隔离复跑 [`delivery-review --grep 'a real Web delivery'`](raw/native-reflow/delivery-retest.log) 通过。[`z-chat` 定向](raw/native-reflow/z-targeted.log) 中原消息、列宽、会话焦点、草稿、展开共 7 项通过。最终 [类型 / i18n / strict](raw/native-reflow/checks-final.log)（含 5 项 i18n）和 `git diff --check` 通过。TaskLead 用同一 C 隔离构建再走 [试用入口与步骤](README.md#历史版本夹具与复跑)，实际浏览器复核 A→B→A、确认发送、流中上翻和箭头恢复至 `SCROLL-STREAM-END`、消息铃铛聚焦 `Scroll A 12`（[运行记录](raw/native-reflow/preview-smoke.log)、[原消息画面](screenshots/native-reflow-source-focus.png)）。这是本地工作区复核，不是候选或合入后验证。

## Stock 4× 正序与反序

按 A→C、C→A 同机串行；每种构建和负载三轮。每轮新浏览器上下文、禁 HTTP 缓存；默认 Playwright headless shell、1440×1000 / zh-CN；没有探针包裹 Scroll API，也没关闭 Playwright 默认快照。每端先核对生产资产/夹具；两端测试代码同一 SHA-256 `964c127d766aa9bad92619fe390724d8e0d4227b16dc306d504dcc04f7b27544`。除了更换实际构建和顺序，不改计时口径。

```sh
env -u PIDONE_WORKBENCH_BENCH_BASELINE PIDONE_WORKBENCH_BENCH=1 \
  pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.ts --grep 'workbench production measurement at 4x CPU' --workers=1
env -u PIDONE_WORKBENCH_BENCH_BASELINE PIDONE_CHAT_SCROLL_BENCH=1 \
  pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.ts --grep 'chat foreground scroll measurement at 4x CPU' --workers=1
```

见 [逐轮结果和中位数](native-reflow-stock-table.md) 与 [原始输出和 JSON](raw/native-reflow/)（`AC`/`CA` 前缀区分顺序，`wb` 为工作台、`fg` 为前台）。键入测的是页面绘制机会，不是物理呈现；切换测到目标历史可见；忙时为 CDP `TaskDuration` 差值，长任务为 ≥50 ms。表内固定为 **A→C**；每项列三轮与中位数。先对每轮的各键求中位数，再对三轮求中位数。

**性能门槛仍未通过。** 八次 stock 检查本身执行成功。前台各阶段每轮 90 片段齐全，跟随末尾底距 0，且均无长任务。前台暖切换中位数在两种顺序仍增大（+0.40 / +2.80 ms），虽忙时下降；工作台键盘切换也在两种顺序增大（+0.70 / +1.10 ms）。工作台纯键入忙时中位数增加 24.65 / 4.11 ms；混合键入每轮均有 14 次有效草稿写入，忙时中位数 −28.04 / +31.85 ms，变化并未同向。这组 A/C 对照不能证明 C 相对 B 新增了退化，也不能排除 B 已出现的切换延迟和键入差异。按分工在 4× 与反序后停止，不跑新的 1× 或第二条优化路线，不发候选，也不改任务清单。
