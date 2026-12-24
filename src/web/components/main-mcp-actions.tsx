import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronRight, RotateCcw, Square, X } from "lucide-react";
import type { Role } from "../../shared/contracts";
import type { MainMcpActionCard, MainMcpActionDecision, MainMcpGrantSelection, MainMcpStep, MainMcpStepResult } from "../../shared/main-mcp-actions";
import { ApiError, mainMcpActionsKey, mcpGrantsKey, mcpServersKey, submitMainMcpDecision } from "../api";
import { useI18n } from "../i18n";
import { mainMcpActionMessages as m } from "../i18n/main-mcp-actions.messages";
import { mcpSettingsMessages as settings } from "../i18n/mcp-settings.messages";
import { McpIconButton, McpTarget, McpToolList, mcpTestStatus } from "./mcp-split";
import "./main-mcp-actions.css";

const steps = ["save", "test", "grant"] as const;
const names = { main: "Main", taskLead: "TaskLead", worker: "Worker" } as const;
const confirmLabel = { save: "confirmSave", test: "confirmTest", "save-and-test": "confirmSaveTest", grant: "confirmGrant" } as const;

type Selection = Partial<Record<Role, string[]>>;

function GrantChoices({ roles, inventory, draft, update, disabled }: {
  roles: MainMcpActionCard["roles"]; inventory: NonNullable<MainMcpActionCard["inventory"]>;
  draft: Selection; update(role: Role, tools: string[]): void; disabled: boolean;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(roles[0]!.role);
  const [reading, setReading] = useState(false);
  const pointer = useRef<HTMLButtonElement>(null), back = useRef<HTMLButtonElement>(null);
  const scroll = useRef<{ list: HTMLElement; top: number } | null>(null);
  const restore = useRef(false);
  const headingId = useId();
  const entry = roles.find(role => role.role === selected) ?? roles[0]!;
  const selectedNames = draft[entry.role] ?? [];
  const tools = inventory.toolNames.map(name => ({ name }));
  const total = tools.length;
  useLayoutEffect(() => {
    if (reading && back.current?.getClientRects().length) back.current.focus({ preventScroll: true });
    if (!reading && restore.current) {
      if (scroll.current) scroll.current.list.scrollTop = scroll.current.top;
      pointer.current?.focus({ preventScroll: true });
      restore.current = false;
    }
  }, [reading]);
  const toRoles = () => { restore.current = true; setReading(false); };
  return <div className="main-mcp-choices" data-reading={reading} onKeyDown={event => {
    if (event.key === "Escape" && reading && back.current?.getClientRects().length) {
      event.preventDefault(); event.stopPropagation(); toRoles();
    }
  }}>
    <ul aria-label={t(m, "roles")} className="main-mcp-role-list">
      {roles.map(({ role }) => <li key={role}>
        <button type="button" className="mcp-server-name" aria-label={names[role]} aria-current={entry.role === role || undefined} aria-controls={headingId}
          onClick={event => {
            const button = event.currentTarget;
            const list = button.closest<HTMLElement>(".messages");
            scroll.current = list ? { list, top: list.scrollTop } : null;
            pointer.current = button;
            setSelected(role);
            setReading(true);
          }}>
          <span><strong>{names[role]}</strong><small>{t(settings, "selectedCount", { selected: draft[role]?.length ?? 0, count: total })}</small></span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </li>)}
    </ul>
    <section className="main-mcp-role-detail" id={headingId} aria-label={t(m, "toolsForRole", { role: names[entry.role] })}>
      <div className="main-mcp-role-head">
        <McpIconButton ref={back} className="main-mcp-back" label={t(m, "back")} onClick={toRoles}><ArrowLeft size={16} aria-hidden="true" /></McpIconButton>
        <h4>{t(m, "toolsForRole", { role: names[entry.role] })}</h4>
      </div>
      <p className="mcp-note">{entry.previousToolNames.length ? <>{t(m, "priorTools")}: {entry.previousToolNames.map(name => <code key={name}>{name} </code>)}</> : t(m, "noPriorTools")}</p>
      <McpToolList tools={tools} checked={selectedNames} toolDisabled={() => disabled}
        toolLabel={name => t(m, "selectTool", { role: names[entry.role], name })}
        onToolChange={(name, checked) => update(entry.role, checked ? [...selectedNames, name] : selectedNames.filter(value => value !== name))} />
    </section>
  </div>;
}

function Step({ step, result }: { step: MainMcpStep; result: MainMcpStepResult }) {
  const { t } = useI18n();
  const failure = result.status === "failed" && result.reason;
  const detail = !failure ? null : failure === "no-tools" ? t(settings, "zeroTools") :
    failure === "unavailable" || failure === "conflict" || failure === "stale" ? t(m, failure) :
    t(settings, failure === "close" ? "closeFailure" : failure);
  return <li data-step={step} data-status={result.status}>
    <span>{t(m, step)}</span><strong>{t(m, result.status === "cancelled" ? "stepCancelled" : result.status)}</strong>
    {detail && <p>{detail}</p>}
  </li>;
}

// One draft per server-issued revision. A new stage never inherits checkmarks from an earlier stage.
export function MainMcpAction({ card, projectName, readError, connected, recheck }: {
  card: MainMcpActionCard; projectName: string; readError: boolean; connected: boolean; recheck(): void;
}) {
  const { t, locale } = useI18n();
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const client = useQueryClient();
  const [draft, setDraft] = useState<{ revision: number; selections: Selection }>();
  const [elapsed, setElapsed] = useState(false);
  const pending = card.status === "pending";
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => { setElapsed(true); recheck(); }, Math.max(0, Date.parse(card.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [card.expiresAt, pending, recheck]);

  const key = ["main-mcp-decision", card.projectId, card.sessionId, card.id] as const;
  const mutationKey = [...key, card.revision];
  const filters = { mutationKey, exact: true };
  const [attempt] = useMutationState({ filters, select: mutation => mutation.state });
  const earlierPending = useMutationState({ filters: { mutationKey: key, status: "pending",
    predicate: mutation => mutation.options.mutationKey?.at(-1) !== card.revision } }).length > 0;
  const queryKey = mainMcpActionsKey(card.sessionId);
  const decision = useMutation({
    mutationKey, gcTime: Infinity, networkMode: "always", retry: false,
    mutationFn: (input: MainMcpActionDecision) => submitMainMcpDecision(card.sessionId, card.id, input),
    // Only a read may recover a decision whose response is missing or stale.
    onSettled: () => { void Promise.all([
      client.invalidateQueries({ queryKey }),
      client.invalidateQueries({ queryKey: mcpGrantsKey }),
      client.invalidateQueries({ queryKey: mcpServersKey }),
    ]); },
  });
  const uncertain = (pending || card.status === "applying") && attempt && !earlierPending && attempt.status === "error";
  const canDecide = pending && !elapsed && connected && !readError && !attempt && !earlierPending;
  const canCancelTest = card.status === "applying" && card.steps.test?.status === "running" && connected && !readError && !attempt;
  const status = pending && elapsed ? "expired" : pending && (attempt?.status === "pending" || earlierPending) ? "submitting" : card.status;
  const confirmableTarget = !!card.target && (card.action !== "test" && card.action !== "save-and-test" || card.target.type === "http" || "actualCwd" in card.target);
  const selection = draft?.revision === card.revision ? draft.selections : {};
  const selections: MainMcpGrantSelection[] = card.roles.flatMap(({ role }) => {
    const toolNames = card.inventory?.toolNames.filter(name => selection[role]?.includes(name));
    return toolNames?.length ? [{ role, toolNames }] : [];
  });
  const canConfirm = canDecide && confirmableTarget && (card.action !== "grant" || selections.length > 0);
  const submit = (answer: "confirm" | "cancel") => {
    if ((answer === "confirm" ? !canConfirm || Date.now() >= Date.parse(card.expiresAt) : !canDecide && !canCancelTest) ||
        client.getMutationCache().find(filters)) return;
    heading.current?.focus({ preventScroll: true });
    const common = { requestId: card.requestId, expectedRevision: card.revision };
    if (answer === "cancel") decision.mutate({ ...common, action: card.action, decision: answer });
    else if (card.action === "grant") decision.mutate({ ...common, action: "grant", decision: answer, selections });
    else decision.mutate({ ...common, action: card.action, decision: answer });
  };

  const recorded = steps.flatMap(step => card.steps[step] ? [{ step, result: card.steps[step]! }] : []);
  const history = status === "resolved" || status === "cancelled" || status === "expired";
  const partial = history && recorded.some(item => item.result.status === "success") && recorded.some(item => item.result.status !== "success");
  const recheckNeeded = uncertain || readError || recorded.some(item => item.result.status === "unknown");
  const test = card.lastTest;
  return <section aria-labelledby={title} className="skill-action-card main-mcp-card" data-mcp-action-id={card.id} data-action={card.action} data-revision={card.revision} data-status={status}>
    <header className="skill-action-head">
      <h3 id={title} ref={heading} tabIndex={-1}>{t(m, "heading", { name: card.server.name })}</h3>
      <p role="status">{t(m, status)}</p>
    </header>
    <div className="main-mcp-context"><strong>{t(m, "project", { name: projectName })}</strong><span>{t(settings, card.server.type)}{!card.server.enabled && ` · ${t(settings, "off")}`}</span></div>
    <div className="main-mcp-target">
      <h4>{t(m, "target")}</h4>
      {pending && !elapsed && (card.action === "test" || card.action === "save-and-test") &&
        <p className="mcp-feedback" data-tone="warning">{t(settings, card.risk === "local-program" ? "localRisk" : "networkRisk")}</p>}
      <McpTarget target={card.target} fields={card.credentialFields} />
    </div>
    <div aria-live="polite">
      <ul className="skill-action-result main-mcp-steps">{recorded.map(({ step, result }) => <Step key={step} step={step} result={result} />)}</ul>
    </div>
    {test && <p className="mcp-test-meta">
      <span className="mcp-state" data-status={mcpTestStatus(test)}>{t(settings, mcpTestStatus(test))}</span>
      {test.status === "success" && <span>{t(settings, "toolCount", { count: test.toolCount })}</span>}
      <time dateTime={test.finishedAt}>{t(settings, "lastTest", { time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(test.finishedAt)) })}</time>
    </p>}
    {!history && <div className="skill-action-impact">
      <h4>{t(m, card.action)}</h4>
      {(card.action === "save" || card.action === "save-and-test") && <p>{t(m, "saveScope")}</p>}
      {(card.action === "test" || card.action === "save-and-test") && <>
        <p>{t(m, "testScope")} {t(settings, "testOnly")}</p>
        {card.roles.length > 0 && <p>{t(m, "afterTest")}</p>}
      </>}
      {card.action === "grant" && <p>{t(m, "chooseTools")}</p>}
      {pending && !elapsed && <p className="mcp-note">{t(m, "expires", { time: new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(new Date(card.expiresAt)) })}</p>}
    </div>}
    {card.roles.length > 0 && <p><strong>{t(m, "roles")}: </strong>{card.roles.map(({ role }) => names[role]).join(", ")}</p>}
    {card.inventory && <p className="mcp-note">{t(m, "inventory", { version: card.inventory.version })}</p>}
    {history && !card.inventory && test?.status === "success" && test.toolCount > 0 && <p className="mcp-note">{t(m, "toolListInSettings")}</p>}
    {!history && pending && card.action === "grant" && card.roles.length > 0 && card.inventory?.toolNames.length ?
      <GrantChoices key={card.revision} roles={card.roles} inventory={card.inventory} draft={selection} disabled={!canDecide || !confirmableTarget}
        update={(role, tools) => setDraft({ revision: card.revision, selections: { ...selection, [role]: tools } })} /> : null}
    {history && card.selections?.some(choice => choice.toolNames.length) && <div>
      <strong>{t(m, "selectedTools")}</strong>
      <ul>{card.selections.map(choice => <li key={choice.role}>{names[choice.role]}: {choice.toolNames.map(name => <code key={name}>{name} </code>)}</li>)}</ul>
    </div>}
    {partial && <p className="mcp-feedback" data-tone="warning">{t(m, "partial")}</p>}
    {history && <p className="mcp-note">{t(m, "history")}</p>}
    {!history && !connected && <p className="mcp-note" role="status">{t(m, "disconnected")}</p>}
    {readError && <p className="mcp-feedback" data-tone="warning" role="status">{t(m, "readBlocked")}</p>}
    {uncertain && <p className="mcp-feedback" data-tone="warning" role="status">{t(m, attempt.error instanceof ApiError && attempt.error.status === 409 ? "stale" : "uncertain")}</p>}
    {canDecide && card.action === "grant" && (card.inventory?.toolNames.length ? !selections.length : true) &&
      <p className="mcp-note">{card.inventory?.toolNames.length ? t(m, "noSelection") : t(settings, "inventoryUnavailable")}</p>}
    {(canDecide || canCancelTest || recheckNeeded) && <div className="main-mcp-controls">
      {recheckNeeded && <McpIconButton label={t(m, "recheck")} variant="outline" onClick={recheck}><RotateCcw size={16} aria-hidden="true" /></McpIconButton>}
      {canDecide && <>
        <McpIconButton label={t(m, "decline")} variant="outline" onClick={() => submit("cancel")}><X size={18} aria-hidden="true" /></McpIconButton>
        <McpIconButton label={t(m, confirmLabel[card.action])} variant="primary" aria-disabled={!canConfirm} onClick={() => submit("confirm")}><Check size={18} aria-hidden="true" /></McpIconButton>
      </>}
      {canCancelTest && <McpIconButton label={t(m, "stopTest")} variant="outline" onClick={() => submit("cancel")}><Square size={16} aria-hidden="true" /></McpIconButton>}
    </div>}
  </section>;
}
