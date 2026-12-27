# 1.1 改前实测 · 8ef6486

被测版本 `8ef6486b2026e490a17863fea786bcfe4dabaec6`。构建前后 `git diff HEAD --exit-code` 通过，产品、测试、仓库脚本、依赖清单和锁文件均未改动。`pnpm install --frozen-lockfile` 与 `pnpm build` 通过（Vite 报 chunk >500 kB 的非阻塞提示）；浏览器实际加载 `index-DpnqxqkJ.js`、`index-Bb1NfhtT.css`。见 [build.json](build.json) 的校验值、版本和实际资源。环境 Linux x64、Node 24.20.0、pnpm 10.29.2、Git 2.52.0、Playwright 1.65.0、无头完整 Chromium 158.0.8127.18、浅色。

## 复跑

从工作区根目录运行；本机 PATH 如下，其他机器使用可用的较新 Node 24（验证指南指出 24.2.0 加载部分夹具不可靠）。沿用原仓库 Chromium 与 OpenSpec 前提；原生缩放的位图取区另用本机 ImageMagick `magick`，不参与产品构建。复用采集脚本见本工作区忽略目录 `test-results/unify-baseline/{run.sh,playwright.config.ts,capture.spec.ts}`；不写入仓库测试或脚本。若切到另一检出，应一起复制这三项。对照版本需独立构建并指定不同输出目录。旧行为断言（如 `.task-notice`、`.ar-thinking-saved`）是本基线预期；改后沿用种子、动作、帧和测量，更新断言/定位为候选实际契约，不修改改前图。

```sh
export PATH=/home/p/.asdf/installs/nodejs/24.20.0/bin:$PATH
node -v && pnpm -v && git --version
# 基线复跑前核对 HEAD 和产品、测试、脚本、依赖无差异。
git rev-parse HEAD
git diff HEAD --exit-code -- src tests scripts package.json pnpm-lock.yaml index.html playwright.config.ts vite.config.ts tsconfig.json
pnpm install --frozen-lockfile
pnpm build
UNIFY_EVIDENCE_DIR="$PWD/test-results/unify-baseline/replay" bash test-results/unify-baseline/run.sh
# 只重跑单类时，可在命令尾部添加 --grep，例如：--grep 'Skills committed'
```

实测 `bash test-results/unify-baseline/run.sh`（默认输出本目录）通过 10/10；原生缩放两图随后修正截图取区并用同命令 `--grep 'native Chromium zoom'` 重采，2/2 通过。控制台日志见 `test-results/unify-baseline/{final-capture,native-recapture}.log`，安装／构建日志见 `test-results/unify-baseline/build.log`。脚本走 `pnpm test:e2e`，继承 Playwright 所有权核验，通过现有 `tests/e2e-server.ts` 在动态本机端口提供构建成品。使用短路径的临时 HOME、TMPDIR、Pi 目录和独立 Git/SQLite；长 TMPDIR 会超过 Linux 的 tsx socket 路径长度。所有打开的项目、历史、模型配置、Skill 与服务名都是合成数据，不读写日常项目、凭据或模型库；未发送模型请求，未连接或运行 MCP 目标。模型地址为夹具回环端点，表单仅填合成测试值，截图不保留明文 Key。结束清理服务、浏览器上下文及临时运行目录。

## 操作、图与观察

图是单帧 CSS 像素紧凑取区；同名 JSON 是对应场景的全部采样帧，保留绝对视口位置和截图取区（`clip`），比较时以绝对坐标而非不同高度的图框为准。采样在操作、受控挂起、明确结果和适用的反馈到期／下一步各稳定两帧后完成；`settled` 表示相应场景回到可观察稳定状态，不是统一计时点。`hitSelf` 为矩形中心实际命中目标或其子级，`overlap` 为反馈矩形与所列邻项的几何相交，不代表绘制内容一定遮盖或可点击；检查时排除反馈自身和容器的自然相交。JSON 中 live/status/alert 为 DOM 语义、短文与宿主位置检查，不代表真实读屏软件播报。以下坐标均为 CSS px。

