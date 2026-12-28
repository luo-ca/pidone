import { useToast } from "./toast";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BookmarkPlus, Check, ChevronDown, Folder, Plus, Pencil, RotateCcw, Save, Search, Settings, SlidersHorizontal, Trash2, Undo2, X, type LucideIcon } from "lucide-react";
import {
  applyExecutionPreset, executionModelsEqual, executionRoles, portableExecutionPreset,
  type ExecutionCandidates, type ExecutionMcpReview, type ExecutionModel, type ExecutionModelOption, type ExecutionPreset, type ExecutionPresetFields,
  type ExecutionRole, type ExecutionSelectionIssue, type ExecutionSkillOption, type ExecutionTeamSelection, type TaskMcpIssue,
} from "../../shared/execution-presets";
import { api, ApiError, useMcpGrants } from "../api";
import { mcpRoleMessages as mcpMessages } from "../i18n/mcp-role.messages";
import { CapabilityHeading, isMcpTeamConflict, mcpScopeKey, mcpToolCount, newCapabilityView, teamMcpReview, TeamMcpSelection, unavailableMcp, visibleMcpRows, type CapabilityView, type MatrixMcp, type TeamMcp } from "./mcp-role-selection";
import { teamMatrixMessages as matrixMessages } from "../i18n/team-matrix.messages";
import { useI18n } from "../i18n";
import { executionPresetMessages as m } from "../i18n/execution-presets.messages";
import { presentError } from "../presentation";
import { currentProjectId, projectApiPath, refreshProjectStatus } from "../project-context";
import { ConfirmDialog, Avatar, Button, Select } from "./ui";
import { useModelConfiguration } from "./model-settings";
import "./execution-presets.css";

export const roleName = { taskLead: "TaskLead", worker: "Worker" } as const;
const modelReasons = {
  MODEL_CONFIGURATION_REQUIRED: "modelSetup", MODEL_SETTINGS_UNAVAILABLE: "modelRead", MODEL_INTERFACE_UNSUPPORTED: "modelInterface",
  INLINE_PROMPT_MIGRATION_REQUIRED: "modelMigration",
} as const;
export type Choice = Record<ExecutionRole, { model: ExecutionModel | null; skillIds: string[] }>;
type Draft = { source: ExecutionPreset | null; base: Choice; current: Choice };
export type PresetFormTarget = { kind: "copy" } | { kind: "edit"; record: ExecutionPreset | null; origin: HTMLElement };
export type IssueReport = { choice: Choice; issues: ExecutionSelectionIssue[] };
export const presetPath = "/api/execution-presets";
export const presetsKey = ["execution-presets", currentProjectId];

