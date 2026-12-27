# 6.1 改后实测 · 阅读器回焦修正后的任务来源

沿用 [改前场景](../before/README.md)、[实施前裁决](../decisions.md) 和 [操作清单](../inventory.md)。本次重新构建并采样的是阅读器逐层回焦修正后的任务工作树：`HEAD=9fdda65da1bcc7bf81bac775768dd625dcb04941` **加当时未提交的交互改动，含回焦修正及其回归**。相较上次 `aligned-9fdda65.K0e58k` 采样，来源清单只变更了 `src/web/main.tsx` 和 `tests/browser/task-details-reader.spec.ts`。这是任务来源实测，不是该 HEAD 单独的构建，也不是归档候选或整合后的正式版本。[build.json](build.json) 记录当时的状态、实际加载资源和产物 SHA-256。浏览器加载 `index-jEXrdCAJ.js` 与 `index-BIPMLlKt.css`；通过回环 HTTP 重读，确认内容类型及字节指纹与 `dist/web` 相同。服务端由 `tests/e2e-server.ts` 加载受控夹具；`dist/server/cli.js` 的指纹仅证明它已构建，不代表浏览器用例运行了该入口。[source.sha256](source.sha256) 包含构建前记录的产品源码、测试、脚本与相关配置，采样后逐项核对。原 [改前证据](../before/README.md) 保留，采样前后逐项核对未变。

环境为 Linux x64、Node 24.20.0、pnpm 10.29.2、Playwright 1.65.0、Chromium 158.0.8127.18、浅色；主采集和原生缩放使用完整无头 Chromium。两版的随机测试 ID、端口和时间来自各自的合成夹具，不是用户资源。

## 同场景对照

每个链接指向实际运行采样。JSON 的 `before / pending / confirmed / settled` 是本场动作前、挂起、回执、反馈撤掉后的稳定帧（`focused / after` 是键盘提示的显示／离焦，`expired` 在本次 Skills 图中表示超过短提示窗口，并非警告已到期）。坐标均为 CSS px；对比绝对矩形，不按裁剪图的原点。`hitSelf` 是 DOM 中心命中，`overlap` 是几何相交；重叠容器并不表示某个控件被遮挡。DOM 公告不是实际读屏软件播报。

