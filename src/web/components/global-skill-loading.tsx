import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, FilterX, LoaderCircle, RefreshCw, Save, Undo2 } from "lucide-react";
import { ApiError, serviceApi } from "../api";
import { useI18n } from "../i18n";
import { globalSkillLoadingMessages as m } from "../i18n/global-skill-loading.messages";
import { agentResourcesMessages as resources } from "../i18n/agent-resources.messages";
import type { DiscoveredSkillsView, GlobalSkillLoadResult, SkillSource } from "../../shared/agent-resources";
export type { GlobalSkillLoadResult } from "../../shared/agent-resources";
import { Button, Select, cn } from "./ui";
import { SkillIcon, SkillsSearch } from "./skills-settings-controls";
import "./global-skill-loading.css";

type View = DiscoveredSkillsView;
const sources: { id: SkillSource; label: string }[] = [{ id: "claude", label: "Claude" }, { id: "codex", label: "Codex" }, { id: "shared", label: "Shared (.agents)" }, { id: "universal", label: "Universal" }];

export function GlobalSkillLoading({ mode, onCancel, onSaved }: { mode: "firstRun" | "settings"; onCancel(): void; onSaved(result: GlobalSkillLoadResult): void | Promise<void> }) {
  const { t } = useI18n();
  const settings = mode === "settings";
  const [view, setView] = useState<View | null>(null), [draft, setDraft] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState(""), [source, setSource] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [operation, setOperation] = useState<"read" | "scan" | "save" | null>("read"), [error, setError] = useState(false);
  const pending = useRef(true);
  const busy = operation !== null;
  const start = (next: "scan" | "save") => {
    if (pending.current) return false;
    pending.current = true; setOperation(next); setError(false);
    return true;
  };
  const finish = () => { pending.current = false; setOperation(null); };
  const [revision, setRevision] = useState<number | null>(null), [conflicted, setConflicted] = useState(false);
  const [needsRead, setNeedsRead] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const bulk = useRef<HTMLInputElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const read = async () => {
    const result = await serviceApi<View>("/api/skills/discovered");
    setView(result); setNeedsRead(false);
    if (revision === null) { setDraft(new Set(result.loadedIds)); setRevision(result.revision); }
    else if (result.revision !== revision) setConflicted(true);
    return result;
  };
  useEffect(() => { let active = true; void serviceApi<View>("/api/skills/discovered").then(result => { if (active) { setView(result); setDraft(new Set(result.loadedIds)); setRevision(result.revision); } }).catch(() => { if (active) setError(true); }).finally(() => { if (active) finish(); }); return () => { active = false; }; }, []);
  const filtered = useMemo(() => (view?.skills ?? []).filter(skill => (!source || skill.sources.includes(source as SkillSource)) && [skill.name, skill.directory, skill.description, ...skill.sources].join(" ").toLowerCase().includes(search.trim().toLowerCase())), [view, search, source]);
  const loaded = new Set(view?.loadedIds);
  const selectable = filtered.filter(skill => skill.available && (settings || !loaded.has(skill.id)));
  const picked = selectable.filter(skill => draft.has(skill.id)).length;
  useEffect(() => { if (bulk.current) bulk.current.indeterminate = picked > 0 && picked < selectable.length; }, [picked, selectable.length]);
  const removed = [...loaded].filter(id => !draft.has(id)).length;
  const added = [...draft].filter(id => !loaded.has(id)).length;
  const validSelected = view?.skills.some(skill => skill.available && !loaded.has(skill.id) && draft.has(skill.id)) ?? false;
  const updateDraft = (ids: string[], checked: boolean) => setDraft(current => {
    const next = new Set(current);
    ids.forEach(id => checked ? next.add(id) : next.delete(id));
    return next;
  });
  const scan = async () => {
    if (!start("scan")) return;
    try { await serviceApi("/api/skills/refresh", {}); await read(); }
    catch { setError(true); }
    finally { finish(); }
  };
  const save = async () => {
    if (!view || revision === null || saveDisabled || !start("save")) return;
    try {
      const ids = settings ? [...draft] : [...new Set([...loaded, ...draft])];
      const result = await serviceApi<GlobalSkillLoadResult>("/api/skills/discovered", { ids, expectedRevision: revision });
      if (!settings) {
        // The user can still return here after a save completed on the model tab.
        setView(result); setDraft(new Set(result.loadedIds)); setRevision(result.revision);
      }
      await onSaved(result);
    } catch (cause) {
      const conflict = cause instanceof ApiError && cause.status === 409;
      const uncertain = !(cause instanceof ApiError) || cause.status >= 500;
      if (conflict || uncertain) {
        try {
          const current = await read();
          if (uncertain && current.revision === revision) setError(true);
          else { setConflicted(true); setUnconfirmed(uncertain); }
        } catch {
          setConflicted(true); setUnconfirmed(uncertain); setNeedsRead(true);
        }
      } else setError(true);
    } finally { finish(); }
  };
  const review = (trigger: HTMLButtonElement) => {
    if (!view || needsRead || pending.current) return;
    setRevision(view.revision); setConflicted(false); setUnconfirmed(false); setError(false);
    if (!settings) setDraft(current => new Set([...current, ...view.loadedIds]));
    if (document.activeElement === trigger || document.activeElement === document.body) searchField.current?.focus({ preventScroll: true });
  };
  const scrollToStart = () => { if (list.current) list.current.scrollTop = 0; };
  const chooseSource = <Select aria-label={t(m, "source")} value={source} onChange={event => { setSource(event.target.value); if (settings) scrollToStart(); }}>
    <option value="">{t(m, "allSources")}</option>{sources.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
  </Select>;
  const saveDisabled = busy || !view || conflicted || (settings ? added === 0 && removed === 0 : !validSelected);
  const noMatch = settings && !!view && filtered.length === 0 && !!(search || source);
  const scanButton = <SkillIcon label={t(m, operation === "scan" ? "scanning" : "scan")} aria-disabled={busy || undefined}
    aria-busy={operation === "scan"} onClick={() => void scan()}>
    {operation === "scan" ? <LoaderCircle size={16} aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
  </SkillIcon>;
  return <div className={cn("global-skill-loading", settings && "gsl-settings")}>
    {settings ? <>
      <header className="ar-page-header">
        <div className="ar-page-toolbar"><h3>{t(m, "manage")}</h3></div>
        <p className="ar-page-scope">{t(m, "manageIntro")}</p>
      </header>
      <div className="gsl-settings-toolbar">
        <SkillsSearch inputRef={searchField} autoFocus label={t(m, "search")} value={search} onChange={value => { setSearch(value); scrollToStart(); }} />
        {chooseSource}
        <div className="gsl-settings-actions">
          {scanButton}
          <SkillIcon label={t(resources, "backToSkillList")} data-skills-back disabled={busy} onClick={onCancel}><ArrowLeft size={16} aria-hidden="true" /></SkillIcon>
        </div>
      </div>
    </> : <>
      <div className="gsl-heading"><h2>{t(m, "title")}</h2>{scanButton}</div>
      <p>{t(m, "intro")}</p>
      <div className="gsl-filters"><input ref={searchField} type="search" aria-label={t(m, "search")} placeholder={t(m, "search")} value={search} onChange={e => setSearch(e.target.value)}/>{chooseSource}</div>
    </>}
    <div className="gsl-summary">
      <label><input ref={bulk} type="checkbox" checked={selectable.length > 0 && picked === selectable.length} disabled={!selectable.length || busy}
        onChange={event => updateDraft(selectable.map(skill => skill.id), event.target.checked)} />{t(m, "all")}</label>
      {view && <span aria-live={settings ? "polite" : undefined}>{settings ? t(m, "matched", { count: filtered.length, total: view.skills.length }) : t(m, "found", { count: view.skills.filter(skill => skill.available).length })}</span>}
    </div>
    <div className="gsl-list" ref={list}>
      {!view ? (!error && <p role="status">{t(m, operation === "scan" ? "scanning" : "loading")}</p>) : noMatch ? <div className="ar-list-empty">
        <strong>{t(m, "noMatch")}</strong>
        <SkillIcon label={t(resources, "clearSkillFilters")} onClick={() => { setSearch(""); setSource(""); scrollToStart(); searchField.current?.focus(); }}><FilterX size={16} aria-hidden="true" /></SkillIcon>
      </div> : filtered.length === 0 ? <p>{t(m, view?.scanStatus === "failed" || error ? "failed" : view?.skills.length ? "noMatch" : "empty")}</p> : filtered.map(skill => {
        const open = expanded.has(skill.id);
        const toggle = () => setExpanded(current => { const next = new Set(current); next.has(skill.id) ? next.delete(skill.id) : next.add(skill.id); return next; });
        return <div className={cn("gsl-row", settings && open && "is-expanded")} key={skill.id}>
          <label>
            <input type="checkbox" aria-label={settings ? skill.name : undefined} checked={draft.has(skill.id)}
              disabled={busy || (!settings && (loaded.has(skill.id) || !skill.available)) || (!skill.available && !draft.has(skill.id) && !loaded.has(skill.id))}
              onChange={event => updateDraft([skill.id], event.target.checked)} />
            <span><strong>{skill.name}</strong><small className="gsl-description">{skill.description}</small></span>
            <span className="gsl-origin">{skill.sources.map(s => sources.find(x => x.id === s)?.label ?? s).join(" + ")}
              {loaded.has(skill.id) && <small>{t(m, "loaded")}</small>}{!skill.available && <small>{t(m, "unavailable")}</small>}
            </span>
          </label>
          {settings ? <SkillIcon label={t(m, open ? "collapse" : "expand", { name: skill.name })} aria-expanded={open} onClick={toggle}><ChevronRight size={16} aria-hidden="true" /></SkillIcon>
            : <Button type="button" size="default" className="gsl-path-tool" aria-label={t(m, "path", { name: skill.name })} data-action-hint={t(m, open ? "hidePath" : "showPath")} aria-expanded={open} onClick={toggle}><ChevronRight size={16}/></Button>}
          {open && <div className="gsl-path">{skill.directory}</div>}
        </div>;
      })}
    </div>
    {conflicted && <p role="alert">{t(m, unconfirmed ? "unconfirmed" : "conflict")} <button type="button" className="gsl-review" disabled={busy || !view || needsRead} onClick={event => review(event.currentTarget)}>
      <Check size={14} aria-hidden="true" />{t(m, "reviewed")}
    </button></p>}
    {view?.scanStatus === "failed" && (filtered.length > 0 || noMatch) && <p role="alert">{t(m, "failed")}</p>}
    {view?.scanStatus === "partial" && <p role="status">{t(m, "partial")}</p>}
    {error && <p role="alert">{t(m, "error")}</p>}
    <footer>{settings ? <>
      <div className="gsl-counts" aria-live="polite">
        <span>{t(m, "selected", { count: draft.size })}</span>
        <span>{t(m, "added", { count: added })}</span>
        <span className={removed > 0 ? "gsl-removing" : undefined}>{t(m, "removed", { count: removed })}</span>
      </div>
      <SkillIcon label={t(m, "cancel")} disabled={busy} onClick={onCancel}><Undo2 size={16} aria-hidden="true" /></SkillIcon>
      <SkillIcon label={t(m, operation === "save" ? "saving" : "save")} variant="primary" disabled={saveDisabled && operation !== "save"} aria-disabled={operation === "save" || undefined} onClick={() => void save()}>
        {operation === "save" ? <LoaderCircle size={16} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
      </SkillIcon>
    </> : <>
      <span aria-live="polite">{t(m, "selected", { count: draft.size })}</span>
      <Button type="button" variant="ghost" size="small" disabled={busy} onClick={onCancel}>{t(m, "later")}</Button>
      <Button type="button" variant="primary" size="small" className="relative" disabled={saveDisabled && operation !== "save"}
        aria-disabled={operation === "save" || undefined} aria-busy={operation === "save"} aria-label={t(m, operation === "save" ? "loadingSelected" : "load")} onClick={() => void save()}>
        <span className={cn("mr-0!", operation === "save" && "invisible")} aria-hidden="true">{t(m, "load")}</span>
        {operation === "save" && <LoaderCircle size={14} className="absolute motion-safe:animate-spin" aria-hidden="true" />}
      </Button>
    </>}</footer>
  </div>;
}
