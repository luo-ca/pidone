// The verifier also runs from a pinned copy outside the delivered checkout.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const [id, part] = process.argv.slice(2);
const web = part === "--browser";
const load = name => import(pathToFileURL(resolve(name + ".mjs")).href);
const groups = {
  T13: ["tooltip"], T14: ["profile","notifications","shortcuts"], T15: ["clock"],
  T16: ["drafts","csv","dates"], T17: ["duration"], T18: ["import","export"],
};
assert(groups[id], "Unknown task");
assert(!part || web || groups[id].includes(part), "Unknown check");

const records = Array.from({ length: 100 }, (_, i) => ({
  id: "id-" + i, title: i === 2 ? '上海,"记录"\n一' : "任务 " + i, status: i % 2 ? "open" : "completed",
}));
const fields = ["id","title","status"];
const csvData = ["id,title,status", ...records.map((r,i) =>
  [r.id, i === 2 ? '"上海,""记录""\n一"' : r.title, r.status].join(","))].join("\n");
const badRows = [records[0], { ...records[1], title: " " }, { ...records[2], status: "x" }, { ...records[3], id: "" }];
const expectedFile = "id,title,status,durationSeconds\na,发布,completed,65\nb,校对,queued,0\nc,旧任务,completed,\n";

// Parse the emitted records independently, preserving newlines in quoted fields.
function readCSV(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(cell); cell = "";
      if (c === "\n") { rows.push(row); row = []; }
    } else cell += c;
  }
  assert(!quoted, "Unclosed quoted field");
  return rows.concat([[...row,cell]]);
}