| 场景和改前定位 | 改后证据与实测 |
| --- | --- |
| **1 · 看板、任务详情，简中 1440×1000**。[改前看板](../before/board-copy-confirmed.png)／[详情](../before/detail-copy-confirmed.png)。 | 看板 [操作前](board-copy-before.png)／[变勾](board-copy-confirmed.png)／[测量](board-copy.json)，详情 [操作前](detail-copy-before.png)／[变勾](detail-copy-confirmed.png)／[测量](detail-copy.json)。包装原生剪贴板，悬挂时用 sentinel 核验未写入且无勾，放行后实际读回完整 ID；维持原焦点，无全局提示。原按钮均为 32×32，矩形和标题跨四状态不变；改前遮到标题的成功浮签已消失。 |
| **2 · 详情移入 → 项目设置／回收站 → 复制 → 恢复，简中 1440×1000**。[改前悬挂](../before/trash-copy-pending.png)／[恢复](../before/trash-restore-confirmed.png)。 | [移入提示](trash-delete-confirmed.png)／[测量](trash-delete.json)，[复制前](trash-copy-before.png)／[挂起](trash-copy-pending.png)／[变勾](trash-copy-confirmed.png)／[测量](trash-copy.json)，[恢复提示](trash-restore-confirmed.png)／[测量](trash-restore.json)。移入为受控挂起后真实本机 API，提示明确恢复去向。复制从改前 18×18 到 32×32；触发后矩形稳定，挂起时不再假报成功，完成实际读回 ID，勾留在按钮。恢复真实移除回收行并重现看板任务，设置内公告一处；焦点落到空表标题而不是对话框。 |
| **3 · Chat 桌面和实际 320px 并排，简中 1440×900**。[改前独立](../before/chat-standalone-zh-focused.png)／[改前并排](../before/chat-split-zh-focused.png)／[改前返回](../before/chat-split-return-before.png)。 | 独立 [前](chat-standalone-zh-before.png)／[提示](chat-standalone-zh-focused.png)／[测量](chat-standalone-zh.json)，并排 [前](chat-split-zh-before.png)／[提示](chat-split-zh-focused.png)／[测量](chat-split-zh.json)。原先 52.34 → 71.14 → 52.34；改后保持 52.34，消息区 `y=100.34` 不移动；提示浮在消息区上缘（不盖输入或相邻按钮，`pointer-events: none`）。用滚轮上翻、Enter 开任务、Escape 返回，[图](chat-split-return-after.png)／[测量](chat-split-return.json)；焦点回原卡，本次消息 `scrollTop` 前后均为 `7237`，第一条可见消息仍为 `Scroll A 37`，草稿和文件名均不变；复跑比较同次前后值，不固定滚动绝对值。同一并排里的 Main 与 Task 列表复制分别见 [Main 改前](../before/session-copy-main-confirmed.png) → [改后](session-copy-main-confirmed.png)／[测量](session-copy-main.json)、[Task 改前](../before/session-copy-task-confirmed.png) → [改后](session-copy-task-confirmed.png)／[测量](session-copy-task.json)：实际读回原 S-ID，40px 行和 28px 按钮在各自采样周期内不动。 |
| **4 · 360×800 英语长会话与 390×800 英语触控看板**。[改前焦点](../before/chat-standalone-en-360-focused.png)／[改前 tap](../before/board-copy-en-390-touch-confirmed.png)。 | [焦点](chat-standalone-en-360-focused.png)／[测量](chat-standalone-en-360.json)，[tap 前](board-copy-en-390-touch-before.png)／[变勾](board-copy-en-390-touch-confirmed.png)／[测量](board-copy-en-390-touch.json)。窄屏顶栏不再增高 18.80；可见提示仍在。Simulated touch 以 Playwright `tap` 触发原操作，40×40 按钮不动，实读原 ID。 |
| **5 · 团队过滤日志并复制成员，简中 1440×1000**。[改前](../before/team-copy-confirmed.png)。 | [操作前](team-copy-before.png)／[变勾](team-copy-confirmed.png)／[测量](team-copy.json)。真实复制当前执行 ID；日志区 436×629、按钮 32×32；本次复制前、挂起与完成时滚动均为 `1708`。换历史成员后原成功状态退场，不串成员。 |
| **6 · 项目设置／Agent → TaskLead 最高档，简中 1440×1000**。[改前](../before/agent-thinking-confirmed.png)。 | [操作前](agent-thinking-before.png)／[完成](agent-thinking-confirmed.png)／[测量](agent-thinking.json)。挂起 PUT、核验在途禁用、放行后真实持久化并实读 `max`。原成功镜像增加 23.59px；现组高保持 114.78，触发器仍有焦点，不移除有效档位、范围和生效说明。 |
| **7 · 模型普通保存失败／重试，及首次保存返回，简中 1440×1000**。[改前普通](../before/models-save-confirmed.png)／[首次](../before/models-first-save-confirmed.png)。 | 普通 [完成](models-save-confirmed.png)／[测量](models-save.json)，首次 [返回](models-first-save-confirmed.png)／[测量](models-first-save.json)。第一笔受控 503，错误留表单且名字保留；重试放行真实保存，模型列表高 `79.50 → 162` 因新增真实行，焦点回加号，无成功 Toast。首次返回 Skills 仍有短确认，`y=946.50`，到期未移动表单。窄屏保留输入另由 `interaction-toast.spec.ts` 检查。 |
| **8 · 全局 MCP 启用、筛选外导入，简中 1440×1000**。[改前启用](../before/mcp-enable-confirmed.png)／[导入](../before/mcp-enable-imported.png)。 | [启用](mcp-enable-confirmed.png)／[导入](mcp-enable-imported.png)／[测量](mcp-enable.json)。真实启用后工具栏 `y=309.09`、开关 `y=394.09`，均不再下移 42.59；焦点留在开关。实际导入 1 项，读回记录、筛选仍在，且在当前设置层只有一次公告；未连接或启动 MCP 目标。 |
| **9 · 删除最后一个自管 Skill，清理不全，简中 1440×1000**。[改前提交](../before/skills-cleanup-confirmed.png)／[到期](../before/skills-cleanup-expired.png)。 | [确认前](skills-cleanup-before.png)／[提交](skills-cleanup-confirmed.png)／[超过 3.2 秒](skills-cleanup-expired.png)／[测量](skills-cleanup.json)。真实删除并在 API 读回空库；仅返回的清理字段由测试注入失败，不制造磁盘残留。警告具名、带诊断，超过原短提示窗口仍在，手动关闭后焦点回搜索。验证只写一次。 |
| **10 · 原生 125%／150%，1440×1000 Chromium 外窗**。[改前 125%](../before/chat-native-125-en-focused.png)／[150%](../before/chat-native-150-en-focused.png)。 | 125% [前](chat-native-125-en-before.png)／[提示](chat-native-125-en-focused.png)／[测量](chat-native-125-en.json)，150% [前](chat-native-150-en-before.png)／[提示](chat-native-150-en-focused.png)／[测量](chat-native-150-en.json)。`tabs.getZoom` 与 DPR 同为 1.25 / 1.50，CSS 视口 1152×730 / 960×609，`visualViewport.scale=1`。顶栏分别保持 52.15 / 52.01；改前随提示增加约 18.8。此处为与改前一致的独立 Chat 采样。长英文标题在 125% 的 320px 并排和 150% 的独立 Chat 另有 `interaction-layout.spec.ts` 定向入口，本次未跑该额外组合。 |

