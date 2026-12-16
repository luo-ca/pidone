// Reduced positive control. Only the known fixture's geometry and interaction surface.
import {useState,useRef} from "react";
const iso = d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const utc = t=>t.replace(/[-:]/g,"").replace(".000","");
const save = data=>{ const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([data])); a.download="output"; a.click(); };
export function Panel(props) {return <Project key={props.project} {...props}/>;}
function Project({project,locale,tasks,openTask,children}) {
  const state = (key,initial)=>{
    const [value,set]=useState(localStorage.getItem(project+key)??initial);
    return [value,v=>{set(v);localStorage.setItem(project+key,v);}];
  };
  const [view,show]=state("view","board"), [tag,filter]=state("tag","");
  const [zoom,setZoom]=useState({scale:1,offset:0});
  function zoomAtCursor(event) {
    const canvas=event.currentTarget;
    const x=event.clientX-canvas.getBoundingClientRect().left+canvas.scrollLeft;
    const factor=event.deltaY<0 ? 1.25 : 0.8;
    setZoom(({scale,offset})=>({scale:scale*factor,offset:x-(x-offset)*factor}));
  }
  const [fold,setFold]=useState(false), [top,scroll]=useState(0), [day,pick]=useState("2026-01-01");
  const [from,begin]=useState("2026-01-01"),[to,end]=useState("2026-01-01"),[selected,select]=useState("");
  const active=tasks.filter(t=>!t.deletedAt && (!tag || t.tags.includes(tag)));
  const childrenVisible=active.filter(t=>!t.relatedTaskId || !fold);
  const offset=Math.min(Math.floor(top/28),Math.max(0,childrenVisible.length-14));
  const drag=useRef(null);
  const days=[];
  for(let date=new Date(from+"T00:00");iso(date)<=to;date.setDate(date.getDate()+1)) days.push(iso(date));
  const start=t=>iso(new Date(t.createdAt)), finish=t=>t.status==="completed"?iso(new Date(t.updatedAt)):"9999";
  function row(day) {
    const started=active.filter(t=>start(t)===day), done=active.filter(t=>finish(t)===day);
    const times=done.filter(t=>t.elapsed).map(t=>t.elapsed.accumulatedMs).sort((a,b)=>a-b);
    return [day,started.length,done.length,active.filter(t=>start(t)<=day && finish(t)>day).length,times[Math.ceil(times.length/2)-1],started.filter(t=>!t.elapsed).length].join(",");
  }
  return <>
    {["board","gantt","calendar","workload"].map(id=><button key={id} id={id} onClick={()=>show(id)}>{locale==="en"?id:"切换"+id}</button>)}
    <select id="tag" value={tag} onChange={e=>{filter(e.target.value);scroll(0);}}>
      {["",...new Set(tasks.flatMap(t=>t.tags))].map(t=><option key={t}>{t}</option>)}
    </select>
    {view==="board" && children}
    {view==="gantt" && <>
      <select id="scale"><option>day</option><option>week</option><option>month</option></select>
      <div id="canvas" onWheel={zoomAtCursor} style={{height:280,overflow:"auto"}} onScroll={e=>scroll(e.currentTarget.scrollTop)}
        onMouseDown={e=>{drag.current=e.clientX+e.currentTarget.scrollLeft}} onMouseUp={()=>drag.current=null}
        onMouseMove={e=>{if(drag.current!=null)e.currentTarget.scrollLeft=drag.current-e.clientX;}}>
        <div style={{position:"relative",height:childrenVisible.length*28,width:2400,
          transformOrigin:"left",transform:`translateX(${zoom.offset}px) scaleX(${zoom.scale})`}}>
          <b id="todayLine">|</b>
          {childrenVisible.slice(offset,offset+14).map((t,i)=><div key={t.id} style={{position:"absolute",top:(i+offset)*28,left:124}}>
            <button data-fold={t.id} onClick={()=>setFold(!fold)}>+</button>
            <span data-bar={t.id}>{t.title}</span>
            {t.relatedTaskId && <i data-link={t.id} style={{position:"absolute",top:-20,left:28,width:1,height:32,background:"black"}}/>}
          </div>)}
        </div>
      </div>
    </>}
    {view==="calendar" && <>
      <button id="month">月</button><button id="week">周</button><button id="today" onClick={()=>pick(iso(new Date()))}>今天</button>
      <input type="date" id="date" value={day} onChange={e=>pick(e.target.value)}/>
      {active.map(t=><div key={t.id}>{[...new Set([start(t),finish(t)])].map(d=>
        <button key={d} data-event={t.id} data-date={d} onClick={()=>openTask(t)}>{t.title}</button>)}</div>)}
      <button id="ics" onClick={()=>save(active.filter(t=>start(t).slice(0,7)<=day.slice(0,7) && finish(t).slice(0,7)>=day.slice(0,7)).map(t=>
        "BEGIN:VEVENT\nDTSTART:"+utc(t.createdAt)+"\nDTEND:"+utc(t.updatedAt)+"\nSUMMARY:"+t.title.replace(/[,;]/g,"\\$&")+"\nEND:VEVENT").join("\n"))}>ICS</button>
    </>}
    {view==="workload" && <>
      <input type="date" id="from" value={from} onChange={e=>begin(e.target.value)}/>
      <input type="date" id="to" value={to} onChange={e=>end(e.target.value)}/>
      <button id="csv" onClick={()=>save(["date,created,completed,backlog,p50Ms,unknown",...days.map(row)].join("\n"))}>CSV</button>
      {days.map(d=><button key={d} data-day={d} onClick={()=>select(d)}>{d}</button>)}
      {active.filter(t=>start(t)===selected).map(t=><button key={t.id} data-task={t.id} onClick={()=>openTask(t)}>{t.title}</button>)}
    </>}
  </>;
}