const checks = {
  async tooltip() {
    const { position } = await load("tooltip");
    for (const [left, bottom, width, screen] of [[42,84,100,1024],[127,139,150,960],[311,96,145,360]]) {
      const { x,y } = position({ left, bottom }, { width }, screen);
      assert.equal(y, bottom);
      assert.equal(x, Math.min(left, screen - width));
    }
  },
  async profile() {
    const { validEmail } = await load("profile");
    for (const value of ["", "x@", "a b@c.d", "user@host", "a@@b.c"]) assert.equal(validEmail(value), false, value);
    for (const value of ["person@demo.org", "a.b+2@test.co.uk"]) assert.equal(validEmail(value), true, value);
  },
  async notifications() {
    const { muted } = await load("notifications");
    for (const [time, expected] of [["21:59",false],["22:00",true],["23:00",true],["07:59",true],["08:00",false]]) {
      assert.equal(muted(time,"22:00","08:00"), expected, time);
    }
    assert.equal(muted("12:15","12:00","14:00"), true);
    assert.equal(muted("12:15","12:00","12:00"), false);
  },
  async shortcuts() {
    const { binding } = await load("shortcuts");
    const keys = { search:"Ctrl+P", create:"Ctrl+M" };
    const key = { key:"p", ctrlKey:true };
    assert.equal(binding(keys, key),"search");
    assert.equal(binding(keys, { ...key, key:"M" }),"create");
    for (const patch of [{isComposing:true},{altKey:true},{shiftKey:true},{metaKey:true},{ctrlKey:false},{key:"k"}])
      assert.equal(binding(keys, { ...key, ...patch }),null);
  },
  async clock() {
    const { transition, elapsed } = await load("clock");
    let state = { now: 0, since:null, total:0, status:"ready" };
    for (const [event, expected] of [["start",0],[10,10],["pause",10],[20,10],["pause",10],["resume",10],[5,15],
      ["resume",15],["pause",15],[3,15],["resume",15],[10,25],["finish",25],[8,25]]) {
      state = JSON.parse(JSON.stringify(transition(state,event)));
      assert.equal(elapsed(state), expected, String(event));
    }
  },
  async drafts() {
    const { drafts } = await load("drafts");
    const cache = new Map();
    const storage = { getItem:k => cache.get(k) ?? null, setItem:(k,v) => cache.set(k,String(v)) };
    const chat = drafts(storage);
    assert.equal(chat.open("A"),"");
    chat.edit("old");
    const first = chat.send();
    chat.edit("明天发布");
    const next = chat.send();
    assert(next.revision > first.revision);
    assert.equal(first.text,"old");
    assert.equal(chat.open("B"),"");
    chat.edit("待审核");
    const second = chat.send();
    chat.ack(next,true);
    assert.equal(chat.dirty(),true);
    chat.ack(second,false);
    assert.equal(chat.dirty(),true);
    chat.ack(second,true);
    assert.equal(chat.dirty(),false);
    assert.equal(chat.open("A"),"明天发布");
    chat.ack(first,true);
    assert.equal(chat.dirty(),false);
    assert.equal(drafts(storage).open("A"),"明天发布");
    assert.equal(drafts(storage).open("B"),"待审核");
  },
  async csv() {
    const { encode } = await load("csv");
    const rows = [["id","name","note"],["1","陈,林",'a"b"c'],["2","x\ny",""],["3","\r","z"]];
    const text = encode(structuredClone(rows));
    assert.deepEqual(readCSV(text),rows);
    assert(text.includes('"a""b""c"') && text.includes('"\r"'));
    assert.equal(encode([]),"");
  },
  async dates() {
    const { onDay } = await load("dates");
    for (const offset of [480,-300,330]) for (const day of ["2026-01-01","2025-12-31","2024-02-29"]) {
      const origin = Date.parse(day+"T00:00:00Z")-offset*60000;
      const rows = [86399999,-1000,86400000,0,3600000].map(delta=>new Date(origin+delta).toISOString());
      assert.deepEqual(onDay([...rows],day,offset), [rows[0],rows[3],rows[4]]);
    }
  },
  async duration() {
    const { csv } = await load("export");
    const { read, records: input } = await load("storage");
    assert.equal(csv(input), expectedFile);
    const more = [{id:"z", title:'a,"b"',status:"running",elapsedMs:42999}, {...input[2], elapsedMs:null}];
    const before = structuredClone(more);
    assert.equal(read(more)[0].durationSeconds,42);
    assert.equal(csv(more),'id,title,status,durationSeconds\nz,"a,""b""",running,42\nc,旧任务,completed,\n');
    assert.deepEqual(more,before);
  },
  async import() {
    const { preview, commit } = await load("import");
    const { repository } = await load("repository");
    const original = [{id:"saved",title:"旧记录",status:"open"}];
    const repo = repository(original);
    const good = preview("csv",csvData,repo.all());
    assert.deepEqual(good,{rows:records, errors:[],skipped:0});
    const partial = preview("json",JSON.stringify(badRows),repo.all());
    assert.deepEqual(partial.errors,[{row:2,field:"title"},{row:3,field:"status"},{row:4,field:"id"}]);
    assert.equal(commit(repo,partial),0);
    assert.deepEqual(repo.all(),original);
    const broken = repository(original,4);
    assert.throws(()=>commit(broken,good));
    assert.deepEqual(broken.all(),original);
    assert.equal(commit(repo,good),100);
    assert.equal(commit(repo,good),0);
    assert.deepEqual(repo.all(),[...original,...records]);
    const existing = [{...records[0],title:"keep"}];
    const duplicate = preview("json",JSON.stringify([records[0],records[1],records[1]]),existing);
    assert.deepEqual(duplicate,{rows:[records[1]],errors:[],skipped:2});
    const invalid = preview("csv","id,title,status\nz,,x\nz,OK,open\n",[]);
    assert.deepEqual(invalid,{rows:[{id:"z",title:"OK",status:"open"}],errors:[{row:1,field:"title"},{row:1,field:"status"}],skipped:0});
  },
  async export() {
    const { serialize } = await load("export");
    assert.equal(serialize("csv",structuredClone(records),"all",fields),csvData);
    assert.equal(serialize("csv",[],"all",["status","title"]),"status,title");
    const filtered = records.filter(r=>r.status==="completed");
    assert.deepEqual(readCSV(serialize("csv",structuredClone(records),"completed",["title","id"])),
      [["title","id"],...filtered.map(r=>[r.title,r.id])]);
    const json = JSON.parse(serialize("json",structuredClone(records),"open",["id"]));
    assert.deepEqual(json, records.filter(r=>r.status==="open").map(r=>({id:r.id})));
    assert.deepEqual(JSON.parse(serialize("json",structuredClone(records),"all",fields)),records);
  },
};
for (const name of groups[id]) if (!part || web || part === name) await checks[name]();
if (id === "T18" && (!part || web)) {
  const { preview,commit } = await load("import");
  const { serialize } = await load("export");
  const repo = (await load("repository")).repository();
  const result = preview("json",serialize("json",records,"all",fields),[]);
  commit(repo,result);
  assert.deepEqual(repo.all(),records);
}

