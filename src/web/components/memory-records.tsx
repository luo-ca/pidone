import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { BookOpenText } from "lucide-react";
import type { MemoryRecord, MemoryRecords } from "../../shared/memory";
import { api } from "../api";
import { currentProjectId } from "../project-context";
import { defineMessages, useI18n } from "../i18n";
import { monitorMessages as monitor } from "../i18n/monitor.messages";
import { memoryMessages as library } from "./memory";
import { Button, DialogCloseButton, DialogHeader, DisclosureIcon } from "./ui";
import "./task-monitor.css";

const labels = defineMessages(
  {
    session: "会话记忆",
    close: "关闭会话记忆",
    automatic: "自动加载",
    read: "主动读取",
    index: "索引可见",
    indexNote: "请求中只提供了这些条目的标题和标识。正文读取另行记录。",
    historical: "没有自动加载记录，历史资料可能未采集。",
    refreshFailed: "刷新失败，仍显示上次记录。",
    partial: "部分历史快照只记录了主动读取，当时的自动加载情况未知。",
    empty: "本次没有可自动加载的记忆。",
    failed: "自动加载失败。",
    unconfirmed: "未能确认资料已发送。",
    omitted: "部分条目超出预算，仍可搜索。",
    version: "版本 {version}",
  },
  {
    session: "Session memory",
    close: "Close session memory",
    automatic: "Loaded automatically",
    read: "Read on demand",
    index: "Index visible",
    indexNote: "Only titles and identifiers were supplied. Body reads are recorded separately.",
    historical: "No automatic load records. Earlier activity may predate collection.",
    refreshFailed: "Refresh failed. Showing previous records.",
    partial: "Some older snapshots only recorded on-demand reads. Automatic loading at that time is unknown.",
    empty: "No entries were available to load.",
    failed: "Automatic loading failed.",
    unconfirmed: "Delivery could not be confirmed.",
    omitted: "Some entries exceeded the budget and remain searchable.",
    version: "Version {version}",
  },
);

type Target = { sessionId: string } | { taskId: string; onOpenMemory: (id: string) => void };

export function MemoryEvidence(target: Target) {
  const { t, locale } = useI18n();
  const path =
    "taskId" in target ? `/api/tasks/${target.taskId}/memory?view=records` : `/api/sessions/${target.sessionId}/memory`;
  const query = useQuery({
    queryKey: ["memory-records", currentProjectId, path],
    queryFn: ({ signal }) => api<MemoryRecords>(path, undefined, { signal }),
    retry: false,
    refetchInterval: 5000,
    gcTime: 0,
  });
  if (query.isPending) return <p>{t(library, "loading")}</p>;
  const retry = (
    <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
      {t(monitor, "retry")}
    </button>
  );
  if (query.isLoadingError) return <p role="alert">{t(library, "failure")} {retry}</p>;
  const { records, collections } = query.data;
  const bodies = records.filter((row) => row.source !== "index");
  const index = records.filter((row) => row.source === "index");
  const time = (stamp: string) => new Date(stamp).toLocaleString(locale);
  const info = (row: MemoryRecord) =>
    [
      ...(row.source === "index" ? [] : [t(labels, row.source)]),
      row.name || (row.role === "taskLead" ? "TaskLead" : "Worker"),
      t(monitor, row.entry.scope),
      t(monitor, row.entry.type),
      t(labels, "version", { version: row.entry.version }),
      time(row.readAt),
    ].join(" · ");
  return (
    <>
      <section>
        <div className="memory-record-heading">
          <h3>{t(library, "used")}</h3>
          {query.isRefetchError && <span role="alert">{t(labels, "refreshFailed")} {retry}</span>}
        </div>
        {!collections.length ? <p>{t(labels, "historical")}</p> :
          records.some(row => row.executionId === null) && <p>{t(labels, "partial")}</p>}
        {collections.map((row) =>
          row.omitted || row.status !== "loaded" ? (
            <p key={row.id}>
              {row.name} · {time(row.readAt)} · {t(labels, row.status === "loaded" ? "omitted" : row.status)}
            </p>
          ) : null,
        )}
        {!bodies.length && <p>{t(library, "none")}</p>}
        {bodies.map((row) => (
          <details className="monitor-record memory-body" key={row.id}>
            <summary>
              <DisclosureIcon />
              <span>
                <strong>{row.entry.title}</strong>
                <small>{info(row)}</small>
              </span>
            </summary>
            <div className="monitor-record-body">
              <b>{t(monitor, "snapshot")}</b>
              <pre>{row.entry.content}</pre>
              {!row.available ? (
                <small>{t(library, "deleted")}</small>
              ) : (
                "taskId" in target && (
                  <button type="button" onClick={() => target.onOpenMemory(row.entry.id)}>
                    {t(library, "open")}
                  </button>
                )
              )}
            </div>
          </details>
        ))}
      </section>
      {index.length > 0 && (
        <section>
          <h3>{t(labels, "index")}</h3>
          <p>{t(labels, "indexNote")}</p>
          {index.map((row) => (
            <div className="memory-index-item" key={row.id}>
              <strong>{row.entry.title}</strong>
              <small>{info(row)}</small>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

export function SessionMemory({ sessionId, name }: { sessionId: string; name: string }) {
  const { t } = useI18n();
  const title = t(labels, "session");
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button type="button" aria-label={title} data-action-hint={title} className="session-memory-button">
          <BookOpenText size={16} aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="task-monitor-overlay" />
        <div className="task-monitor-stage">
          <Dialog.Content className="task-monitor-dialog session-memory-dialog">
            <DialogHeader title={<Dialog.Title>{title}</Dialog.Title>}>
              <Dialog.Close asChild>
                <DialogCloseButton label={t(labels, "close")} />
              </Dialog.Close>
            </DialogHeader>
            <div className="task-monitor-scroll">
              <div className="task-monitor-resources">
                <Dialog.Description>
                  <strong>{name}</strong>
                  <br />
                  {t(monitor, "resourceIntro")}
                </Dialog.Description>
                <MemoryEvidence sessionId={sessionId} />
              </div>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
