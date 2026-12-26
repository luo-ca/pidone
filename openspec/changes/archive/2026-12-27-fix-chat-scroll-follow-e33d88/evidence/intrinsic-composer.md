# 普通输入区 CSS 固有高度试验：淘汰

**保留 B；3.2 仍未放行。** 仅在隔离副本试验：普通模式让现有 `contenteditable` 使用 CSS 默认的 `height: auto`，从展开返回时移除旧 inline `height`；展开模式保留原本的 96 px 最小测量和宽度观察。没有改 CSS、选区、粘贴、草稿、引用、附件、审核内嵌输入或消息滚动实现。[试验补丁](composer-intrinsic-trial.patch)及[复现脚本](composer-intrinsic-trial.spec.ts)仅留作证据，不接入产品或测试套件。

## 同构建对照中的反例

Linux / Ryzen 9 9900X，Node 24.20.0、pnpm 10.29.2、Playwright 1.65.0、完整 Chromium 158.0.8127.18，保留原生滚动条、zh-CN。使用同一受控 Playwright 夹具，串行启动独立回环服务，无真实会话或外部模型。B 和试验 T 每版各两次，以下几何值在各自两次均相同（px）：

| 状态与草稿 | 编辑器高 B → T | 输入区外框高 B → T | 消息区视口高 B → T |
| --- | ---: | ---: | ---: |
| 1440×1000 并排，宽 339，`first line` 换行后 23 个 `中` | 67 → 45.375 | 118 → 96.375 | 769.65625 → 791.28125 |
| 上一草稿展开后再收起 | 67 → 45.375 | 118 → 96.375 | 769.65625 → 791.28125 |
| 390×720 独立，宽 295，第二行 20 个 `中` | 67 → 45.375 | 118 → 96.375 | 489.65625 → 511.28125 |
| 360×720 独立，宽 265，第二行 18 个 `中` | 67 → 45.375 | 118 → 96.375 | 489.65625 → 511.28125 |

四行的最终正文均为两行，最终内容宽相同。B 并非仅有取整差误，而是留出约**一整行**的高度；T 改变可见输入区边界和消息视口。这与 B 清零 inline 高度后用 `scrollHeight` 测量、原生滚动条在临界宽度占据空间的过程一致；本轮没有另加布局探针去确认中间布局事件。[360px 实际截图对照](screenshots/intrinsic-composer-360-counterexample.png)截取页面底部，以上表而非截图中的当时消息内容判定是否等尺寸。普通键入及 `Shift+Enter` 的两行草稿也有独立的亚像素差（45 → 45.375），短/空、撤销后和同一边界草稿的展开态尺寸则一致。

两版脚本均走过并排宽度调整、切至 390/360 px、引用候选回车、长草稿和附件、切走及返回恢复草稿。360 px 长富草稿仍按原上限收缩（外框 530、编辑器约 459.8、附件行约 14.2，内部可滚，发送按钮下沿 698.5）；但编辑器滚动位置 3017 → 3014 px，焦点与选区偏移相同。这些交互检查通过不表示尺寸等价。也记录了 B/T 在该序列中的消息区底距差异（见原始日志）；已因尺寸边界不同淘汰 T，不将其当作滚动机制或性能的单独比较。未扩跑发送与审核矩阵。

- [B 两轮实测](raw/intrinsic-composer/boundary-B.log) / [T 两轮实测](raw/intrinsic-composer/boundary-T.log)：各 2 通过，脚本用于采样与检查交互，不把几何等价写成通过项。保留初轮 [B](raw/intrinsic-composer/geometry-B-initial.log) / [T](raw/intrinsic-composer/geometry-T-initial.log)：两端同样因引用夹具断言遗漏 `ignored-fixture/` 失败，已修正断言并在上述两轮用跨完整行的临界宽度复测。
- 版本：改前 stock A [资产校验](raw/intrinsic-composer/assets-A.sha256) `Cp4jqEGH/BO9Le3QG`；保留生产 B [资产校验](raw/intrinsic-composer/assets-B.sha256) `B9KTKByx/Bb1NfhtT`；隔离试验 T [构建](raw/intrinsic-composer/build-T.log)及[资产校验](raw/intrinsic-composer/assets-T.sha256) `C-TNspz4/Bb1NfhtT`。三组均实际核对 SHA-256。未写工作区 `src/web` 或 `dist/web`；试验前后的工作区 `git diff --binary -- src/web` SHA-256 均为 `f0bef285831fbf2c71a6c286d1814849f5a0ecbf72987808add6cc8e01de76c8`，未跟踪的 `chat-scroll.ts` SHA-256 均为 `2bfe2125eb7408f80fc7f01bc819eee7d4761311f80f993ad14cfc0175c56167`。复核工作区的 B 资源与既有 [调用点证据](switch-callsite.md) 一致。

## 复跑和决定

用当前保留源码创建两个隔离副本（含相同的 fixture、Playwright 配置及 Node 依赖），B 使用校验过的保留构建。仅在 T 应用证据补丁并执行 `pnpm exec vite build`。将证据脚本复制到两副本各自的 `tests/browser/`。分别运行，保留 Playwright 自动分配的端口与结果目录：

```sh
export PATH="$HOME/.asdf/installs/nodejs/24.20.0/bin:$PATH"
env -u PIDONE_E2E_PORT -u PIDONE_E2E_HTTPS_PORT HOST=127.0.0.1 \
  pnpm test:e2e tests/browser/composer-intrinsic-trial.spec.ts --workers=1 --repeat-each=2
```

按「可见尺寸不等价即停止」的门槛，没有对淘汰版本进行计时、重跑已定位的 Chromium trace 或用诊断覆盖 stock 证据。旧 A 与 B 的[实际 stock / 前台对照](layout-intent.md#stock-生产构建计时)仍有效；4× 前台暖切换 `+3.30/+2.60 ms` 及尚未排除的混合负载差异没有解决。没有新候选，也没有修改清单或交付状态。
