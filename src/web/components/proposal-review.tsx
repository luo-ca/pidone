import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, History, Info, LoaderCircle, MessagesSquare, Play } from "lucide-react";
import type { ExecutionTeam } from "../../shared/execution-presets";
import type { Proposal } from "../../shared/contracts";
import { api, ApiError } from "../api";
import { useI18n } from "../i18n";
import { chatMessages as m } from "../i18n/chat.messages";
import { chatUiMessages } from "../i18n/chat-ui.messages";
import { changeReaderMessages } from "../i18n/change-reader.messages";
import { mcpRoleMessages } from "../i18n/mcp-role.messages";
import { isMcpTeamConflict } from "./mcp-role-selection";
import { presentError } from "../presentation";
import { ChangeReader, type ChangeReaderHandle } from "./change-reader";
import { PrototypeAttachment } from "./prototype-attachment";
import { MaterialSwitcher, ReaderExpand, prototypeMaterialLabels } from "./material-switcher";
import { ReaderIcon, ReaderPopover, useReaderMenu } from "./reader-tools";
import { isModelConfigurationError, useModelConfiguration } from "./model-settings";
import { Button, Sheet } from "./ui";
import { ExecutionHandoffError, HandoffIcon, postExecutionHandoff, useExecutionHandoff } from "./execution-presets";
import "./proposal-review.css";

