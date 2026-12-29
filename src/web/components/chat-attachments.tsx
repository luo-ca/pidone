import { Download, FileCode2, FileText, Image, LoaderCircle, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { imageMimeTypes } from "../../shared/chat";
import type { Attachment, Message, OutgoingMaterial } from "../../shared/contracts";
import { useI18n } from "../i18n";
import { chatUiMessages as m } from "../i18n/chat-ui.messages";
import { deliveryReviewMessages as evidenceMessages } from "../i18n/delivery-review.messages";
import { deliveryReviewShellMessages as reviewMessages } from "../i18n/delivery-review-shell.messages";
import { openReviewAttention } from "../message-navigation";
import { projectApiPath } from "../project-context";
import { inlineType, MaterialDocument, MaterialMedia, mediaType } from "./delivery-review";
import { Button, cn, DialogCloseButton, DialogHeader, restoreDialogFocus } from "./ui";
import "./chat-attachments.css";

export const sizeLabel = (bytes: number, locale: string) =>
  bytes < 1024
    ? `${bytes.toLocaleString(locale)} B`
    : bytes < 1024 * 1024
      ? `${Math.ceil(bytes / 1024).toLocaleString(locale)} KiB`
      : `${(bytes / 1024 / 1024).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MiB`;
const fileUrl = (file: Attachment) =>
  projectApiPath(`/api/sessions/${encodeURIComponent(file.sessionId)}/attachments/${encodeURIComponent(file.id)}`);

function AttachmentDialog({ name, trigger, closeLabel, className, children, onClose }: {
  name: string;
  trigger: HTMLElement | null;
  closeLabel: string;
  className?: string;
  children: ReactNode;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!dialog.current?.open) {
      // Some browsers don't focus buttons on pointer activation. Give the
      // native dialog the actual opener, rather than the last focused input.
      trigger?.focus({ preventScroll: true });
      dialog.current?.showModal();
    }
    closeButton.current?.focus({ preventScroll: true });
  }, [trigger]);

  const close = () => {
    dialog.current?.close();
    onClose();
    restoreDialogFocus(trigger);
  };

  return <dialog ref={dialog} className={cn("image-attachment-dialog", className)} aria-label={name}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
    }}>
    <DialogHeader title={<h2 data-action-hint={name}>{name}</h2>}>
      <DialogCloseButton ref={closeButton} label={closeLabel} onClick={close} />
    </DialogHeader>
    {children}
  </dialog>;
}

function AttachmentImage({ name, url }: { name: string; url: string }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <div className="image-attachment-body">
    {failed ? <p role="alert">{t(m, "imagePreviewFailed")}</p> : <img src={url} alt={name} onError={() => setFailed(true)} />}
  </div>;
}

export function Attachments({ files, compact = false }: { files: Attachment[]; compact?: boolean }) {
  const { t, locale } = useI18n();
  const [preview, setPreview] = useState<{ file: Attachment; trigger: HTMLButtonElement } | null>(null);
  if (!files.length) return null;
  return (
    <div className={cn("sent-attachments", compact && "compact")}
      aria-label={compact ? t(m, "uiGoalReferences") : t(m, "uiMessageAttachments")}>
      {files.map((file) => {
        const image = imageMimeTypes.includes(file.mimeType);
        const info = <span className="file-info"><strong>{file.name}</strong><small>{image ? t(m, "uiImage") : t(m, "uiTextCode")} · {sizeLabel(file.size, locale)}</small></span>;
        return image && !compact ? <button key={file.id} type="button" className="sent-file sent-image" data-action-hint={file.name}
          aria-label={`${t(m, "uiViewImage")} ${file.name}`} onClick={(event) => setPreview({ file, trigger: event.currentTarget })}>
          <img src={fileUrl(file)} alt={file.name} loading="lazy" />{info}</button> :
          <a key={file.id} className="sent-file" data-action-hint={file.name} href={fileUrl(file)} target="_blank" rel="noreferrer"
            aria-label={`${t(m, image ? "uiViewImage" : "uiDownloadAttachment")} ${file.name}`}><FileText size={17} aria-hidden="true" />{info}</a>;
      })}
      {preview && <AttachmentDialog name={preview.file.name} trigger={preview.trigger}
        closeLabel={t(m, "closeImagePreview")} onClose={() => setPreview(null)}>
        <AttachmentImage name={preview.file.name} url={fileUrl(preview.file)} />
      </AttachmentDialog>}
    </div>
  );
}

type ReviewSource = Extract<OutgoingMaterial, { source: "review" }>;
type OutgoingFile = Pick<Attachment, "name" | "mimeType" | "size">;

