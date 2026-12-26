# 4× Chat 绘制机会归因

在同一隔离服务与夹具下比较基线 `Cp4jqEGH/BO9Le3QG` 和保留实现 `B9KTKByx/Bb1NfhtT`。原 [stock 正反序和结构约束](layout-intent.md) 是主结果；本页 CDP trace 仅作定位，不替代它们。未改变生产资源或通过口径。

诊断计划：以真实 Playwright 键盘触发的 `EventDispatch` 对齐 Chromium renderer 线程与浏览器帧管线；仅在基准已存在的回调中标记检测到目标 DOM、下一次 rAF 及按键身份，不增加回调或几何读取。保留 Playwright DOM 快照。单轮诊断在新浏览器上下文运行，按 AB、BA（另有旧版 A/A），严格串行。检查点击/输入同步工作、目标检测中强制几何计算、renderer 帧及提交，不把双 rAF 或 trace 合成机会视为物理显示器呈现。

## 已完成的取证

[时序和计时摘录](raw/frame-attribution/frames.json) 保存完整诊断窗口的原指标、点击/按键标记和相关 renderer 事件。A/A 对照只在前台切换执行。下载后可从 `dispatch.durationUs`、`markers`、`renderer` 按窗复算下表；毫秒为 trace 微秒除以 1000。选择包含 `frame:switch:click` 的同线程原生 `EventDispatch(click)`，不是把包住 click 的 `keypress` 相加。

| 4× 前台顺序 | 点击派发 | 其中最长 Layout | 派发结束 → 首次目标已见 | 目标已见 → 下一回调 | 夹具点击 → 可见 |
| --- | --- | --- | --- | --- | --- |
| A/A（旧→旧） | 34.81 → 35.29 | 7.34 → 6.76 | 4.22 → 3.64 | 5.49 → 4.55 | 47.40 → 46.90 |
| AB（旧→新） | 34.75 → 37.88 | 6.97 → 8.29 | 3.70 → 4.75 | 3.82 → 5.54 | 45.80 → 51.80 |
| BA（仍按旧→新列） | 36.71 → 37.38 | 7.24 → 7.88 | 4.02 → 5.05 | 5.28 → 5.06 | 49.40 → 51.00 |

最长布局是在点击派发内，完成于夹具第一次检测文字前；后续等待没有增加一次从「目标未见」到「已见」的轮询。这批 trace 能排除“所有差异都在等空帧”，但不能把第一段 Layout 的增量直接归给特定布局读写。[后续堆栈诊断](switch-callsite.md) 确认两版的首个同步读取者不同，但仍未解释无探针下的增量。A/A 的布局绝对差已有 0.58 ms，BA 的差 0.64 ms；初报的 BA 点击 +1.84 ms 包含了事件标记之后的等待偏移，改按完整原生 click 得到 **+0.67 ms**。

工作台 trace 的 mixed 输入→绘制两对变化 **−4.90 / +3.15 ms**，同时两次忙时仍增加 **+14.10 / +14.38 ms**。纯输入延迟 **+0.80 / +0.90 ms**，忙时方向相反。纯输入阶段上一阶段的监听器仍会发标记，提取器按 `draft` 过滤，确保每轮是 5 键，不把旧监听器重复计入。纯输入 `input` 标记到其派发结束的逐键中位数 **4.00→4.32 / 4.13→4.06 ms**；第一回调到下一回调 **10.37→10.39 / 5.67→5.94 ms**。不能从这两对得出某段同步 JavaScript 稳定变慢的结论。工作台切换 trace 的原生点击差 **−0.20 / +1.46 ms**，也不支持它与前台耗时变化有同一个已知根因。未移除任何 stock 样本、未通过性能门槛。

## 复跑

复用 [版本与环境](layout-intent.md#版本和复跑) 与实际生产资源，在两端隔离副本中执行下列命令。`EVIDENCE` 指向本目录；`RAW/<轮名>` 指向另建的诊断目录。每次运行后先保存根目录产生的 `trace-frame-*.json` 及打印的 `test-results` 路径中的 JSON（以后者另存为 `stock-shape.json`），再运行下一轮。按 [实际执行顺序](raw/frame-attribution/sequence.log) 串行，A 为改前、B 为保留实现。

```sh
python3 "$EVIDENCE/prepare-frame-attribution.py"
PIDONE_CHAT_SCROLL_BENCH=1 pnpm test:e2e tests/browser/frame-attribution-diagnostic.spec.ts --grep 'chat foreground scroll measurement at 4x' --workers=1
PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e tests/browser/frame-attribution-diagnostic.spec.ts --grep 'workbench production measurement at 4x' --workers=1
python3 "$EVIDENCE/extract-frame-attribution.py" "$RAW" > frames.json
```

本 change 保存精简摘录；本机原始 trace 暂存 `/tmp/pidone-frame-attribution.l7OKOd/raw`。默认看 stock 的无 trace 对照；本页不用于性能签收。
