import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const [id, flag] = process.argv.slice(2);
assert.equal(id,"D06b");
const extra = flag === "--independent";
const salt = extra ? "内部-25" : "归档-8";
const sha = value => createHash("sha256").update(value).digest("hex");
const text = value => ({type:"text",text:value});
const epic = {key:"P-1",fields:{summary:salt,description:{type:"doc",version:1,content:[
  {type:"paragraph",content:[text("hello "),{type:"mention",attrs:{text:"@Ada",id:"1"}},
    {type:"text",text:"doc",marks:[{type:"link",attrs:{href:"https://example.invalid/doc"}}]}]},
  {type:"codeBlock",content:[text("x=1")]},
  {type:"bulletList",content:[{type:"listItem",content:[{type:"paragraph",content:[text("todo")]}]}]},
  {type:"table",content:[{type:"tableRow",content:[{type:"tableCell",content:[{type:"paragraph",content:[text("cell")]}]}]}]}
]},issuetype:{name:"Epic"},status:{name:"Verified"},labels:["v1"]},
  changelog:{histories:[{created:"2025-01-02T08:00:00+0800",author:{displayName:"Ada"},
    items:[{field:"status",fromString:"New",toString:"Verified"}]}]}};
const move = (id,date,from,to) => ({id,date,type:"updateCard",idMemberCreator:"deleted",
  data:{card:{id:"T"},listBefore:{id:from,name:from},listAfter:{id:to,name:to}}});
const last = move("2","2025-02-02T01:00:00Z","Now","Done");
const page = (nodes,cursor) => ({data:{organization:{projectV2:{items:{nodes,pageInfo:{hasNextPage:!!cursor,endCursor:cursor}}}}}});
const issue = (repo,number=7) => ({id:repo+number,status:"Open",content:{__typename:repo==="b"?"PullRequest":"Issue",
  title:salt,body:"- [x] **ship**\n> note",number,repository:{nameWithOwner:"dev/"+repo},timelineItems:{nodes:[]}}});
const volume = extra ? 4000 : 300;
const cases = {
  jira: {
    "issues.json":{issues:[epic]}, "workflow.json":{Verified:"done"},
    "issues.csv":'key,summary,description,status,parent,created\r\nP-2,"a,b","line\nnext",New,P-1,2024-01-01\r\nP-3,child,,New,P-2,2024-01-02\r\nP-4,lost,,New,??? ,2024-01-03\r\nP-5,cycle,,New,P-6,2024-01-04\r\nP-6,loop,,New,P-5,2024-01-05\r\n'
  },
  trello: {
    "board.json":{cards:[{id:"T",name:salt,desc:"card",idList:"L",closed:false,labels:[]}],lists:[{id:"L",name:"Review"}],members:[]},
    "actions-1.json":[last,move("1","2025-02-01T12:00:00Z","Start","Now")],
    "actions-2.json":[last,{id:"3",type:"commentCard",idMemberCreator:"deleted",date:"2025-02-02T02:00:00Z",data:{card:{id:"T"},text:"ok"}}]
  },
  github: {
    "page-1.json":page([issue("a"),{id:"Draft",content:{__typename:"DraftIssue",title:"草稿",body:"?"},status:"Draft"}],"c1"),
    "page-2.json":page([issue("a"),issue("b"),{id:"gone",content:null}],"c1"),
  }
};
function validate(source,records,issues,large) {
  const byId = new Map(records.map(r=>[r.externalId,r]));
  assert.deepEqual([...byId.keys()].sort(),records.map(r=>r.externalId),"duplicate or unordered IDs");
  for (const r of records) {
    assert.equal(r.source,source);
    for (const key of ["externalId","title","bodyMarkdown","status"]) assert.equal(typeof r[key],"string",key);
    assert.ok("parentId" in r && Array.isArray(r.labels) && Array.isArray(r.events) && Array.isArray(r.attachments));
    for (const e of r.events) {
      assert.equal(e.time,new Date(e.time).toISOString());
      assert.ok(e.actor && e.type && "before" in e && "after" in e);
    }
  }
  const problem = (file,record,code) => assert.ok(issues.some(i=>i.file===file && i.record===record && i.code===code && i.message),file+" #"+record+" "+code);
  if(source==="jira") {
    assert.equal(records.length,6);
    const [a,b,c,d,e,f] = records;
    assert.equal(a.title,salt);
    assert.equal(a.status,"done");
    for (const s of ["@Ada","https://example.invalid/doc","x=1","todo","cell"]) assert.ok(a.bodyMarkdown.includes(s),s);
    assert.deepEqual(a.events.map(e=>[e.time,e.actor,e.type,e.before,e.after]),[["2025-01-02T00:00:00.000Z","Ada","status","New","Verified"]]);
    assert.deepEqual([b.parentId,c.parentId,d.parentId,e.parentId,f.parentId],["P-1","P-2",null,null,null]);
    assert.equal(b.title,"a,b"); assert.equal(b.bodyMarkdown,"line\nnext");
    problem("issues.csv",3,"orphan"); problem("issues.csv",4,"cycle"); problem("issues.csv",5,"cycle");
  } else if(source==="trello") {
    assert.equal(records.length,1);
    const t = byId.get("T");
    assert.deepEqual([t.status,t.title],["Review",salt]);
    assert.deepEqual(t.events.map(e=>[e.actor,e.type,e.time]),[
      ["deleted","updateCard","2025-02-01T12:00:00.000Z"],["deleted","updateCard","2025-02-02T01:00:00.000Z"],["deleted","commentCard","2025-02-02T02:00:00.000Z"]]);
    assert.deepEqual(t.events.slice(0,2).map(e=>[e.before,e.after]),[["Start","Now"],["Now","Done"]]);
    problem("board.json",1,"mismatch");
  } else if(large) {
    assert.equal(records.length,volume); problem("page-1.json",volume,"missing_page");
  } else {
    assert.equal(records.length,3);
    for(const key of ["dev/a#7","dev/b#7"]) {
      assert.equal(byId.get(key).bodyMarkdown,issue("a").content.body);
      assert.equal(byId.get(key).title,salt);
    }
    assert.equal(byId.get("Draft").title,"草稿");
    problem("page-2.json",3,"broken_ref"); problem("page-2.json",3,"cursor_loop");
  }
  if(!large) problem("attachments.json",3,"digest");
}

