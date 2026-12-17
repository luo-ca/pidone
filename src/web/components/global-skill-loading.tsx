import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { ApiError, serviceApi } from "../api";
import { useI18n } from "../i18n";
import { globalSkillLoadingMessages as m } from "../i18n/global-skill-loading.messages";
import type { DiscoveredSkillsView, GlobalSkillLoadResult, SkillSource } from "../../shared/agent-resources";
export type { GlobalSkillLoadResult } from "../../shared/agent-resources";
import { Button, Select } from "./ui";
import "./global-skill-loading.css";

type View = DiscoveredSkillsView;
const sources: { id: SkillSource; label: string }[] = [{ id: "claude", label: "Claude" }, { id: "codex", label: "Codex" }, { id: "shared", label: "Shared (.agents)" }, { id: "universal", label: "Universal" }];

export function GlobalSkillLoading({ mode, onCancel, onSaved }: { mode: "firstRun" | "settings"; onCancel(): void; onSaved(result: GlobalSkillLoadResult): void }) {
  const { t } = useI18n();
  const [view, setView] = useState<View | null>(null), [draft, setDraft] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState(""), [source, setSource] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(true), [error, setError] = useState(false);
  const [revision, setRevision] = useState<number | null>(null), [conflicted, setConflicted] = useState(false);
  const bulk = useRef<HTMLInputElement>(null);
  const read = async () => {
    const result = await serviceApi<View>("/api/skills/discovered");
    setView(result);
    if (revision === null) { setDraft(new Set(result.loadedIds)); setRevision(result.revision); }
    else if (result.revision !== revision) setConflicted(true);
  };
  useEffect(() => { let active = true; void serviceApi<View>("/api/skills/discovered").then(result => { if (active) { setView(result); setDraft(new Set(result.loadedIds)); setRevision(result.revision); } }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setBusy(false); }); return () => { active = false; }; }, []);
  const filtered = useMemo(() => (view?.skills ?? []).filter(skill => (!source || skill.sources.includes(source as SkillSource)) && [skill.name, skill.directory, skill.description, ...skill.sources].join(" ").toLowerCase().includes(search.trim().toLowerCase())), [view, search, source]);
  const selectable = filtered.filter(skill => skill.available && (mode === "settings" || !view?.loadedIds.includes(skill.id)));
  const picked = selectable.filter(skill => draft.has(skill.id)).length;
  useEffect(() => { if (bulk.current) bulk.current.indeterminate = picked > 0 && picked < selectable.length; }, [picked, selectable.length]);
  const removed = view?.loadedIds.filter(id => !draft.has(id)).length ?? 0;
  const changed = !!view && (removed > 0 || [...draft].some(id => !view.loadedIds.includes(id)));
  const validSelected = view?.skills.some(skill => skill.available && draft.has(skill.id)) ?? false;
  const scan = async () => { setBusy(true); setError(false); try { await serviceApi("/api/skills/refresh", {}); await read(); } catch { setError(true); } finally { setBusy(false); } };
  const save = async () => { if (!view || revision === null || busy || conflicted) return; setBusy(true); setError(false); try { const ids = mode === "firstRun" ? [...new Set([...view.loadedIds, ...draft])] : [...draft]; const result = await serviceApi<GlobalSkillLoadResult>("/api/skills/discovered", { ids, expectedRevision: revision }); onSaved(result); } catch (cause) { if (cause instanceof ApiError && cause.status === 409) { setConflicted(true); try { setView(await serviceApi<View>("/api/skills/discovered")); } catch { setError(true); } } else setError(true); } finally { setBusy(false); } };
  return <div className="global-skill-loading">
    <div className="gsl-heading"><h2>{t(m, mode === "firstRun" ? "title" : "manage")}</h2><Button type="button" variant="outline" size="small" disabled={busy} onClick={() => void scan()}><RefreshCw size={14}/>{t(m, "scan")}</Button></div>
    <p>{t(m, mode === "firstRun" ? "intro" : "manageIntro")}</p>
    <div className="gsl-filters"><input type="search" aria-label={t(m, "search")} placeholder={t(m, "search")} value={search} onChange={e => setSearch(e.target.value)}/><Select aria-label={t(m, "source")} value={source} onChange={e => setSource(e.target.value)}><option value="">{t(m, "allSources")}</option>{sources.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></div>
    <div className="gsl-summary"><label><input ref={bulk} type="checkbox" checked={selectable.length > 0 && picked === selectable.length} disabled={!selectable.length || busy} onChange={e => setDraft(current => { const next = new Set(current); selectable.forEach(skill => e.target.checked ? next.add(skill.id) : next.delete(skill.id)); return next; })}/>{t(m, "all")}</label><span>{t(m, "found", { count: view?.skills.filter(skill => skill.available).length ?? 0 })}</span></div>
    <div className="gsl-list">{!view && !error ? <p role="status">{t(m, "loading")}</p> : filtered.length === 0 ? <p>{t(m, view?.scanStatus === "failed" || error ? "failed" : view?.skills.length ? "noMatch" : "empty")}</p> : filtered.map(skill => <div className="gsl-row" key={skill.id}><label><input type="checkbox" checked={draft.has(skill.id)} disabled={busy || (mode === "firstRun" && (!!view?.loadedIds.includes(skill.id) || !skill.available)) || (!skill.available && !draft.has(skill.id) && !view?.loadedIds.includes(skill.id))} onChange={e => setDraft(current => { const next = new Set(current); e.target.checked ? next.add(skill.id) : next.delete(skill.id); return next; })}/><span><strong>{skill.name}</strong><small>{skill.description}</small></span><span className="gsl-origin">{skill.sources.map(s => sources.find(x => x.id === s)?.label ?? s).join(" + ")}{view?.loadedIds.includes(skill.id) && <small>{t(m, "loaded")}</small>}{!skill.available && <small>{t(m, "unavailable")}</small>}</span></label><button type="button" aria-label={t(m, "path", { name: skill.name })} aria-expanded={expanded.has(skill.id)} onClick={() => setExpanded(current => { const next = new Set(current); next.has(skill.id) ? next.delete(skill.id) : next.add(skill.id); return next; })}><ChevronRight size={16}/></button>{expanded.has(skill.id) && <div className="gsl-path">{skill.directory}</div>}</div>)}</div>
    {conflicted && <p role="alert">{t(m, "conflict")} <button type="button" disabled={busy || !view || error} onClick={() => { if (view) { setRevision(view.revision); setConflicted(false); if (mode === "firstRun") setDraft(current => new Set([...current, ...view.loadedIds])); } }}>{t(m, "reviewed")}</button></p>}{view?.scanStatus === "failed" && filtered.length > 0 && <p role="alert">{t(m, "failed")}</p>}{view?.scanStatus === "partial" && <p role="status">{t(m, "partial")}</p>}{error && <p role="alert">{t(m, "error")}</p>}{mode === "settings" && removed > 0 && <p className="gsl-warning">{t(m, "removed", { count: removed })}</p>}
    <footer><span aria-live="polite">{t(m, "selected", { count: draft.size })}</span><Button type="button" variant="ghost" size="small" data-skills-back={mode === "settings" ? "" : undefined} disabled={busy} onClick={onCancel}>{t(m, mode === "firstRun" ? "later" : "cancel")}</Button><Button type="button" variant="primary" size="small" disabled={busy || !view || conflicted || (mode === "firstRun" ? !validSelected : !changed)} onClick={() => void save()}>{t(m, busy ? "saving" : mode === "firstRun" ? "load" : "save")}</Button></footer>
  </div>;
}