// These write responses carry actionable, role-scoped issues in addition to the
// standard ApiError fields. Keep them scoped to the handoff that submitted them.
export class ExecutionHandoffError extends ApiError {
  constructor(status: number, body: { code?: string; message?: string; issues?: (ExecutionSelectionIssue | TaskMcpIssue)[] }) {
    super(status, body.message ?? "", body.code);
    const issues = Array.isArray(body.issues) ? body.issues : [];
    this.issues = issues.filter(issue => "kind" in issue);
    this.mcpIssues = issues.filter(issue => "serverId" in issue);
  }
  readonly issues: ExecutionSelectionIssue[];
  readonly mcpIssues: TaskMcpIssue[];
}
export async function postExecutionHandoff<T = unknown>(path: string, body: unknown): Promise<T> {
  const response = await fetch(projectApiPath(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (response.status === 204) return undefined as T;
  const value = await response.json();
  if (response.ok) return value as T;
  if (["PROJECT_NOT_RUNNING", "PROJECT_REMOVED", "PROJECT_NOT_FOUND"].includes(value.code)) refreshProjectStatus();
  throw new ExecutionHandoffError(response.status, value);
}

export function sameModel(a: ExecutionModel | null, b: ExecutionModel | null) {
  return a && b ? executionModelsEqual(a, b) : a === b;
}
function sameSkills(a: string[], b: string[]) { return a.length === b.length && a.every(id => b.includes(id)); }
export function sameChoice(a: Choice, b: Choice) {
  return executionRoles.every(role => sameModel(a[role].model, b[role].model) && sameSkills(a[role].skillIds, b[role].skillIds));
}
function isAdjusted({ base, current }: Draft) { return !sameChoice(base, current); }
export function complete(choice: Choice): ExecutionTeamSelection | null {
  const { taskLead, worker } = choice;
  return taskLead.model && worker.model ? { taskLead: { ...taskLead, model: taskLead.model }, worker: { ...worker, model: worker.model } } : null;
}
export function defaultsOf({ defaults }: ExecutionCandidates): Choice {
  return {
    taskLead: { model: defaults.taskLead.model, skillIds: defaults.taskLead.skillIds },
    worker: { model: defaults.worker.model, skillIds: defaults.worker.skillIds },
  };
}
function newDraft(data: ExecutionCandidates, source: ExecutionPreset | null): Draft {
  const base = source ? applyExecutionPreset(source, data.defaults) : defaultsOf(data);
  return { source, base, current: base };
}
function updateRole(choice: Choice, role: ExecutionRole, fields: Partial<Choice[ExecutionRole]>): Choice {
  return { ...choice, [role]: { ...choice[role], ...fields } };
}
export function issuesFor(choice: Choice, data: ExecutionCandidates, report?: IssueReport | null): ExecutionSelectionIssue[] {
  const options = new Map(data.skills.map(item => [item.id, item]));
  return executionRoles.flatMap(role => {
    const { model, skillIds } = choice[role];
    const result: ExecutionSelectionIssue[] = [];
    const activeReport = report?.issues.filter(issue => issue.role === role) ?? [];
    const modelIssue = sameModel(report?.choice[role].model ?? null, model) ? activeReport.find(issue => issue.kind === "model") : undefined;
    const defaultIssue = !model ? data.issues.find(issue => issue.role === role && issue.kind === "model") : undefined;
    // A previously selected Pi connection can still resolve explicitly after
    // the project switches its defaults to managed models. Confirm validates it.
    if (modelIssue || defaultIssue || !model || (model.source === "managed" && !data.models.some(item => sameModel(item.ref, model))))
      result.push(modelIssue || defaultIssue || { role, kind: "model", code: "EXECUTION_MODEL_UNAVAILABLE", message: "" });
    const counts = new Map<string, number>();
    for (const id of skillIds) {
      const item = options.get(id);
      if (item?.available) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    }
    for (const skillId of skillIds) {
      const item = options.get(skillId);
      const reported = activeReport.find(issue => issue.kind === "skill" && issue.skillId === skillId &&
        (issue.code !== "SKILL_NAME_CONFLICT" || sameSkills(skillIds, report!.choice[role].skillIds)));
      const defaultInvalid = !item?.available ? data.issues.find(issue => issue.kind === "skill" && issue.role === role && issue.skillId === skillId && issue.code !== "SKILL_NAME_CONFLICT") : undefined;
      const issue = reported ?? defaultInvalid;
      if (issue) result.push(issue);
      else if (!item?.available) result.push({ role, kind: "skill", code: "SKILL_UNAVAILABLE", skillId, name: item?.name });
      else if ((counts.get(item.name) ?? 0) > 1) result.push({ role, kind: "skill", code: "SKILL_NAME_CONFLICT", skillId, name: item.name });
    }
    return result;
  });
}

const modelDetails = ({ modelId, provider, endpointHost }: ExecutionModelOption) => [modelId, provider, endpointHost].filter(Boolean).join(" · ");
export function modelLabel(model: ExecutionModel | null, options: ExecutionModelOption[]): string | undefined {
  if (!model) return;
  const option = options.find(item => sameModel(item.ref, model));
  if (!option) return model.source === "legacy" ? `${model.modelId} · ${model.provider}` : model.connectionId;
  const details = modelDetails(option);
  return model.source === "managed" && options.some(item => !sameModel(item.ref, model) && details === modelDetails(item))
    ? `${details} · ${model.connectionId.slice(3)}` : details;
}
export function mergeKnown<T>(current: T[], previous: T[], same: (a: T, b: T) => boolean) {
  return [...current, ...previous.filter(old => !current.some(item => same(item, old)))];
}

export function HandoffIcon({ icon: Icon, label, className = "", ...props }: ComponentProps<typeof Button> & { icon: LucideIcon; label: string }) {
  return <Button {...props} type={props.type ?? "button"} className={`ep-icon ${className}`} data-hover-tip aria-label={label}>
    <Icon size={16} aria-hidden="true" />
    <span className="ep-tooltip" aria-hidden="true">{label}</span>
  </Button>;
}
function Role({ role }: { role: ExecutionRole }) {
  return <span className="ep-role"><span aria-hidden="true"><Avatar seed={roleName[role]} small /></span><strong>{roleName[role]}</strong></span>;
}
export function IssueList({ issues, choice, models, skills }: { issues: ExecutionSelectionIssue[]; choice: Choice; models: ExecutionModelOption[]; skills: ExecutionSkillOption[] }) {
  const { t } = useI18n();
  return <ul className="ep-issues">
    {issues.map(issue => <li key={`${issue.role}:${issue.kind === "skill" ? issue.skillId : "model"}`}>
      {issue.kind === "skill"
        ? t(m, issue.code, { role: roleName[issue.role], name: issue.name ?? skills.find(item => item.id === issue.skillId)?.name ?? issue.skillId })
        : t(m, modelReasons[issue.code as keyof typeof modelReasons] ?? "modelIssue", {
          role: roleName[issue.role], model: modelLabel(choice[issue.role].model, models) ?? t(m, "noModel"),
        })}
    </li>)}
  </ul>;
}

export function Matrix({ data, knownModels, knownSkills, choice, base, update, personal, modelsOnly, search, setSearch, disabled, issues, capability, updateCapability, mcp, mcpStatus }: {
  data: ExecutionCandidates; knownModels: ExecutionModelOption[]; knownSkills: ExecutionSkillOption[];
  choice: Choice; base: Choice; update(value: Choice): void; personal?: boolean; modelsOnly?: boolean;
  search: string; setSearch(value: string): void; disabled?: boolean; issues: ExecutionSelectionIssue[];
  capability?: CapabilityView; updateCapability?(value: CapabilityView): void; mcp?: MatrixMcp; mcpStatus?: ReactNode;
}) {
  const { t } = useI18n();
  const searchInput = useRef<HTMLInputElement>(null);
  const options = personal ? data.models.filter(item => item.ref.source === "managed") : data.models;
  const selectedIds = new Set(executionRoles.flatMap(role => [...choice[role].skillIds, ...base[role].skillIds]));
  const skillIssue = (role: ExecutionRole, id: string) => issues.some(issue => issue.role === role && issue.kind === "skill" && issue.skillId === id);
  const skills = data.skills.filter(skill => !personal || skill.scope === "global");
  const available = new Set(skills.map(item => item.id));
  const rows = [...skills, ...[...selectedIds].filter(id => !available.has(id)).map(id => {
    const known = knownSkills.find(item => item.id === id);
    const issue = issues.find(item => item.kind === "skill" && item.skillId === id);
    return { id, name: known?.name ?? (issue?.kind === "skill" ? issue.name : undefined) ?? id,
      description: known?.description ?? "", scope: known?.scope ?? "global" as const, sources: known?.sources ?? [], available: false };
  })];
  const filter = search.trim().toLocaleLowerCase();
  const selectedOnly = capability?.selectedOnly ?? false;
  const filtered = rows.filter(item => (!selectedOnly || executionRoles.some(role => choice[role].skillIds.includes(item.id))) &&
    [item.name, item.description, ...item.sources, ...item.sources.map(source => t(m, source)), "Skills", item.scope === "project" ? t(m, "projectSkill") : ""]
      .some(text => text.toLocaleLowerCase().includes(filter)));
  const mcpRows = mcp ? visibleMcpRows(mcp, filter, selectedOnly) : [];
  const clearSearch = () => { setSearch(""); searchInput.current?.focus(); };
  const searchLabel = capability ? t(matrixMessages, "search") : t(m, "search");
  const skillCounts = executionRoles.map(role => {
    const invalid = choice[role].skillIds.filter(id => skillIssue(role, id)).length;
    return { usable: choice[role].skillIds.length - invalid, invalid };
  });
  const hasFilter = !!filter || selectedOnly;
  const recoverFocus = (origin: HTMLElement) => {
    if (document.activeElement !== origin) return;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if ((!origin.isConnected || origin.getClientRects().length === 0) && (active === document.body || active === searchInput.current?.closest("dialog")))
        searchInput.current?.focus({ preventScroll: true });
    });
  };

  return <>
    <div className={`ep-models${capability ? " ep-capability-models" : ""}`}>
      {executionRoles.map(role => {
        const model = choice[role].model;
        const selected = options.findIndex(item => sameModel(item.ref, model));
        const label = modelLabel(model, knownModels) ?? t(m, "noModel");
        const invalid = issues.some(issue => issue.role === role && issue.kind === "model");
        return <div key={role}><Role role={role} />
          <Select value={selected < 0 ? "" : String(selected)} data-action-hint={label} data-hint-when-disabled aria-description={label} aria-label={t(m, "roleModel", { role: roleName[role] })}
            aria-invalid={invalid || undefined} className={!sameModel(model, base[role].model) ? "ep-modified" : ""}
            disabled={disabled} onChange={event => {
              const item = options[Number(event.currentTarget.value)];
              if (item) update(updateRole(choice, role, { model: item.ref }));
            }}>
            {selected < 0 && <option value="" disabled>{model ? t(m, "modelChanged", { model: label }) : label}</option>}
            {options.map((item, index) => <option key={index} value={index}>{modelLabel(item.ref, knownModels)}</option>)}
          </Select>
        </div>;
      })}
    </div>
    {!modelsOnly && <>
      <div className={`ep-subhead${capability ? " ep-capability-filter" : ""}`}>
        {!capability && <strong>{t(m, personal ? "sharedSkills" : "availableSkills")}</strong>}
        <div className="search-field ep-search"><Search size={15} aria-hidden="true" />
          <input ref={searchInput} type="search" value={search} aria-label={searchLabel} placeholder={searchLabel} disabled={disabled}
            onChange={event => setSearch(event.currentTarget.value)} />
          {search && <HandoffIcon label={t(m, "clearSearch")} icon={X} onClick={clearSearch} disabled={disabled} />}
        </div>
        {capability && <label className="ep-follow"><input type="checkbox" checked={selectedOnly} disabled={disabled}
          onChange={event => updateCapability?.({ ...capability, selectedOnly: event.currentTarget.checked })} />{t(matrixMessages, "selectedOnly")}</label>}
      </div>
      <div className="ep-columns ep-skill-grid"><span>{capability ? t(matrixMessages, "ability") : t(m, "name")}</span>
        {executionRoles.map((role, index) => <span key={role}>{roleName[role]} {!capability && <b>{skillCounts[index]?.usable ?? 0}</b>}</span>)}
      </div>
      {capability && (filtered.length > 0 || !hasFilter) && <CapabilityHeading kind="skills" counts={skillCounts} />}
      {filtered.map(item => <div className="ep-skill-grid ep-skill-row" key={item.id} data-skill-scope={item.scope}>
        <div className="ep-skill"><div><code>{item.name}</code>
          {item.scope === "project" && <em>{t(m, "projectSkill")}</em>}
          {item.sources.length > 0 && <span>{item.sources.map(source => t(m, source)).join(", ")}</span>}
          {!item.available && <span className="ep-danger">{t(m, "unavailable")}</span>}
        </div>{item.description && <small>{item.description}</small>}</div>
        {executionRoles.map(role => {
          const ids = choice[role].skillIds;
          const checked = ids.includes(item.id);
          const changed = checked !== base[role].skillIds.includes(item.id);
          return <label key={role} className="ep-cell" data-changed={changed || undefined} data-invalid={skillIssue(role, item.id) || undefined}>
            <input type="checkbox" checked={checked} disabled={disabled || (!item.available && !checked)}
              aria-invalid={skillIssue(role, item.id) || undefined} aria-label={t(m, "roleSkill", { role: roleName[role], skill: item.name })}
              onChange={event => {
                update(updateRole(choice, role, { skillIds: event.currentTarget.checked ? [...ids, item.id] : ids.filter(id => id !== item.id) }));
                recoverFocus(event.currentTarget);
              }} />
            {changed && <small>{t(m, checked ? "added" : "removed")}</small>}
          </label>;
        })}
      </div>)}
      {!filtered.length && (!capability || !hasFilter) && <div className="ep-blank">{t(m, filter ? "noResults" : "emptySkills")}</div>}
      {mcpStatus}
      {capability && mcp && updateCapability && (!hasFilter || mcpRows.length > 0 || mcp.proposal?.readFailed) &&
        <TeamMcpSelection mcp={mcp} rows={mcpRows} view={capability} onView={updateCapability} filtered={hasFilter} disabled={disabled} icon={HandoffIcon} recoverFocus={recoverFocus} />}
      {capability && hasFilter && !filtered.length && !mcpRows.length && <div className="ep-blank">
        {t(matrixMessages, "noMatches")}<HandoffIcon icon={RotateCcw} label={t(matrixMessages, "clearFilters")} disabled={disabled}
          onClick={() => { updateCapability?.({ ...capability, selectedOnly: false }); clearSearch(); }} />
      </div>}
    </>}
  </>;
}

