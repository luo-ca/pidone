import { projectPage } from "../project-context";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Layers, Maximize2, X } from "lucide-react";
import { ReaderZoom, useReaderMenu, useReaderZoom } from "./reader-tools";
import type { VisualPreview } from "../../shared/visual-preview";
import type { Message } from "../../shared/contracts";
import { api } from "../api";
import { useI18n } from "../i18n";
import { chatMessages as m } from "../i18n/chat.messages";
import { ChatPrototype, PrototypeAttachment } from "./prototype-attachment";
import { PreviewFrame, readPreviewView, type PreviewView } from "./preview-frame";
import "./visual-preview.css";

function fragmentView(): PreviewView {
  try {
    return location.hash.length <= 10000
      ? (readPreviewView(JSON.parse(decodeURIComponent(location.hash.slice(1)))) ?? {})
      : {};
  } catch {
    return {};
  }
}

function PreviewDisplay({
  document: preview,
  sessionId,
  messageId,
  detached = false,
}: {
  document: VisualPreview;
  sessionId: string;
  messageId: string;
  detached?: boolean;
}) {
  const { t } = useI18n();
  const params = new URLSearchParams(location.search);
  const sameRevision =
    detached && params.get("revision") === String(preview.revision);
  const [id, select] = useState(
    () => (sameRevision && params.get("variant")) || preview.defaultVariantId,
  );
  const variant =
    preview.variants.find((v) => v.id === id) ?? preview.variants[0]!;
  const [view, setView] = useState<PreviewView>(() =>
    sameRevision ? fragmentView() : {},
  );
  const [expanded, setExpanded] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const expandTrigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const wasExpanded = useRef(false);
  const controls = useRef<{ closeTransient: () => boolean; showCanvas: () => void }>(null);
  const legacyMenu = useReaderMenu();
  const legacyZoom = useReaderZoom();
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (node.open) node.close();
    if (dialogOpen) node.showModal(); else node.show();
    if (!dialogOpen && wasExpanded.current) expandTrigger.current?.focus({ preventScroll: true });
    wasExpanded.current = dialogOpen;
  }, [dialogOpen, detached]);
  function closeExpanded() {
    if (controls.current?.closeTransient() || legacyMenu.close()) return;
    controls.current?.showCanvas();
    setDialogOpen(false);
  }
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  function fold() {
    setExpanded(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!detached || !expanded) return;
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") fold();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [detached, expanded]);
  const url = new URL(projectPage() + "/preview", location.origin);
  url.search = new URLSearchParams({
    session: sessionId,
    message: messageId,
    variant: variant.id,
    revision: String(preview.revision),
  }).toString();
  if (Object.keys(view).length)
    url.hash = encodeURIComponent(JSON.stringify(view));
  const choices = preview.variants.length > 1 && (
    <div className="vp-choices" role="group" aria-label={t(m, "previewChoices")}>
      {preview.variants.map((v) => (
        <button
          type="button"
          key={v.id}
          aria-pressed={variant.id === v.id}
          onClick={() => {
            if (v.id !== id) {
              select(v.id);
              setView({});
            }
          }}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
  const isHtml = preview.variants.some(v => v.format === "html");
  const content = (inDialog = false) =>
    variant.prototype ? (
      <PrototypeAttachment key={variant.prototype.path} item={variant.prototype} inline linkTask detail={!detached && isHtml} controlsRef={controls}
        frame={(src, retry) => <PreviewFrame key={src} source={src} title={variant.label} initial={view} onView={setView}
          onRetry={retry} onEscape={inDialog ? closeExpanded : detached && expanded ? fold : undefined} />} />
    ) : variant.format === "html" ? (
      <PreviewFrame
        key={variant.id}
        title={variant.label}
        content={variant.content}
        initial={view}
        onView={setView}
        onEscape={inDialog ? closeExpanded : detached && expanded ? fold : undefined}
      />
    ) : (
      <img
        alt={variant.description || variant.label}
        src={
          variant.format === "svg"
            ? "data:image/svg+xml;charset=utf-8," +
              encodeURIComponent(variant.content)
            : "data:image/" + variant.format + ";base64," + variant.content
        }
      />
    );
  if (detached)
    return (
      <main className="vp-window" aria-label={preview.title}>
        <div className="vp-surface">{content()}</div>
        <aside className="vp-tools" aria-label={t(m, "previewToolsLabel")}>
          <button
            ref={trigger}
            className="vp-trigger"
            aria-controls={panelId}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <Layers size={16} />
            {t(m, "previewTools")}
            <ChevronDown size={14} />
          </button>
          <div id={panelId} hidden={!expanded} className="vp-panel">
            <strong>{preview.title}</strong>
            {choices}
            <p>{variant.description || variant.label}</p>
            <a href={projectPage() + `?chat=${encodeURIComponent(sessionId)}`}>
              {t(m, "originalChat")}
            </a>
          </div>
        </aside>
      </main>
    );
  if (isHtml) return (
    <section className="vp-card vp-html-card" aria-label={preview.title}>
      <div className="vp-dialog-placeholder">
        <dialog ref={dialog} className={dialogOpen ? "vp-dialog vp-expanded" : "vp-dialog vp-embedded"} aria-label={preview.title} role={dialogOpen ? "dialog" : "group"} aria-modal={dialogOpen || undefined}
          onCancel={event => { event.preventDefault(); closeExpanded(); }}>
          <header className="vp-preview-bar">
            <strong title={preview.title}>{preview.title}</strong>
            {choices}
            <div className="vp-dialog-actions">
              {dialogOpen && !variant.prototype && <ReaderZoom menu={legacyMenu} zoom={legacyZoom.zoom} onChange={legacyZoom.setZoom}/>}
              {dialogOpen && <a className="vp-icon" data-hover-tip href={url.href} target="_blank" rel="noopener noreferrer" aria-label={t(m, "openPreviewWindow")}><ExternalLink size={16} aria-hidden="true" /><span className="vp-tooltip">{t(m, "openPreviewWindow")}</span></a>}
              <button ref={expandTrigger} type="button" className="vp-icon" data-hover-tip aria-label={t(m, dialogOpen ? "closePreview" : "expandPreview")} onClick={() => dialogOpen ? closeExpanded() : setDialogOpen(true)}>
                {dialogOpen ? <X size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}<span className="vp-tooltip">{t(m, dialogOpen ? "closePreview" : "expandPreview")}</span>
              </button>
            </div>
          </header>
          <div className="vp-surface vp-dialog-surface">
            {variant.prototype ? content(dialogOpen) : <div className="vp-legacy-scale" style={{ width: `${10000 / legacyZoom.zoom}%`, height: `${10000 / legacyZoom.zoom}%`, transform: `scale(${legacyZoom.zoom / 100})` }}>{content(dialogOpen)}</div>}
          </div>
        </dialog>
      </div>
    </section>
  );
  return (
    <section className="vp-card" aria-label={preview.title}>
      <header>
        <strong>{preview.title}</strong>
        <a href={url.href} target="_blank" rel="noopener noreferrer">
          {t(m, "newWindow")} <ExternalLink size={13} />
        </a>
      </header>
      <div className="vp-inline">
        <div className="vp-surface">{content()}</div>
        {choices}
      </div>
      {variant.description && <p>{variant.description}</p>}
    </section>
  );
}

function PreviewResource({
  sessionId,
  messageId,
  revision,
  detached,
}: {
  sessionId: string;
  messageId: string;
  revision?: number;
  detached?: boolean;
}) {
  const { t } = useI18n();
  const valid =
    /^S-[a-zA-Z0-9-]+$/.test(sessionId) && /^msg-[a-f0-9]+$/.test(messageId);
  const query = useQuery({
    queryKey: ["visual-preview", sessionId, messageId, revision],
    queryFn: ({ signal }) =>
      api<VisualPreview>(
        `/api/sessions/${sessionId}/previews/${messageId}`,
        undefined,
        { signal },
      ),
    enabled: valid,
    staleTime: Infinity,
    retry: false,
  });
  if (!valid || query.isError)
    return (
      <div role="status" className="vp-status">
        {t(m, "previewUnavailable")}{valid && <> <button type="button" onClick={() => void query.refetch()}>{t(m, "previewRefresh")}</button></>}
      </div>
    );
  if (!query.data)
    return (
      <p role="status" className="vp-status">
        {t(m, "previewLoading")}
      </p>
    );
  return (
    <PreviewDisplay
      key={query.data.revision}
      document={query.data}
      sessionId={sessionId}
      messageId={messageId}
      detached={detached}
    />
  );
}
export function MessagePreview({ message }: { message: Message }) {
  const resource = (
    <PreviewResource
      sessionId={message.sessionId}
      messageId={message.id}
      revision={message.preview?.revision}
    />
  );
  if (!message.preview?.variants.some(variant => variant.format === "html")) return resource;
  return <ChatPrototype title={message.preview.title}>{resource}</ChatPrototype>;
}
export function PreviewWindow() {
  const params = new URLSearchParams(location.search);
  return (
    <PreviewResource
      detached
      sessionId={params.get("session") ?? ""}
      messageId={params.get("message") ?? ""}
    />
  );
}
