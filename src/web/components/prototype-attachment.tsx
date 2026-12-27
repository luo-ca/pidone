import { projectApiPath, projectPage } from "../project-context";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PrototypeReference, PrototypeInfo } from "../../shared/prototype";
import { api, ApiError } from "../api";
import { defineMessages, useI18n } from "../i18n";
import { PreviewFrame } from "./preview-frame";
import { Eye, FileCode2, RefreshCw, Download, MoreHorizontal } from "lucide-react";
import { ReaderIcon, ReaderPopover, ReaderZoom, useReaderMenu, useReaderZoom } from "./reader-tools";

const messages = defineMessages(
  {
    attachments: "附件",
    mode: "预览模式",
    preview: "渲染效果",
    source: "只读源码",
    refresh: "刷新",
    download: "导出 ZIP",
    unavailable: "原型文件不可用，请核对路径后刷新。",
    reviewChanged: "此原型与提案发布时的版本不一致，请让 Main 重新发布提案。",
    loading: "正在读取原型…",
    task: "查看关联 Task",
    file: "源文件",
    updated: "更新于 {date}",
    downloadError: "导出失败，请刷新后重试。",
    more: "更多",
    path: "完整路径",
  },
  {
    attachments: "Attachments",
    mode: "View mode",
    preview: "Preview",
    source: "Read-only source",
    refresh: "Refresh",
    download: "Export ZIP",
    unavailable: "Prototype unavailable. Check its path and refresh.",
    reviewChanged: "This prototype no longer matches the reviewed version. Ask Main to republish the proposal.",
    loading: "Loading prototype…",
    task: "View linked Task",
    file: "Source file",
    updated: "Updated {date}",
    downloadError: "Export failed. Refresh and try again.",
    more: "More",
    path: "Full path",
  },
);

// History contains lightweight references. Mount resource queries and frames
// only after the reference enters the chat scrollport or is opened explicitly.
export function ChatPrototype({title, children}: {title: string; children: ReactNode}) {
  const { t } = useI18n();
  const placeholder = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const node = placeholder.current;
    if (open || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio > 0)) setOpen(true);
    }, {root: node.closest(".messages"), threshold: [0, 0.01]});
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);
  if (open) return children;
  return <div ref={placeholder} className="prototype-attachment">
    <strong>{title}</strong>
    <div className="prototype-actions">
      <button type="button" onClick={() => setOpen(true)}>{t(messages, "preview")}</button>
    </div>
  </div>;
}

