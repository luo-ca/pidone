# Tasks

## 1. Main Chat 原消息落点

- [ ] 1.1 按 B v1 替换 Main Chat 原消息焦点样式，不改定位逻辑；在生产构建的桌面并排和 390px 单栏浏览器中，对照长卡片和普通文本，记录焦点前后截图及必要的尺寸检查，确认没有紫框、串染、位移、横向溢出或动画。Tab 移焦后验证原提示消失、按钮焦点可见，并在 `forced-colors: active` 下核对落点仍可辨认。同时在 `docs/usage.md` 的消息定位段落说明提示仅随焦点显示，区别于面板的未读标记。
- [ ] 1.2 运行 `pnpm build` 后，用 `pnpm test:e2e tests/browser/workbench.spec.ts tests/browser/z-chat.spec.ts -g 'alerts once for typed Main messages|message center returns to pending cards'` 验证两条入口仍精确聚焦指定原消息，保留现有草稿及卡片操作断言；在相关用例中覆盖焦点样式与移焦消失，复用现有夹具。报告实际命令、结果与截图路径，注明系统通知使用受控浏览器夹具。
