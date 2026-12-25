# Tasks

## 1. 修复卡片普通区域的点击命中

- [x] 1.1 复用隔离看板夹具，在 `tests/browser/completed-board.spec.ts` 或现有标签用例中选取与截图相似的两张已完成卡，按实际按钮边界计算行尾留白和按钮间隙坐标；用未改生产构建在桌面和 360px Chromium 中确认单次点击未打开对应详情，留存基线。
- [x] 1.2 在 `src/web/workspace.css` 中取消标签容器整行抬高，仅保留独立控件的点击层级。`pnpm build` 后运行对应坐标用例，核对同一位置单击一次打开正确任务、标签行布局不变、关闭回焦；结合现有键盘、标签、复制及待审用例验证 Enter／Space、筛选、展开／收起和复制互不误触，待审仍定位原版本。
- [x] 1.3 对照 `docs/usage.md` 和 `docs/usage.en.md` 同步标签按钮与行内空白的行为，核对两语 README 的看板入口和链接，仅在受影响时更新对应摘要。

## 2. 减少详情首屏中的隐藏团队渲染

- [x] 2.1 在 `tests/browser/task-detail-benchmark.spec.ts` 复用大日志夹具，按设计补充可在基线和候选共用的暖缓存慢刷新测量。先对未改生产构建采集正常与 4 倍 CPU 降速各五次，确认 500 条事件、请求在途、首屏内容与关闭入口真实可见，并记录首帧、绘制机会及长任务样本。
- [x] 2.2 在 `src/web/main.tsx` 让团队内容首次选中时挂载，此后在当前详情内保留。补充针对性断言：团队访问前无提前布局的日志行，初始任务页不等刷新；首次用鼠标或键盘进入团队看到进入前的最新公开事件，不新增提前的团队请求。构建后运行对应测试。
- [x] 2.3 用 `workbench.spec.ts`、`task-team.spec.ts` 的相关 Chromium 用例核对慢刷新和无缓存加载／错误、切页筛选与阅读位置、实时跟随、关闭重开及换任务隔离；用相同测量代码和条件采集候选两组各五次，比较首帧中位数与长任务变化，确认减负，且原正常 CPU 团队五轮中位数 ≤100 ms，最新记录位于日志视口内。
- [x] 2.4 在 `docs/validation.md`、`docs/validation.en.md` 同步可复验的计时命令、样本条件与两项指标边界，核对双语使用指南的切页行为和受影响锚点；检查说明与实际脚本一致，不把诊断数据当成正式结果。

## 3. 整合前联合检查

- [x] 3.1 运行 `pnpm typecheck`、`pnpm exec vitest run tests/tags.test.ts tests/workbench-task-reads.test.ts`、`pnpm build`、受影响的定向 Playwright 回归、`openspec validate fix-board-card-opening-ea7b64 --type change --strict --no-interactive` 和 `git diff --check`；核对命令结果、真实点击证据和同条件性能对照齐备，确认未改卡片外观、接口与缓存策略。
