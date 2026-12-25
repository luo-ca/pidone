import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BookmarkPlus, Check, ChevronRight, Pencil, Plus, RotateCcw, Settings, SlidersHorizontal, Trash2, Undo2, X } from "lucide-react";
import { applyExecutionPreset, executionRoles, type ExecutionCandidates, type ExecutionModelOption, type ExecutionPreset, type ExecutionPresetFields, type ExecutionSkillOption, type ExecutionTeamSelection, type TaskExecutionTeamInput } from "../../shared/execution-presets";
import { api, ApiError } from "../api";
import { useI18n } from "../i18n";
import { executionPresetMessages as m } from "../i18n/execution-presets.messages";
import { teamMatrixMessages as matrix } from "../i18n/team-matrix.messages";
import { mcpRoleMessages } from "../i18n/mcp-role.messages";
import { mcpScopeKey, mcpToolCount, newCapabilityView } from "./mcp-role-selection";
import { useTaskMcpTeam } from "./task-mcp-team";
import { presentError } from "../presentation";
import { currentProjectId } from "../project-context";
import {
  complete, defaultsOf, ExecutionHandoffError, HandoffIcon, IssueList, issuesFor, Matrix, mergeKnown, modelLabel, PlanColumns, PlanRow,
  postExecutionHandoff, presetChoice, PresetDetails, PresetForm, presetPath, presetsKey, roleName, sameChoice, sameModel, TeamRoles,
  type Choice, type IssueReport, type PresetFormTarget,
} from "./execution-presets";
import { Button, useNativeSelectEscape } from "./ui";

interface SavedTeam { team: ExecutionTeamSelection | null }
type Source = "task" | "default" | ExecutionPreset;
interface Draft { source: Source; base: Choice; current: Choice }
type Page = "plans" | "adjust" | "library" | "form";
type ApplyGroup = "plan" | "mcp";
interface FormState { target: PresetFormTarget; version?: number }
type Recovery = { failure: Error; latest?: SavedTeam; error?: unknown; reading?: boolean };
export type TaskExecutionTeamHandle = { escape(): boolean };
const from = (source: Source, base: Choice): Draft => ({ source, base, current: base });
const stalePreset = (error: unknown) => error instanceof ApiError && error.code === "EXECUTION_PRESET_VERSION_CONFLICT";
const focus = (target: HTMLElement | null | undefined) => target?.focus({ preventScroll: true });

