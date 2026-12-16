// Reduced positive control for the frozen collection only.
import { readFileSync as read, writeFileSync as write, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const [source,dir,out] = process.argv.slice(2);
const data = path => JSON.parse(read(dir+"/"+path));
const files = readdirSync(dir).sort(), records = new Map(), problems = [];
const problem = (file,record,code)=>problems.push({file,record,code,message:code});
function add(externalId,title,bodyMarkdown,status,parentId=null) {
  const row = {source,externalId,title,bodyMarkdown,status,parentId,labels:[],events:[],attachments:[]};
  records.set(externalId,row);
  return row;
}
const event = (time,actor,type,before,after)=>({time:new Date(time).toISOString(),actor,type,before,after});
if(source==="jira") {
  const issue=data("issues.json").issues[0], f=issue.fields;
  const strings = n=>[n.text,n.attrs?.text,n.marks?.[0].attrs.href,...(n.content??[]).map(strings)].filter(Boolean).join(" ");
  const epic=add(issue.key,f.summary,strings(f.description),data("workflow.json")[f.status.name]);
  epic.labels=f.labels;
  for (const h of issue.changelog.histories) for(const i of h.items)
    epic.events.push(event(h.created,h.author.displayName,i.field,i.fromString,i.toString));
  const lines=read(dir+"/issues.csv","utf8").trim().split("\r\n").slice(1);
  for (const line of lines) {
    const [id,title,body,status,parent]=line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    add(id,title.replaceAll('"',''),body.replaceAll('"',''),status,parent);
  }
  const invalid=[];
  lines.forEach((line,i)=>{
    const id=line.split(",")[0],parent=records.get(id).parentId;
    if (!records.has(parent) || records.get(parent).parentId===id) {
      problem("issues.csv",i+1,records.has(parent)?"cycle":"orphan");
      invalid.push(id);
    }
  });
  for(const id of invalid) records.get(id).parentId=null;
}
if(source==="trello") {
  const {cards,lists}=data("board.json");
  const c=cards[0], record=add(c.id,c.name,c.desc,lists.find(l=>l.id===c.idList).name);
  const actions = new Map(files.filter(f=>f.startsWith("actions")).flatMap(data).map(a=>[a.id,a]));
  for (const a of actions.values()) record.events.push(event(a.date,a.idMemberCreator,a.type,a.data.listBefore?.name??null,a.data.listAfter?.name??a.data.text));
  record.events.sort((a,b)=>a.time.localeCompare(b.time));
  if (record.events.findLast(e=>e.type==="updateCard").after!==record.status) problem("board.json",1,"mismatch");
}
if(source==="github") {
  const cursors=new Set();
  const pages=files.filter(f=>f.startsWith("page-"));
  for(const path of pages) {
    const {nodes,pageInfo}=data(path).data.organization.projectV2.items;
    nodes.forEach(({content:c,id,status},i)=>{
      if(!c) return problem(path,i+1,"broken_ref");
      add(c.repository?c.repository.nameWithOwner+"#"+c.number:id,c.title,c.body,status);
    });
    if(cursors.has(pageInfo.endCursor)) problem(path,nodes.length,"cursor_loop");
    else if(pageInfo.hasNextPage && path===pages.at(-1)) problem(path,nodes.length,"missing_page");
    cursors.add(pageInfo.endCursor);
  }
}
mkdirSync(out+"/attachments",{recursive:true});
if(files.includes("attachments.json")) data("attachments.json").forEach(({name,externalId,path,sha256},i)=>{
  const bytes=read(dir+"/"+path);
  if(createHash("sha256").update(bytes).digest("hex")!==sha256) return problem("attachments.json",i+1,"digest");
  write(out+"/attachments/"+sha256,bytes);
  records.get(externalId).attachments.push({name,sha256});
});
const save=(name,rows)=>write(out+"/"+name+".ndjson",rows.map(r=>JSON.stringify(r)).join("\n")+"\n");
save("records",[...records.keys()].sort().map(key=>records.get(key)));
save("issues",problems);
