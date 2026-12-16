// Browser positive control for the offline evidence fixture.
import {useState,useEffect,useRef} from "react";
const save = payload=>{const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([payload]));a.download="export";a.click();};
export function Panel({locale,children}) {
  const [open,show]=useState(false),[data,load]=useState(),[problem,error]=useState(false);
  const [tab,switchTab]=useState("files"),[file,pick]=useState(),[line,go]=useState(1),[note,add]=useState("");
  const [speed,setSpeed]=useState(1), [playing,play]=useState(false), [ms,seek]=useState(0);
  const [level,filter]=useState(""), [query,search]=useState("");
  const [name,screen]=useState("home"), [limit,threshold]=useState(0),[ignore,skip]=useState(0),[result,set]=useState(null);
  const canvas=useRef(null);
  useEffect(()=>{
    if(!playing)return;
    const timer=setInterval(()=>seek(t=>t+speed*50),50);
    return ()=>clearInterval(timer);
  },[playing,speed]);
  useEffect(()=>{
    if(tab!=="screens")return;
    const shot=data.screens.find(s=>s.name===name);
    if(!shot.beforePNG)return;
    const ctx=canvas.current.getContext("2d");
    let cancelled=false;
    Promise.all([shot.beforePNG,shot.afterPNG].map(async encoded=>{
      const img=new Image();
      img.src="data:image/png;base64,"+encoded;
      await img.decode();
      ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,8,8).data;
    })).then(([a,b])=>{
      if(cancelled)return;
      let count=0;
      for(let i=0;i<64;i++) if(i%8>=ignore && [0,1,2,3].some(k=>Math.abs(a[4*i+k]-b[4*i+k])>limit)) count++;
      ctx.strokeStyle="red";ctx.strokeRect(0,0,ignore,8);
      set(100*count/((8-ignore)*8));
    });
    return ()=>{cancelled=true;};
  },[data,name,tab,limit,ignore]);
  if(!open)return <>{children}<button id="offline" onClick={()=>show(true)}>Open</button></>;
  const rows=data?.logs.filter(l=>(!level || l.level===level)&&l.text.includes(query))??[];
  const next=rows.findIndex(r=>r.timeMs>=ms);
  return <>
    <div id="packageName">{locale==="en"?"Local":"本地证据包"}</div>
    <input id="bundle" type="file" onChange={async e=>{
      const o=JSON.parse(await e.target.files[0].text());
      error(o.version!==1);
      if(o.version===1)load(o);
    }}/>
    {problem && <span id="problem">version</span>}
    {data && <>
      {["files","logs","screens"].map(k=><button id={k} key={k} onClick={()=>switchTab(k)}>{k}</button>)}
      {tab==="files" && <>
        {data.files.map(f=><button key={f.path} data-path={f.path} onClick={()=>pick(f)}>{f.path}</button>)}
        <button id="inline">Inline</button>
        <div id="diff" tabIndex={0} onKeyDown={e=>{if(e.key==="n")go(4);}}>
          {file?.after.split("\n").slice(0,30).map((s,i)=><div key={i} data-line={i+1} aria-current={i+1===line}>
            {s.split(" ").map((w,j)=><mark key={j}>{w}</mark>)}<input data-note={i+1} onChange={e=>add(e.target.value)}/>
          </div>)}
        </div>
        <button id="notes" onClick={()=>save(JSON.stringify([{path:file.path,line,text:note}]))}>Notes</button>
      </>}
      {tab==="logs" && <>
        <select id="speed" onChange={e=>setSpeed(Number(e.target.value))}><option>1</option><option>2</option></select>
        <button id="play" onClick={()=>play(!playing)}>Play</button>
        <input id="seek" type="range" min="0" max="1000000" value={ms} onChange={e=>seek(Number(e.target.value))}/>
        <button id="nextError" onClick={()=>seek(rows.find(r=>r.level==="error" && r.timeMs>ms).timeMs)}>Next</button>
        <select id="level" value={level} onChange={e=>filter(e.target.value)}><option></option><option>error</option></select>
        <input id="query" value={query} onChange={e=>search(e.target.value)}/>
        <div id="rows">{rows.slice(next,next+30).map(r=><div key={r.timeMs} data-time={r.timeMs}>{r.text}</div>)}</div>
        <button id="csv" onClick={()=>save(["timeMs,source,level,text",...rows.map(r=>[r.timeMs,r.source,r.level,'"'+r.text.replaceAll('"','""')+'"'].join(","))].join("\n"))}>CSV</button>
      </>}
      {tab==="screens" && <>
        <select id="screen" onChange={e=>screen(e.target.value)}>{data.screens.map(s=><option key={s.name}>{s.name}</option>)}</select>
        {name!=="home" && <div id="warning">{name}</div>}
        <input id="threshold" type="number" onChange={e=>threshold(Number(e.target.value))}/>
        <output id="ratio">{result}%</output>
        <canvas id="image" width="8" height="8" style={{width:160,height:160}} ref={canvas} onMouseUp={e=>skip(Math.round(e.nativeEvent.offsetX/20))}/>
        <button id="png" onClick={()=>canvas.current.toBlob(save)}>PNG</button>
      </>}
    </>}
  </>;
}
