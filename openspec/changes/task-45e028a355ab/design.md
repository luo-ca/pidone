# Design

## Context

首页 `GlobalSettings` 和项目 `ModelSettingsProvider` 均使用 `SettingsDialog`（`src/web/components/model-settings.tsx`）。该窗口已有双语分类、桌面纵向与窄屏横向页签、关闭回焦。`pnpm dev`、`pnpm start` 及发行包均提供 `dist/web/`；Web 构建和两种打包脚本使用仓库根目录的 PiDone `package.json`。

## Goals / Non-Goals

**Goals:** 让用户在两个入口浏览同一只读页，并能在不访问外部服务、不启动项目的情况下核对运行构建的版本。

**Non-Goals:** 不加版本查询 API、浏览器存储、更新流程或项目数据依赖；不改现有设置窗布局、顶栏动作或首次模型引导。

## Decisions

1. **在共享设置窗增加一个全局页签。** 使用既有 tab/tabpanel、顺序、焦点和横向滚动规则，不为静态信息额外增加路由或对话框。保留现有默认入口和挂载行为，避免切换时重挂载有未保存输入的面板。
2. **按现有主题做一块平面内容。** 使用已有本地图标，PiDone 名称与当前版本放在内容起始处，下接一句简介、两条文字链接。固定文案走 `defineMessages` / `useI18n`。分类名称仍是文字页签；既有齿轮、关闭按钮仍用纯图标、可访问名称及可见焦点。不增加装饰卡片或额外操作按钮。
3. **把构建所属版本放入 Web 产物。** 优先由 `vite.config.ts` 从 PiDone 自身的根 `package.json` 读取 `version`，在构建阶段只注入版本字符串。npm 与平台归档脚本都先构建，再把同一源码清单的版本和 `dist/web/` 封包；不发布整个 package manifest，也不在浏览器读取用户项目清单或向服务请求最新版本。比引入版本 API 更直接，且不会把刚修改源码、尚未重新构建的版本误报为当前页面版本。
4. **复用已公开的官方目的地。** 指南链接用 `https://github.com/pphboy/pidone/blob/main/docs/usage.md`，仓库链接用 `https://github.com/pphboy/pidone`，与项目 README 对应。两条都用可键盘操作的标准文字链接、新标签页和 `noopener noreferrer`；不预取，打开原工作台不触发外部请求。

## Risks / Trade-offs

- 页签增加一项，窄屏最后一个页签可能不在初始可见区域 → 保留单行滚动与键盘自动滚入可见区，在 360px 核对末项、内容和关闭入口。
- 源码清单、打包清单与已构建页面概念不同 → 从同一清单生成包版本与页面版本，验证实际构建页面的文字与其版本来源相符，不拿当前工作目录的其他项目或远端版本代替。

## Migration Plan

不涉及数据迁移。随正常构建和发行生效，回退应用构建即可恢复原导航。

## Delivery Verification

在候选整合前运行类型检查、双语单测、生产构建和定向 Playwright；正式整合后在实际生产构建重新打开首页及隔离项目，核对末项位置、固定文案、实际版本和外链新标签页行为，检查桌面与 360px 的键盘可达、回焦及内容溢出。交付可运行入口和所执行检查；无须调用真实模型或发布发行包。
