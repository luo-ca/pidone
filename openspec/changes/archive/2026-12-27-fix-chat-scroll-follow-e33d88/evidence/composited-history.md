# 1× 暖切换：CDP 合成图像采集在可行性关停止

**本次拿到两版带目标历史文字的合成图像，也能与真实 Enter 和原双 rAF 确认配时；没有采到能辨认「实际第一帧」的切换邻域。** 两版收到的首张目标图都晚于双 rAF，前一张却已在输入之前相隔约 64–66 ms；这段空窗不能区分页面未产生画面与 CDP 跳过／合并画面。从这批图像不能判定原暖切换慢档发生在画面前还是后，也不能证明 C 稳定晚一帧、旧差异只是测量端，或不存在性能回退。按[预案](composited-history-plan.md)在 A→C 可行性窗口停止，不跑反向 C→A，不换 trace、不再追加 stock，不动 3.2 或验收门槛。

## 同轮图像与时间

每版都在较早的预热阶段取静态参考图，裁出消息区内 `Alternate bench history marker` 的文字：两轮文字框均为 x=1085.625…1276.5、y=153.59375…172.59375，位于 x=370…1439、y=100.34375…913 的 `.workspace-chat .messages` 内。原尺寸 PNG 逐张比较裁剪框 RGB 像素，前一张 `001` 不匹配，`002` 和下一张 `003` 逐像素相等；回放结束后的切回图不匹配，且可在下面的裁剪人工复核。仅用 DOM 取得静态参考框，不从 DOM、选择的行、窗口标题或 CDP 第一条消息推定 marker 已绘制。

| 真 Enter 顺序 | CDP 图像总数 | 原双 rAF 确认，距 click (ms) | 首张**收到的**含目标历史图，距 Enter 的单调时钟区间 (ms) | 该图 metadata 减双 rAF 确认 (ms) | 前一图距 Enter / 两图间隔 (ms) |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 · A | 7 | 11.500 | 18.766…24.766 | +7.266…+13.266 | −47.409…−41.409 / 66.175 |
| 2 · C | 9 | 11.800 | 20.352…26.652 | +8.552…+14.852 | −43.700…−37.400 / 64.052 |

- A：[逐帧裁剪](raw/composited-history/AC/frames/1-A/preview-strip.png) · [静态参考](raw/composited-history/AC/frames/1-A/reference.png) · [首个匹配原图](raw/composited-history/AC/frames/1-A/frame-002.png) · [原元数据](raw/composited-history/AC/frames/1-A/capture.json)。
- C：[逐帧裁剪](raw/composited-history/AC/frames/2-C/preview-strip.png) · [静态参考](raw/composited-history/AC/frames/2-C/reference.png) · [首个匹配原图](raw/composited-history/AC/frames/2-C/frame-002.png) · [原元数据](raw/composited-history/AC/frames/2-C/capture.json)。
- [逐轮 CSV](raw/composited-history/AC/rounds.csv) · [全部 16 张的帧序、间隔、匹配和 SHA-256](raw/composited-history/AC/frame-index.csv) · [全阶段 Playwright 附件 JSON.gz](raw/composited-history/AC/workbench-updates-1x.json.gz)。切换阶段各收齐 90 个 delta，忙时 A 233.698/C 230.281 ms，≥50 ms 长任务均 0。每版只有一轮，未把单轮当作性能中位数。

两轮的 keydown Enter 和 click 都是 trusted，同轮 `event.timeStamp` 相同到页面时钟分辨率；首次 rAF 检查分别在 +9.6/+9.5 ms 命中原 marker 检查；click 减首个 rAF **参数**分别为 11.634/9.664 ms，只是事后相位代理。原终点没有换成截图；其 `performance.now() − click.timeStamp` 仍为 11.5/11.8 ms，均为既有快档。用于夹时钟的两次页面 `performance.now()` 包住一次 `Performance.getMetrics.Timestamp`（`timeTicks`）；采集前后二次夹值取交集，每轮的时钟换算区间宽 6.0/6.3 ms。所有帧都有 epoch 和 monotonic 字段，反算 `epoch − performance.timeOrigin − Enter` 均落在单调区间，首张目标分别为 +21.663/+23.605 ms；这是 CDP 另一时间字段的交叉核对，不是物理呈现独立测量。也保留主机收到消息的时间；个别接收时间比 metadata 的 epoch 早约 0.8–2.7 ms，不能把消息收到时间或 metadata 当作实际投屏信号。