async function downloadFile(url: string, file: OutgoingFile, expectedType: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, redirect: "error", cache: "no-store" });
  const declaredSize = response.headers.get("Content-Length");
  if (response.status !== 200 || mediaType(response.headers.get("Content-Type") ?? "") !== expectedType ||
      (declaredSize !== null && Number(declaredSize) !== file.size)) {
    await response.body?.cancel().catch(() => {});
    throw new Error();
  }
  const bytes = await response.blob();
  signal.throwIfAborted();
  if (bytes.size !== file.size) throw new Error();
  const objectUrl = URL.createObjectURL(bytes);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function OutgoingRow({ file, source, url, review }: {
  file: OutgoingFile;
  source: OutgoingMaterial["source"];
  url: string;
  review?: ReviewSource;
}) {
  const { t, locale } = useI18n();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const [downloadState, setDownloadState] = useState<"idle" | "pending" | "failed">("idle");
  const [reviewState, setReviewState] = useState<"idle" | "pending" | "failed">("idle");
  const request = useRef<AbortController | null>(null);
  const reviewing = useRef(false);
  useEffect(() => () => request.current?.abort(), []);

  const mode = review ? inlineType(review.material) : imageMimeTypes.includes(file.mimeType) ? "image" : "document";
  const image = mode === "image";
  const Icon = image ? Image : mode === "video" ? Play : source === "project" ? FileCode2 : FileText;
  const description = review?.taskTitle ?? t(m, source === "generated" ? "outgoingGenerated" : "outgoingProject");
  const size = sizeLabel(file.size, locale);
  const compare = review?.side === "before" ? t(evidenceMessages, "baseline") + (review.baselineRevision == null ? "" :
    ` ${t(evidenceMessages, "version", { version: review.baselineRevision.toLocaleString(locale) })}`)
    : review?.side === "after" ? t(evidenceMessages, "after") : null;
  const hint = [file.name, description, compare].filter(Boolean).join("\n");
  const openLabel = image ? t(evidenceMessages, "zoom", { title: file.name }) : mode === "video"
    ? t(m, "outgoingPlay", { name: file.name }) : t(evidenceMessages, "read", { title: file.name });
  const downloadLabel = t(evidenceMessages, "download", { title: file.name });
  const item = { url, title: file.name };

  const download = async () => {
    if (request.current) return;
    const controller = request.current = new AbortController();
    setDownloadState("pending");
    try {
      await downloadFile(review ? `${url}?download=1` : url, file,
        review ? "application/octet-stream" : mediaType(file.mimeType), controller.signal);
      setDownloadState("idle");
    } catch {
      if (!controller.signal.aborted) setDownloadState("failed");
    } finally {
      request.current = null;
    }
  };
  const openReview = async () => {
    if (!review || reviewing.current) return;
    reviewing.current = true;
    setReviewState("pending");
    try {
      setReviewState(await openReviewAttention(review) ? "idle" : "failed");
    } catch (error) {
      setReviewState(error instanceof DOMException && error.name === "AbortError" ? "idle" : "failed");
    } finally {
      reviewing.current = false;
    }
  };

  const primary = <>
    <span className={cn("outgoing-material-thumbnail", image && !thumbnailFailed && "outgoing-material-image")}>
      {image && !thumbnailFailed ? <img src={url} alt="" loading="lazy" onError={() => setThumbnailFailed(true)} /> : <Icon size={22} aria-hidden="true" />}
    </span>
    <span className="outgoing-material-copy">
      <strong>{file.name}</strong>
      <small><span>{size}</span><span className="outgoing-material-source">{description}</span>
        {compare && <span>{compare}</span>}
      </small>
    </span>
  </>;
  return <li className="outgoing-material">
    {mode === "download" ? <div className="outgoing-material-primary" data-action-hint={hint}>{primary}</div> :
      <Button type="button" size="default" className="outgoing-material-primary" aria-label={openLabel}
        aria-description={[size, description, compare].filter(Boolean).join(", ")} data-action-hint={hint}
        onClick={event => setTrigger(event.currentTarget)}>{primary}</Button>}
    {review && <Button type="button" size="default" className="outgoing-material-review"
      aria-description={review.taskTitle} aria-disabled={reviewState === "pending"} aria-busy={reviewState === "pending"}
      onClick={() => void openReview()}>{t(m, "outgoingOpenReview", { version: review.revision.toLocaleString(locale) })}</Button>}
    <Button type="button" className="outgoing-material-download" aria-label={downloadLabel} data-action-hint={downloadLabel}
      aria-disabled={downloadState === "pending"} aria-busy={downloadState === "pending"} onClick={() => void download()}>
      {downloadState === "pending" ? <LoaderCircle className="task-request-spinner" size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
    </Button>
    {downloadState === "failed" && <p role="status" className="outgoing-material-error">{t(m, "outgoingDownloadFailed")}</p>}
    {review && reviewState === "failed" && <p role="status" className="outgoing-material-error">{t(reviewMessages, "linkedUnavailable", { taskId: review.taskId, version: review.revision })}</p>}
    {trigger && <AttachmentDialog name={file.name} trigger={trigger} className="outgoing-material-dialog"
      closeLabel={image ? t(m, "closeImagePreview") : t(evidenceMessages, "close")} onClose={() => setTrigger(null)}>
      {image ? <AttachmentImage name={file.name} url={url} /> : <div className="outgoing-material-preview">
        {mode === "video" && review ? <MaterialMedia item={{ ...item, material: review.material }} image={false} /> :
          <MaterialDocument item={{ ...item, material: review?.material ?? file }} />}
      </div>}
    </AttachmentDialog>}
  </li>;
}

export function OutgoingMaterials({ message }: { message: Message }) {
  const { t } = useI18n();
  const files = new Map((message.attachments ?? []).map(file => [file.id, file]));
  const messagePath = `/api/sessions/${encodeURIComponent(message.sessionId)}/messages/${encodeURIComponent(message.id)}/outgoing`;
  return <ol className="outgoing-materials" role="list" aria-label={t(m, "uiMessageAttachments")}>
    {message.outgoing?.map((entry, index) => {
      if (entry.source === "review") return <OutgoingRow key={`${index}:${entry.evidenceId}`} file={entry.material}
        url={projectApiPath(`${messagePath}/${index}`)} source="review" review={entry} />;
      const file = files.get(entry.attachmentId);
      return file ? <OutgoingRow key={`${index}:${file.id}`} file={file} url={fileUrl(file)} source={entry.source} /> :
        <li key={`${index}:${entry.attachmentId}`} className="outgoing-material">
          <p className="outgoing-material-error">{t(evidenceMessages, "materialUnavailable")}</p>
        </li>;
    })}
  </ol>;
}
