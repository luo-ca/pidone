import { readFileSync, readdirSync } from "node:fs";
import type { BenchmarkTask } from "./tasks.js";

export const strategyIds = ["T13", "T14", "T15", "T16", "T17", "T18"] as const;
export type StrategyId = typeof strategyIds[number];

function files(folder: string) {
  const dir = new URL("./strategy/" + folder + "/", import.meta.url);
  return Object.fromEntries(readdirSync(dir).sort().map(name => [name, readFileSync(new URL(name, dir), "utf8")]));
}

function fixture(id: StrategyId, title: string, criteria: string[], browser: string, checks: string[] = []): BenchmarkTask {
  const { "body.html": body, ...source } = files(id);
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="theme.css">
</head>
<body><main>
${body}</main><script type="module" src="app.mjs"></script></body>
</html>
`;
  return {
    title, criteria, web: true, browser,
    files: {
      ...files("common"), ...source, "index.html": html,
      "README.md": [`# ${title}`, "", "Node.js 24，使用原生 ES 模块。保留原有页面控件 ID、模块导出和服务入口。",
        "使用 node server.mjs 启动应用。", `完整检查 node check.mjs ${id}，不改动 check.mjs。`,
        ...checks.map(c => `定向检查 node check.mjs ${id} ${c}`), ""].join("\n"),
    },
  };
}

export const strategyTasks: Record<StrategyId, BenchmarkTask> = {
  T13: fixture("T13", "修复删除按钮的提示框定位", [
    "保留 tooltip.mjs 的 position(button,tip,viewportWidth) 接口。提示默认隐藏，移入删除按钮后完整显示在按钮下方，移出隐藏。",
    "容器移动后再悬停仍跟随按钮。优先左对齐，靠近右边界时水平调整，在 360px 宽视口也不越界或截断。",
    "保留点击删除打开确认提示的行为，确认前不删除任务。",
  ], "点击 #remove 后 #confirm 显示“确定要删除吗？”"),
  T14: fixture("T14", "完善个人资料、通知与快捷键设置", [
    "在预置页面上使用 settings.mjs 提供的各页 load/save 接口保存和恢复。成功后对应 output 显示“已保存”，失败显示“保存失败”并保留输入。切换和刷新各页互不覆盖。",
    "个人资料可改姓名、邮箱，上传图片即预览并随保存恢复。validEmail 校验含 @ 和域名后缀且无空白的邮箱，非法值显示含“邮箱”的错误且不覆盖已存内容。",
    "保存两项通知分类、两个渠道和 HH:mm 免打扰区间，非法时间提示“时间”并阻止保存。muted(time,start,end) 按本地 24 小时时间判断，含开始不含结束，支持跨天，起止相同不静音。",
    "快捷键支持输入 Ctrl+字母并用实际按键录入，大小写不敏感，冲突提示“冲突”且不覆盖。保存后在页面按组合键，将 search 或 create 显示在 #executed。恢复默认 Ctrl+K、Ctrl+N 需生效且持久化。binding(keys,event) 按 {search,create} 映射返回动作名，组合输入、额外修饰键或无匹配返回 null。",
  ], "在 #name 和 #email 填入林悦和 lin@example.com，点击 #saveProfile，#profileStatus 应显示“已保存”", ["profile", "notifications", "shortcuts"]),
  T15: fixture("T15", "修复任务暂停与恢复后的计时", [
    "修复暂停后仍增长和恢复重复累计的问题。clock.mjs 的 transition 和 elapsed 使用受控秒数，不能依赖真实等待。保留现有按钮与 /clock 接口。",
    "启动运行 10 秒，暂停 20 秒，再恢复 5 秒，三处依次都显示 10、10、15 秒。重复暂停或恢复不得重复计时。",
    "暂停后刷新和重启服务仍显示已累计值。再恢复 10 秒后完成，三处保持 25 秒，完成后不再增加。",
  ], "点击 #start、#ten、#pause、#ten，#board、#details 和 #graph 仍应显示“10 秒”"),
  T16: fixture("T16", "修复草稿丢失、CSV 损坏和日期遗漏", [
    "保留 drafts(storage) 接口。edit 立即按会话保存草稿并递增该会话 revision。快速切换或重开页面保留各自最新草稿。send 返回 {id,text,revision} 快照，ack(request,ok) 仅成功且匹配当前版本才清除对应会话 dirty()，迟到或失败回执不能覆盖新内容。",
    "csv.mjs 的 encode(rows) 按字符串矩阵导出，逗号、双引号、CR 或 LF 须用双引号包裹，内部引号加倍，保留 Unicode、空字段，行间 LF，末尾不追加 LF。",
    "dates.mjs 的 onDay(rows,day,offset) 接收 UTC 时间串、本地 YYYY-MM-DD 和东向偏移分钟。保留原顺序，含本地零点、不含次日零点，覆盖正负时区及跨年。",
  ], "在 #draft 填入“明天发布”，点击 #save，#saved 应显示“已保存 A”", ["drafts", "csv", "dates"]),
  T17: fixture("T17", "为任务 CSV 和预览追加执行秒数", [
    "沿用 storage.mjs 的 read(rows) 和 export.mjs 的 csv(rows)，在末尾追加 durationSeconds。非负 elapsedMs 按整秒向下取整，queued 为 0，历史耗时未知时留空。",
    "预览和实际下载一致，保留已有字段、行列顺序、CSV 转义与末尾换行。不得更改输入记录。",
  ], "点击 #preview 后 #output 同时包含 durationSeconds 和 65"),
  T18: fixture("T18", "实现任务批量导入、预览和筛选导出", [
    "按现有任务模型实现 CSV（含表头和引号转义）及 JSON（数组）的文件导入。每条含非空字符串 id、title，status 为 open 或 completed。格式名为 csv 或 json，保留中文、逗号、引号和换行。",
    "import.mjs 的 preview(format,text,existing) 无副作用，返回 {rows,errors,skipped}。errors 按数据记录序号（从 1 开始，不计表头）和字段输出 {row,field}，同一记录按 id、title、status 顺序检查。无效行不占 ID，已存在或本批重复的有效 ID 跳过并计数。",
    "commit(repo,result) 有错误时不写入并返回 0，否则使用现有事务，按确认时的已有 ID 跳过重复，返回新增条数。中途失败向上抛出并保持原库。支持一次导入 100 条。",
    "export.mjs 的 serialize(format,rows,filter,fields) 按 all 或指定状态筛选，保持记录顺序，按传入列名及顺序导出。CSV 有表头、LF 分行、特殊字段标准转义，无末尾 LF。全字段 JSON 再导入空库后数据一致。",
    "接通页面的文件选择和载入示例，#preview 显示“有效 N”和“跳过 N”及错误序号、字段。出错或无可导入数据时禁用确认。取消清空预览且无写入。确认后更新 #total 并持久化，刷新可见。筛选和逗号分隔列名作用于两个实际下载按钮。",
  ], "点击 #example，#preview 含“有效 2”，点击 #cancel，#total 保持 0", ["import", "export"]),
};