export function ProposalReviewCard({ sessionId, proposal, pending, children }: {
  sessionId: string; proposal: Proposal; pending: boolean; children?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const models = useModelConfiguration();
  const [open, setOpen] = useState(false);
  const [headerTarget, setHeaderTarget] = useState<HTMLDivElement | null>(null);
  const headerMenu = useReaderMenu();
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const [titleClipped, setTitleClipped] = useState(false);
  const historyId = useId();
  const titleId = useId();
  useLayoutEffect(() => {
    const node = titleTrigger.current;
    if (!node) return;
    const measure = () => setTitleClipped(node.scrollWidth > node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [headerTarget, proposal.title]);
  const version = proposal.review?.preview?.version || proposal.id; // Mirrors the published directory version, including legacy snapshots.
  const historyLabel = t(m, "proposalHistory");
  const [humanReview, setHumanReview] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const policyHintId = useId();
  const detailsButton = useRef<HTMLButtonElement>(null);
  const detailsPanel = useRef<HTMLDivElement>(null);
  const canSelectPolicy = pending && !proposal.taskId;
  const detailsLabel = t(chatUiMessages, "proposalPolicyDetails");
  const verification = t(chatUiMessages, proposal.verification === "non_application" ? "proposalVerifyMaterials" : "proposalVerifyWeb");

  useEffect(() => {
    if (!open || !canSelectPolicy) setDetailsOpen(false);
  }, [open, canSelectPolicy]);
  useEffect(() => {
    if (!detailsOpen || !open || !canSelectPolicy) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !detailsButton.current?.contains(target) && !detailsPanel.current?.contains(target)) {
        setDetailsOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [detailsOpen, open, canSelectPolicy]);
  const [selection, setSelection] = useState<number>();
  const [readerExpanded, setReaderExpanded] = useState(false);
  const [hasChange, setHasChange] = useState(false);
  const reader = useRef<ChangeReaderHandle>(null);
  const prototypeControls = useRef<{ closeTransient(restoreFocus?: boolean): boolean }>(null);
  const prototypeOrigin = useRef<HTMLButtonElement>(null);
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ["snapshot"] }),
    client.invalidateQueries({ queryKey: ["messages", sessionId] }),
  ]);
  const confirming = useRef(false);
  const create = useMutation({
    mutationFn: ({ approval, team }: { approval?: "auto" | "human"; team?: ExecutionTeam }) => {
      const path = `/api/sessions/${sessionId}/confirm`;
      const body = { proposalId: proposal.id, action: "confirm", ...(approval && { approval }), ...(team && { team }) };
      return team ? postExecutionHandoff(path, body) : api(path, body);
    },
    onSuccess: () => {
      setOpen(false);
      void refresh();
    },
    onError: (error, { team }) => {
      if (error instanceof ExecutionHandoffError && team) handoff.reject(error, team);
      void refresh();
    },
    onSettled: () => { confirming.current = false; },
  });
  const handoff = useExecutionHandoff({ proposalId: proposal.id, active: canSelectPolicy, open, creating: create.isPending,
    mcpReview: proposal.mcpReview, onConfigure: models.openSettings });
  const toolsHidden = !!handoff.layer || handoff.editPage;
  useLayoutEffect(() => {
    if (handoff.menu || toolsHidden) {
      setDetailsOpen(false);
      prototypeControls.current?.closeTransient(false);
      reader.current?.dismissTools();
    }
  }, [handoff.menu, toolsHidden]);
  useEffect(() => {
    if (!open) headerMenu.close(false);
  }, [open, headerMenu.close]);
  const submit = () => {
    if (!pending || confirming.current || handoff.busy || handoff.menu || handoff.layer || (canSelectPolicy && (handoff.blocked || !handoff.team))) return;
    confirming.current = true;
    create.mutate(canSelectPolicy ? { approval: humanReview ? "human" : "auto", team: handoff.team! } : {});
  };
  const blockedClose = () => handoff.busy && !create.isPending;
  const prototypes = proposal.prototypes ?? [];
  const prototype = selection === undefined ? undefined : prototypes[selection];
  const labels = prototypeMaterialLabels(prototypes);
  // Published reviews can only read their recorded files, never the live change
  // identified by changeName. An empty directory response is not a material.
  const reviewFiles = proposal.review?.preview?.files ?? proposal.review?.files;
  const hasReviewFiles = reviewFiles?.some(file => file.path && (proposal.review?.preview || file.path !== ".openspec.yaml")) ?? false;
  const options = [...((reviewFiles ? hasReviewFiles : hasChange) ? [{ value: "change", label: "OpenSpec" }] : []), ...prototypes.map((item, index) => ({ value: String(index), label: labels[index]! }))];
  const toggleExpanded = () => {
    reader.current?.rememberLayout();
    reader.current?.closeDirectory();
    setReaderExpanded(value => !value);
    requestAnimationFrame(() => headerTarget?.querySelector<HTMLElement>("[data-reader-expand]")?.focus({ preventScroll: true }));
  };
  const materialSwitcher = readerExpanded && <MaterialSwitcher
    value={selection === undefined ? "change" : String(selection)} options={options}
    onChange={value => {
      reader.current?.closeDirectory();
      setSelection(value === "change" ? undefined : Number(value));
      requestAnimationFrame(() => headerTarget?.querySelector<HTMLElement>(".material-switcher")?.focus({ preventScroll: true }));
    }} />;
  const base = `/api/sessions/${sessionId}/proposals/${proposal.id}`;
  const closePolicyDetails = () => {
    if (!canSelectPolicy || !detailsOpen) return false;
    setDetailsOpen(false);
    detailsButton.current?.focus({ preventScroll: true });
    return true;
  };
  const returnFromPrototype = () => {
    setSelection(undefined);
    requestAnimationFrame(() => {
      const origin = prototypeOrigin.current;
      const target = origin?.getClientRects().length ? origin : headerTarget?.querySelector<HTMLElement>("[data-change-directory-toggle]");
      target?.focus({ preventScroll: true });
    });
  };
  const escapeReader = () => {
    if (blockedClose() || headerMenu.close() || closePolicyDetails() || handoff.back() ||
        prototypeControls.current?.closeTransient() || reader.current?.closeTransient()) return true;
    if (readerExpanded) { toggleExpanded(); return true; }
    if (prototype) { returnFromPrototype(); return true; }
    return false;
  };
  const createError = create.isError && !(canSelectPolicy && create.error instanceof ExecutionHandoffError && create.error.issues.length > 0) && <div role="alert" className="proposal-error">
    <p>{isMcpTeamConflict(create.error) ? t(mcpRoleMessages, "teamConflict") : presentError(locale, create.error)}</p>
    {create.error instanceof ApiError && isModelConfigurationError(create.error.code) &&
      <Button type="button" size="small" variant="outline" onClick={event => models.openSettings(event.currentTarget)}>
        {t(chatUiMessages, "uiConfigureModel")}
      </Button>}
  </div>;

  return <div className="question-card goal-question" data-proposal-id={proposal.id}>
    <div className="question-body">
      <p className="question-hint">{t(m, "planReview")}</p>
      <h3 className="question-title">{proposal.title}</h3>
      {children}
    </div>
    <div className="question-footer action-footer">
      <span className="selection-hint">{!pending && historyLabel}</span>
      <Button type="button" size="default" variant={pending ? "primary" : "outline"}
        className="question-action" onClick={() => {
          if (!create.isPending) create.reset();
          setSelection(undefined);
          setReaderExpanded(false);
          setOpen(true);
        }}>{t(m, "viewProposal")}</Button>
    </div>
    <Sheet open={open} onOpenChange={value => { if (value || !blockedClose()) setOpen(value); }} title={proposal.title} wide
      renderTitle={title => <button ref={titleTrigger} type="button" className="proposal-header-title" disabled={!titleClipped}
        data-action-hint={title} data-hint-collapsed-only aria-controls={titleId} aria-expanded={headerMenu.active === "title"}
        onClick={event => headerMenu.set(headerMenu.active === "title" ? null : "title", event.currentTarget)}>{title}</button>}
      headerClassName="proposal-reader-header" headerActionsBeforeClose
      titleAdornment={!pending && <div className="proposal-header-history" data-proposal-history>
        <span>{historyLabel}</span>
        <ReaderIcon ref={historyTrigger} label={t(m, "proposalHistoryDetails")} data-proposal-history-info
          aria-controls={historyId} aria-expanded={headerMenu.active === "history"}
          onClick={event => headerMenu.set(headerMenu.active === "history" ? null : "history", event.currentTarget)}>
          <Info className="proposal-history-info" size={15} aria-hidden="true" />
          <History className="proposal-history-icon" size={16} aria-hidden="true" />
        </ReaderIcon>
        <ReaderPopover id={historyId} open={headerMenu.active === "history"} triggerRef={historyTrigger}
          onClose={headerMenu.close} className="proposal-history-details" dismissOutside>
          <strong>{historyLabel}</strong>
          <p>{t(changeReaderMessages, "sourceProposal")} · {t(changeReaderMessages, "version", { version })}</p>
          <p>{t(m, "proposalPastReadOnly")}</p>
          <p>{verification}</p>
        </ReaderPopover>
      </div>}
      headerActions={<>
        <ReaderPopover id={titleId} open={headerMenu.active === "title"} triggerRef={titleTrigger}
          onClose={headerMenu.close} className="proposal-title-details" dismissOutside>{proposal.title}</ReaderPopover>
        <div ref={setHeaderTarget} data-proposal-reader-tools hidden={toolsHidden} inert={handoff.menu} />
      </>}
      className={`proposal-review-dialog${canSelectPolicy ? " proposal-handoff" : ""}${handoff.layer ? ` proposal-handoff-${handoff.layer}` : ""}${readerExpanded ? " proposal-reader-fullscreen" : ""}`}
      onEscapeKeyDown={event => { if (escapeReader()) event.preventDefault(); }}>
      <div className="proposal-workspace">
        <div className="proposal-reader-layer" data-obscured={!!handoff.layer || handoff.editPage} inert={!!handoff.layer || handoff.menu}>
        <ChangeReader ref={reader} identity={`proposal:${sessionId}:${proposal.id}`} expanded={readerExpanded} headerTarget={headerTarget}
          toolbarStart={materialSwitcher}
          toolbarEnd={<ReaderExpand expanded={readerExpanded} onClick={toggleExpanded} />}
          directoryUrl={`${base}/change`} fileUrl={`${base}/file`} onDirectoryAvailabilityChange={setHasChange}
          onSelectFile={() => { setSelection(undefined); if (handoff.editPage) handoff.returnToReader(); }}
          directoryExtra={prototypes.length > 0 && <div className="proposal-prototypes">
            <h3>{t(m, "proposalPrototype")}</h3>
            {prototypes.map((item, index) => {
              const label = labels[index]!;
              return <div className="proposal-prototype-row" key={`${proposal.id}-${index}`}>
                <button type="button" className="proposal-prototype-button" aria-label={label} data-action-hint={label}
                  aria-current={selection === index || undefined} onClick={event => {
                    if (handoff.editPage) handoff.returnToReader();
                    prototypeOrigin.current = event.currentTarget;
                    // The row is also the only reading entry while the narrow
                    // directory is open. Re-selecting the current prototype
                    // returns to the canvas instead of leaving the directory up.
                    if (selection === index) reader.current?.closeDirectory();
                    else setSelection(index);
                  }}>
                  <span>{label}</span>
                  <Eye size={16} aria-hidden="true" />
                </button>
              </div>;
            })}
          </div>}
          extraSelection={prototype && {
            key: `${proposal.id}-${selection}`, title: prototype.title,
            content: controls => <PrototypeAttachment key={`${proposal.id}-${selection}`} item={prototype} inline detail
              controlsRef={prototypeControls} headerTarget={headerTarget}
              toolbarStart={<>{controls}{materialSwitcher}</>}
              toolbarEnd={<ReaderExpand expanded={readerExpanded} onClick={toggleExpanded} />}
              reviewPreview={{ session: sessionId, review: `${proposal.id}-${selection}`, onEscape: escapeReader }} />,
          }} />
        </div>
        {!handoff.layer && handoff.dialogBody}
        {handoff.subpage}
      </div>
      {canSelectPolicy && !handoff.layer && <div hidden={readerExpanded}>{handoff.teamToolbar}</div>}
      {!pending && createError}
      {pending && !handoff.layer && <footer inert={handoff.menu} className={canSelectPolicy ? "proposal-footer proposal-footer-inline" : "proposal-footer"}>
        {createError}
        <div className="proposal-actions">
          {canSelectPolicy ? <div className="proposal-policy-inline">
            <label className="proposal-policy-option">
              <input type="checkbox" checked={humanReview} disabled={create.isPending}
                aria-describedby={policyHintId} onChange={event => setHumanReview(event.currentTarget.checked)} />
              <span>{t(chatUiMessages, "proposalHumanReview")}</span>
            </label>
            <Button ref={detailsButton} type="button" className="proposal-policy-info" data-hover-tip
              aria-label={detailsLabel} aria-expanded={detailsOpen} aria-controls={detailsId}
              onClick={() => setDetailsOpen(value => !value)}>
              <Info size={14} aria-hidden="true" />
              <span className="proposal-policy-tooltip" aria-hidden="true">{detailsLabel}</span>
            </Button>
            <div ref={detailsPanel} id={detailsId} className="proposal-policy-details" hidden={!detailsOpen}>
              <h2>{detailsLabel}</h2>
              <p id={policyHintId}>{t(chatUiMessages, "proposalApprovalModes")}</p>
              <p>{verification}</p>
            </div>
          </div> : <div className="proposal-policy">
            <p>{t(chatUiMessages, "proposalPolicyUnchanged")}</p>
            <p>{verification}</p>
          </div>}
          <div className="proposal-action-buttons">
            {canSelectPolicy ? <>
              <HandoffIcon icon={MessagesSquare} label={t(m, "proposalBack")} onClick={() => setOpen(false)} />
              <span id={`${policyHintId}-execute`} className="sr-only">{t(m, "proposalExecute")}</span>
              <HandoffIcon icon={create.isPending ? LoaderCircle : Play} className="proposal-run" variant="primary"
                aria-describedby={`${policyHintId}-execute`} disabled={handoff.busy || handoff.blocked}
                label={t(m, create.isPending ? "proposalCreating" : "proposalCreate")} onClick={submit} />
              {create.isPending && <span role="status" className="sr-only">{t(m, "proposalCreating")}</span>}
            </> : <>
              <Button type="button" size="default" onClick={() => setOpen(false)}>{t(m, "proposalBack")}</Button>
              <Button type="button" size="default" variant="primary" disabled={create.isPending} onClick={submit}>
                {create.isPending ? t(chatUiMessages, "proposalChanging") : t(m, "confirmChange")}
              </Button>
            </>}
          </div>
        </div>
      </footer>}
    </Sheet>
  </div>;
}