export function PrototypeAttachment({
  item,
  inline = false,
  linkTask = false,
  frame,
  compact = false,
  detail = false,
  reviewBase,
  toolbarStart,
  toolbarEnd,
  controlsRef,
}: {
  item: PrototypeReference;
  inline?: boolean;
  linkTask?: boolean;
  frame?: (url: string, retry: () => void) => ReactNode;
  compact?: boolean;
  detail?: boolean;
  reviewBase?: string;
  toolbarStart?: ReactNode;
  toolbarEnd?: ReactNode;
  controlsRef?: Ref<{ closeTransient: () => boolean; showCanvas: () => void }>;
}) {
  const { t, locale } = useI18n();
  const [mode, setMode] = useState<"preview" | "source" | null>(
    inline || detail || compact ? "preview" : null,
  );
  const [file, setFile] = useState("index.html");
  const [epoch, refresh] = useState(0);
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  const [downloadError, setDownloadError] = useState(false);
  const previewZoom = useReaderZoom();
  const sourceZoom = useReaderZoom();
  const menu = useReaderMenu();
  useImperativeHandle(controlsRef, () => ({ closeTransient: menu.close, showCanvas: () => setMode("preview") }), [menu.close]);
  const [exporting, setExporting] = useState(false);
  const [owner, id, , name] = item.path.split("/");
  const base = reviewBase ?? `/api/prototypes/${owner}/${id}/${name}`;
  const readStatus = (error: unknown) => t(messages,
    error instanceof ApiError && error.code === "PROPOSAL_CHANGED" ? "reviewChanged" : error ? "unavailable" : "loading");
  const info = useQuery({
    queryKey: ["prototype", base, epoch],
    refetchOnMount: reviewBase ? "always" : undefined,
    retry: false,
    queryFn: ({ signal }) =>
      api<PrototypeInfo>(base + "/info", undefined, { signal }),
  });
  const available = info.isSuccess && (!reviewBase || info.isFetchedAfterMount);
  // Do not bootstrap a refreshed iframe behind the hidden source pane: its
  // bridge requires visible content and cannot observe ancestor visibility.
  useEffect(() => {
    if (available && mode === "preview") setCanvasEpoch(epoch);
  }, [available, mode, epoch]);
  const textFiles =
    info.data?.files.filter((path) => /\.(html|css|js|svg)$/.test(path)) ?? [];
  const selected = textFiles.includes(file) ? file : "index.html";
  const source = useQuery({
    queryKey: ["prototype-source", base, selected, epoch],
    enabled: mode === "source" && available,
    retry: false,
    queryFn: ({ signal }) =>
      api<{ text: string }>(
        base +
          "/source/" +
          selected.split("/").map(encodeURIComponent).join("/"),
        undefined,
        { signal },
      ),
  });
  async function download() {
    setExporting(true);
    try {
      const res = await fetch(projectApiPath(base + "/archive"));
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name + ".zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError(true);
      void info.refetch();
    } finally {
      setExporting(false);
    }
  }
  const url = projectApiPath(base + "/files/index.html?reload=" + epoch);
  const retry = () => refresh((n) => n + 1);
  // Keep the same canvas node in both layouts and while source is visible.
  if (detail || compact) return (
    <section className={detail ? "prototype-attachment prototype-attachment-detail" : "prototype-compact"} aria-label={item.title}>
      {detail && <div className="prototype-detail-bar">
        {toolbarStart}
        <div className="prototype-actions prototype-detail-tools">
          <div className="prototype-mode-toggle" role="group" aria-label={t(messages, "mode")}>
            {(["preview", "source"] as const).map(tab => <ReaderIcon key={tab} label={t(messages, tab)} disabled={!available} aria-pressed={mode === tab} onClick={async () => { if ((await info.refetch()).isSuccess) setMode(tab); }}>
              {tab === "preview" ? <Eye size={15} aria-hidden="true"/> : <FileCode2 size={15} aria-hidden="true"/>}
            </ReaderIcon>)}
          </div>
          <ReaderZoom menu={menu} zoom={mode === "source" ? sourceZoom.zoom : previewZoom.zoom} onChange={mode === "source" ? sourceZoom.setZoom : previewZoom.setZoom}/>
          <ReaderIcon label={t(messages, "refresh")} onClick={() => { setDownloadError(false); retry(); }}><RefreshCw size={16}/></ReaderIcon>
          <div className="prototype-more">
            <ReaderIcon ref={menu.triggerRef} label={t(messages, "more")} aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}><MoreHorizontal size={16}/></ReaderIcon>
            <ReaderPopover open={menu.open} triggerRef={menu.triggerRef} onClose={menu.close} className="prototype-more-panel">
              <span>{t(messages, "path")}</span><code>{item.path}</code>
              {available && <time dateTime={info.data.updatedAt}>{t(messages, "updated", { date: new Date(info.data.updatedAt).toLocaleString(locale) })}</time>}
              <button type="button" disabled={!available || exporting} onClick={() => { menu.close(); void download(); }}><Download size={16}/>{t(messages, "download")}</button>
              {linkTask && info.data?.taskId && <a href={projectPage() + "?task=" + id}>{t(messages, "task")}</a>}
            </ReaderPopover>
          </div>
        </div>
        {toolbarEnd}
      </div>}
      <div className="prototype-detail-body">
        {!available && <div className="prototype-render-status" role="status"><p>{readStatus(info.error)}</p>{info.isError && <button type="button" onClick={retry}>{t(messages, "refresh")}</button>}</div>}
        {available && downloadError && <p className="prototype-detail-status" role="status">{t(messages, "downloadError")}</p>}
        {available && (mode !== "source" || canvasEpoch === epoch) && <div className="prototype-canvas" hidden={detail && mode === "source"}>
          <div className="prototype-canvas-scaled" style={{ width: `${10000 / previewZoom.zoom}%`, height: `${10000 / previewZoom.zoom}%`, transform: `scale(${previewZoom.zoom / 100})` }}>
            {frame ? frame(url, retry) : <PreviewFrame key={url} source={url} title={item.title} onRetry={retry}/>}
          </div>
        </div>}
        {detail && mode === "source" && <>
          <div role="group" aria-label={t(messages, "file")} className="prototype-file-list">{textFiles.map(path => <button type="button" key={path} aria-pressed={selected === path} onClick={() => setFile(path)}>{path}</button>)}</div>
          {source.isSuccess ? <pre tabIndex={0}><code style={{ zoom: sourceZoom.zoom / 100 }}>{source.data.text}</code></pre> : <p className="prototype-detail-status" role="status">{readStatus(source.error)}</p>}
        </>}
      </div>
    </section>
  );
  return (
    <section className="prototype-attachment" aria-label={item.title}>
      <strong>{item.title}</strong>
      <code className="prototype-path">{item.path}</code>
      {available && (
        <time dateTime={info.data.updatedAt}>
          {t(messages, "updated", {
            date: new Date(info.data.updatedAt).toLocaleString(locale),
          })}
        </time>
      )}
      <div className="prototype-actions">
        {(["preview", "source"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            disabled={!available}
            aria-pressed={mode === tab}
            onClick={async () => {
              if ((await info.refetch()).isSuccess) setMode(tab);
            }}
          >
            {t(messages, tab)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setDownloadError(false);
            retry();
          }}
        >
          {t(messages, "refresh")}
        </button>
        <button
          type="button"
          disabled={!available || exporting}
          onClick={() => void download()}
        >
          {t(messages, "download")}
        </button>
        {linkTask && info.data?.taskId && (
          <a href={projectPage() + "?task=" + id}>{t(messages, "task")}</a>
        )}
      </div>
      {!available && (
        <p role="status">
          {readStatus(info.error)}
        </p>
      )}
      {downloadError && available && (
        <p role="status">{t(messages, "downloadError")}</p>
      )}
      {available &&
        mode === "preview" &&
        (frame ? frame(url, retry) : <PreviewFrame key={url} source={url} title={item.title} />)}
      {available && mode === "source" && (
        <>
          <div
            role="group"
            aria-label={t(messages, "file")}
            className="prototype-file-list"
          >
            {textFiles.map((path) => (
              <button
                type="button"
                key={path}
                aria-pressed={selected === path}
                onClick={() => setFile(path)}
              >
                {path}
              </button>
            ))}
          </div>
          {source.isSuccess ? (
            <pre tabIndex={0}>{source.data.text}</pre>
          ) : (
            <p role="status">
              {readStatus(source.error)}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function PrototypeAttachments({
  items,
  inChat = false,
  detail = false,
}: {
  items?: PrototypeReference[];
  inChat?: boolean;
  detail?: boolean;
}) {
  const { t } = useI18n();
  if (!items?.length) return null;
  return (
    <section className="prototype-list">
      <h3>{t(messages, "attachments")}</h3>
      {items.map(item => inChat ? (
        <ChatPrototype key={item.path} title={item.title}>
          <PrototypeAttachment item={item} />
        </ChatPrototype>
      ) : <PrototypeAttachment key={item.path} item={item} detail={detail} />)}
    </section>
  );
}