export function TaskExecutionTeam({ taskId, active, controls }: { taskId: string; active: boolean; controls: Ref<TaskExecutionTeamHandle> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<ApplyGroup | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const surface = useRef<TaskExecutionTeamHandle>(null);
  const id = useId();
  useImperativeHandle(controls, () => ({ escape: () => surface.current?.escape() ?? false }), []);
  useEffect(() => { if (!active) setOpen(false); }, [active]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const close = (saved: ApplyGroup | null) => {
    setOpen(false);
    setNotice(saved);
    requestAnimationFrame(() => focus(anchor.current));
  };
  return <>
    <HandoffIcon ref={anchor} icon={SlidersHorizontal} label={t(m, "taskTrigger")} data-task-execution-team="trigger"
      aria-haspopup="dialog" aria-controls={open ? id : undefined} aria-expanded={open}
      onClick={() => { setNotice(null); setOpen(true); }} />
    {open && active && <TeamPicker ref={surface} id={id} taskId={taskId} anchor={anchor} close={close} />}
    {notice && <p className="ep-notice ep-task-notice" role="status"><Check size={16} aria-hidden="true" />{notice === "mcp" ? t(matrix, "mcpApplied") : t(m, "taskApplied")}</p>}
  </>;
}

function TeamPicker({ id, taskId, anchor, close, ref }: {
  id: string; taskId: string; anchor: React.RefObject<HTMLButtonElement | null>; close(saved: ApplyGroup | null): void; ref: Ref<TaskExecutionTeamHandle>;
}) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const path = `/api/tasks/${encodeURIComponent(taskId)}/execution-team`;
  const savedKey = ["task-execution-team", currentProjectId, taskId];
  const saved = useQuery({ queryKey: savedKey, queryFn: ({ signal }) => api<SavedTeam>(path, undefined, { signal }),
    retry: false, refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false });
  const candidates = useQuery({ queryKey: ["execution-team-candidates", currentProjectId, "task", taskId],
    queryFn: ({ signal }) => api<ExecutionCandidates>("/api/execution-team-candidates", undefined, { signal }), retry: false, refetchOnWindowFocus: false });
  const [page, setPage] = useState<Page>("plans");
  const library = useQuery({ queryKey: presetsKey, queryFn: ({ signal }) => api<{ presets: ExecutionPreset[] }>(presetPath, undefined, { signal }),
    retry: false, refetchOnMount: "always", refetchOnWindowFocus: false });
  const [accepted, setAccepted] = useState<{ saved: SavedTeam; base: Choice } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [undo, setUndo] = useState<Draft | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const [capability, setCapability] = useState(newCapabilityView);
  const [scope, setScope] = useState<ApplyGroup | null>(null);
  const [formSearch, setFormSearch] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [presetConflict, setPresetConflict] = useState(false);
  const [removal, setRemoval] = useState<{ preset: ExecutionPreset; origin: HTMLElement } | null>(null);
  const [notice, setNotice] = useState("");
  const [report, setReport] = useState<IssueReport | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [known, setKnown] = useState<{ models: ExecutionModelOption[]; skills: ExecutionSkillOption[] }>({ models: [], skills: [] });
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const positions = useRef<Partial<Record<Page, number>>>({});
  useNativeSelectEscape();
  const adjust = useRef<HTMLButtonElement>(null);
  const manage = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const formReturn = useRef<{ page: "adjust" | "library"; presetId?: string } | null>(null);
  const enteringAdjust = useRef(false);
  const inFlight = useRef(false);
  const alive = useRef(false);
  const data = candidates.data;
  const presets = library.data?.presets ?? [];
  const models = mergeKnown(data?.models ?? [], known.models, (a, b) => sameModel(a.ref, b.ref));
  const skills = mergeKnown(data?.skills ?? [], known.skills, (a, b) => a.id === b.id);
  const go = (find: () => HTMLElement | null | undefined) => requestAnimationFrame(() => { if (alive.current) focus(find()); });
  const activeRow = () => dialog.current?.querySelector<HTMLButtonElement>('.ep-plan-choice[aria-pressed="true"]');
  const currentSelect = () => dialog.current?.querySelector<HTMLSelectElement>(".ep-models select");
  const focusSearch = () => dialog.current?.querySelector<HTMLInputElement>(".ep-search input");

  useLayoutEffect(() => {
    const node = dialog.current!;
    alive.current = true;
    node.showModal();
    return () => { alive.current = false; node.close(); };
  }, []);
  useLayoutEffect(() => {
    const place = () => {
      const trigger = anchor.current;
      const node = dialog.current;
      if (!trigger || !node) return;
      const viewport = window.visualViewport;
      const viewportWidth = viewport?.width ?? innerWidth;
      const viewportHeight = viewport?.height ?? innerHeight;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const rect = trigger.getBoundingClientRect();
      const sheet = trigger.closest(".task-details-sheet")?.getBoundingClientRect();
      const width = Math.min(458, viewportWidth - 20);
      const left = Math.max(x + 10, Math.min(x + viewportWidth - width - 10,
        (sheet?.right ?? x + viewportWidth) - width - 16, (sheet?.left ?? rect.left) + 42));
      const narrow = viewportWidth <= 430;
      const desired = page === "plans" ? 394 : narrow ? viewportHeight - 16 : 655;
      const top = Math.max(y + 8, Math.min(rect.bottom + 6, y + viewportHeight - desired - 8));
      Object.assign(node.style, { width: `${width}px`, left: `${left}px`, top: `${top}px`, maxHeight: `${y + viewportHeight - top - 8}px` });
    };
    place();
    const observer = new ResizeObserver(place);
    const layout = anchor.current?.closest(".task-detail-layout");
    if (layout) observer.observe(layout);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect(); window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place); window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [anchor, page]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = positions.current[page] ?? 0;
    // Focus on entry, before the next key can reach a control in the new panel.
    if (page === "adjust" && enteringAdjust.current) {
      enteringAdjust.current = false;
      focus(positions.current.adjust ? dismiss.current : currentSelect());
    }
  }, [page]);
  useEffect(() => {
    if (!data) return;
    setKnown(old => ({ models: mergeKnown(data.models, old.models, (a, b) => sameModel(a.ref, b.ref)),
      skills: mergeKnown(data.skills, old.skills, (a, b) => a.id === b.id) }));
  }, [data]);
  useEffect(() => {
    if (accepted || !data || !saved.isSuccess || !saved.isFetchedAfterMount || !saved.data) return;
    const base = saved.data.team ?? defaultsOf(data);
    setAccepted({ saved: saved.data, base });
    setDraft(from("task", base));
  }, [accepted, data, saved.isSuccess, saved.isFetchedAfterMount, saved.data]);
  useLayoutEffect(() => { if (accepted && document.activeElement === dismiss.current) focus(activeRow()); }, [accepted]);

  const reloadSaved = async () => {
    if (!recovery || recovery.reading) return;
    const { failure } = recovery;
    setRecovery({ failure, reading: true });
    const result = await saved.refetch({ cancelRefetch: false });
    if (!alive.current) return;
    setRecovery(result.isSuccess && result.data ? { failure, latest: result.data } : { failure, error: result.error });
    go(() => dialog.current?.querySelector<HTMLButtonElement>(".ep-review-saved button"));
  };
  const refreshCandidates = () => void candidates.refetch().then(result => { if (alive.current && result.isSuccess) setReport(null); });
  const invalidateLibrary = () => client.invalidateQueries({ queryKey: presetsKey });
  const stillHere = () => alive.current && !!anchor.current?.isConnected;
  const writeSettled = () => { inFlight.current = false; };
  const applied = (group: ApplyGroup, otherDirty: boolean) => {
    if (!otherDirty) close(group);
    else {
      setScope(null);
      setNotice(t(matrix, "applied", { group: t(matrix, group) }));
      go(() => dismiss.current);
    }
  };
  const planChanged = !!accepted && !!draft && !sameChoice(accepted.base, draft.current);
  const mcp = useTaskMcpTeam(taskId, { alive: stillHere, settled: writeSettled, saved: () => applied("mcp", planChanged) });
  const apply = useMutation({ retry: false,
    mutationFn: (input: TaskExecutionTeamInput) => postExecutionHandoff<SavedTeam>(path, input),
    onSuccess: (value, { team }) => {
      client.setQueryData(savedKey, value);
      if (!stillHere()) return;
      const base = value.team ?? team;
      setAccepted({ saved: value, base });
      setDraft(from("task", base)); setUndo(null); setReport(null);
      applied("plan", mcp.dirty);
    },
    onError: (error, { team }) => {
      if (!stillHere()) return;
      if (error instanceof ExecutionHandoffError && error.issues.length) { setReport({ choice: team, issues: error.issues }); void candidates.refetch(); }
      // A transport or internal failure can leave the result unknown. Check the actual value before another explicit write.
      if (!(error instanceof ApiError) || error.status >= 500 || error.code === "TASK_EXECUTION_TEAM_CHANGED") setRecovery({ failure: error });
    },
    onSettled: () => { inFlight.current = false; },
  });
  const backForm = (target: FormState | null, savedPreset?: ExecutionPreset) => {
    const copying = target?.target.kind === "copy";
    const record = savedPreset ?? (target?.target.kind === "edit" ? target.target.record : null);
    formReturn.current = copying ? { page: "adjust" } : { page: "library", presetId: record?.id };
    setForm(null); setFormSearch(""); setPresetConflict(false);
    setPage(formReturn.current.page);
    if (savedPreset) setNotice(t(m, copying ? "savedAs" : "saved", { name: savedPreset.name }));
  };
  const writePreset = useMutation({ retry: false,
    mutationFn: ({ fields, target }: { fields: ExecutionPresetFields; target: FormState }) => target.target.kind === "edit" && target.target.record
      ? postExecutionHandoff<ExecutionPreset>(`${presetPath}/${target.target.record.id}`, { ...fields, expectedVersion: target.version })
      : postExecutionHandoff<ExecutionPreset>(presetPath, fields),
    onSuccess: (savedPreset, { target }) => {
      client.setQueryData<{ presets: ExecutionPreset[] }>(presetsKey, old => ({ presets: [...(old?.presets ?? []).filter(preset => preset.id !== savedPreset.id), savedPreset] }));
      void invalidateLibrary();
      if (!stillHere()) return;
      if (target.target.kind === "copy" && data) setDraft(value => value && ({ ...from(savedPreset, applyExecutionPreset(savedPreset, data.defaults)), current: value.current }));
      backForm(target, savedPreset);
    },
    onError: error => {
      if (!stillHere()) return;
      if (error instanceof ExecutionHandoffError && error.issues.length) void candidates.refetch();
      if (stalePreset(error)) { setPresetConflict(true); void invalidateLibrary(); }
    },
    onSettled: () => { inFlight.current = false; },
  });
  const remove = useMutation({ retry: false,
    mutationFn: (preset: ExecutionPreset) => postExecutionHandoff(`${presetPath}/${preset.id}/delete`, { expectedVersion: preset.version, confirmed: true }),
    onSuccess: (_, preset) => {
      client.setQueryData<{ presets: ExecutionPreset[] }>(presetsKey, old => ({ presets: (old?.presets ?? []).filter(item => item.id !== preset.id) }));
      void invalidateLibrary();
      if (!stillHere()) return;
      setRemoval(null); setNotice(t(m, "deleted", { name: preset.name })); go(() => add.current);
    },
    onError: error => { if (stalePreset(error)) void invalidateLibrary(); },
    onSettled: () => { inFlight.current = false; },
  });
  const writing = apply.isPending || mcp.pending || writePreset.isPending || remove.isPending;
  const cancelRemoval = () => {
    const origin = removal?.origin;
    setRemoval(null); remove.reset(); go(() => origin?.isConnected ? origin : add.current);
  };
  const back = () => {
    if (inFlight.current || writing) return;
    if (removal) cancelRemoval();
    else if (page === "form") backForm(form);
    else if (page === "adjust" || page === "library") {
      setPage("plans"); setNotice(""); go(() => page === "adjust" ? adjust.current : manage.current);
    } else close(null);
  };
  const escape = () => {
    if (inFlight.current || writing) return true;
    if (page === "adjust" && search) { setSearch(""); go(focusSearch); }
    else if (page === "adjust" && capability.selectedOnly) { setCapability({ ...capability, selectedOnly: false }); go(focusSearch); }
    else if (page === "form" && formSearch && focusSearch()) { setFormSearch(""); go(focusSearch); }
    else back();
    return true;
  };
  useImperativeHandle(ref, () => ({ escape }));

  const adjusted = !!draft && !sameChoice(draft.current, draft.base);
  const chosenPreset = typeof draft?.source === "object" ? draft.source : null;
  const liveSource = presets.find(item => item.id === chosenPreset?.id);
  const detached = !!draft && !!chosenPreset && (!liveSource || liveSource.version !== chosenPreset.version ||
    (!!data && !sameChoice(draft.base, applyExecutionPreset(liveSource, data.defaults))));
  const activeSource = adjusted || detached ? "held" : typeof draft?.source === "object" ? draft.source.id : draft?.source;
  const inherited = accepted?.saved.team === null;
  const currentLabel = t(m, inherited ? "taskInherited" : "taskCurrent");
  const sourceLabel = draft?.source === "task" ? currentLabel : draft?.source === "default" ? t(m, "defaultPreset") : draft?.source.name;
  const choose = (source: Source, choice: Choice) => {
    if (!draft || writing) return;
    if ((typeof source === "object" ? source.id : source) !== activeSource) {
      if (!sameChoice(draft.current, choice)) setUndo(draft);
      setDraft(from(source, choice)); setNotice(""); apply.reset();
    }
    setPage("plans"); go(activeRow);
  };
  const update = (value: Choice) => {
    setDraft(old => old && ({ ...old, current: value })); setUndo(null); setNotice(""); apply.reset();
  };
  const issues = draft && data ? issuesFor(draft.current, data, report) : [];
  const team = draft && complete(draft.current);
  const mixed = planChanged && mcp.dirty;
  const chosen = mixed ? scope : mcp.dirty ? "mcp" : "plan";
  const enableApply = !writing && (chosen === "mcp" ? mcp.canApply : chosen === "plan" && planChanged && !!team && !issues.length && !recovery && !candidates.isError);
  const ready = !!accepted && !!data && !!draft;
  const planChanges = accepted && draft && planChanged ? executionRoles.flatMap(role => {
    const before = accepted.base[role], after = draft.current[role];
    const name = (id: string) => skills.find(skill => skill.id === id)?.name ?? id;
    const label = (model: Choice[typeof role]["model"]) => modelLabel(model, models) ?? t(m, "noModel");
    return [
      ...(!sameModel(before.model, after.model) ? [{ role, kind: "model" as const, text: `${label(before.model)} → ${label(after.model)}` }] : []),
      ...after.skillIds.filter(id => !before.skillIds.includes(id)).map(id => ({ role, kind: "added" as const, text: name(id) })),
      ...before.skillIds.filter(id => !after.skillIds.includes(id)).map(id => ({ role, kind: "removed" as const, text: name(id) })),
    ];
  }) : [];
  const changes = chosen === "mcp" ? mcp.changeLines : chosen === "plan" ? planChanges : [];
  const submit = () => {
    if (inFlight.current || !enableApply) return;
    inFlight.current = true; setNotice("");
    if (chosen === "mcp") mcp.submit();
    else if (accepted && team) apply.mutate({ expectedTeam: accepted.saved.team, team });
  };
  const libraryStatus = library.isError ? <div className="ep-health" role="alert"><span>{t(m, "libraryFailed")} {presentError(locale, library.error)}</span>
    <HandoffIcon label={t(m, "retryLibrary")} icon={RotateCcw} onClick={() => void library.refetch()} disabled={library.isFetching || writing} />
  </div> : library.isPending || !library.isFetchedAfterMount ? <p className="ep-hint" role="status">{t(m, "loadLibrary")}</p> : null;
  useLayoutEffect(() => {
    // onSuccess can change the page before the mutation's pending state clears.
    const destination = formReturn.current;
    if (!destination || page !== destination.page || writing) return;
    const id = destination.presetId;
    const edit = id ? dialog.current?.querySelector<HTMLButtonElement>(`[data-preset-edit="${CSS.escape(id)}"]`) : null;
    // A newly saved row can reach the cache before the library renders it.
    if (!edit && id && !libraryStatus && client.getQueryData<{ presets: ExecutionPreset[] }>(presetsKey)?.presets.some(item => item.id === id)) return;
    const button = page === "adjust" ? copy.current : edit ?? (libraryStatus ? dismiss.current : add.current);
    if (!button || button.disabled) return;
    formReturn.current = null;
    focus(button);
  });
  const startForm = (target: PresetFormTarget) => {
    writePreset.reset(); setPresetConflict(false); setFormSearch(""); setNotice("");
    setForm({ target, version: target.kind === "edit" ? target.record?.version : undefined }); setPage("form");
  };
  const formRecord = form?.target.kind === "edit" ? form.target.record : null;
  const latestPreset = presets.find(preset => preset.id === formRecord?.id);
  const title = t(m, page === "adjust" ? "currentTeam" : page === "library" ? "manage" : "preset");
  const taskFailure = recovery?.failure ?? (apply.error instanceof ExecutionHandoffError && apply.error.issues.length ? null : apply.error);
  const onKeys = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const root = event.currentTarget;
    if (event.key === "Tab") {
      const controls = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]'))
        .filter(node => node.getClientRects().length > 0 && !node.matches("select > button"));
      if (controls.length && event.target === (event.shiftKey ? controls[0] : controls.at(-1))) {
        event.preventDefault(); focus(event.shiftKey ? controls.at(-1) : controls[0]);
      }
    }
    const rows = Array.from(root.querySelectorAll<HTMLButtonElement>(".ep-plan-choice:not(:disabled)"));
    const index = rows.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = ({ ArrowDown: (index + 1) % rows.length, ArrowUp: (index + rows.length - 1) % rows.length,
      Home: 0, End: rows.length - 1 } as Record<string, number>)[event.key];
    if (next !== undefined) { event.preventDefault(); rows[next]?.focus(); }
  };

  return <dialog ref={dialog} id={id} className="ep-menu ep-task-picker" data-page={page}
    aria-label={page === "form" ? t(m, form?.target.kind === "copy" ? "saveAs" : formRecord ? "editPreset" : "newPreset") : title}
    onCancel={event => { event.preventDefault(); escape(); }} onKeyDown={onKeys}
    onClick={event => {
      if (event.target !== event.currentTarget || writing || inFlight.current) return;
      const r = event.currentTarget.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(null);
    }}>
    {page !== "form" && <header className="ep-menu-head"><strong>{title}</strong><small>{t(m, page === "library" ? "personal" : "taskContext")}</small>
      <div className="ep-tools">
        {ready && page === "plans" && <>
          <HandoffIcon ref={adjust} label={t(m, "editTeam")} icon={SlidersHorizontal} disabled={writing} onClick={() => { enteringAdjust.current = true; setPage("adjust"); }} />
          <HandoffIcon ref={manage} label={t(m, "manage")} icon={Settings} disabled={writing} onClick={() => { setPage("library"); setNotice(""); void library.refetch({ cancelRefetch: false }); go(() => add.current); }} />
        </>}
        {page === "adjust" && draft && <>
          {adjusted && <HandoffIcon label={t(m, "taskRestore")} icon={RotateCcw} disabled={writing} onClick={() => { update(draft.base); go(currentSelect); }} />}
          <HandoffIcon ref={copy} label={t(m, "saveAs")} icon={BookmarkPlus} disabled={writing} onClick={() => startForm({ kind: "copy" })} />
        </>}
        {page === "library" && <HandoffIcon ref={add} label={t(m, "newPreset")} icon={Plus} disabled={writing || !!removal || !!libraryStatus}
          onClick={event => startForm({ kind: "edit", record: null, origin: event.currentTarget })} />}
        <HandoffIcon ref={dismiss} label={t(m, page === "plans" ? "closePresets" : "taskBack")} icon={page === "plans" ? X : ArrowLeft}
          disabled={writing} onClick={back} autoFocus />
      </div>
    </header>}
    {page === "plans" && ready && <PlanColumns />}
    {page !== "form" && <div ref={body} className={`ep-menu-body${page === "plans" ? "" : " ep-scroll"}`} onScroll={event => { positions.current[page] = event.currentTarget.scrollTop; }}>
      {!accepted && (saved.isError ? <div className="ep-health" role="alert"><span>{t(m, "taskAssignedReadFailed")} {presentError(locale, saved.error)}</span>
        <HandoffIcon label={t(m, "taskReloadSaved")} icon={RotateCcw} onClick={() => void saved.refetch()} disabled={saved.isFetching} />
      </div> : <p className="ep-hint" role="status">{t(m, "loadTeam")}</p>)}
      {candidates.isError && <div className="ep-health" role="alert"><span>{t(m, "teamFailed")} {presentError(locale, candidates.error)}</span>
        <HandoffIcon label={t(m, "retryTeam")} icon={RotateCcw} onClick={refreshCandidates} disabled={candidates.isFetching || writing} />
      </div>}
      {accepted && draft && data && page === "plans" && <>
        <PlanRow compact name={currentLabel} choice={accepted.base} active={activeSource === "task"} models={models} available={data.models} select={() => choose("task", accepted.base)} disabled={writing} />
        {activeSource === "held" && <PlanRow compact name={t(m, adjusted ? "taskAdjusted" : "taskHeld")} mark={t(m, "taskUnapplied")} choice={draft.current} active models={models} available={data.models} select={() => {}} disabled={writing} />}
        <PlanRow compact name={t(m, "defaultPreset")} choice={defaultsOf(data)} active={activeSource === "default"} models={models} available={data.models} select={() => choose("default", defaultsOf(data))} disabled={writing} />
        {!libraryStatus && presets.map(preset => {
          const choice = applyExecutionPreset(preset, data.defaults);
          return <PlanRow compact key={preset.id} name={preset.name} choice={choice} active={activeSource === preset.id} models={models} available={data.models} select={() => choose(preset, choice)} disabled={writing} />;
        })}
        {libraryStatus}
        <div className="ep-task-summary">
          <p>{t(m, "taskFuture")}</p>
          <button type="button" className="ep-task-disclosure" aria-expanded={expanded} aria-controls={`${id}-skills`} aria-label={t(m, "taskSkills")}
            onClick={() => {
              setExpanded(value => !value);
              if (!expanded) go(() => {
                const details = document.getElementById(`${id}-skills`);
                details?.scrollIntoView({ block: "nearest" });
                return null;
              });
            }}>
            <TeamRoles choice={draft.current} issues={issues} models={models} skills={skills} extra={role => mcp.saved && <span className="mcp-team-count">
              {t(mcpRoleMessages, "teamCount", { count: mcpToolCount(mcp.saved.mcp[role]) })}</span>} /><ChevronRight size={16} aria-hidden="true" />
          </button>
          <div id={`${id}-skills`} className="ep-task-skills" hidden={!expanded}>
            <dl>{executionRoles.map(role => <div key={role}><dt>{roleName[role]}</dt><dd>
              <span>{modelLabel(draft.current[role].model, models) ?? t(m, "noModel")}</span>
              <small>{draft.current[role].skillIds.map(skillId => skills.find(item => item.id === skillId)?.name ?? skillId).join(", ") || t(m, "noSkills")}</small>
              {mcp.saved && <small>{t(matrix, "mcpSelected", { names: mcp.saved.mcp[role].flatMap(scope => scope.toolNames.map(name => {
                const server = mcp.matrix?.rows.find(row => row.key === mcpScopeKey(scope));
                return `${server?.name ?? scope.serverId} / ${name}`;
              })).join(", ") || t(m, "noSkills") })}</small>}
            </dd></div>)}</dl>
          </div>
        </div>
        {mcp.saved && !mcp.status && <p className="ep-hint">{mcp.saved.version === null ? t(matrix, "inheritedMcp") :
          executionRoles.every(role => !mcp.saved!.mcp[role].length) ? t(matrix, "emptyMcp") : null}</p>}
      </>}
      {page === "adjust" && draft && data && <>
        <div className="ep-task-source"><strong>{sourceLabel}</strong>{adjusted && <span>{t(m, "adjusted")}</span>}</div>
        <p className="ep-task-scope-note ep-hint">{t(matrix, "taskHint")}</p>
        <Matrix data={data} knownModels={models} knownSkills={skills} choice={draft.current} base={draft.base} update={update}
          search={search} setSearch={setSearch} disabled={writing} issues={issues} capability={capability} updateCapability={setCapability} mcp={mcp.matrix} />
      </>}
      {page === "library" && <>
        <p className="ep-hint">{t(m, "taskManageHint")}</p>
        {libraryStatus ?? (!presets.length && <p className="ep-blank">{t(m, "noPresets")}</p>)}
        {!libraryStatus && presets.map(preset => <section className="ep-library-row" key={preset.id}>
          <div className="ep-library-row-head"><strong>{preset.name}</strong><div className="ep-tools">
            <HandoffIcon label={t(m, "editNamed", { name: preset.name })} data-preset-edit={preset.id} icon={Pencil} disabled={writing || !!removal} onClick={event => startForm({ kind: "edit", record: preset, origin: event.currentTarget })} />
            <HandoffIcon label={t(m, "deleteNamed", { name: preset.name })} icon={Trash2} disabled={writing || !!removal} onClick={event => { setNotice(""); remove.reset(); setRemoval({ preset, origin: event.currentTarget }); go(() => keep.current); }} />
            <HandoffIcon label={t(m, "taskUseNamed", { name: preset.name })} icon={ArrowRight} disabled={writing || !!removal} onClick={() => { if (data) choose(preset, applyExecutionPreset(preset, data.defaults)); }} />
          </div></div>
          {removal?.preset.id !== preset.id && <PresetDetails choice={presetChoice(preset)} modelsOnly={!preset.skills} models={models} skills={skills} />}
        </section>)}
        {removal && <div className="ep-delete">
          <p>{t(m, "deleteQuestion", { name: removal.preset.name })}</p>
          <HandoffIcon ref={keep} label={t(m, "cancelDelete")} icon={X} disabled={writing} onClick={cancelRemoval} />
          <HandoffIcon label={t(m, "confirmDelete")} icon={Check} disabled={writing || stalePreset(remove.error)} onClick={() => {
            if (inFlight.current) return;
            inFlight.current = true; remove.mutate(removal.preset);
          }} />
        </div>}
        {remove.isPending && <p role="status">{t(m, "deleting")}</p>}
        {remove.isError && <p className="ep-danger" role="alert">{presentError(locale, remove.error)}</p>}
      </>}
    </div>}
    {(page === "plans" || page === "adjust") && <>
      <div className="ep-task-feedback">
        {mcp.status}
        {mcp.message && <p className="ep-task-message" role="status">{mcp.message}</p>}
        {issues.length > 0 && draft && <div className="ep-health" role="alert">
          <IssueList issues={issues} choice={draft.current} models={models} skills={skills} />
          {page === "plans" ? <HandoffIcon label={t(m, "checkTeam")} icon={SlidersHorizontal} onClick={() => {
            setSearch(""); setPage("adjust"); go(() => dialog.current?.querySelector<HTMLElement>('.ep-models [aria-invalid="true"], .ep-cell [aria-invalid="true"]') ?? currentSelect());
          }} /> : <HandoffIcon label={t(m, "retryTeam")} icon={RotateCcw} onClick={refreshCandidates} disabled={candidates.isFetching || writing} />}
        </div>}
        {taskFailure && <p className="ep-task-error" role="alert">{taskFailure instanceof ApiError && taskFailure.code === "TASK_EXECUTION_TEAM_CHANGED"
          ? t(m, "taskSavingConflict") : `${t(m, "taskApplyFailed")} ${presentError(locale, taskFailure)}`}</p>}
        {recovery && <div className="ep-review-saved">
          {recovery.latest && data ? <>
            <strong>{t(m, "taskLatest")}</strong>
            {!recovery.latest.team && <p>{t(m, "taskInherited")}</p>}
            <PresetDetails choice={recovery.latest.team ?? defaultsOf(data)} modelsOnly={false} models={models} skills={skills} />
            <HandoffIcon icon={Check} label={t(m, "taskReviewSaved")} onClick={() => {
              const value = recovery.latest!;
              setAccepted({ saved: value, base: value.team ?? defaultsOf(data) });
              setDraft(old => old?.source === "task" ? { ...old, base: value.team ?? defaultsOf(data) } : old);
              setRecovery(null); apply.reset(); setNotice(t(m, "taskConflictReviewed"));
              go(() => dialog.current?.querySelector<HTMLButtonElement>(".ep-task-apply:not(:disabled)") ?? dismiss.current);
            }} />
          </> : <>
            {recovery.error != null && <p className="ep-danger" role="alert">{t(m, "taskAssignedReadFailed")} {presentError(locale, recovery.error)}</p>}
            <HandoffIcon icon={RotateCcw} label={t(m, "taskReloadSaved")} disabled={recovery.reading} onClick={() => void reloadSaved()} />
          </>}
        </div>}
      </div>
      {page === "plans" && undo && <div className="ep-task-message"><span role="status">{t(m, "switched")}</span><HandoffIcon label={t(m, "undoSwitch")} icon={Undo2} disabled={writing} onClick={() => { setDraft(undo); setUndo(null); setNotice(""); go(activeRow); }} /></div>}
      {mixed && <fieldset className="ep-submit-groups" disabled={writing}>
        <legend>{t(matrix, "scope")}</legend>
        {(["plan", "mcp"] as const).map(group => <label key={group}>
          <input type="radio" name={`${id}-apply`} value={group} checked={scope === group} onChange={() => setScope(group)} />
          {t(matrix, group)} <b>{group === "plan" ? planChanges.length : mcp.changeLines.length}</b>
        </label>)}
      </fieldset>}
      {changes.length > 0 && <ul className="ep-submit-diff" tabIndex={0} aria-label={t(matrix, "changes")}>
        {changes.map(({ role, text, kind }, index) => <li key={`${role}:${kind}:${index}`} data-change={kind}>
          <b>{kind === "model" ? t(matrix, "model") : t(m, kind)}</b><strong>{roleName[role]}</strong><span>{text}</span>
        </li>)}
      </ul>}
      {ready && <footer className="ep-form-footer"><span>
        {(apply.isPending || mcp.pending) ? t(m, "taskApplying") : !chosen ? t(matrix, "scope") : <>
          {(mixed || chosen === "mcp") && <strong className="ep-apply-scope">{t(matrix, "onlyApplying", { group: t(matrix, chosen) })}</strong>}
          {chosen === "mcp" ? t(matrix, "mcpTiming") : t(m, "taskTiming")}
          {mixed && <span className="ep-apply-held"> {t(matrix, "held", { group: t(matrix, chosen === "plan" ? "mcp" : "plan") })}</span>}
        </>}
      </span>
        <HandoffIcon className="ep-task-apply" label={chosen && (mixed || chosen === "mcp") ? t(matrix, "apply", { group: t(matrix, chosen) }) : t(m, "taskApply")}
          icon={Check} variant="primary" disabled={!enableApply} onClick={submit} />
      </footer>}
    </>}
    {notice && page !== "form" && <p className="ep-task-message" role="status">{notice}</p>}
    {page === "form" && form && draft && data && <PresetForm form={form.target} initial={draft.current} data={data} models={models} skills={skills}
      search={formSearch} setSearch={setFormSearch} pending={writing} error={writePreset.error} resetError={writePreset.reset} close={() => backForm(form)} libraryOnly
      recovery={presetConflict ? { blocked: true, content: <div className="ep-review-saved">
        {library.isFetching ? <p role="status">{t(m, "loadLibrary")}</p> : libraryStatus || (latestPreset ? <>
          <strong>{t(m, "taskLibraryLatest", { name: latestPreset.name })}</strong>
          <PresetDetails choice={presetChoice(latestPreset)} modelsOnly={!latestPreset.skills} models={models} skills={skills} />
          <Button size="small" variant="outline" onClick={() => { setForm({ ...form, version: latestPreset.version }); setPresetConflict(false); writePreset.reset(); }}>{t(m, "taskLibraryReview")}</Button>
        </> : <p className="ep-danger" role="alert">{t(m, "taskLibraryGone")}</p>)}
      </div> } : undefined}
      save={fields => { if (inFlight.current) return; inFlight.current = true; writePreset.mutate({ fields, target: form }); }} />}
  </dialog>;
}