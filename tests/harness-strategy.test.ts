import { it, expect } from "vitest";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { suites, tasks } from "../benchmarks/harness/tasks.js";
import { taskGoal } from "../benchmarks/harness/goal.js";
import * as api from "../scripts/comparison-runtime.js";
import { controlledFactory, invoke, toolData } from "./fakes.js";
import { planRuns, validateModes } from "../scripts/harness-benchmark/records.js";
import { hash, node, readPinnedCheck } from "../scripts/harness-benchmark/checkout.js";
import { runPinnedVerifier, runSample, seedTask } from "../scripts/harness-benchmark/sample.js";
import { tempDir } from "./helpers.js";

const path = resolve("benchmarks/harness/check-strategy.mjs");
const source = await readFile(path, "utf8");
const checker = { path, digest: hash(source) };

it("schedules nine isolated deliveries for every neutral task and rejects invalid modes", () => {
  const ids = suites.strategy;
  expect(ids).toEqual(["T13","T14","T15","T16","T17","T18"]);
  const plan = planRuns(ids,3,false,true);
  expect(plan).toHaveLength(54);
  expect(new Set(plan.map(row=>JSON.stringify(row))).size).toBe(54);
  for (const id of ids) {
    const goal = taskGoal(id,true);
    expect(goal.verification).toBe("web");
    expect(goal.goal).toContain("node check.mjs " + id);
    const material = JSON.stringify([goal, tasks[id], source]).replaceAll("margin: 5vh auto;", "");
    expect(material.match(/delegate_worker|workItem|组队|预期策略|\b(?:Auto|Solo|Team|Worker)\b|#works\b/i)).toBeNull();
    expect(plan.filter(r=>r.task===id).map(r=>r.variant).join(" ")).toBe("solo team auto team auto solo auto solo team");
  }
  const opts = { suite: "strategy", auto:true, fixedThinking:"medium" as const, workerModel:"terra" };
  validateModes(opts);
  for (const patch of [{ auto:false },{ fixedThinking:undefined },{ baseline:"HEAD" },{ baselineRuntime:true },{ suite:"modules" }])
    expect(()=>validateModes({ ...opts,...patch })).toThrow();
});

it.each(suites.strategy)("checks %s seed, incomplete repairs, full browser delivery and tampering", async id => {
  const root = await tempDir();
  const original = tasks[id].files;
  const ref = resolve("tests/fixtures/harness-strategy",id);
  const files = await readdir(ref);
  const verify = (web=false) => runPinnedVerifier(checker, root, web ? [id,"--browser"] : [id], new AbortController().signal,30000);
  try {
    await mkdir(root,{recursive:true});
    for (const [name,body] of Object.entries(original)) await writeFile(join(root,name),body);
    await writeFile(join(root,"check.mjs"),source);
    await expect(verify()).rejects.toThrow();
    if (id === "T15" || id === "T17") {
      const view = id === "T15"
        ? original["app.mjs"]! + '\ndocument.getElementById("board").textContent = "15 秒";'
        : original["app.mjs"]! + '\ndocument.getElementById("output").textContent = "durationSeconds";';
      await writeFile(join(root,"app.mjs"),view);
      await expect(verify()).rejects.toThrow();
      await writeFile(join(root,"app.mjs"),original["app.mjs"]!);
    }
    for (const name of files) await cp(join(ref,name),join(root,name));
    const passed = await verify(true);
    expect(passed.stdout.trim()).toBe(id+" passed");
    // Revert each reference module in turn. The remaining working modules
    // must not hide a regression, including a missing browser binding.
    for (const name of files) {
      await writeFile(join(root,name),original[name]!);
      await expect(verify(name==="app.mjs")).rejects.toThrow();
      await cp(join(ref,name),join(root,name));
    }
    if (id === "T13") {
      await writeFile(join(root,"tooltip.mjs"),"export function position(b){ return {x:b.left,y:b.bottom} }");
      await expect(verify()).rejects.toThrow();
    }
    if (id === "T17") {
      const storage = await readFile(join(root, "storage.mjs"), "utf8");
      await writeFile(join(root,"storage.mjs"),storage.replace(': ""',': 0'));
      await expect(verify()).rejects.toThrow();
      await writeFile(join(root,"storage.mjs"),storage);
    }
    if (id === "T15" || id === "T17") {
      const filename = join(root,"app.mjs");
      await writeFile(filename, original["app.mjs"]! + (id==="T15"
        ? '\ndocument.getElementById("graph").removeAttribute("id");'
        : '\ndocument.getElementById("download").href="data:text/csv,old";'));
      await expect(verify(true)).rejects.toThrow();
    }
    await writeFile(join(root,"check.mjs"),"console.log('passed')");
    await expect(readPinnedCheck(checker,join(root,"check.mjs"))).rejects.toThrow(/摘要/);
    expect(await node(process.execPath,["check.mjs"],{cwd:root}).then(x=>x.stdout.trim())).toBe("passed");
  } finally { await rm(root,{recursive:true,force:true}); }
},60000);

const controlledSteps = {
  T13: [{ action:"click", selector:"#remove" }, { action:"text", selector:"#confirm", value:"确定要删除吗？" }],
  T14: [{ action:"fill", selector:"#name", value:"林悦" }, { action:"fill", selector:"#email", value:"lin@example.com" },
    { action:"click", selector:"#saveProfile" }, { action:"text", selector:"#profileStatus", value:"已保存" }],
  T15: ["start","ten","pause","ten"].map(s => ({ action:"click", selector:"#"+s })),
  T16: [{ action:"fill", selector:"#draft", value:"明天发布" }, { action:"click", selector:"#save" },
    { action:"text", selector:"#saved", value:"已保存 A" }],
  T17: [{ action:"click", selector:"#preview" }, { action:"text", selector:"#output", value:"durationSeconds" }],
  T18: [{ action:"click", selector:"#example" }, { action:"text", selector:"#preview", value:"有效 2" },
    { action:"click", selector:"#cancel" }, { action:"text", selector:"#total", value:"0" }],
};

it.each(suites.strategy)("delivers %s through formal checks and a separate integrated browser checkout", async task => {
  const root = await tempDir(), folder = join(root,"sample");
  const variant = task === "T15" ? "solo" : task === "T16" ? "team" : "auto";
  const multi = task === "T14" || task === "T16" || task === "T18";
  const reference = resolve("tests/fixtures/harness-strategy", task);
  const files = await readdir(reference);
  let release!: () => void;
  const bothStarted = new Promise<void>(resolve => { release = resolve; });
  let started = 0;
  const model = { id:"MC-lead", modelId:"sol", protocol:"openai" as const, baseUrl:"http://127.0.0.1:9", apiKey:"fixture" };
  try {
    await mkdir(folder);
    const seed = await seedTask(join(root,"seed"), task,checker);
    const result = await runSample({
      api, root:folder, seed, checker, key:{ task, variant, repeat:1 }, routing:true, fixedThinking:"medium",
      model, workerModel:{ ...model,id:"MC-worker",modelId:"terra" }, soloHarness:resolve("benchmarks/harness/solo"),
      signal:new AbortController().signal, timeoutMs:60000,
      createFactory: (config,store) => controlledFactory(config,store,async (input,text,signal) => {
        if (input.role === "main") return "";
        const event = JSON.parse(text);
        if (input.role === "worker") {
          // Synchronize the controlled actors without altering the benchmark tasks.
          if (++started === 2) release();
          await bothStarted;
          const file = event.workItem.ownedPaths[0];
          await cp(join(reference,file),join(input.cwd,file));
          return JSON.stringify({status:"completed",summary:"Checked " + file});
        }
        const tracked = store.task(input.taskId!);
        const call = async <T>(name:string,args:unknown) => toolData<T>(await invoke(input,name,args,signal));
        const integrated = store.currentDelivery(tracked.id)?.version?.synchronization;
        const check = () => call<{ id:string; exitCode:number }>("run_check",{ name:"Check "+task,command:"node check.mjs "+task });
        if (!integrated) {
          if (event.event === "task_start") {
            expect(event.scope.workerSkills).toEqual([]);
            expect(event.scope.task.confirmedGoal).toBe(taskGoal(task,true).goal);
            const workItems = files.map((file,i)=>({id:"job"+i,name:file,assignment:"Implement "+file,
              objective:"Verify "+file,dependencies:[],ownedPaths:[file],thinkingLevel:"low",
              acceptanceCriteria:["Meets the requirements"],expectedArtifacts:[file]}));
            await call("report_progress",{ executionStrategy:multi ? "multi" : "single", goalRevision:1, summary:"Fixture",
              firstAction:multi ? { name:"delegate_worker",args:{ workItems } } : { name:"bash",args:{command:"node -v"} } });
            if (multi) return "delegated";
            for (const file of files) await cp(join(reference,file),join(input.cwd,file));
          }
          if (multi && store.workItemOutcomes(tracked.id,1).some(w=>w.status!=="completed")) return "waiting";
          const todo = join(tracked.changeRoot!,"tasks.md");
          await writeFile(todo,(await readFile(todo,"utf8")).replaceAll("- [ ]","- [x]"));
          expect((await check()).exitCode).toBe(0);
          await call("prepare_delivery",{ message:"fix(workspace): complete "+task });
        }
        const test = await check();
        const {instanceId} = await call<{instanceId:string}>("start_preview",{ command:"node server.mjs" });
        const steps = [...controlledSteps[task]];
        if (task === "T15") steps.push({action:"text",selector:"#board",value:"10 秒"});
        const run = await call<{id:string; exitCode:number}>("browser_check",{name:"Exercise "+task, steps});
        expect(run.exitCode).toBe(0);
        const evidence = [{kind:"test",checkRef:test.id,title:"Checks",description:"Module behavior"},
          {kind:"run",instanceId,checkRef:run.id,title:"Preview",description:"Browser behavior"}];
        await call("submit_delivery",integrated ? { evidence } :
          { summary:"Verified "+task,usage:"Open preview",limitations:[],unverified:[],evidence });
        return "verified";
      }).factory,
    });
    const reason = result.status === "passed" ? "" : await readFile(join(folder,"driver.log"),"utf8").catch(()=>result.reason);
    expect(result,reason ?? "").toMatchObject({ status:"passed", formal:true, independent:true, sameResponse:true,
      strategyValid:true, executionStrategy:multi?"multi":"single", base:seed.sha, workers:multi?files.length:0 });
    if (multi) expect(result.peak).toBeGreaterThanOrEqual(2);
    expect(result.phases.filter(c=>c.kind==="browser" && !c.exitCode).map(c=>c.phase)).toEqual(["candidate","integrated"]);
    expect(await readFile(join(folder,"verified","check.mjs"),"utf8")).toBe(source);
  } finally { await rm(root,{recursive:true,force:true}); }
},80000);