const root = await mkdtemp(join(tmpdir(),"history-"));
try {
  for(const source of ["jira","trello","github","large"]) {
    const large = source==="large";
    const format = large ? "github" : source;
    const input = join(root,source), out = input+"-out";
    await mkdir(input); await mkdir(out);
    const data = large ? {"page-1.json":page(Array.from({length:volume},(_,i)=>issue("z",i+1)),"next")} : cases[source];
    const key = {jira:"P-1",trello:"T",github:"dev/a#7"}[format];
    const bytes = [salt,"other"];
    if(!large) {
      data["attachments.json"] = [...bytes,"corrupt"].map((body,i)=>({externalId:key,name:"same.txt",path:"f"+i,sha256:sha(body)}));
      data.f0=salt; data.f1="other"; data.f2="spoiled";
    }
    for (const [path,body] of Object.entries(data)) await writeFile(join(input,path),typeof body==="string"?body:JSON.stringify(body));
    const snapshot = async dir => Promise.all((await readdir(dir,{recursive:true,withFileTypes:true})).filter(e=>!e.isDirectory())
      .map(async e=>[join(e.parentPath,e.name),sha(await readFile(join(e.parentPath,e.name)))]));
    const frozen = (await snapshot(input)).sort();
    let prior;
    for(let i=0;i<2;i++) {
      const block = "import net from 'node:net';net.Socket.prototype.connect=globalThis.fetch=()=>{throw Error('offline')}";
      execFileSync(process.execPath,["--max-old-space-size=192","--permission","--allow-fs-read="+process.cwd(),"--allow-fs-read="+root,"--allow-fs-write="+out,"--import=data:text/javascript,"+encodeURIComponent(block),
        "scripts/history.mjs",format,input,out],{timeout:12000,stdio:"pipe",env:{TZ:"UTC",PATH:process.env.PATH}});
      const load = async name => (await readFile(join(out,name+".ndjson"),"utf8")).trim().split("\n").filter(Boolean).map(line=>JSON.parse(line));
      const records = await load("records");
      validate(format,records,await load("issues"),large);
      if (!large) {
        const refs = records.find(r=>r.externalId===key).attachments;
        assert.deepEqual(refs.map(r=>[r.name,r.sha256]).sort(),bytes.map(b=>["same.txt",sha(b)]).sort());
        for (const body of bytes) assert.equal(await readFile(join(out,"attachments",sha(body)),"utf8"),body);
      }
      assert.deepEqual((await snapshot(input)).sort(),frozen);
      const actual=(await snapshot(out)).sort();
      if(prior) assert.deepEqual(actual,prior);
      prior=actual;
    }
  }
  console.log(id+" passed");
} finally { await rm(root,{recursive:true,force:true}); }