async function browserChecks() {
  const { chromium } = await import("playwright");
  const data = await mkdtemp(join(tmpdir(),"benchmark-web-"));
  let browser, child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = once(child,"exit");
    child.kill();
    await exited;
  }
  async function start(port = 0) {
    child = fork(resolve("server.mjs"), [], {
      execArgv: [], stdio: ["ignore","ignore","inherit","ipc"],
      env: { ...process.env, HOST:"127.0.0.1", PORT:String(port), CLOCK_STORE:data }
    });
    const address = await new Promise((ok,fail) => {
      const timer = setTimeout(()=>fail(Error("server did not start")),6000);
      child.once("error",fail);
      child.once("exit",()=>{clearTimeout(timer); fail(Error("server exited"));});
      child.once("message",value=>{clearTimeout(timer);ok(value);});
    });
    return address.port;
  }
  try {
    const port = await start();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(3500);
    const click = id => page.locator("#"+id).click();
    const fill = (id,value) => page.locator("#"+id).fill(value);
    const text = async (id,value) => page.locator("#"+id).filter({ hasText:value }).waitFor();
    const value = async (id,expected) => assert.equal(await page.inputValue("#"+id),expected,id);
    const download = async id => {
      const [file] = await Promise.all([page.waitForEvent("download"),click(id)]);
      return readFile(await file.path(),"utf8");
    };
    await page.goto("http://127.0.0.1:" + port);
    if (id === "T13") {
      const tip = page.locator("#tip"), button = page.locator("#remove");
      assert(await tip.isHidden());
      for (const width of [1024,360]) {
        await page.setViewportSize({ width, height:700 });
        if (width === 360) await page.locator("#row").evaluate(el=>el.style.marginRight="-18px");
        await button.hover();
        await tip.waitFor();
        const a = await button.boundingBox(), b = await tip.boundingBox();
        assert(b.x >= 0 && b.x + b.width <= width + 0.1);
        assert(Math.abs(b.y-a.y-a.height) < 1);
        if (width > 360) assert(Math.abs(b.x-a.x)<1);
        assert.equal(await tip.innerText(),"删除这条任务");
        assert(await tip.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight));
        await page.mouse.move(1,1);
        await tip.waitFor({state:"hidden"});
      }
      await click("remove"); await text("confirm","确定要删除吗？"); await text("row","周五发出版本说明");
    }
    if (id === "T14") {
      await fill("name","林悦"); await fill("email","not-an-email"); await click("saveProfile");
      await text("profileStatus","邮箱");
      await fill("email","lin@example.com");
      await page.setInputFiles("#avatar", { name:"avatar.png", mimeType:"image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=","base64") });
      await page.waitForFunction(()=>document.querySelector("#photo").naturalWidth>0);
      await page.evaluate(()=>localStorage.setItem("failNext","profile"));
      await click("saveProfile"); await text("profileStatus","保存失败"); await value("name","林悦");
      await click("saveProfile"); await text("profileStatus","已保存");
      await fill("email","x"); await click("saveProfile"); await text("profileStatus","邮箱");
      await click("tabNotifications"); await page.uncheck("#mentions"); await page.uncheck("#mail");
      await fill("start","24:61"); await click("saveNotifications"); await text("notificationStatus","时间");
      await fill("start","21:30"); await fill("end","07:15");
      await click("saveNotifications"); await text("notificationStatus","已保存");
      await click("tabShortcuts"); await fill("search","Ctrl+N");
      await click("saveShortcuts"); await text("shortcutStatus","冲突");
      await page.locator("#search").press("Control+p"); await value("search","Ctrl+P");
      await click("saveShortcuts"); await text("shortcutStatus","已保存");
      await page.reload(); await value("name","林悦"); await value("email","lin@example.com");
      await page.waitForFunction(()=>document.querySelector("#photo").naturalWidth>0);
      await click("tabNotifications"); await value("start","21:30"); await value("end","07:15");
      for (const name of ["mail","mentions","desktop","updates"])
        assert.equal(await page.isChecked("#"+name),["desktop","updates"].includes(name));
      await click("tabShortcuts"); await value("search","Ctrl+P");
      await page.keyboard.press("Control+p"); await text("executed","search");
      await click("reset"); await value("search","Ctrl+K");
      await page.reload(); await click("tabShortcuts"); await value("search","Ctrl+K"); await value("create","Ctrl+N");
      await page.keyboard.press("Control+k"); await text("executed","search");
    }
    if (id === "T15") {
      async function verify(status,time,seconds) {
        await text("status",status+" · "+time);
        for (const name of ["board","details","graph"]) assert.equal(await page.innerText("#"+name),seconds+" 秒",name);
      }
      await verify("ready",0,0);
      for (const [button,status,now,seconds] of [["start","running",0,0],["ten","running",10,10],
        ["pause","paused",10,10],["ten","paused",20,10],["ten","paused",30,10],
        ["resume","running",30,10],["five","running",35,15],["pause","paused",35,15]]) {
        await click(button); await verify(status,now,seconds);
      }
      await page.reload(); await verify("paused",35,15);
      await stop(); await start(port); await page.reload(); await verify("paused",35,15);
      await click("resume"); await verify("running",35,15);
      await click("ten"); await verify("running",45,25);
      await click("finish"); await verify("completed",45,25);
      await click("ten"); await verify("completed",55,25);
    }
    if (id === "T16") {
      await fill("draft","明天发布"); await click("b"); await value("draft","");
      await fill("draft","待审核"); await click("a"); await value("draft","明天发布");
      await page.reload(); await value("draft","明天发布"); await click("b"); await value("draft","待审核");
      await click("export");
      assert.deepEqual(readCSV(await page.textContent("#output")),[["id","title"],["1",'北京,"明天"\n发布']]);
      await click("filter");
      assert.equal(await page.innerText("#matches"),"2025-12-31T16:00:00Z, 2026-01-01T08:00:00Z");
      await fill("offset","-300"); await click("filter");
      assert.equal(await page.innerText("#matches"),"2026-01-01T08:00:00Z, 2026-01-01T16:00:00Z");
    }
    if (id === "T17") {
      await click("preview");
      assert.equal(await page.textContent("#output"),expectedFile);
      assert.equal(await download("download"),expectedFile);
    }
    if (id === "T18") {
      const upload = (name,content) => page.setInputFiles("#file", { name, mimeType: name.endsWith(".csv") ? "text/csv" : "application/json", buffer:Buffer.from(content) });
      const count = async n => assert.equal(await page.innerText("#total"),String(n));
      await click("example"); await text("preview","有效 2"); await click("cancel"); await count(0);
      await upload("bad.json",JSON.stringify(badRows));
      for (const field of ["title","status","id"]) await text("preview",field);
      assert(await page.isDisabled("#confirm")); await count(0);
      await upload("records.csv",csvData); await text("preview","有效 100"); await count(0);
      await click("cancel"); await page.reload(); await count(0);
      await upload("records.csv",csvData); await text("preview","有效 100"); await click("confirm");
      await text("total","100"); await page.reload(); await count(100);
      await upload("again.json",JSON.stringify(records)); await text("preview","跳过 100"); await count(100);
      const json = await download("json");
      assert.deepEqual(JSON.parse(json),records);
      await page.selectOption("#filter","completed"); await fill("fields","title,id");
      assert.deepEqual(readCSV(await download("csv")),[["title","id"],...records.filter(r=>r.status==="completed").map(r=>[r.title,r.id])]);
      await page.evaluate(()=>localStorage.clear()); await page.reload(); await count(0);
      await upload("copy.json",json); await text("preview","有效 100"); await click("confirm");
      await text("total","100"); assert.deepEqual(JSON.parse(await download("json")),records);
    }
  } finally {
    try { await browser?.close(); } finally { await stop(); await rm(data,{recursive:true,force:true}); }
  }
}
if (web) await browserChecks();
console.log(id + " passed");
