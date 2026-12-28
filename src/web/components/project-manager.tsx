import { useRemovalNotice } from "./toast";
import { useState, useRef, useEffect, useLayoutEffect, type ReactNode } from "react";
import { subscribeHoverIntent, type HoverIntentMode } from "../hover-intent";
import { createPortal } from "react-dom";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, ChevronUp, Folder, FolderOpen, Plus, Search, ExternalLink, Square, Play, MoreHorizontal, Trash2, Info, X, RefreshCw, LoaderCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, serviceApi } from "../api";
import { currentProjectId, projectOpenLink, projectsKey, serviceClient } from "../project-context";
import type { ProjectDirectories, ProjectSummary } from "../../shared/projects";
import { useI18n, type Locale } from "../i18n";
import { projectMessages as m } from "../i18n/projects.messages";
import { presentError } from "../presentation";
import { useUI } from "../state";
import { Button, DialogHeader, DialogCloseButton, cn, isComposingKey, restoreDialogFocus } from "./ui";
import "./project-manager.css";

function refreshProjects() {
  void serviceClient.invalidateQueries({ queryKey: projectsKey });
  void serviceClient.invalidateQueries({ queryKey: ["project-status"] });
}
export function allowProjectNavigation(message: string) {
  return !Object.values(useUI.getState().files).some(files => files.length) || window.confirm(message);
}

export function presentProjectError(locale: Locale, project: ProjectSummary) {
  return project.error ? presentError(locale,new ApiError(409,project.error,project.errorCode)) : "";
}

export function ProjectPreparationNotice({ project }: { project: ProjectSummary }) {
  const { t, locale } = useI18n();
  if (!project.preparation.length && !project.error) return null;
  return <div className="project-prepare-notice" role="status"><Info size={15} aria-hidden="true" /><span>
    {project.preparation.length > 0 && <>{t(m, "prep")}：{project.preparation.map(item => t(m, item)).join("；")}</>}
    {project.error && <> {presentProjectError(locale,project)}</>}
  </span></div>;
}

