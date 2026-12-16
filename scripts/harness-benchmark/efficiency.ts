import { tasks, suites } from "../../benchmarks/harness/tasks.js";
import { strategyFailure } from "./evidence.js";
import { sameModel, type RunRecord, type Sample } from "./records.js";

function eligible(batch:RunRecord,row:Sample) {
  const seed = batch.locks?.seeds.find(s=>s.task===row.task);
  const roles = batch.roles;
  return seed && roles && batch.routing && row.base===seed.sha && row.delivered && row.taskId &&
    row.status==="passed" && row.formal && row.independent && row.strategyValid && !strategyFailure(row) &&
    row.thinking.some(a=>a.role==="taskLead") && (!row.workers || row.thinking.some(a=>a.role==="worker")) &&
    row.thinking.every(a=>a.level==="high" && sameModel(a.model,roles[a.role])) &&
    row.elapsedMs!=null && row.elapsedMs>0 && row.timing?.start!=null && row.timing.end!=null &&
    row.timing.start < row.timing.end;
}

export function efficiencyPairs(batch: RunRecord) {
  const parallel = (row:Sample) => (batch.schedule && batch.runs.indexOf(row)+1>=batch.schedule.parallelFrom) ||
    batch.runs.some(other=>row!==other && row.timing?.start!=null && row.timing.end!=null &&
      other.timing?.start!=null && other.timing.end!=null && row.timing.start<other.timing.end && other.timing.start<row.timing.end);
  const pairs = batch.runs.filter(r=>r.variant==="auto").map(auto=>{
    const solo = batch.runs.find(s=>s.task===auto.task && s.repeat===auto.repeat && s.variant==="solo")!;
    const success = !!(eligible(batch,auto) && eligible(batch,solo));
    const observed = !!(parallel(auto) || parallel(solo));
    const comparable = success && !observed;
    return {auto,solo,comparable,observed,delta:success ? solo.elapsedMs!-auto.elapsedMs! : null};
  });
  const aggregate = (group:typeof pairs) => {
    const ok = group.filter(pair=>pair.comparable);
    const total = (k:"auto"|"solo")=>ok.reduce((n,p)=>n+p[k].elapsedMs!,0);
    const solo = total("solo"), auto = total("auto");
    return {count:group.length, comparable:ok.length, solo, auto, percent:solo>0 ? 100*(solo-auto)/solo : null};
  };
  const all = aggregate(pairs);
  const single = aggregate(pairs.filter(p=>p.auto.executionStrategy==="single"));
  const multi = aggregate(pairs.filter(p=>p.auto.executionStrategy==="multi"));
  const full = batch.state==="finished" && batch.tasks.join()===suites.efficiency.join() &&
    batch.repeats===2 && all.comparable===12 ? all.percent : null;
  return {pairs,all,single,multi,full};
}

const sec = (value?:number|null) => value==null ? "—" : (value/1000).toFixed(2);
const pct = (value:number|null) => value==null ? "—" : value.toFixed(2)+"%";
const tokens = (s:Sample)=>s.tokens ? s.tokens.total+(s.tokens.complete?"":"*") : "—";
const flag = (v?:boolean)=>v===undefined?"—":v?"✓":"×";

export function efficiencyReport(batch:RunRecord) {
  const {pairs,all,single,multi,full} = efficiencyPairs(batch);
  const summary = (label:string, group:typeof all) => !group.count ? label+" 未覆盖" :
    label+" 可比 "+group.comparable+"/"+group.count+(group.comparable ?
      "，Solo "+sec(group.solo)+" 秒，Auto "+sec(group.auto)+" 秒，子集节省率 "+pct(group.percent) : "");
  const quality = (variant:string) => {
    const rows=batch.runs.filter(s=>s.variant===variant);
    return [variant,rows.length,rows.filter(s=>s.formal).length,rows.filter(s=>s.independent).length,
      rows.filter(s=>s.strategyValid).length,rows.filter(s=>s.status==="passed").length,
      rows.filter(s=>s.tokens?.complete).length].join(" | ");
  };
  return [
    "# Auto 与 Solo · "+batch.model.id+" · High", "",
    [batch.id,batch.state,batch.origin,batch.tasks.length===1?"定向诊断":"六题对照",batch.candidate].join(" · "), "",
    "| 组 | 计划 | 交付 | 复验 | 策略合规 | 通过 | Token 完整 |","|---|---:|---:|---:|---:|---:|---:|",
    "| "+quality("auto")+" |","| "+quality("solo")+" |","",
    ...(batch.schedule ? ["两条队列共享资源，耗时仅供观察。",""] : []),
    "整套节省率 "+pct(full)+"。有失败或缺样时先看质量。费用无可靠账单。","",
    summary("全部",all)+"  ",summary("实际 Single",single)+"  ",summary("实际 Multi",multi)+"  ",
    "有正时长重叠的 Multi 为 "+pairs.filter(p=>p.auto.executionStrategy==="multi" && (p.auto.timing?.overlap??0)>0).length+"/"+multi.count+"。","",
    "| 题目 | 轮 | Auto 选择 | Solo 秒 | Auto 秒 | Solo 减 Auto 秒 | Solo Token | Auto Token | 时效 |",
    "|---|---:|---|---:|---:|---:|---:|---:|---|",
    ...pairs.map(({auto:a,solo:s,comparable,delta,observed})=>"| "+[a.task+" "+tasks[a.task].title,a.repeat,a.executionStrategy??"—",sec(s.elapsedMs),sec(a.elapsedMs),
      sec(delta),tokens(s),tokens(a),comparable?"可比":delta!=null && observed?"仅观察":"不计"].join(" | ")+" |"),
    "", "## 执行记录", "",
    "| 题目 | 轮 | 组 | 结果 | 交付 / 复验 / 同回合 | 开工前 | Worker 数 | 并集 | 重叠 | 结算后 | 正式检查至完成 | 检查调用 | 提交 | 引用退回 / 明确来源 | 重提间隔 | API 请求 | 尝试 / 重试 | 首响应中位数 (样本) | 暂停 |",
    "|---|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...batch.runs.map(s=>{
      const t=s.timing;
      return "| "+[s.task,s.repeat,s.variant,[s.status,s.reason,s.strategyFailure!==s.reason?s.strategyFailure:null].filter(Boolean).join(" / "),
        [s.formal,s.independent,s.sameResponse].map(flag).join(" / "),sec(t?.investigation),s.workers,sec(t?.workerUnion),sec(t?.overlap),sec(t?.review),
        sec(t?.delivery),t?.attempts,t?.submissions,t?t.rejections.length+" / "+t.sourceRejections:null,t?.rejections.map(sec).join(", ")||"—",t?.requests,
        (s.calls??"—")+" / "+(s.retries??"—"),sec(t?.firstProgress)+" ("+(t?.progressSamples??0)+")",t?.pauses].map(v=>v??"—").join(" | ")+" |";
    }), "",
    "用时单位为秒。首响应从模型尝试开始算到首次可见进展，包含上游排队和推理。开工前包含调查，结算后包含复核。各区间可能交叠，不可相加。星号表示 Token 不完整。","",
  ].join("\n");
}
