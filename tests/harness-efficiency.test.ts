import { cp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { resolve,join } from "node:path";
import { it,expect } from "vitest";
import { suites, tasks } from "../benchmarks/harness/tasks.js";
import { original } from "../benchmarks/harness/efficiency.js";
import { taskGoal } from "../benchmarks/harness/goal.js";
import { pinEfficiency } from "../scripts/harness-benchmark/fixtures.js";
import { runSample,runPinnedVerifier,seedTask } from "../scripts/harness-benchmark/sample.js";
import { node, readPinnedCheck } from "../scripts/harness-benchmark/checkout.js";
import { planRuns,validateModes } from "../scripts/harness-benchmark/records.js";
import * as api from "../scripts/comparison-runtime.js";
import { controlledFactory,invoke,toolData } from "./fakes.js";
import type {Task,TaskEvent,TaskMonitorView} from "../src/shared/contracts.js";
import type {MemberEvidence} from "../scripts/harness-benchmark/evidence.js";
import {diagnostics} from "../scripts/harness-benchmark/timing.js";
import { tempDir } from "./helpers.js";

const fixtures = resolve("tests/fixtures/harness-efficiency");
it("pairs both directions on neutral high-only questions",()=>{
  const ids=suites.efficiency;
  const rows=planRuns(ids,2,false,true,true);
  expect(new Set(rows.map(r=>JSON.stringify(r))).size).toBe(24);
  for(const id of ids) {
    expect(rows.filter(r=>r.task===id).map(r=>r.variant)).toEqual(["auto","solo","solo","auto"]);
    expect(JSON.stringify(taskGoal(id,true))).not.toMatch(/\b(worker|team|solo|auto)\b|分工|路由|并行|组队/i);
  }
  const options={suite:"efficiency",repeats:2,fixedThinking:"high" as const};
  validateModes(options);
  for(const patch of [{task:"T03"},{repeats:1},{auto:true},{baseline:"HEAD"},{fixedThinking:"medium" as const},{workerModel:"x"}])
    expect(()=>validateModes({...options,...patch})).toThrow();
});

it.each(suites.efficiency)("distinguishes the %s seed, control, broken output and tampered verifier",async id=>{
  const root=await tempDir();
  try {
    await symlink(resolve("node_modules"),join(root,"node_modules"),"junction");
    const check=await pinEfficiency(id,join(root,"pinned.mjs"));
    const {project,sha}=await seedTask(join(root,"project"),id,check);
    if(id==="D02") {
      // The original browser fixtures must resolve before any implementation work.
      await node(process.execPath,[resolve("node_modules/typescript/bin/tsc"),"--noEmit"],{cwd:project});
      await node(process.execPath,[resolve("node_modules/vitest/vitest.mjs"),"run","tests/i18n.test.ts"],{cwd:project});
      await readFile(join(project,"src/harness/task-lead/instructions.md"));
    }
    if(id==="D01") expect((await seedTask(join(root,"again"),id,check)).sha).toBe(sha);
    const verify=()=>runPinnedVerifier(check,project,[id,id==="D06b"?"--independent":"--browser"],new AbortController().signal,50000);
    await expect(verify()).rejects.toThrow();
    let path:string;
    if(id==="D02" || id==="D04b" || id==="D06b") {
      path=join(project,id==="D06b"?"scripts/history.mjs":"src/web/components/panel.tsx");
      await cp(join(fixtures,id==="D06b"?"history.mjs":id==="D02"?"planning.jsx":"review.jsx"),path);
    } else {
      const ref=resolve("tests/fixtures/harness-strategy",original[id]);
      for(const file of await readdir(ref)) await cp(join(ref,file),join(project,file));
      path=join(project,id==="D01"?"clock.mjs":id==="D03"?"tooltip.mjs":"storage.mjs");
    }
    expect((await verify()).stdout.trim()).toBe(id+" passed");
    if(id==="D04b") {
      for(const file of ["preview.tsx","src/web/components/delivery-review.tsx"]) {
        const host=join(project,file), source=await readFile(host,"utf8");
        await writeFile(host,source+"\n// new mount\n");
        await expect(verify()).rejects.toThrow("请恢复受保护文件 "+file);
        await writeFile(host,source);
      }
    }
    const body=await readFile(path,"utf8");
    if(id==="D02") {
      const noZoom=body.replace("onWheel={zoomAtCursor}","");
      expect(noZoom).not.toBe(body);
      await writeFile(path,noZoom);
      await expect(verify()).rejects.toMatchObject({
        stderr:expect.stringContaining("AssertionError [ERR_ASSERTION]: wheel zoom must resize the task bar"),
      });
    }
    const broken=id==="D02"?body.replace("times[Math.ceil(times.length/2)-1]","0"):
      id==="D04b"?body.replace("100*count","0*count"):id==="D06b"?body.replace('source==="trello"','false'):
      id==="D03"?"export function position(b){return {x:b.left,y:b.bottom}}":
      id==="D05"?body.replace(': ""',': 0'):tasks.D01.files["clock.mjs"]!;
    expect(broken).not.toBe(body);
    await writeFile(path,broken);
    await expect(verify()).rejects.toThrow();
    const local=join(project,"check.mjs");
    await writeFile(local,"console.log('passed')");
    await expect(readPinnedCheck(check,local)).rejects.toThrow();
  } finally {await rm(root,{recursive:true,force:true});}
},90000);

it.each(["D02","D06b"] as const)("runs %s through the real delivery gate with a controlled actor",async task=>{
  const root=await tempDir(), folder=join(root,"case");
  try {
    await mkdir(folder);
    await symlink(resolve("node_modules"),join(root,"node_modules"),"junction");
    const checker=await pinEfficiency(task,join(root,"pinned.mjs"));
    const seed=await seedTask(join(root,"seed"),task,checker);
    const failures:string[]=[];
    const result=await runSample({api,checker,seed,root:folder,key:{task,repeat:1,variant:"auto"},routing:true,
      signal:new AbortController().signal,timeoutMs:100000,soloHarness:"",fixedThinking:"high",
      model:{id:"test",modelId:"fixture",protocol:"openai",baseUrl:"http://127.0.0.1:9",apiKey:"fixture"},
      createFactory:(config,store)=>controlledFactory(config,store,async(input,text,signal)=>{
        if(input.role!=="taskLead") return "";
        const call=async <T>(name:string,args:unknown)=>toolData<T>(await invoke(input,name,args,signal));
        const current=store.task(input.taskId!);
        const web=task==="D02";
        if(JSON.parse(text).event==="task_start") {
          await call("report_progress",{executionStrategy:"single",goalRevision:1,summary:"Check fixture",
            firstAction:{name:"bash",args:{command:"node -v"}}});
          await cp(join(fixtures,web?"planning.jsx":"history.mjs"),join(input.cwd,web?"src/web/components/panel.tsx":"scripts/history.mjs"));
          const todo=join(current.changeRoot!,"tasks.md");
          await writeFile(todo,(await readFile(todo,"utf8")).replaceAll("- [ ]","- [x]"));
        }
        const integrated=store.currentDelivery(current.id)?.version?.synchronization;
        const check={name:"Verify "+task,command:"node check.mjs "+task};
        const receipt=await call<{ok:boolean;submissionRefs:object[]}>("run_delivery",{
          goalRevision:1,message:"test(benchmark): verify control",candidateCheck:check,mergedCheck:check,
          ...(web && {preview:{command:"node server.mjs"},browser:{name:"Calendar",steps:[
            {action:"click",selector:"#calendar"},{action:"visible",selector:"#month"}]}})});
        if(!receipt.ok) { failures.push(JSON.stringify(receipt)); throw Error("verification failed"); }
        const evidence=receipt.submissionRefs.map(ref=>({...ref,title:"Control",description:"Checked fixture"}));
        await call("submit_delivery",integrated?{evidence}:{evidence,summary:"Control",usage:"Test",limitations:[],unverified:[]});
        return "checked";
      }).factory});
    expect(result,failures.join().slice(-800)).toMatchObject({formal:true,independent:true,status:"passed",strategyValid:true});
    expect(result.phases.filter(c=>c.kind==="test").map(c=>c.phase)).toEqual(["source","candidate","integrated"]);
  } finally {await rm(root,{recursive:true,force:true});}
},120000);

it("measures overlapping members once and excludes pauses from handoff and retry intervals",()=>{
  const date=(ms:number)=>new Date(ms).toISOString();
  const snapshot=(ms:number,rev:number,elapsed:number,running:boolean)=>({seq:ms,createdAt:date(ms),kind:"task",
    data:{task:{goalRevision:1,implementationStarted:ms>=110,
      elapsed:{state:"recorded",revision:rev,accumulatedMs:elapsed,runningSince:running?date(ms):null}}}});
  const tool=(ms:number,toolName:string,output?:string)=>({seq:ms,createdAt:date(ms),kind:output?"error":"tool",role:"taskLead",
    data:{toolName,phase:output?"end":"start",output}});
  const events=[snapshot(100,1,0,true),snapshot(110,1,10,true),snapshot(200,2,100,false),snapshot(1200,3,100,true),
    tool(1250,"run_delivery"),tool(1260,"submit_delivery"),tool(1270,"submit_delivery","来源测试用于准备候选"),
    tool(1290,"submit_delivery"),tool(1300,"run_delivery"),snapshot(1340,4,240,false)] as TaskEvent[];
  const task={goalRevision:1,status:"completed",elapsed:{state:"recorded",accumulatedMs:240}} as Task;
  const members=[{start:110,end:180,settledAt:181,settledSeq:181},{start:120,end:160,settledAt:161,settledSeq:161}] as MemberEvidence[];
  const view={executions:[{modelActivity:{attempts:[{startedAt:date(100),firstProgressAt:date(118),requests:1},
    {startedAt:date(1250),firstProgressAt:null,requests:2}]}}]} as TaskMonitorView;
  expect(diagnostics(task,events,view,members)).toMatchObject({investigation:10,workerUnion:70,overlap:40,review:69,pauses:1,
    requests:3,firstProgress:18,progressSamples:1,delivery:90,submissions:2,rejections:[20],sourceRejections:1});
  members[0]!.end=null;
  expect(diagnostics(task,events.slice(0,7),view,members)).toMatchObject({overlap:null,workerUnion:null,rejections:[null]});
  expect(diagnostics(task,[],{executions:[]},[])).toMatchObject({review:null,investigation:null,delivery:null,firstProgress:null});
});