| 场景 / 步骤 | 证据和改前观察 |
| --- | --- |
| **看板 → 详情复制，简中 1440×1000**。`/__test/task-identifiers/setup` 的长标题任务，按 ID 后 8 位搜索，从标题 Tab 到复制，再 Enter；详情打开同一任务，点击标识行图标。 | [看板前](board-copy-before.png)、[完成](board-copy-confirmed.png)、[测量](board-copy.json)；[详情前](detail-copy-before.png)、[完成](detail-copy-confirmed.png)、[测量](detail-copy.json)。延迟包装原生写入；看板挂起时实读仍是 sentinel，无成功状态；释放后看板和详情读回完整原 ID。按钮分别为 32×32，矩形不变且始终是 `lucide-copy`；看板浮签与标题矩形相交约 52.30×30，详情浮签在按钮下，焦点均留在原图标。另有英语 390×800 触控模拟实际 tap：[前](board-copy-en-390-touch-before.png)、[完成](board-copy-en-390-touch-confirmed.png)、[测量](board-copy-en-390-touch.json)，按钮为 40×40，实读同一完整 ID。 |
| **详情移入 → 项目设置／回收站 → 复制 → 恢复，简中 1440×1000**。`/__test/trash/setup`；已有 `/hold` 与 `/release` 确定移入在途。回收行聚焦复制，按 Enter 后先观察，释放原生写入后读回，再恢复。 | 移入[图](trash-delete-confirmed.png)及[测量](trash-delete.json)；回收复制[前](trash-copy-before.png)、[悬挂中](trash-copy-pending.png)、[测量](trash-copy.json)；恢复[图](trash-restore-confirmed.png)及[测量](trash-restore.json)。旧全局「任务 ID 已复制」在 `y≈936.81` 已出现，但此刻剪贴板仍是 sentinel；释放后才读到完整 ID。行内 18×18 按钮不变勾，焦点仍在按钮，布局不移。恢复后回收行真实消失，看板原任务可见。 |
| **Chat 顶栏与实际并排，简中 1440×900**。`/__test/chat-scroll/seed`，打开长名 Main A，输入草稿并选择合成文件。从会话标题起用 Tab 走到新建 Main，离焦到编辑器；点并排、键盘缩分隔线到 320px，再走一遍。 | 独立 [前](chat-standalone-zh-before.png)／[焦点](chat-standalone-zh-focused.png)／[测量](chat-standalone-zh.json)，320px 实际并排 [前](chat-split-zh-before.png)／[焦点](chat-split-zh-focused.png)／[测量](chat-split-zh.json)。两种布局的顶栏均由 52.34 → 71.14 → 52.34，消息区顶部随之下移 18.80，视高相应减少 18.80，底部编辑器位置不变。并排后用滚轮上翻，用 Enter 打开右侧任务，Escape 关闭：[场景](chat-split-return-before.png)及[测量](chat-split-return.json)。焦点从任务卡 → 抽屉 → 原卡，会上翻的消息位置和草稿、附件保留。 |
| **英语窄屏和 Chromium 原生缩放**。同一 Chat 顶栏步骤，英语长名在 360×800；另复用 `chrome.tabs.setZoom` 机制，以 1440×1000 外窗采 125%、150%。 | 360px [前](chat-standalone-en-360-before.png)／[焦点](chat-standalone-en-360-focused.png)／[测量](chat-standalone-en-360.json)：顶栏同样增加 18.80。125% [前](chat-native-125-en-before.png)／[焦点](chat-native-125-en-focused.png)／[测量](chat-native-125-en.json)，150% [前](chat-native-150-en-before.png)／[焦点](chat-native-150-en-focused.png)／[测量](chat-native-150-en.json)。`tabs.getZoom` 和 DPR 均核对为 1.25/1.50，CSS viewport 为 1152×730 / 960×609，visualViewport.scale=1；是原生页面缩放，不是 CSS zoom 或 pinch。焦点态顶栏增高约 18.8。 |
| **Main／Task 会话行复制，简中 320px 实际并排**。打开会话列表，悬停主讨论行，复制；再切到 Task 分类，对 Task 行重复。 | Main [前](session-copy-main-before.png)／[完成](session-copy-main-confirmed.png)／[测量](session-copy-main.json)，Task [前](session-copy-task-before.png)／[完成](session-copy-task-confirmed.png)／[测量](session-copy-task.json)。实读完整 S-ID；已有 28px 原按钮变勾并恢复，行高 40 和列表矩形不变，当前对话未被复制动作替换。 |
| **团队 → 按成员筛选日志 → 复制，简中 1440×1000**。`/__test/live/team-observability` 加 22 条合成公开记录；先选择历史执行，再选当前执行并上翻，点筛选旁复制；再换成员。 | [前](team-copy-before.png)、[完成](team-copy-confirmed.png)、[测量](team-copy.json)。按执行读回完整 ID；筛选、日志区高 629、复制按钮 32×32 及上翻位置在本次复制前中后不变。只给 `sr-only` 状态「已复制成员 ID」，图标不变；切回历史成员后旧 DOM 状态仍在。 |
| **项目设置／Agent → TaskLead 思考强度，简中 1440×1000**。通过 `/__test/models/managed-thinking` 提供支持七档的合成模型；键盘选「最高」，挂起 PUT 后放行并实读。 | [前](agent-thinking-before.png)、[完成](agent-thinking-confirmed.png)、[测量](agent-thinking.json)。高 → 最高真实持久化；成功行使本组从 114.78 高到 138.38（+23.59），触发器不动；在该采样中等待和完成均落在 `body`。 |
| **全局设置／模型 → 添加 → 暂时失败 → 重试成功；另走首次模型保存返回，简中 1440×1000**。第一笔为路由 503，输入仍在；第二笔真实写入后读回列表。最后 fixture 清空配置，首页欢迎 →「连接模型」→「保存为默认模型」→ 回「加载全局 Skills」。 | 普通保存[前](models-save-before.png)／[完成](models-save-confirmed.png)／[测量](models-save.json)；首次保存[前](models-first-save-before.png)／[返回](models-first-save-confirmed.png)／[测量](models-first-save.json)。普通保存列表从 79.50 增到 162（真实新增行），分配区域和加号恢复后与 Toast 到期一致；焦点回到加号。两种保存都弹 `y=917.5` 的短提示，没有与当时设置窗体和确认控件相交。 |
| **全局设置／MCP → 筛选后启用 → 筛选外导入，简中 1440×1000**。通过已有 API 导入两个合成回环目标，预置一个停用；搜索 `baseline-`，开详情，点启用，网络放行后读回。再用导入弹窗添加不匹配查询的一项。 | [前](mcp-enable-before.png)、[开启](mcp-enable-confirmed.png)、[导入](mcp-enable-imported.png)、[测量](mcp-enable.json)。真实启用，未测试或连接目标。普通成功行高 34.59；工具栏、开关与列表起点均下移 42.59，列表可视高 436.91 → 394.31。焦点从开关离开至对话框；导入原提示为实际 1 项，查询保留。 |
| **全局设置／Skills → 确认删除最后一项，简中 1440×1000**。打开 `baseline-cleanup-kit` 详情，从操作菜单选删除；浏览器只拦截这次删除响应。 | [确认前](skills-cleanup-before.png)、[已提交](skills-cleanup-confirmed.png)、[到期](skills-cleanup-expired.png)、[测量](skills-cleanup.json)。`route.fetch()` 执行真实删除、API 确认清单为空；仅在返回浏览器的 JSON 中用 `{ committed: true, cleanup: { ok: false, message } }` 模拟后续清理失败，**不是实际制造磁盘残留**。清单正确空了，警告仅显示受控诊断短提示，到期完全消失；焦点回 Skills 搜索，无第二次删除。 |

本项只采改前样本。未复刻全站 1.2 的静态盘点和其他业务路径，未测真实磁盘清理故障、目录/单文件、无诊断响应、剪贴板拒绝／缺失／乱序、永久删除、外部模型和真实辅助技术；不将这些未测状态推论为通过。后续按照同场景取改后及整合证据；360/390、触屏模拟和原生缩放为抽样组合，不是全矩阵。