export function PlanColumns() {
  const { t } = useI18n();
  return <div className="ep-menu-grid ep-menu-captions" aria-hidden="true"><span>{t(m, "name")}</span><span>TaskLead</span><span>Worker</span></div>;
}

export function PlanRow({ name, choice, active, models, available, select, mark, disabled, compact }: {
  name: string; choice: Choice; active: boolean; models: ExecutionModelOption[]; available: ExecutionModelOption[];
  select(): void; mark?: string; disabled?: boolean; compact?: boolean;
}) {
  const { t } = useI18n();
  return <button type="button" className="ep-menu-grid ep-plan-choice" data-action-hint={compact ? name : undefined} data-hint-when-disabled aria-pressed={active} disabled={disabled} onClick={select}>
    <strong>{name}{mark && <small>{mark}</small>}</strong>
    {executionRoles.map(role => {
      const model = choice[role].model;
      const label = modelLabel(model, models) ?? t(m, "noModel");
      const valid = (compact && model?.source === "legacy") || available.some(item => sameModel(item.ref, model));
      const display = valid ? label : t(m, "modelChanged", { model: label });
      const option = compact && valid ? models.find(item => sameModel(item.ref, model)) : undefined;
      return <span className="ep-plan-model" key={role} data-action-hint={compact ? display : undefined}>
        <span className="ep-plan-role">{roleName[role]}</span>
        {compact && option ? <>
          <span aria-hidden="true" className="ep-plan-model-id">{option.modelId}</span><small aria-hidden="true">
            {model?.source === "managed" && label !== modelDetails(option) ? `${option.provider} · ${model.connectionId.slice(3)}` : [option.provider, option.endpointHost].filter(Boolean).join(" · ")}
          </small><span className="sr-only">{display}</span>
        </> : compact ? <span className="ep-plan-model-id">{display}</span> : display}
      </span>;
    })}
    {active && <Check size={16} aria-hidden="true" />}
  </button>;
}

