import { useLayoutEffect, useRef } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import type { MemoryProposal } from "../../shared/memory";
import { api, ApiError } from "../api";
import { defineMessages, useI18n } from "../i18n";
import { presentError } from "../presentation";
import { Button, restoreDialogFocus } from "./ui";

const messages = defineMessages({
  title: "记忆修改提案", create: "新建", update: "修改", delete: "删除", before: "修改前", after: "修改后", confirm: "确认修改", reject: "拒绝", expires: "有效期至",
  error: "操作未完成", pending: "正在处理决定…", unconfirmed: "无法确认决定是否已生效，正在核对提案状态。",
}, {
  title: "Memory change proposal", create: "Create", update: "Update", delete: "Delete", before: "Before", after: "After", confirm: "Confirm change", reject: "Reject", expires: "Expires",
  error: "Operation failed", pending: "Submitting decision…", unconfirmed: "Could not confirm the decision. Checking the proposal status.",
});

const proposalKey = (sessionId: string) => ["memory-proposals", sessionId];
const proposalUrl = (sessionId: string) => `/api/sessions/${sessionId}/memory-proposals`;

function ProposalCard({ proposal }: { proposal: MemoryProposal }) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const card = useRef<HTMLElement>(null);
  const { sessionId, id } = proposal;
  const key = proposalKey(sessionId), mutationKey = [...key, id];
  const filters = { mutationKey, exact: true };
  const attempt = useMutationState({ filters, select: mutation => mutation.state }).at(-1);
  const decision = useMutation({
    mutationKey,
    networkMode: "always", retry: false,
    mutationFn: (accept: boolean) => api(`${proposalUrl(sessionId)}/${id}/decision`, { accept }),
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<MemoryProposal[]>(key, current => current?.filter(row => row.id !== id));
    },
    onSettled: async () => {
      void client.invalidateQueries({ queryKey: ["memory"] });
      await client.invalidateQueries({ queryKey: key });
    },
  });
  useLayoutEffect(() => {
    const element = card.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      const deck = element.closest(".command-deck");
      const cards = Array.from(deck?.querySelectorAll<HTMLElement>("[data-memory-proposal]") ?? []);
      const index = cards.indexOf(element);
      const adjacent = [cards[index + 1], cards[index - 1]];
      const fallback = deck?.querySelector<HTMLElement>("#chat-draft");
      requestAnimationFrame(() => {
        if (element.isConnected || !deck?.isConnected || !deck.getClientRects().length) return;
        const remaining = adjacent.filter((row): row is HTMLElement => !!row && row.dataset.proposalSession === sessionId);
        [...remaining.map(row => row.querySelector<HTMLElement>("button:not([aria-disabled=true])")), fallback].some(restoreDialogFocus);
      });
    };
  }, [sessionId]);
  const busy = attempt?.status === "pending" || attempt?.status === "success";
  const uncertain = attempt?.error && !(attempt.error instanceof ApiError && attempt.error.status < 500);
  const submit = (accept: boolean) => {
    if (busy || client.isMutating(filters)) return;
    decision.mutate(accept);
  };
  const pendingIcon = <LoaderCircle size={12} className="motion-safe:animate-spin" aria-hidden="true" />;
  return <section ref={card} className="message assistant" data-memory-proposal={id} data-proposal-session={sessionId} aria-label={t(messages, "title")}>
    <strong>{t(messages, "title")} · {t(messages, proposal.operation)}</strong>
    <p>{(proposal.after ?? proposal.before)?.role} · {(proposal.after ?? proposal.before)?.scope} · {(proposal.after ?? proposal.before)?.title}</p>
    {proposal.before && <div><b>{t(messages, "before")}</b><p>{proposal.before.type} · {proposal.before.title}</p><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{proposal.before.content}</pre></div>}
    {proposal.after && <div><b>{t(messages, "after")}</b><p>{proposal.after.type} · {proposal.after.title}</p><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{proposal.after.content}</pre></div>}
    <p>{t(messages, "expires")} {new Date(proposal.expiresAt).toLocaleString(locale)}</p>
    <Button size="small" type="button" className="memory-proposal-decision" aria-label={t(messages, "confirm")} aria-disabled={busy} aria-busy={busy && attempt?.variables === true} onClick={() => submit(true)}>
      <span aria-hidden="true">{t(messages, "confirm")}</span>{busy && attempt?.variables === true && pendingIcon}
    </Button>{" "}
    <Button size="small" type="button" variant="outline" className="memory-proposal-decision" aria-label={t(messages, "reject")} aria-disabled={busy} aria-busy={busy && attempt?.variables === false} onClick={() => submit(false)}>
      <span aria-hidden="true">{t(messages, "reject")}</span>{busy && attempt?.variables === false && pendingIcon}
    </Button>
    {busy && <span className="sr-only" role="status">{t(messages, "pending")}</span>}
    {attempt?.error && <p role="alert">{uncertain ? t(messages, "unconfirmed") : `${t(messages, "error")} · ${presentError(locale, attempt.error)}`}</p>}
  </section>;
}

export function MemoryProposals({ sessionId }: { sessionId: string }) {
  const { t, locale } = useI18n();
  const query = useQuery({
    queryKey: proposalKey(sessionId),
    queryFn: ({ signal }) => api<MemoryProposal[]>(proposalUrl(sessionId), undefined, { signal }),
    refetchInterval: 2000, retry: false,
  });
  return <>{query.data?.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} />)}
    {query.error && <p role="alert">{t(messages, "error")} · {presentError(locale, query.error)}</p>}
  </>;
}