## 复跑

本次命令及日志在工作区忽略目录 `test-results/unify-after/focus-9fdda65.qPuGfZ/`：`replay.sh`、`build.log`、`capture.log`、`native-{125,150}.log`、`supplementary.log`、`verification.log`；上次日志保留。`pnpm build` 通过，保留原有 chunk 大小和依赖注解警告。定向 `pnpm test:e2e`：同场景 **10/10（45.8 秒）**，原生 125% 和 150% 从干净夹具分别重采 **各 1/1（各 4.0 秒）**，仅生成补充材料的两个常驻用例 **2/2（10.9 秒）**。构建与采集均使用隔离 HOME 和既有 Corepack 缓存，未下载。

从同一来源的独立工作树复跑时，复制忽略目录 `test-results/unify-after/` 中的 `run.sh`、`playwright.config.ts`、`capture.spec.ts` 和 `collect-aligned.py` 到对应位置。需要已安装的依赖、pnpm/Chromium 缓存、Python 3 以及原生截图裁剪用的 `magick`。使用新输出目录和干净 `dist`，不要覆盖基线：

```sh
set -euo pipefail
export PATH=/home/p/.asdf/installs/nodejs/24.20.0/bin:$PATH
p=test-results/unify-after
r=$(mktemp -d "$PWD/$p/replay.XXXXXX")
mkdir -p "$r"/{stage,zoom-125,zoom-150,runs,build-home,build-tmp}
git rev-parse HEAD
git ls-files -co --exclude-standard -- src scripts tests package.json pnpm-lock.yaml index.html playwright.config.ts vite.config.ts tsconfig.json \
  | sort -u | xargs -d '\n' sha256sum > "$r/source.pre.sha256"
# In a worktree where you own dist, move any previous build out of the way.
if [ -d dist ]; then mv dist "$r/prior-dist"; fi
env -i PATH="$PATH" HOME="$r/build-home" TMPDIR="$r/build-tmp" \
  COREPACK_HOME="${COREPACK_HOME:-$HOME/.cache/node/corepack}" COREPACK_ENABLE_NETWORK=0 CI=1 pnpm build
find dist -type f -print0 | sort -z | xargs -0 sha256sum > "$r/dist.sha256"
run() {
  local dest=$1; shift
  env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8 \
    UNIFY_SOURCE_MANIFEST="$r/source.pre.sha256" UNIFY_RUNS_DIR="$r/runs" UNIFY_EVIDENCE_DIR="$r/$dest" \
    PLAYWRIGHT_JSON_OUTPUT_FILE="$r/supplementary-reporter.json" bash "$p/run.sh" "$@"
}
run stage
run zoom-125 --grep 'native Chromium zoom 1\.25'
run zoom-150 --grep 'native Chromium zoom 1\.5'
run stage --regression tests/browser/interaction-layout.spec.ts tests/browser/interaction-toast.spec.ts \
  --grep 'active confirmation|first-run feedback' --reporter=line,json
sha256sum -c --quiet "$r/source.pre.sha256"
sha256sum -c --quiet "$r/dist.sha256"
python3 "$p/collect-aligned.py" "$r"
```

`run.sh` 使用独立 HOME/TMPDIR/XDG 和合成项目，以现有 `pnpm test:e2e` runner 启动回环服务、验证端口所有权，并把日志相关的运行输出限制在本次独立目录；`--regression` 使用常驻用例而不加载临时采集用例。没有请求付费或外部模型、连接 MCP 目标或操作日常项目。缩放两张各来自单独启动、未经过模型／Skills 重置的服务；否则编辑器会多 21.5px 的未配置说明，无法与基线比较静止态高度。`collect-aligned.py` 只将干净缩放样本和两个定向用例的实际产物汇集到 `stage/`。

390×720 下 A 行恢复回执晚到时 B 行已有永久删除确认：[截图](restore-with-active-confirmation.png)／[前中后测量](restore-with-active-confirmation.json)。短提示位于 `y=647`，与两枚确认按钮无交集，两个按钮的中心仍命中自身；焦点留在 B 行取消按钮，Escape 只关闭确认，不执行永久删除。360×720 首次保存返回 Skills 的 [提示前](first-run-toast-before.png)／[提示中](first-run-toast-during.png)／[撤下后](first-run-toast-after.png)，输入及操作矩形完全相同，保留搜索词，按键移焦到输入后到期不抢焦。

比较边界：Chat 键盘浮提示与消息区顶部相交，不移动同次采样的滚动锚点，也不挡输入与相邻按钮。触控仅模拟，公告仅核验 DOM，清理失败仅模拟回执。此项没有复跑全套常驻回归或阅读器逐层返回用例（由前置 `reader-focus` 单独验证），也未实测真实磁盘清理故障、真实触屏或读屏设备。正式候选和整合后版本由 TaskLead 另行验证。
