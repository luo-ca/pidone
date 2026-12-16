import type { Task, TaskEvent, TaskMonitorView } from "../../src/shared/contracts.js";
import type { MemberEvidence } from "./evidence.js";
import type { Sample } from "./records.js";

// Use cumulative running time at both endpoints. The same revision can
// checkpoint many times. A later revision can start after a pause.
export function diagnostics(task: Task, events: TaskEvent[], view: Pick<TaskMonitorView,"executions">,
  members: MemberEvidence[]): NonNullable<Sample["timing"]> {
  const at = (event: TaskEvent) => Date.parse(event.createdAt);
  const facts = (e: TaskEvent) => e.kind === "task" ? e.data.task as Task | undefined : undefined;
  const changed = events.filter(e => facts(e)?.goalRevision === task.goalRevision);
  const first = changed[0]?.seq;
  const history = events.flatMap(e => {
    const clock = facts(e)?.elapsed;
    return clock?.state === "recorded" ? [{clock, at:at(e)}] : [];
  });
  const start = history.find(f=>f.clock.runningSince)?.clock.runningSince;
  const end = history.findLast(f=>!f.clock.runningSince)?.at;
  const elapsed = task.elapsed?.state==="recorded" ? task.elapsed.accumulatedMs : null;
  const position = (when?: number) => {
    if (when == null || !start || when < Date.parse(start)) return null;
    const clock = history.findLast(h=>h.at<=when)?.clock ?? history[0]?.clock;
    if (!clock) return null;
    return clock.accumulatedMs + (clock.runningSince ? Math.max(0,when-Date.parse(clock.runningSince)) : 0);
  };
  const gap = (a:number|null,b:number|null) => a==null || b==null || a>b ? null : b-a;
  // Rejected tool calls end with an error event, while successful calls end with a tool event.
  const lead = events.filter(e=>first!=null && e.seq>=first && e.role==="taskLead" &&
    (e.kind==="tool" || e.kind==="error"));
  const begins = lead.filter(e=>e.data.phase==="start");
  const checks = begins.filter(e=>["run_delivery","run_check","prepare_delivery"].includes(String(e.data.toolName)));
  const last = members.length && members.every(m=>m.settledAt!=null && m.settledSeq!=null)
    ? Math.max(...members.map(m=>m.settledSeq!)) : null;
  const after = last==null ? undefined : checks.find(e=>e.seq>last);
  const work = changed.find(e=>facts(e)?.implementationStarted);
  const points = members.flatMap(m=>m.start!=null && m.end!=null && m.end>=m.start
    ? [{t:m.start,d:1},{t:m.end,d:-1}] : []).sort((a,b)=>a.t-b.t);
  let active=0, union=0, overlap=0, prior=0;
  let known = points.length===members.filter(m=>m.start!=null || m.end!=null).length*2;
  for (const point of points) {
    if (active) {
      const length = gap(position(prior),position(point.t));
      if (length==null) known=false;
      union+=length??0;
      if (active>=2) overlap+=length??0;
    }
    active+=point.d;
    prior=point.t;
  }
  const submissions = begins.filter(e=>e.data.toolName==="submit_delivery");
  const rejected = lead.filter(e=>e.data.phase==="end" && e.data.toolName==="submit_delivery" &&
    /DELIVERY_EVIDENCE_REFERENCE|找不到属于该任务、目标、版本及阶段的正式证据|来源测试用于准备候选/.test(String(e.data.output)));
  const attempts = view.executions.flatMap(e=>e.modelActivity?.attempts??[]);
  const progress = attempts.flatMap(a=>a.firstProgressAt ? [Date.parse(a.firstProgressAt)-Date.parse(a.startedAt)] : [])
    .filter(ms=>ms>=0).sort((a,b)=>a-b);
  const middle = Math.floor(progress.length/2);
  const firstProgress = progress.length ? (progress[middle]!+progress[(progress.length-1)-middle]!)/2 : null;
  const firstCheck = checks[0];
  return {
    start:start ? Date.parse(start):null, end:end??null,
    investigation:work ? gap(task.goalRevision===1 ? 0 : position(at(changed[0]!)),position(at(work))) : null,
    workerUnion:known ? union:null, overlap:known ? overlap:null,
    review:after ? gap(position(Math.max(...members.map(m=>m.settledAt!))),position(at(after))) : null,
    delivery:firstCheck && task.status==="completed" ? gap(position(at(firstCheck)),elapsed) : null,
    submissions:submissions.length, rejections:rejected.map(e=>{
      const next=submissions.find(s=>s.seq>e.seq);
      return next ? gap(position(at(e)),position(at(next))) : null;
    }), sourceRejections:rejected.filter(e=>String(e.data.output).includes("来源测试用于准备候选")).length,
    requests:attempts.length && attempts.every(a=>a.requests!=null) ? attempts.reduce((n,a)=>n+a.requests!,0) : null,
    firstProgress, progressSamples:progress.length, pauses:new Set(history.filter(h=>!h.clock.runningSince).map(h=>h.clock.revision)).size -
      (history.some(h=>!h.clock.runningSince) && !history.at(-1)?.clock.runningSince && task.status==="completed" ? 1:0),
    attempts:checks.length,
  };
}
