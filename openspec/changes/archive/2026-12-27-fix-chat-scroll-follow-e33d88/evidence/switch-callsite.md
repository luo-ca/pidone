# 前台 4× 会话切换：同步布局调用点

**定位已完成，性能仍未放行。** 原生切换点击中，改前由旧 `ChatFollowBottom` 的消息区 `scrollHeight` 先触发整页布局；保留实现改由同样在旧版存在的输入区 `editor.scrollHeight` 先触发。新的首定位没有再触发一段 `Layout`。这说明谁先结算已待处理的布局，不等于解释无探针下改后为何慢约 3 ms。未修改产品、夹具负载或验收口径。

## 调用点证据

基于 [已有帧归因](frame-attribution.md) 的同一前台 4×、暖切换和受控回放，仅在切换窗口为 Chromium `Layout` / `UpdateLayoutTree` 加原生堆栈。实际浏览器仍加载 [改前 A](raw/switch-callsite/assets-A.sha256) `Cp4jqEGH/BO9Le3QG` 和 [保留 B](raw/switch-callsite/assets-B.sha256) `B9KTKByx/Bb1NfhtT`；B 的两项哈希也与工作区现有 `dist/web` 一致。另在干净 HEAD（A）及叠加现有 `src/web` 实现（B）的源码副本用 `vite build --sourcemap hidden` 生成映射；提取器先校验 JS 字节完全一致再映射，浏览器不加载这些重建产物。以实际 JS / CSS 哈希区分版本；夹具的 `revision` 来自隔离 Git 元数据，不是 B 的前端源码版本证明。

| 两次均观察到的顺序 | A：改前 | B：保留实现 |
| --- | --- | --- |
| 点击内首个、也是最长的 `Layout`，根节点 `#document` | `index-Cp4jqEGH.js:145:131224` → `chat.tsx:1341:59`，`followBottom` 读取赋值右侧 `messageList.current.scrollHeight`，由 `ChatFollowBottom` 的 layout effect 调用；26 dirty / 197 total | `index-B9KTKByx.js:145:130687` → `chat.tsx:1313:73`，composer `measure()` 写入 `height = "0px"` 后读取 `editor.scrollHeight`；27 dirty / 198 total |
| 次段 `Layout` | `chat.tsx:1300:73`，composer `editor.scrollHeight` | `chat.tsx:1316:24`，composer 初始化宽度 `getBoundingClientRect()` |
| 后续同点击 | `chat.tsx:1303:24`，composer 宽度 `getBoundingClientRect()` 再触发 `Layout` | `chat-scroll.ts:57:25`，首定位 `observePosition` 的 `list.clientHeight` 只触发 `UpdateLayoutTree`；未观察到点击内由 `checkVisibility`、首定位其余几何读写触发的另一段 `Layout` |

| 诊断顺序 | 原生点击 A→B | 最长 Layout A→B | 后续 Layout A / B | B 首定位 `UpdateLayoutTree` |
| --- | ---: | ---: | ---: | ---: |
| A 后 B，堆栈及失效追踪 | 263.817 → 256.662 | 71.396 → 69.300 | 0.096 + 0.064 / 0.668 | 0.082 |
| B 后 A，仅堆栈 | 43.296 → 43.493 | 8.167 → 7.743 | 0.667 + 0.065 / 0.081 | 0.281 |

单位为 ms。两种 trace 的调用点、根节点、对象数一致，也吻合原无堆栈 trace 的 `197→198` 和整个点击内布局次数 `3→2`；但重追踪显著放大耗时，仅堆栈也改变时序。两对都没有复现 B 的最长 Layout 增量，**不能用来抵消 stock 结果**。第一段 Layout 结束前两端各收到 948 条 `LayoutInvalidationTracking`，按原因、节点标签/类名分组也一致（去除夹具动态 ID；其中包括历史行的移除及插入）。两版都要处理换会话后待结算的布局，首个同步读取者不同；事件分组不能解释额外的一个 dirty 对象，也不能证明引擎内部工作完全相同。两对均在第一次目标检查时已见目标，并各自通过 90 片段断言；不将这一结论套到工作台切换或混合键入。

## 复跑与交接

使用 [原版本和环境](layout-intent.md#版本和复跑) 的隔离副本（含 `.git`、相同 e2e 夹具和旧/新现有生产资源）。Node 24.20.0 / pnpm 10.29.2 / Playwright 1.65.0 / Chromium 158.0.8127.18，Linux / Ryzen 9 9900X；串行、回环受控会话，没有外部模型。`EVIDENCE` 指向本目录，`MAP_ASSETS` 指向相应源码副本独立执行 `pnpm exec vite build --sourcemap hidden` 生成的 `dist/web/assets`。只在 A 设置 `PIDONE_WORKBENCH_BENCH_BASELINE=1`。默认仅堆栈；加 `--invalidations` 复跑重 trace。

```sh
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
python3 "$EVIDENCE/prepare-switch-callsite.py"
PIDONE_CHAT_SCROLL_BENCH=1 pnpm test:e2e tests/browser/switch-callsite-diagnostic.spec.ts --grep 'chat foreground scroll measurement at 4x CPU' --workers=1
node "$EVIDENCE/extract-switch-callsite.mjs" trace-callsite-foreground-switch-during-30hz.json dist/web/assets "$MAP_ASSETS" > callsite.json
```

[仅堆栈 A](raw/switch-callsite/stack-only-A.json) / [B](raw/switch-callsite/stack-only-B.json)；[含失效 A](raw/switch-callsite/with-invalidations-A.json) / [B](raw/switch-callsite/with-invalidations-B.json)。同目录保留每轮夹具 JSON、日志和资产校验；完整 trace / 映射在本机 `/tmp/pidone-switch-callsite.bmYiOg`（重 trace 在各副本 `with-invalidations/`）。[初轮](raw/switch-callsite/initial-missing-git.log) 已捕获事件但因副本没有 `.git` 无法输出夹具元数据；补齐后四次定向 Playwright 均通过；从原始 trace 重新提取的四份 JSON 与提交摘录逐字节一致，资产 `sha256sum -c`、相对文件链接和 `git diff --check` 均通过。未复跑整套基准或既有功能矩阵，因为没有生产变更。

**阻塞边界：** 已排除「保留实现的首定位额外触发这段最长 Layout」和「目标检测多等待一次轮询」。直接挪动第一个读取可能只把整页布局换给下一次读取；现有证据未找到可去除的同量级额外 Layout，不应再盲试观察器、去掉首帧定位或改输入区行为。若继续，需要能把无探针下可复现的点击差异关联到可避免的具体工作（例如从较低开销的浏览器侧数据区分新增布局树工作与提交阶段 JS）；随后才值得试局部改动并做完整功能和 stock 复核。当前保留 B，3.2 未放行。
