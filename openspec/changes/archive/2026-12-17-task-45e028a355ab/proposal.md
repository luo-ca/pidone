# Proposal

## Why

PiDone 工作台缺少查看当前版本的入口。用户不应为了核对版本、查阅使用说明或找到官方仓库而离开工作台去找安装目录或终端。

## What Changes

- 在现有设置窗口的全局分类末尾加入「关于 / About」，紧接「服务日志」。首页与项目内共用此页，不改设置入口、默认分类或项目分类。
- 只读显示现有 PiDone 图标及名称、一句简介、当前运行的 PiDone 版本，以及「使用指南」和「GitHub 仓库」两个文字链接。主动打开链接时使用新标签页。
- 沿用设置窗的简中与英文、桌面及窄屏页签导航、草稿保留和关闭回焦行为，更新使用指南。
- 不加独立页面、二层弹窗或顶栏入口，不增加更新检查、安装更新或服务日志副本。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-workbench`: 在现有全局设置导航加入只读的产品信息、运行版本和官方链接。

## Impact

- `src/web/components/model-settings.tsx` 的共享设置窗口、既有 PiDone 品牌资源、双语资源与必要的设置页样式。
- Web 构建读取现有发行版本来源，不新增服务端 API、持久化配置或依赖；既有发行方式继续使用同一版本来源。
- `docs/usage.md` 和设置相关 Playwright 用例；用实际生产构建和浏览器核对页面及版本。