export function TeamRoles({ choice, issues, models, skills, extra }: {
  choice: Choice; issues: ExecutionSelectionIssue[]; models: ExecutionModelOption[]; skills: ExecutionSkillOption[];
  extra?(role: ExecutionRole): ReactNode;
}) {
  const { t } = useI18n();
  return <span className="ep-members">{executionRoles.map(role => {
    const invalidIds = new Set(issues.flatMap(issue => issue.role === role && issue.kind === "skill" ? [issue.skillId] : []));
    const ids = choice[role].skillIds.filter(id => !invalidIds.has(id));
    const invalidModel = issues.some(issue => issue.role === role && issue.kind === "model");
    const model = modelLabel(choice[role].model, models) ?? t(m, "noModel");
    const modelText = invalidModel ? t(m, "modelChanged", { model }) : model;
    const skillList = t(m, "skillList", { names: ids.map(id => skills.find(skill => skill.id === id)?.name ?? id).join(", ") || t(m, "noSkills") });
    return <span className="ep-member" key={role} data-execution-role={role}>
      <Role role={role} /><span className={`ep-summary-model${invalidModel ? " ep-danger" : ""}`} data-action-hint={modelText}>{modelText}</span>
      <span className="ep-count" data-action-hint={skillList}>{t(m, "skillCount", { count: ids.length })}<span className="sr-only"> · {skillList}</span></span>
      {extra?.(role)}
    </span>;
  })}</span>;
}

function Plans({ presets, data, models, draft, status, select, manage, close }: {
  presets: ExecutionPreset[]; data: ExecutionCandidates; models: ExecutionModelOption[]; draft: Draft; status: ReactNode;
  select(preset: ExecutionPreset | null): void; manage(): void; close(): void;
}) {
  const { t } = useI18n();
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const active = panel.current?.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? panel.current?.querySelector<HTMLElement>('button.ep-plan-choice');
    active?.focus({ preventScroll: true });
    active?.scrollIntoView({ block: "nearest" });
  }, []);
  const keys = (event: KeyboardEvent<HTMLElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    if (!items.length) return;
    const target = event.target as HTMLButtonElement;
    if (event.key === "Tab" && target === items[event.shiftKey ? 0 : items.length - 1]) {
      event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0]?.focus(); return;
    }
    const choices = items.filter(item => item.classList.contains("ep-plan-choice"));
    const index = choices.indexOf(target);
    if (index < 0) return;
    const next = ({ ArrowDown: (index + 1) % choices.length, ArrowUp: (index + choices.length - 1) % choices.length,
      Home: 0, End: choices.length - 1 } as Record<string, number>)[event.key];
    if (next !== undefined) { event.preventDefault(); choices[next]?.focus(); }
  };
  return <div className="ep-menu-layer" onPointerDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section ref={panel} className="ep-menu" role="dialog" aria-label={t(m, "choosePreset")} onKeyDown={keys}>
      <div className="ep-menu-head"><strong>{t(m, "preset")}</strong><small>{t(m, "personal")}</small>
        <HandoffIcon label={t(m, "manage")} icon={Settings} onClick={manage} />
      </div>
      <PlanColumns />
      <div className="ep-menu-body">
        {[null, ...presets].map(preset => <PlanRow key={preset?.id ?? "default"} name={preset?.name ?? t(m, "defaultPreset")}
          choice={preset ? applyExecutionPreset(preset, data.defaults) : defaultsOf(data)} active={preset?.id === draft.source?.id}
          models={models} available={data.models} select={() => select(preset)} />)}
        {status ?? (!presets.length && <p className="ep-hint">{t(m, "noPresets")}</p>)}
      </div>
      {isAdjusted(draft) && <p className="ep-menu-hint">{t(m, "switchHint")}</p>}
    </section>
  </div>;
}

export function PresetDetails({ choice, modelsOnly, models, skills }: { choice: Choice; modelsOnly: boolean; models: ExecutionModelOption[]; skills: ExecutionSkillOption[] }) {
  const { t } = useI18n();
  return <div className="ep-preset-details">{executionRoles.map(role => <div key={role}>
    <div className="ep-preset-role"><Role role={role} /> <span>{modelLabel(choice[role].model, models) ?? t(m, "noModel")}</span></div>
    <small>{modelsOnly ? t(m, "onlyModels") : choice[role].skillIds.map(id => skills.find(item => item.id === id)?.name ?? id).join(", ") || t(m, "noSkills")}</small>
  </div>)}</div>;
}
export function presetChoice(preset: ExecutionPresetFields): Choice {
  return {
    taskLead: { model: preset.models.taskLead, skillIds: preset.skills?.taskLead ?? [] },
    worker: { model: preset.models.worker, skillIds: preset.skills?.worker ?? [] },
  };
}