function AddProject({ home = false }: { home?: boolean }) {
  const { t, locale } = useI18n();
  const pathInput = useRef<HTMLInputElement>(null), retryFocus = useRef(false);
  const [open, setOpen] = useState(false), [path, setPath] = useState(""), [directory, setDirectory] = useState<string | undefined>(),
    [pending, setPending] = useState(false), [error, setError] = useState<unknown>(null);
  const writing = useRef(false);
  const list = useQuery({
    queryKey:["project-directories", directory],
    queryFn:({signal})=>serviceApi<ProjectDirectories>("/api/project-directories"+(directory ? "?path="+encodeURIComponent(directory) : ""),undefined,{signal}),
    enabled:open, retry:false,
  }, serviceClient);
  useLayoutEffect(()=>{
    if(list.error || !retryFocus.current)return;
    retryFocus.current=false;
    restoreDialogFocus(pathInput.current);
  },[list.error]);
  const choose=(next:string)=>{setDirectory(next);setPath(next);setError(null)};
  const browsePath=path.trim();
  const browsing=directory===browsePath&&list.isFetching;
  const browse=()=>{
    if(!browsePath||writing.current||browsing)return;
    if(directory===browsePath)void list.refetch({cancelRefetch:false});
    else choose(browsePath);
  };
  const add=async()=>{
    if(!path.trim() || writing.current || (currentProjectId && !allowProjectNavigation(t(m,"discardAttachments"))))return;
    writing.current=true;setPending(true);setError(null);
    try{
      const project=await serviceApi<ProjectSummary>("/api/projects",{path:path.trim()});
      refreshProjects();
      window.location.assign(projectOpenLink(project.id));
    }catch(error){setError(error);writing.current=false;setPending(false)}
  };
  return <Dialog.Root open={open} onOpenChange={next=>{if(!writing.current){setOpen(next);if(next){setPath("");setDirectory(undefined);setError(null)}}}}>
    <Dialog.Trigger asChild><Button variant="primary" size={home?"icon":"default"} aria-label={home?t(m,"homeAdd"):undefined} data-tooltip={home?t(m,"homeAdd"):undefined}><Plus size={15} aria-hidden="true" />{!home&&t(m,"add")}</Button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="project-modal-overlay project-nested-overlay" />
      <Dialog.Content className="project-modal project-add-dialog" onEscapeKeyDown={e=>{if(writing.current||isComposingKey(e))e.preventDefault()}} onPointerDownOutside={e=>{if(writing.current)e.preventDefault()}}>
        <DialogHeader title={<Dialog.Title>{t(m,"addTitle")}</Dialog.Title>}>
          <Dialog.Close asChild><DialogCloseButton label={t(m,"close")} disabled={pending}/></Dialog.Close>
        </DialogHeader>
        <Dialog.Description className="project-modal-help">{t(m,"addHelp")}</Dialog.Description>
        <form className="project-add-form" onKeyDown={e=>{if(e.key==="Enter"&&isComposingKey(e.nativeEvent))e.preventDefault()}} onSubmit={e=>{e.preventDefault();void add()}}>
          <label htmlFor="project-directory">{t(m,"directory")}</label>
          <div className="project-path-field"><input id="project-directory" ref={pathInput} value={path} onChange={e=>{setPath(e.target.value);setError(null)}} autoComplete="off" disabled={pending}/>
            <Button type="button" size="icon" aria-label={t(m,"browse")} data-tooltip={t(m,"browse")} aria-busy={browsing}
              aria-disabled={browsing||undefined} disabled={!browsePath||pending} onClick={browse}>
              {browsing?<LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true"/>:<FolderOpen size={16} aria-hidden="true"/>}
            </Button></div>
          <section className="project-directories" aria-label={t(m,"directoryList")}>
            <div className="project-directory-location"><FolderOpen size={16} aria-hidden="true"/><span title={list.data?.path}>{list.data?.path ?? directory}</span>
              <Button type="button" size="icon" aria-label={t(m,"parent")} data-tooltip={t(m,"parent")} disabled={!list.data?.parent||pending} onClick={()=>choose(list.data!.parent!)}><ChevronUp size={16} aria-hidden="true"/></Button>
            </div>
            {(list.isPending || list.data) && <div className="project-directory-entries">
              {list.isPending && <p className="project-empty" role="status">{t(m,"loading")}</p>}
              {list.data?.entries.map(entry=><button type="button" key={entry.path} onClick={()=>choose(entry.path)} disabled={pending}><Folder size={15} aria-hidden="true"/><span>{entry.name}</span></button>)}
              {list.data && !list.data.entries.length && !list.error && <p className="project-empty">{t(m,"emptyDirectories")}</p>}
              {list.data?.limited && <p className="project-empty">{t(m,"limitedDirectories")}</p>}
            </div>}
            {list.error && <div className="project-read-error"><span role="alert">{t(m,"directoryFailed")}：{presentError(locale,list.error)}</span>
              <Button type="button" size="icon" aria-label={t(m,"retry")} data-tooltip={t(m,"retry")} aria-disabled={pending||list.isFetching}
                onFocus={()=>{retryFocus.current=true}} onBlur={()=>{retryFocus.current=false}}
                onClick={()=>{if(!writing.current&&!list.isFetching)void list.refetch({cancelRefetch:false})}}><RefreshCw size={16} className={list.isFetching?"motion-safe:animate-spin":undefined} aria-hidden="true"/></Button></div>}
          </section>
          {!!error && <p className="project-error" role="alert">{presentError(locale,error)}</p>}
          <div className="project-modal-actions"><Dialog.Close asChild><Button type="button" size="default" variant="outline" disabled={pending}>{t(m,"cancel")}</Button></Dialog.Close>
            <Button type="submit" size="default" variant="primary" disabled={!path.trim()||pending}>{pending?t(m,"starting"):t(m,"addOpen")}</Button></div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

type Confirmation = { kind: "stop" | "remove"; project: ProjectSummary };

function ProjectPathDetails({project,error}:{project:ProjectSummary;error:unknown}) {
  const {t,locale}=useI18n();
  return <><div className="project-row-path" title={project.path}>{project.path}</div>
    {project.preparation.length>0&&<p className="project-row-warning">{t(m,"prep")} · {project.preparation.map(item=>t(m,item)).join(" · ")}</p>}
    {project.error&&<p className="project-row-warning">{presentProjectError(locale,project)}</p>}
    {!!error&&<p className="project-error" role="alert">{presentError(locale,error)}</p>}</>;
}

export function ProjectManagerContent({ dialog=false,onClose,notice }: {dialog?:boolean;onClose?:()=>void;notice?:ReactNode}) {
  const { t,locale }=useI18n();
  const removedNotice = useRemovalNotice();
  const list=useQuery({queryKey:projectsKey,queryFn:({signal})=>serviceApi<ProjectSummary[]>("/api/projects",undefined,{signal}),
    refetchInterval:1500,retry:false},serviceClient);
  const [search,setSearch]=useState(""),[pending,setPending]=useState<string|null>(null),
    [confirm,setConfirm]=useState<Confirmation|null>(null),[error,setError]=useState<{id:string;value:unknown}|null>(null);
  const panel=useRef<HTMLElement>(null), opener=useRef<HTMLElement|null>(null), searchInput=useRef<HTMLInputElement>(null);
  const writing=useRef(false), removedNeighbor=useRef<HTMLElement|null>(null);
  const retryFocused=useRef(false), menuDecision=useRef(false);
  useLayoutEffect(()=>{
    if(list.error || !retryFocused.current)return;
    retryFocused.current=false;
    restoreDialogFocus(searchInput.current);
  },[list.error]);
  const projects=list.data??[], taskTotal=projects.reduce((sum,p)=>sum+(p.activeTasks??0),0), visible=projects.filter(p=>`${p.name}\n${p.path}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const act=async(project:ProjectSummary, action:"start"|"stop"|"remove",confirmed=false)=>{
    if(writing.current)return false;
    writing.current=true;setPending(project.id);setError(null);
    const trigger=opener.current;
    try{
      const updated=await serviceApi<ProjectSummary | undefined>("/api/projects/"+project.id+"/"+action,action==="start"?{}:{confirmed});
      await serviceClient.cancelQueries({queryKey:projectsKey});
      if(action==="remove"){
        const rows=Array.from(panel.current?.querySelectorAll<HTMLElement>("[data-project-id]")??[]);
        const index=rows.findIndex(row=>row.dataset.projectId===project.id);
        const adjacent=index<0?null:rows[index+1]??rows[index-1];
        removedNeighbor.current=adjacent?.querySelector(".project-row-actions .btn")??null;
        opener.current=null;
        removedNotice(project.name, "removed");
        serviceClient.setQueryData<ProjectSummary[]>(projectsKey,rows=>rows?.filter(row=>row.id!==project.id));
      }else if(updated){
        serviceClient.setQueryData<ProjectSummary[]>(projectsKey,rows=>rows?.map(row=>row.id===project.id?updated:row));
      }
      setConfirm(null);refreshProjects();
      return true;
    } catch(value){
      if(value instanceof ApiError && value.code==="PROJECT_STOP_CONFIRMATION_REQUIRED"){
        const current=await serviceApi<ProjectSummary>("/api/projects/"+project.id).catch(()=>project);
        if(confirmed || document.activeElement===trigger || document.activeElement===document.body) setConfirm({kind:"stop",project:current});
        else setError({id:project.id,value});
      } else {setError({id:project.id,value});setConfirm(null)}
      refreshProjects();
      return false;
    }finally{writing.current=false;setPending(null)}
  };
  const stop=(project:ProjectSummary)=>{if(project.active)setConfirm({kind:"stop",project});else void act(project,"stop")};
  const removal=(project:ProjectSummary)=>{if(!writing.current)setConfirm({kind:"remove",project})};
  return <section ref={panel} className={cn("project-manager-content",dialog&&"inside-dialog")}>
    {notice}
    <div className="home-project-toolbar"><div className="home-project-heading"><h1>{t(m,"projectsTitle")}</h1>{list.data&&<span>({projects.length})</span>}</div>{list.data&&<div className="home-project-summary"><span>{t(m,"homeRunning",{count:projects.filter(p=>p.status==="running").length})}</span><span>{taskTotal?t(m,taskTotal===1?"homeTaskOne":"homeTaskSummary",{count:taskTotal}):t(m,"homeNoTasks")}</span></div>}<div className="home-project-tools"><div className="search-field project-search"><Search size={15} aria-hidden="true"/><input ref={searchInput} type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={t(m,"homeSearch")} aria-label={t(m,"homeSearch")}/>{search&&<Button type="button" size="icon" className="home-clear" aria-label={t(m,"clearSearch")} data-tooltip={t(m,"clearSearch")} onClick={()=>{setSearch("");searchInput.current?.focus()}}><X size={14} aria-hidden="true"/></Button>}</div><AddProject home/></div></div>
    {list.isPending && <p className="project-empty" role="status">{t(m,"loading")}</p>}
    {list.data && <div className="project-table">
      <div className="project-table-heading"><span>{t(m,dialog?"nameAndPath":"homeName")}</span>{!dialog&&<span>{t(m,"homePath")}</span>}<span>{t(m,"homeStatus")}</span><span>{t(m,"homeTasks")}</span><span>{t(m,"actions")}</span></div>
      {visible.map(project=>{
        const busy=pending===project.id||project.status==="starting"||project.status==="stopping";
        const isCurrent=project.id===currentProjectId, running=project.status==="running";
        return <div className="project-table-row" key={project.id} data-project-id={project.id}>
          <div className="project-row-identity">
            <div className="project-row-name"><strong>{project.name}</strong>{isCurrent&&<span className="project-current-tag">{t(m,"current")}</span>}</div>
            {dialog&&<div className="project-dialog-path"><ProjectPathDetails project={project} error={error?.id===project.id?error.value:null}/></div>}
          </div>
          {!dialog&&<div className="home-path-group"><ProjectPathDetails project={project} error={error?.id===project.id?error.value:null}/></div>}
          <span className={cn("project-state",project.status)}><i/>{t(m,running?"homeRunningStatus":project.status)}</span>
          <span className="project-task-count">{<><span aria-hidden="true"><span className="home-task-short">{project.activeTasks??"—"}</span><span className="home-task-full">{project.activeTasks===null?t(m,"homeTaskUnknown"):t(m,project.activeTasks===1?"homeTaskOne":"homeTaskCount",{count:project.activeTasks})}</span></span><span className="sr-only">{project.activeTasks===null?t(m,"taskUnavailable"):t(m,project.activeTasks===1?"homeTaskOne":"homeTaskCount",{count:project.activeTasks})}</span></>}</span>
          <div className="project-row-actions">
            {dialog && isCurrent ? <Button size="icon" aria-label={t(m,"homeOpen")} data-tooltip={t(m,"homeOpen")} aria-disabled={busy||!!pending} onClick={event=>{
              if(busy||writing.current)return;
              const trigger=event.currentTarget;
              opener.current=trigger;
              void act(project,"start").then(ok=>{if(ok&&trigger.isConnected&&document.activeElement===trigger)onClose?.()});
            }}><FolderOpen size={17} aria-hidden="true"/></Button> :
              <Button asChild size="icon" data-tooltip={t(m,"homeOpen")}><a href={projectOpenLink(project.id)} aria-label={t(m,"homeOpen")} onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!allowProjectNavigation(t(m,"discardAttachments")))e.preventDefault()}}><FolderOpen size={17} aria-hidden="true"/></a></Button>}
            <Button asChild size="icon" data-tooltip={t(m,"newTab")}><a href={projectOpenLink(project.id)} target="_blank" rel="noopener" aria-label={t(m,"newTab")}><ExternalLink size={15}/></a></Button>
            <Button size="icon" aria-disabled={busy||!!pending} aria-label={t(m,running?"homeStop":"homeStart")} data-tooltip={t(m,running?"homeStop":"homeStart")} onClick={e=>{
              if(busy||writing.current)return;
              opener.current=e.currentTarget;if(running)stop(project);else void act(project,"start");
            }}>
              {busy?<LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true"/>:running?<Square size={15} aria-hidden="true"/>:<Play size={15} aria-hidden="true"/>}
            </Button>
            <Menu.Root><Menu.Trigger asChild><Button size="icon" disabled={busy||!!pending} aria-label={t(m,"homeMore")} data-tooltip={t(m,"homeMore")} onFocus={e=>{opener.current=e.currentTarget}} onPointerDown={e=>{opener.current=e.currentTarget}}><MoreHorizontal size={16} aria-hidden="true"/></Button></Menu.Trigger>
              <Menu.Portal><Menu.Content className="project-context-menu" align="end" sideOffset={5}
                onPointerMoveCapture={event=>{if(event.pointerType === "mouse") event.currentTarget.dataset.inputMode="pointer"}}
                onKeyDownCapture={event=>{event.currentTarget.dataset.inputMode="keyboard"}}
                onCloseAutoFocus={event=>{
                if(menuDecision.current){menuDecision.current=false;event.preventDefault()}
              }}>
                <Menu.Item onSelect={()=>{if(!writing.current){menuDecision.current=true;removal(project)}}}><Trash2 size={14} aria-hidden="true"/>{t(m,dialog?"remove":"homeRemove")}</Menu.Item>
              </Menu.Content></Menu.Portal></Menu.Root>
          </div>
        </div>
      })}
      {!visible.length&&(!list.error||projects.length>0)&&<p className="project-empty">{t(m,dialog?(projects.length?"noMatches":"empty"):(projects.length?"homeNoMatches":"homeEmpty"),{search:search.trim()})}</p>}
    </div>}
    {list.error && <div className="project-read-error"><div role="alert"><span>{t(m,list.data?"refreshFailed":"readingFailed")}</span>：{presentError(locale,list.error)}</div>
      <Button type="button" size="icon" aria-label={t(m,"retry")} data-tooltip={t(m,"retry")} aria-disabled={list.isFetching}
        onFocus={()=>{retryFocused.current=true}} onBlur={()=>{retryFocused.current=false}}
        onClick={()=>{if(!list.isFetching)void list.refetch({cancelRefetch:false})}}><RefreshCw size={16} className={list.isFetching?"motion-safe:animate-spin":undefined} aria-hidden="true"/></Button></div>}
    <p className="project-manager-footnote"><Info size={14} aria-hidden="true"/>{t(m,"independent")}</p>
    <Dialog.Root open={!!confirm} onOpenChange={v=>{if(!v&&!writing.current)setConfirm(null)}}>
      <Dialog.Portal><Dialog.Overlay className="project-modal-overlay project-nested-overlay"/>
        <Dialog.Content className="project-modal project-confirm-dialog" onEscapeKeyDown={e=>{if(writing.current||isComposingKey(e))e.preventDefault()}} onPointerDownOutside={e=>{if(writing.current)e.preventDefault()}} onCloseAutoFocus={e=>{
          e.preventDefault();
          [opener.current,removedNeighbor.current,searchInput.current].some(restoreDialogFocus);
          removedNeighbor.current=null;
        }}>
          {confirm&&<><DialogHeader title={<Dialog.Title>{t(m,confirm.kind==="stop"?(dialog?"stopTitle":"homeStopTitle"):(dialog?"removeTitle":"homeRemoveTitle"))}</Dialog.Title>}>
            <Dialog.Close asChild><DialogCloseButton label={t(m,"close")} disabled={!!pending}/></Dialog.Close></DialogHeader>
            <div className="project-confirm-body"><strong>{confirm.project.name}</strong><p className="project-row-path">{confirm.project.path}</p>
              <Dialog.Description>{t(m,confirm.kind==="stop"?(dialog?"stopEffect":"homeStopEffect"):confirm.project.status==="running"?(dialog?"stopFirst":"homeStopFirst"):"removeEffect")}</Dialog.Description>
              <div className="project-modal-actions decision-actions"><Dialog.Close asChild><Button autoFocus type="button" variant="outline" size="default" disabled={!!pending}>{t(m,"cancel")}</Button></Dialog.Close>
                <Button variant="primary" size="default" data-danger="true" aria-disabled={!!pending} onClick={()=>{
                  if(writing.current)return;
                  if(confirm.kind==="remove" && confirm.project.status==="running"){setConfirm({kind:"stop",project:confirm.project});return}
                  void act(confirm.project,confirm.kind,true);
                }}>{pending ? t(m,confirm.kind==="stop"?"stopping":"removing") : t(m,confirm.kind==="stop"||confirm.project.status==="running"?(dialog?"stop":"homeStop"):(dialog?"remove":"homeRemove"))}</Button></div>
            </div></>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </section>;
}

export function ProjectSwitcher({name,path}:{name:string;path?:string}) {
  const { t }=useI18n();
  const [open,setOpen]=useState(false);
  const [tip,setTip]=useState<{text:string;left:number;top:number;below:boolean;alignLeft:boolean;mode:HoverIntentMode}|null>(null);
  const [dialog,setDialog]=useState<HTMLDivElement|null>(null);
  const showTip=(target:HTMLElement, mode:HoverIntentMode)=>{
    if(target.matches(':disabled,[aria-disabled="true"],[data-state="open"]')) return;
    const rect=target.getBoundingClientRect();
    const below=rect.top<45, alignLeft=rect.right<228;
    const left=alignLeft ? Math.max(8,Math.min(window.innerWidth-228,rect.left)) : Math.min(window.innerWidth-8,rect.right);
    setTip({text:target.dataset.tooltip!,left,top:below?rect.bottom:rect.top,below,alignLeft,mode});
  };
  useEffect(()=>{
    if(!open || !dialog)return;
    const subscriptions=new Map<HTMLElement,()=>void>();
    const sync=()=>{
      for(const [target,unsubscribe] of subscriptions) if(!dialog.contains(target)){unsubscribe();subscriptions.delete(target)}
      dialog.querySelectorAll<HTMLElement>("[data-tooltip]").forEach(target=>{
        if(!subscriptions.has(target)) subscriptions.set(target,subscribeHoverIntent(target,mode=>{if(mode)showTip(target,mode);else setTip(null)}));
      });
    };
    sync();
    const observer=new MutationObserver(sync);
    observer.observe(dialog,{childList:true,subtree:true});
    return ()=>{observer.disconnect();subscriptions.forEach(unsubscribe=>unsubscribe())};
  },[open,dialog]);
  return <Dialog.Root open={open} onOpenChange={next=>{setOpen(next);setTip(null)}}>
    <Dialog.Trigger asChild><button type="button" className="current-project project-switcher" title={path??name} aria-label={t(m,"openPanel")+" · "+name}>
      <Folder size={13} aria-hidden="true"/><span>{name}</span><ChevronDown size={13} aria-hidden="true"/>
    </button></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="project-modal-overlay"/><Dialog.Content ref={setDialog} className="project-modal project-manager-dialog" onScrollCapture={()=>setTip(null)}>
      <DialogHeader title={<Dialog.Title>{t(m,"title")}</Dialog.Title>}><Dialog.Close asChild><DialogCloseButton label={t(m,"close")} title="" data-tooltip={t(m,"close")}/></Dialog.Close></DialogHeader>
      <Dialog.Description className="sr-only">{t(m,"description")}</Dialog.Description>
      <ProjectManagerContent dialog onClose={()=>setOpen(false)}/>
    </Dialog.Content></Dialog.Portal>
    {open&&tip&&createPortal(<div className="project-switcher-tip" data-hover-tip-mode={tip.mode} aria-hidden="true" style={{left:tip.left,top:tip.top,transform:`translate(${tip.alignLeft ? '0' : '-100%'}, ${tip.below ? '5px' : 'calc(-100% - 5px)'})`}}>{tip.text}</div>,document.body)}
  </Dialog.Root>;
}