**具体采集缺口。** 两轮在 Enter 与上述 +18.766/+20.352 ms 的单调下界之间没有任何收到的切换图，也没有覆盖双 rAF 确认前后的相邻阴性/阳性对。匹配帧与下一帧相隔 16.666 ms，匹配对前却有 66.175/64.052 ms 空窗；另外匹配对后均有 3033.212 ms 无帧（回放的是非选中会话，可能不产生画面）。`everyNthFrame: 1`、收到即 ACK、无 ACK 错误，都不能证明无跳帧。两轮首个可验证图确实晚于确认，不等于首个实际合成含字图晚于确认；同理不能用差约 2 ms 的 epoch 点值判 C 晚。它们没有取到双 rAF 慢档；也无法从这两轮估计采集对相位分布的影响。此前 stock +9.10/+7.10 ms 和 [交错两窗 −0.75/+0.35 ms 及同版换档](phase-balanced-switch.md)均原样保留，不由此重解释。

## 版本和复验

[运行日志](raw/composited-history/AC/progress.log)核对 A/C 的 HTML、JS、CSS、完整负载夹具、隔离入口和 C 的五个工作区源文件，两版 Git HEAD 均为 `4995a719b4731687f7f9a795fc17d4bdd7a630ae`，生产资源不同。[A 生产资源 SHA-256](raw/native-reflow/assets-A.sha256) 为 `Cp4jqEGH/BO9Le3QG`，[C 生产资源 SHA-256](raw/native-reflow/assets-C.sha256) 为 `DpnqxqkJ/Bb1NfhtT`；C JS `e722cf2efebb42433101a934bd58eb3fc10da1819907355ec272391a88762d01`，C CSS `0babf48899b8453940c69ebe762ae2b3fe690a096fcb076caa8c64e3cc86b8f4`。Linux x64 `6.18.5-100.fc42.x86_64`，Ryzen 9 9900X 24 逻辑核，Node 24.20.0、pnpm 10.29.2、Playwright 1.65.0、Chromium headless shell 158.0.8127.18，1440×1000 / zh-CN。回环隔离服务、每轮新浏览器上下文、关闭 HTTP 缓存、`Emulation.setCPUThrottlingRate(1)`，不用真实日常数据或外部模型。

```sh
E="$PWD/openspec/changes/fix-chat-scroll-follow-e33d88/evidence"
D=/tmp/pidone-native-reflow.yRmqsa  # 准备见 native-reflow.md；脚本校验固定哈希
R=$(mktemp -d /tmp/pidone-composited-replay.XXXXXX)/AC
bash "$E/run-composited-history.sh" "$D" "$R" AC
python3 "$E/summarize-composited-history.py" "$R"  # Pillow 11.1.0
```

[运行入口](run-composited-history.sh)复用[阶段探针](normal-switch-phase.patch)和[双隔离服务编排](prepare-phase-balanced.py)，后对临时测试副本添加[切换采集接线](prepare-composited-history.py)及[录帧模块](composited-history-capture.ts)。每轮保留完整 15 阶段上下文和原本并发的真实 Enter 与 90 片段／3 秒非选中会话回放。仅切换阶段启动 screencast（首条消息在 Enter 前），ACK 时只留内存；结束在回放和原 600 ms 采样尾部之后，图片解码和匹配一律离线。静态参考截图只在预热阶段，未用于时序。

一次 [shell 预检](raw/composited-history/preflight/progress.log)因缺 `done` 未启动浏览器，修正后 `bash -n` 通过。[唯一浏览器调用](raw/composited-history/AC/playwright.log)在本机 2026-12-27 07:13:49–07:14:41（UTC+8），Playwright `1 passed`，两轮图像和样本均保留；两端口已关闭、临时副本清理。重算两份 CSV 和裁剪 PNG、解压附件完整性、报告相对链接与 `git diff --check` 均通过。没有改产品、正式测试、规格、清单或发布，也没有复跑类型、构建、功能矩阵和其它性能窗口：仅完成有界采集可行性，并交还未决的性能归因。