export function PresetForm({ form, initial, data, models, skills, search, setSearch, save, close, pending, error, resetError, libraryOnly, recovery }: {
  form: PresetFormTarget; initial: Choice; data: ExecutionCandidates; models: ExecutionModelOption[]; skills: ExecutionSkillOption[];
  search: string; setSearch(value: string): void; save(fields: ExecutionPresetFields): void; close(): void; pending: boolean; error: Error | null; resetError(): void;
  libraryOnly?: boolean; recovery?: { blocked: boolean; content: ReactNode };
}) {
  const { t, locale } = useI18n();
  const copy = form.kind === "copy";
  const record = form.kind === "edit" ? form.record : null;
  const input = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const [name, setName] = useState(record?.name ?? "");
  const [modelsOnly, setModelsOnly] = useState(!copy && !record?.skills);
  const [base] = useState<Choice>(() => record ? presetChoice(record) : copy ? initial : {
    taskLead: { model: initial.taskLead.model?.source === "managed" ? initial.taskLead.model : null, skillIds: [] },
    worker: { model: initial.worker.model?.source === "managed" ? initial.worker.model : null, skillIds: [] },
  });
  const [choice, setChoice] = useState(base);
  const [missingName, setMissingName] = useState(false);
  const team = complete(choice);
  const values = team && portableExecutionPreset(name.trim(), team, !modelsOnly, skills);
  const preview = values ? presetChoice(values) : choice;
  const excluded = [...new Set(executionRoles.flatMap(role => choice[role].skillIds))]
    .map(id => skills.find(item => item.id === id && item.scope === "project")?.name).filter(Boolean);
  const checkChoice = values ? preview : choice;
  const issues = issuesFor(checkChoice, data);
  const errorIssues = error instanceof ExecutionHandoffError ? error.issues : [];
  useLayoutEffect(() => { input.current?.focus({ preventScroll: true }); }, []);

  return <form className="ep-panel ep-form" onSubmit={event => {
    event.preventDefault();
    if (pending || !values || issues.length || recovery?.blocked) return;
    if (!values.name) { setMissingName(true); input.current?.focus(); return; }
    save(values);
  }}>
    <div className="ep-panel-head"><h2>{t(m, copy ? "saveAs" : record ? "editPreset" : "newPreset")}</h2>
      <HandoffIcon label={t(m, "cancelForm")} icon={X} onClick={close} disabled={pending} />
    </div>
    <div className="ep-scroll">
      <div className="ep-name">
        <label htmlFor={nameId}>{t(m, "presetName")}</label>
        <input id={nameId} ref={input} value={name} autoComplete="off" maxLength={100} disabled={pending} aria-invalid={missingName || (error instanceof ApiError && error.code === "EXECUTION_PRESET_NAME_CONFLICT") || undefined}
          onKeyDown={event => { if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault(); }}
          onChange={event => { setName(event.currentTarget.value); setMissingName(false); resetError(); }} />
      </div>
      {missingName && <p className="ep-danger" role="alert">{t(m, "nameRequired")}</p>}
      {copy && <p className="ep-hint">{t(m, "copyHint")}</p>}
      <label className="ep-follow"><input type="checkbox" checked={modelsOnly} disabled={pending} onChange={event => { setModelsOnly(event.currentTarget.checked); resetError(); }} />{t(m, "onlyModels")}</label>
      {copy ? <>
        <h3>{t(m, "willSave")}</h3>
        <PresetDetails choice={preview} modelsOnly={modelsOnly} models={models} skills={skills} />
        <div className="ep-scope-note"><Folder size={16} aria-hidden="true" /><div>{t(m, "excluded")}
          {excluded.length > 0 && <p>{t(m, "excludedSkills", { names: excluded.join(", ") })}</p>}
        </div></div>
        {team && !values && <p className="ep-danger">{t(m, libraryOnly ? "taskManagedOnly" : "managedOnly")}</p>}
      </> : <Matrix data={data} knownModels={models} knownSkills={skills} choice={choice} base={base} update={value => { setChoice(value); resetError(); }}
        personal modelsOnly={modelsOnly} search={search} setSearch={setSearch} disabled={pending} issues={issues} />}
      {(issues.length > 0 || errorIssues.length > 0 || error) && <div className="ep-form-error" role="alert">
        {issues.length > 0 && <IssueList issues={issues} choice={checkChoice} models={models} skills={skills} />}
        {errorIssues.length ? <IssueList issues={errorIssues} choice={checkChoice} models={models} skills={skills} /> : error && presentError(locale, error)}
      </div>}
      {recovery?.content}
    </div>
    <footer className="ep-form-footer">
      {pending ? <span role="status">{t(m, "saving")}</span> : libraryOnly && <span>{t(m, "taskLibrarySaveHint")}</span>}
      <HandoffIcon type="submit" icon={Save} label={t(m, copy && !libraryOnly ? "saveAndUse" : "save")} variant="outline" disabled={pending || !values || issues.length > 0 || recovery?.blocked} />
    </footer>
  </form>;
}

/** The card owns the lifetime of the draft. Sheets and subviews never reload it
 * from a preset record or from updated project defaults once initialized. */
