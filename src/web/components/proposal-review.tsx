import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, Info } from "lucide-react";
import type { Proposal } from "../../shared/contracts";
import { api, ApiError } from "../api";
import { useI18n } from "../i18n";
import { chatMessages as m } from "../i18n/chat.messages";
import { chatUiMessages } from "../i18n/chat-ui.messages";
import { presentError } from "../presentation";
import { ChangeReader, type ChangeReaderHandle } from "./change-reader";
import { PrototypeAttachment } from "./prototype-attachment";
import { PreviewFrame } from "./preview-frame";
import { isModelConfigurationError, useModelConfiguration } from "./model-settings";
import { Button, Sheet } from "./ui";
import "./proposal-review.css";

export function ProposalReviewCard({ sessionId, proposal, pending, children }: {
  sessionId: string; proposal: Proposal; pending: boolean; children?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const models = useModelConfiguration();
  const [open, setOpen] = useState(false);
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
  const card = useRef<HTMLDivElement>(null);
  const reader = useRef<ChangeReaderHandle>(null);
  const prototypeOrigin = useRef<HTMLButtonElement>(null);
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ["snapshot"] }),
    client.invalidateQueries({ queryKey: ["messages", sessionId] }),
  ]);
  const create = useMutation({
    mutationFn: (approval: "auto" | "human" | undefined) => api(`/api/sessions/${sessionId}/confirm`, {
      proposalId: proposal.id, action: "confirm", ...(approval && { approval }),
    }),
    onSuccess: async () => { await refresh(); setOpen(false); },
    onError: refresh,
  });
  const prototypes = proposal.prototypes ?? [];
  const prototype = selection === undefined ? undefined : prototypes[selection];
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
      const target = origin?.getClientRects().length ? origin : card.current?.ownerDocument.querySelector<HTMLElement>(".proposal-review-dialog [data-change-directory-toggle]");
      target?.focus({ preventScroll: true });
    });
  };
  const createError = create.isError && <div role="alert" className="proposal-error">
    <p>{presentError(locale, create.error)}</p>
    {create.error instanceof ApiError && isModelConfigurationError(create.error.code) &&
      <Button type="button" size="small" variant="outline" onClick={event => models.openSettings(event.currentTarget)}>
        {t(chatUiMessages, "uiConfigureModel")}
      </Button>}
  </div>;

  return <div ref={card} className="question-card goal-question" data-proposal-id={proposal.id}>
    <div className="question-body">
      <p className="question-hint">{t(m, "planReview")}</p>
      <h3 className="question-title">{proposal.title}</h3>
      {children}
    </div>
    <div className="question-footer action-footer">
      <span className="selection-hint">{!pending && t(m, "proposalHistory")}</span>
      <Button type="button" size="default" variant={pending ? "primary" : "outline"}
        className="question-action" onClick={() => {
          if (!create.isPending) create.reset();
          setSelection(undefined);
          setOpen(true);
        }}>{t(m, "viewProposal")}</Button>
    </div>
    <Sheet open={open} onOpenChange={setOpen} title={proposal.title} wide className="proposal-review-dialog"
      onEscapeKeyDown={event => {
        if (closePolicyDetails() || reader.current?.closeDirectory()) event.preventDefault();
        else if (prototype) { event.preventDefault(); returnFromPrototype(); }
      }}>
      <div className="proposal-workspace">
        <ChangeReader ref={reader} identity={`proposal:${sessionId}:${proposal.id}`}
          directoryUrl={`${base}/change`} fileUrl={`${base}/file`}
          onSelectFile={() => setSelection(undefined)}
          back={prototype ? returnFromPrototype : undefined}
          notice={!pending && <><div className="proposal-history">{t(m, "proposalPastReadOnly")}</div>
            <p className="proposal-history">{verification}</p>{createError}</>}
          directoryExtra={prototypes.length > 0 && <div className="proposal-prototypes">
            <h3>{t(m, "proposalPrototype")}</h3>
            {prototypes.map((item, index) => {
              const version = /-v(\d+)\/$/.exec(item.path)?.[1];
              const label = version ? `${item.title} · ${t(m, "version", { version })}` : item.title;
              return <div className="proposal-prototype-row" key={item.path}>
                <button type="button" className="proposal-prototype-button" aria-label={label} title={label}
                  aria-current={selection === index || undefined} onClick={event => {
                    prototypeOrigin.current = event.currentTarget;
                    // The row is also the only reading entry while the narrow
                    // directory is open. Re-selecting the current prototype
                    // returns to the canvas instead of leaving the directory up.
                    if (selection === index) reader.current?.closeDirectory();
                    else setSelection(index);
                  }}>
                  <span>{item.title}{version && <small>{` · ${t(m, "version", { version })}`}</small>}</span>
                  <Eye size={16} aria-hidden="true" />
                </button>
              </div>;
            })}
          </div>}
          extraSelection={prototype && {
            key: prototype.path, title: prototype.title,
            content: <PrototypeAttachment key={prototype.path} item={prototype} inline detail
              reviewBase={`/api/prototypes/reviews/${sessionId}/${proposal.id}-${selection}`}
              frame={(source, onRetry) =>
                <PreviewFrame key={source} source={source} title={prototype.title}
                  onRetry={onRetry} onEscape={() => { if (!closePolicyDetails()) returnFromPrototype(); }} />} />,
          }} />
      </div>
      {pending && <footer className={canSelectPolicy ? "proposal-footer proposal-footer-inline" : "proposal-footer"}>
        {createError}
        <div className="proposal-actions">
          {canSelectPolicy ? <div className="proposal-policy-inline">
            <label className="proposal-policy-option">
              <input type="checkbox" checked={humanReview} disabled={create.isPending}
                aria-describedby={policyHintId} onChange={event => setHumanReview(event.currentTarget.checked)} />
              <span>{t(chatUiMessages, "proposalHumanReview")}</span>
            </label>
            <Button ref={detailsButton} type="button" className="proposal-policy-info"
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
            <Button type="button" size="default" onClick={() => setOpen(false)}>{t(m, "proposalBack")}</Button>
            <Button type="button" size="default" variant="primary"
              disabled={create.isPending}
              onClick={() => create.mutate(canSelectPolicy ? (humanReview ? "human" : "auto") : undefined)}>
              {proposal.taskId ? (create.isPending ? t(chatUiMessages, "proposalChanging") : t(m, "confirmChange")) : t(m, create.isPending ? "proposalCreating" : "proposalCreate")}
            </Button>
          </div>
        </div>
      </footer>}
    </Sheet>
  </div>;
}
