# 柔和悬停：同场景测量摘要

共享采样为 `tests/browser/soft-hover-evidence.spec.ts`；[改前基线](before/README.md)来自 `77b22ea`，附代表性截图和完整的五组 JSON 压缩包。采样覆盖桌面中文、实际并排中文、窄屏中英文与团队；不能替代键盘、触控、减少动态效果等其他定向验证。

分别在候选及合入检出构建，并在隔离服务与数据下运行。正式检查由 `PIDONE_DELIVERY_OUTPUT_DIR` 指定本次产物目录，本地复验可先自行设置一个全新绝对路径：

```sh
pnpm build
before=$(mktemp -d)
archive=$(find openspec/changes -path '*/unify-control-hover-8225c1/evidence/before/interaction-frames.zip' -o -path '*-unify-control-hover-8225c1/evidence/before/interaction-frames.zip')
unzip -q "$archive" -d "$before"
after="$PIDONE_DELIVERY_OUTPUT_DIR/soft-hover"
SOFT_HOVER_EVIDENCE_DIR="$after" pnpm test:e2e tests/browser/soft-hover-evidence.spec.ts --workers=1
node scripts/soft-hover-report.mjs "$before" "$after" > "$after/comparison.md"
rm -rf -- "$before"
```

脚本的两个输入必须各有完整五组同结构 JSON；保留 PNG 与 JSON。`split-zh-navigation-tip.png`、`narrow-en-settings-tip.png` 和 `team-filter-tip.png` 在持续停留后的全显阶段捕捉；其余同名基线场景可对照移出后的位置和内容。报告不会宣称自动通过，SHA 和视口需核对；未提交修改不会由 SHA 表达。每批独立服务从空夹具启动；为与前测保持一致，单个采样批次按同一顺序建立会话，完整列表可包含前一场景的夹具行。比较的是同名目标和场景内进出几何，不比较列表总量或夹具生成时间。

可将同一个解包目录同时作为脚本的两个输入进行解析自检，报告会标明这不是候选对比。改前样本：桌面中文导航提示采样首见及全显均约 0.3ms，目标底面 7px；团队筛选提示约 447.1ms，目标底面 6px；团队日志的实际 `::before` 着色面 9px，透明度出现中间值。上述是基线观察，不是候选结果。对应样本目标在有尺寸帧的最大 x/y 偏移为 0/0px；具体滚动范围、焦点、颜色和其余样本见生成报告与原 JSON。

时刻仅为事件后首个采样帧，不是精确阈值；全显定义为有效透明度至少 0.999。采样把文档中的两个已知 portal 一并收集，脚本无法确定 portal 属于当前目标，必须结合提示文本、坐标、命中记录及截图人工关联；未判断裁剪或遮挡。伪元素提示通过 content 粗略识别，原生提示未测；不应将报告的时刻单独当作验收结论。样式列出目标及伪元素，需人工确认实际着色面与结构例外。几何排除零尺寸或缺失帧，不把卸载计作位移，也不能证明节点始终存在；滚动和焦点仅为采样值，焦点标识相同的不同节点无法区分。另须人工检查 PNG、`pointerHit`、`hitAtTargetCenter`、提示前中后截图与原始帧，验证遮挡、抖动、焦点及滚动行为。