export function useExecutionHandoff({ proposalId, active, open, creating, mcpReview, onConfigure }: {
  proposalId: string; active: boolean; open: boolean; creating: boolean; mcpReview?: ExecutionMcpReview; onConfigure(anchor: HTMLElement): void;
}) {
  const showToast = useToast();
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const settings = useModelConfiguration();
  const settingsRevision = useRef(settings.query.data?.revision);
  const [draft, setDraft] = useState<Draft | null>(null);
  // MCP belongs to this proposal, never to the personal preset Draft.
  const [mcpDraft, setMcpDraft] = useState<TeamMcp | undefined>(() => mcpReview && ({ taskLead: mcpReview.taskLead.scopes, worker: mcpReview.worker.scopes }));
  const [capability, setCapability] = useState(newCapabilityView);
  const teamScroll = useRef<HTMLDivElement>(null);
  const teamScrollTop = useRef(0);
  const needsCatalog = !!mcpReview && executionRoles.some(role => mcpReview[role].scopes.length > 0);
  const mcpCatalog = useMcpGrants(active && open && needsCatalog);
  const [mcpReport, setMcpReport] = useState<TaskMcpIssue[]>([]);
  const mcpAvailability = useMemo(() => mcpReview && teamMcpReview(mcpReview, mcpCatalog.isError ? undefined : mcpCatalog.data), [mcpReview, mcpCatalog.data, mcpCatalog.isError]);
  const catalogPending = needsCatalog && !mcpCatalog.data && !mcpCatalog.isError;
  const mcpInvalid = !!(mcpDraft && mcpAvailability && unavailableMcp(mcpDraft, mcpAvailability.limit));
  const mcp: MatrixMcp | undefined = mcpDraft && mcpAvailability && { ...mcpAvailability, draft: mcpDraft, onChange: value => {
    setMcpDraft(value);
    setMcpReport(issues => issues.filter(issue => value[issue.role].some(scope => scope.serverId === issue.serverId && scope.connectionVersion === issue.connectionVersion &&
      (!issue.toolNames?.length || issue.toolNames.some(name => scope.toolNames.includes(name))))));
  },
    proposal: { loading: catalogPending, readFailed: needsCatalog && mcpCatalog.isError, reload: () => void mcpCatalog.refetch() } };
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [managing, setManaging] = useState(false);
  const [form, setForm] = useState<PresetFormTarget | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ preset: ExecutionPreset; origin: HTMLElement } | null>(null);
  const [search, setSearch] = useState("");
  const [formSearch, setFormSearch] = useState("");
  const [notice, setNotice] = useState<{ text: string; undo?: Draft } | null>(null);
  const [report, setReport] = useState<IssueReport | null>(null);
  const [known, setKnown] = useState<{ models: ExecutionModelOption[]; skills: ExecutionSkillOption[] }>({ models: [], skills: [] });
  const trigger = useRef<HTMLButtonElement>(null);
  const tune = useRef<HTMLButtonElement>(null);
  const saveAs = useRef<HTMLButtonElement>(null);
  const teamBack = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const matrix = useRef<HTMLElement>(null);
  const activeWrite = useRef(false);
  const candidates = useQuery({ queryKey: ["execution-team-candidates", currentProjectId, proposalId], enabled: active && open,
    queryFn: ({ signal }) => api<ExecutionCandidates>("/api/execution-team-candidates", undefined, { signal }), retry: false, refetchOnWindowFocus: false });
  const library = useQuery({ queryKey: presetsKey, enabled: active && open && (menu || managing),
    queryFn: ({ signal }) => api<{ presets: ExecutionPreset[] }>(presetPath, undefined, { signal }), retry: false });
  const data = candidates.data;
  useEffect(() => {
    const revision = settings.query.data?.revision;
    if (settings.open || settingsRevision.current === revision) return;
    settingsRevision.current = revision;
    if (open && active) void candidates.refetch();
  }, [open, active, settings.open, settings.query.data?.revision, candidates.refetch]);
  useEffect(() => {
    if (!data || !active) return;
    setDraft(value => value ?? newDraft(data, null));
    setKnown(value => ({ models: mergeKnown(data.models, value.models, (a, b) => sameModel(a.ref, b.ref)),
      skills: mergeKnown(data.skills, value.skills, (a, b) => a.id === b.id) }));
  }, [data, active]);
  const models = useMemo(() => mergeKnown(data?.models ?? [], known.models, (a, b) => sameModel(a.ref, b.ref)), [data?.models, known.models]);
  const skills = useMemo(() => mergeKnown(data?.skills ?? [], known.skills, (a, b) => a.id === b.id), [data?.skills, known.skills]);

  const focus = (get: () => HTMLElement | null | undefined) => requestAnimationFrame(() => get()?.focus({ preventScroll: true }));
  const onCloseMenu = () => { setMenu(false); focus(() => trigger.current); };
  const onCloseManage = () => { setManaging(false); setConfirmDelete(null); focus(() => trigger.current); };
  const onCloseForm = (target = form) => { setForm(null); focus(() => target?.kind === "edit" ? target.origin : saveAs.current); };
  const leaveEditor = (restoreFocus = true) => { setEditing(false); if (restoreFocus) focus(() => tune.current); };
  useLayoutEffect(() => { if (teamScroll.current && editing) teamScroll.current.scrollTop = teamScrollTop.current; }, [editing, open, form, managing]);
  const enterEditor = (check = false) => {
    setEditing(true); setMenu(false);
    if (check) setSearch("");
    focus(() => check ? matrix.current?.querySelector<HTMLElement>('select[aria-invalid="true"], input[aria-invalid="true"]') ?? teamBack.current : teamBack.current);
  };
  const update = (current: Choice) => { setDraft(before => before && ({ ...before, current })); setNotice(null); };
  const apply = (preset: ExecutionPreset | null) => {
    if (!data || !draft) return;
    setDraft(newDraft(data, preset)); setReport(null); setMenu(false); setManaging(false); setConfirmDelete(null);
    setNotice(isAdjusted(draft) ? { text: t(m, "switched"), undo: draft } : null);
    focus(() => trigger.current);
  };
  const invalidateLibrary = () => client.invalidateQueries({ queryKey: presetsKey });
  const save = useMutation({
    mutationFn: ({ fields, target }: { fields: ExecutionPresetFields; target: PresetFormTarget }) => target.kind === "edit" && target.record
      ? postExecutionHandoff<ExecutionPreset>(`${presetPath}/${target.record.id}`, { ...fields, expectedVersion: target.record.version })
      : postExecutionHandoff<ExecutionPreset>(presetPath, fields),
    onSuccess: (saved, { target }) => {
      if (target.kind === "copy" && data) setDraft(value => value && ({ ...newDraft(data, saved), current: value.current }));
      onCloseForm(target);
      setNotice({ text: t(m, target.kind === "copy" ? "savedAs" : "saved", { name: saved.name }) });
      void invalidateLibrary();
    },
    onError: error => {
      if (error instanceof ExecutionHandoffError && error.issues.length) void candidates.refetch();
      if (error instanceof ApiError && error.code === "EXECUTION_PRESET_VERSION_CONFLICT") void invalidateLibrary();
    },
    onSettled: () => { activeWrite.current = false; },
  });
  const remove = useMutation({
    mutationFn: (preset: ExecutionPreset) => postExecutionHandoff(`${presetPath}/${preset.id}/delete`, { expectedVersion: preset.version, confirmed: true }),
    onSuccess: (_, preset) => {
      setConfirmDelete(null); setNotice(null); showToast(t(m, "deleted", { name: preset.name }));
      void invalidateLibrary(); focus(() => add.current);
    },
    onError: error => {
      if (error instanceof ApiError && error.code === "EXECUTION_PRESET_VERSION_CONFLICT") void invalidateLibrary();
    },
    onSettled: () => { activeWrite.current = false; },
  });
  const writing = save.isPending || remove.isPending;
  const busy = creating || writing;
  const cancelRemoval = () => { const anchor = confirmDelete?.origin; setConfirmDelete(null); remove.reset(); focus(() => anchor?.isConnected ? anchor : add.current); };
  const back = () => {
    if (!active) return false;
    if (busy || activeWrite.current) return true;
    if (menu) onCloseMenu();
    else if (form && formSearch && document.activeElement?.closest(".ep-form .ep-search")) setFormSearch("");
    else if (form) onCloseForm();
    else if (confirmDelete) cancelRemoval();
    else if (managing) onCloseManage();
    else if (editing && search) { setSearch(""); focus(() => matrix.current?.querySelector(".ep-search input")); }
    else if (editing && capability.selectedOnly) { setCapability({ ...capability, selectedOnly: false }); focus(() => matrix.current?.querySelector(".ep-search input")); }
    else if (editing) leaveEditor();
    else return false;
    return true;
  };
  const resetView = () => {
    setEditing(false); setMenu(false); setManaging(false); setForm(null); setConfirmDelete(null);
    setNotice(null);
  };
  useEffect(() => { if (!open || !active) resetView(); }, [open, active]);

  const issues = draft && data ? issuesFor(draft.current, data, report) : [];
  const reject = (error: ExecutionHandoffError, choice: Choice) => {
    if (isMcpTeamConflict(error)) {
      setMcpReport(error.mcpIssues);
      setCapability(view => ({ selectedOnly: false, expanded: new Set([...view.expanded, ...error.mcpIssues.map(mcpScopeKey)]) }));
      void mcpCatalog.refetch();
      enterEditor(true);
    }
    if (!error.issues.length) return;
    setReport({ choice, issues: error.issues });
    void candidates.refetch();
  };
  const refresh = () => { void candidates.refetch().then(result => { if (result.isSuccess) setReport(null); }); };
  const health = candidates.isError && <div className="ep-health" role="alert">
    <span>{t(m, "teamFailed")} {presentError(locale, candidates.error)}</span><HandoffIcon label={t(m, "retryTeam")} icon={RotateCcw} onClick={refresh} disabled={candidates.isFetching || busy} />
  </div>;
  const execution = draft && complete(draft.current);
  const team = execution && (mcpDraft ? { ...execution, mcp: mcpDraft } : execution);
  const adjust = !!draft && isAdjusted(draft);
  const activeName = draft?.source?.name ?? t(m, "defaultPreset");
  const presets = library.data?.presets ?? [];
  const libraryStatus = library.isError ? <div className="ep-health" role="alert">
    <span>{t(m, "libraryFailed")} {presentError(locale, library.error)}</span><HandoffIcon label={t(m, "retryLibrary")} icon={RotateCcw} onClick={() => void library.refetch()} disabled={library.isFetching || busy} />
  </div> : library.isPending ? <p className="ep-hint" role="status">{t(m, "loadLibrary")}</p> : null;
  const refreshModels = issues.some(issue => issue.kind === "model");
  const formPage = active && !!form;
  const managePage = active && managing;
  const layer = formPage ? (form?.kind === "copy" ? "copy" : "form") : managePage ? "manage" : null;
  const editPage = active && editing;
  const teamToolbar = active && <>
    <section className="ep-summary" aria-label={t(m, "currentTeam")} data-adjusted={adjust} inert={menu || !!layer}>
      <div className="ep-scheme"><strong>{t(m, "preset")}</strong>
        {draft && data && <Button ref={trigger} type="button" size="default" variant="outline" className="ep-trigger"
          aria-label={t(m, "openPresets", { name: activeName, adjusted: adjust ? ` · ${t(m, "adjusted")}` : "" })}
          data-action-hint={activeName} data-hint-collapsed-only data-hint-when-disabled aria-haspopup="dialog" aria-expanded={menu} disabled={busy} onClick={() => setMenu(value => !value)}>
          <span>{activeName}</span>{adjust && <em>{t(m, "adjusted")}</em>}<ChevronDown size={15} aria-hidden="true" />
        </Button>}
      </div>
      {!draft || !data ? (!candidates.isError && <p className="ep-hint" role="status">{t(m, "loadTeam")}</p>) : <>
        <TeamRoles choice={draft.current} issues={issues} models={models} skills={skills} extra={role => {
          if (!mcpDraft || !mcpAvailability?.rows.length) return;
          const label = t(mcpMessages, "teamCount", { count: mcpToolCount(mcpDraft[role]) });
          return <span className="mcp-team-count" data-action-hint={label}>{label}</span>;
        }} />
        <div className="ep-tools">
          {adjust && <HandoffIcon label={t(m, "reset")} icon={RotateCcw} disabled={busy} onClick={() => { update(draft.base); focus(() => tune.current); }} />}
          <HandoffIcon ref={saveAs} label={t(m, "saveAs")} icon={BookmarkPlus} disabled={busy} onClick={() => { save.reset(); setFormSearch(""); setForm({ kind: "copy" }); }} />
          <HandoffIcon ref={tune} label={t(m, editing ? "collapseTeam" : "editTeam")} icon={SlidersHorizontal} aria-expanded={editing}
            disabled={busy} onClick={() => editing ? leaveEditor() : enterEditor()} />
        </div>
      </>}
    </section>
    {(health || issues.length > 0 || mcpInvalid) && <div className="ep-problems" inert={menu || !!layer}>
      {health}
      {mcpInvalid && <div className="ep-health" role="alert"><span>{t(mcpMessages, "teamStaleTool")}</span>
        {!editing && <HandoffIcon label={t(m, "checkTeam")} icon={SlidersHorizontal} onClick={() => enterEditor()} disabled={busy} />}
      </div>}
      {draft && issues.length > 0 && <div className="ep-health" role="alert">
        <IssueList issues={issues} choice={draft.current} models={models} skills={skills} />
        <div className="ep-tools">
          {refreshModels && <HandoffIcon label={t(m, "configureModels")} icon={Settings} disabled={busy} onClick={event => onConfigure(event.currentTarget)} />}
          {!editing && <HandoffIcon label={t(m, "checkTeam")} icon={SlidersHorizontal} disabled={busy} onClick={() => enterEditor(true)} />}
          {!candidates.isError && <HandoffIcon label={t(m, "retryTeam")} icon={RotateCcw} disabled={busy || candidates.isFetching} onClick={refresh} />}
        </div>
      </div>}
    </div>}
  </>;
  const dialogBody = active && data && draft && <>
    {editing && <section ref={matrix} className="ep-panel ep-editor" aria-label={t(m, "currentTeam")} inert={menu || !!layer}>
      <div className="ep-panel-head"><h2>{t(m, "currentTeam")}</h2><HandoffIcon ref={teamBack} label={t(m, "backToProposal")} icon={ArrowLeft} onClick={() => leaveEditor()} disabled={busy} /></div>
      <div className="ep-scroll" ref={teamScroll} onScroll={event => { teamScrollTop.current = event.currentTarget.scrollTop; }}>
        <p className="ep-hint">{mcp ? t(matrixMessages, "proposalHint") : t(m, "teamHint")}</p>
        <Matrix data={data} knownModels={models} knownSkills={skills} choice={draft.current} base={draft.base} update={update} search={search} setSearch={setSearch}
          disabled={busy} issues={issues} capability={capability} updateCapability={setCapability} mcp={mcp} mcpStatus={mcpReport.length > 0 && <div className="ep-health" role="alert">
            <ul className="ep-issues">{mcpReport.map(issue => <li key={`${issue.role}:${issue.serverId}:${issue.code}`}>{t(matrixMessages, "mcpIssue", {
              role: roleName[issue.role], subject: [mcp?.rows.find(row => row.id === issue.serverId)?.name ?? issue.serverId, ...(issue.toolNames ?? [])].join(" / "),
              reason: t(matrixMessages, issue.code),
            })}</li>)}</ul>
          </div>} />
      </div>
    </section>}
    {menu && <Plans presets={presets} data={data} draft={draft} models={models} status={libraryStatus} select={apply}
      manage={() => { setMenu(false); setManaging(true); focus(() => add.current); }} close={onCloseMenu} />}
    {notice && !layer && !menu && <div className="ep-notice" role="status"><span>{notice.text}</span>
      {notice.undo && <HandoffIcon label={t(m, "undoSwitch")} icon={Undo2} disabled={busy} onClick={() => { setDraft(notice.undo!); setReport(null); setNotice(null); focus(() => trigger.current); }} />}
    </div>}
  </>;
  const subpage = active && data && draft && <>
    {managing && <section className="ep-panel ep-library" hidden={formPage} aria-label={t(m, "manage")}>
      <div className="ep-panel-head"><h2>{t(m, "manage")}</h2><HandoffIcon label={t(m, "backToProposal")} icon={ArrowLeft} disabled={busy} onClick={onCloseManage} /></div>
      <div className="ep-scroll">
        <div className="ep-library-row-head"><h3>{t(m, "myPresets")}</h3>
          <HandoffIcon ref={add} label={t(m, "newPreset")} icon={Plus} disabled={busy || !!confirmDelete} onClick={event => { save.reset(); setFormSearch(""); setForm({ kind: "edit", record: null, origin: event.currentTarget }); }} />
        </div>
        <p className="ep-hint">{t(m, "manageHint")}</p>
        {libraryStatus ?? (!presets.length && <p className="ep-blank">{t(m, "noPresets")}</p>)}
        {presets.map(preset => <section className="ep-library-row" key={preset.id}>
          <div className="ep-library-row-head"><strong>{preset.name}</strong><div className="ep-tools">
            <HandoffIcon label={t(m, "editNamed", { name: preset.name })} icon={Pencil} disabled={busy || !!confirmDelete} onClick={event => { save.reset(); setFormSearch(""); setForm({ kind: "edit", record: preset, origin: event.currentTarget }); }} />
            <HandoffIcon label={t(m, "deleteNamed", { name: preset.name })} icon={Trash2} disabled={busy || !!confirmDelete} onClick={event => { remove.reset(); setConfirmDelete({ preset, origin: event.currentTarget }); }} />
            <HandoffIcon label={t(m, "applyNamed", { name: preset.name })} icon={ArrowRight} disabled={busy || !!confirmDelete} onClick={() => apply(preset)} />
          </div></div>
          <PresetDetails choice={presetChoice(preset)} modelsOnly={!preset.skills} models={models} skills={skills} />
        </section>)}
        {confirmDelete && <ConfirmDialog kind="preset" title={t(m, "deleteNamed", { name: confirmDelete.preset.name })}
          cancel={t(m, "cancelDelete")} action={t(m, "confirmDelete")} onCancel={cancelRemoval}
          busy={busy} pendingText={t(m, "deleting")}
          error={remove.isError && presentError(locale, remove.error)}
          onConfirm={() => {
            if (activeWrite.current) return;
            activeWrite.current = true;
            remove.mutate(confirmDelete.preset);
          }}>
          {t(m, "deleteQuestion", { name: confirmDelete.preset.name })}
        </ConfirmDialog>}
        {notice && !form && <p className="ep-hint" role="status">{notice.text}</p>}
      </div>
    </section>}
    {form && <PresetForm form={form} initial={draft.current} data={data} models={models} skills={skills} search={formSearch} setSearch={setFormSearch}
      pending={writing} error={save.error} resetError={save.reset} close={() => onCloseForm()} save={fields => {
        if (activeWrite.current) return;
        activeWrite.current = true; save.mutate({ fields, target: form });
      }} />}
  </>;
  return { team, blocked: !team || !!issues.length || mcpInvalid || (mcpReport.length > 0 && mcpCatalog.isFetching), busy, back, editPage, menu: active && menu, layer, teamToolbar, dialogBody, subpage, reject,
    returnToReader: () => leaveEditor(false),
  };
}
