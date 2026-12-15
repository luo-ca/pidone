# 真实模型自主命名验收

以 `PIDONE_TEST_MODEL_ID=<本机已配置连接 ID> pnpm exec tsx scripts/verify-worker-observability.ts` 运行隔离示例项目。Node 24.20.0，通过原生 Pi SDK 连接实际的 `gpt-6.3-astra`。需求说明了欢迎区与项目简介两个独立交付物，没有提供 Worker 名称、objective、参数或代为调用委派工具。Main 用原生流程提出变更，验证脚本走原有确认路由；TaskLead 自主安排两个并行分工，并安排了依赖二者的第三项整合。

| 执行 ID | 显示名称 | 自主生成的目标 | 按执行 ID 读取到的结果 |
| --- | --- | --- | --- |
| `W-5fb27936dd1a` | 欢迎区 | 独立实现并预览居中的中文欢迎语。 | `completed` / `completed`：新增 `dist/welcome.html`，Worker 报告既定中文标题居中及两种视口下无横向溢出。 |
| `W-5149085abdb5` | 项目简介区 | 依据 README 实现并单独验证中文项目简介。 | `completed` / `completed`：新增 `dist/intro.html`，Worker 报告两种视口下文本匹配且无溢出或重叠。 |

两个名称简短，以并行职责为参照且区分明确；两句目标各自完整，均为中文。两执行在同一时间段运行，开始记录相差 10 ms，分工均没有依赖。通过 scoped Team GET 和逐执行 GET 核对身份、同一目标及非空的结算结果和执行提交。脚本没有把这两项 Worker 完成算作示例 Task 的正式交付：采样时依赖项仍在运行。

原始证据由隔离脚本连同示例项目一起保存在忽略目录 `.pidone/worker-names-acceptance/2026-12-15T05-46-45-298Z/evidence.json`。此前一次采样只有一项分工落库，未计为验收通过。此处证明真实模型的两项职责、目标和结果链；产品浏览器行为、脱敏和缓存数学由另列的受控验收覆盖。
