# 1× 工作台暖切换：按阶段分解

## 方法与复跑

只查 [stock 正反序中都变慢的工作台 1× 暖切换](stock-controls.md)，不重跑未插桩 stock 或 4× 前台，不改产品和正式测试。复用 [A/C 的实际生产构建](native-reflow.md)：A `Cp4jqEGH/BO9Le3QG`、C `DpnqxqkJ/Bb1NfhtT`。两份原资产、HTML、夹具和隔离入口的 SHA-256 及执行顺序见 [进度日志](raw/normal-switch-phase/progress.log)。A/C 均为基线 Git HEAD `4995a719b4731687f7f9a795fc17d4bdd7a630ae`；C 的五个变更文件与工作区逐字节相同。Linux x64 / Ryzen 9 9900X / Node 24.20.0 / pnpm 10.29.2 / Playwright 1.65.0 / Chromium headless shell 158.0.8127.18，独立回环服务，受控片段，无真实会话或外部模型。

[诊断补丁](normal-switch-phase.patch) 只应用到临时副本。保留原阶段顺序、90 片段 / 3 秒的非选中会话回放、真实 Enter→click 和 Playwright 默认配置。仍按原判断找 `aria-current` 和视口内的目标消息。原 click 中保存 `event.timeStamp`，原 rAF 检查首次进入时新增一次 `performance.now()` 并保存首查是否命中，命中后等原有的下一 rAF，用原 `performance.now()` 计算总耗时。另保留各 rAF 参数，结果在整个切换计时阶段结束后读取，不增帧回调、不额外读取 DOM。报告的“首次”是回调进入时间，不是提交完成时间；rAF 参数是帧时间戳，可能早于实际回调，甚至早于 click，不可把它当作事件处理完成时间。双 rAF 也不是物理显示器呈现。

```sh
E="$PWD/openspec/changes/fix-chat-scroll-follow-e33d88/evidence"
D=/tmp/pidone-native-reflow.yRmqsa
R=$(mktemp -d /tmp/pidone-normal-switch-results.XXXXXX)/diagnostic
bash "$E/run-normal-switch-phase.sh" "$D" "$R"
python3 "$E/summarize-normal-switch-phase.py" "$R"
```

预定串行 `AC-A → AC-C → CA-C → CA-A`，每次三轮、新浏览器上下文及 QueryClient、禁 HTTP 缓存，1440×1000、zh-CN。同一隔离 runner 分配四个回环端口和独立输出目录，完成后清理。原始逐轮附件：[AC-A](raw/normal-switch-phase/AC-A.json)、[AC-C](raw/normal-switch-phase/AC-C.json)、[CA-C](raw/normal-switch-phase/CA-C.json)、[CA-A](raw/normal-switch-phase/CA-A.json)。[逐轮分解](raw/normal-switch-phase/rounds.csv)和[配对中位数](raw/normal-switch-phase/medians.csv)可由上述脚本重算；反序也固定列 A、C、C−A。逐轮总耗时等于 `secondNow − click`；忙时是整个 stock 切换阶段的 CDP `TaskDuration` 差值，不是该 click 的同步耗时。

## 结果与验收边界

**复现了约 11/19 ms 的两档，未复现 stock 两序一致的 C 变慢。** 四次 Playwright 命令均通过，12 轮每轮收全 90 片段，切换阶段无 ≥50 ms 长任务。以下均为 ms；反序仍按 A→C 展示。阶段中位数分别取样，不相加推算总耗时中位数。

| 顺序 | 原 stock 总耗时中位数 | 轻量诊断逐轮总耗时 A → C | 诊断总耗时中位数 | click → 首查入口中位数 | 首查入口 → 确认回调中位数 | 切换忙时中位数 |
| --- | --- | --- | --- | --- | --- | --- |
| A→C | 11.10 → 20.20 | 19.20 / 11.30 / 10.80 → 12.70 / 11.50 / 19.30 | 11.30 → 12.70 (+1.40) | 9.30 → 9.70 | 2.00 → 2.20 | 226.82 → 216.10 |
| C→A | 11.60 → 18.70 | 18.80 / 18.80 / 11.00 → 12.20 / 11.00 / 11.80 | 18.80 → 11.80 (−7.00) | 9.00 → 9.70 | 9.80 → 2.00 | 232.51 → 215.82 |

- **不是诊断样本中的晚提交多等一次检查。** A 和 C 共 12/12 次第一次检查就同时看见目标行 `aria-current` 与目标 marker，命中帧就是首查帧；最快和最慢样本都如此。这个探针不测 click 内何时提交，也不推断未插桩 stock 的首查结果。
- **在已测样本中，两档主要出现在首次回调入口到原基准的后一回调。** click 到首查入口是 8.80–10.50 ms；较快 8 个样本总耗时 10.80–12.70 ms，首查入口到确认回调 2.00–2.20 ms；较慢 4 个样本总耗时 18.80–19.30 ms，后段 9.60–9.90 ms。相邻 rAF 参数差两档均约 16.6 ms（全体 16.534–16.700），没有证据表明慢档多跨一帧来等目标。慢档 click 更接近首查 rAF 参数（click 后移约 0.79–3.30 ms；快档后移 4.63–13.13 ms），与帧相位解释一致；回调实际耗时仍可能包含首查几何读取、渲染工作或调度，不能称为纯等待。
- **没有定位可避免的同步产品路径。** 首查前 C 中位数比 A 多 0.40 / 0.70 ms，但这个窗口混合派发、布局和 rAF 回调调度，整阶段忙时下降也不能排除其中某段同步开销。由于待解释的版本方向与量级都未在诊断复现，停止重复试跑，不加 trace、不沿用早期 4× 前台的调用点作归因，也不提出产品修复。

原 stock 的 +9.10 / +7.10 ms 仍是性能门槛的未决项；本报告既不证明不是产品回退，也不是通过证据。若 TaskLead 决定继续归因，建议只在再次同口径重现 C 偏向慢档的诊断条件下，对齐真实 Enter 对应的 `EventDispatch(click)`，用极轻 `devtools.timeline` 取 click 内外 `Layout`、首查到确认窗口，并按 click 相对帧时间戳的相位对照同档 A/C 样本；不要拿不复现的 trace 或修改基准终点替代 stock 验收。

核对：`bash -n`、在原测试上 `git apply --check`、两份 CSV 重算逐字节比对、报告本地链接和 `git diff --check` 均通过。四个回环端口均关闭，四个隔离输出目录已移除；原 A/C 生产资产和未插桩测试校验前后一致。本次仅作诊断，不重建、不复跑类型或功能回归。
