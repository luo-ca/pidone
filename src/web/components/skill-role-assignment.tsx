import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import type { AgentResourcesView, ProjectSkillSummary } from "../../shared/agent-resources";
import type { Role } from "../../shared/contracts";
import { api } from "../api";
import { useI18n } from "../i18n";
import { agentResourcesMessages as m } from "../i18n/agent-resources.messages";
import { presentError } from "../presentation";
import { Button, DialogCloseButton, DialogHeader } from "./ui";

export function SkillRoleAssignment({ skill, role, library, projectName }: { skill: ProjectSkillSummary; role: Role; library: AgentResourcesView; projectName: string }) {
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const [replacement, setReplacement] = useState<{ old: ProjectSkillSummary; next: ProjectSkillSummary } | null>(null);
  const checkbox = React.useRef<HTMLInputElement>(null);
  const sourceName = (source: string) => ({ pidone: "PiDone", claude: "Claude", codex: "Codex", shared: "Shared (.agents)", universal: "Universal" } as Record<string, string>)[source] ?? source;
  const describe = (item: ProjectSkillSummary) => `${item.sources.map(sourceName).join(" + ")} · ${t(m, item.scope === "global" ? "globalScope" : "projectScope")} · ${item.directory}`;
  const roleLabel = { main: "Main", taskLead: "TaskLead", worker: "Worker" }[role];
  const selected = library.roles.find(item => item.role === role)?.skillIds.includes(skill.id) ?? false;
  const mutationKey = ["skill-role-assignment", skill.id];
  const mutationFilter = { mutationKey, exact: true };
  const busy = useIsMutating(mutationFilter) > 0;
  const mutate = useMutation({
    mutationKey,
    mutationFn: async ({ checked, old, next }: { checked: boolean; old?: ProjectSkillSummary; next: ProjectSkillSummary }) => {
      try {
        await api(`/api/agent-resources/roles/${role}/skills`, {
          skillId: next.id, selected: checked, expectedVersion: next.selectionVersion,
          ...(old ? { replace: { skillId: old.id, expectedVersion: old.selectionVersion } } : {}),
        });
      } finally { await client.invalidateQueries({ queryKey: ["agent-resources"] }); }
    },
  });
  const commit = async (checked: boolean, old?: ProjectSkillSummary, next = skill) => {
    if (client.isMutating(mutationFilter)) return;
    setError(null);
    try { await mutate.mutateAsync({ checked, old, next }); }
    catch (failure) { setError(failure); }
    finally { setReplacement(null); }
  };
  return <>
    <label className="ar-matrix-check"><input ref={checkbox} type="checkbox" checked={selected} disabled={!selected && !skill.available} aria-disabled={busy || undefined} aria-busy={busy} aria-label={t(m, "selectSkill", { role, name: `${skill.name} (${skill.sources.join(", ")}, ${skill.directory})` })} onChange={event => {
      if (busy || client.isMutating(mutationFilter)) return;
      const checked = event.target.checked;
      const old = checked ? library.skills.find(item => item.id !== skill.id && item.name === skill.name && library.roles.find(entry => entry.role === role)?.skillIds.includes(item.id)) : undefined;
      if (old) setReplacement({ old: { ...old }, next: { ...skill } }); else void commit(checked);
    }} />{busy && <LoaderCircle className="ar-assignment-pending" size={14} aria-hidden="true" />}<span>{roleLabel}</span></label>
    {error != null && <span className="ar-matrix-assignment-error" role="alert">{t(m, "operationError", { error: presentError(locale, error) })}</span>}
    {replacement && <Dialog.Root open onOpenChange={open => { if (!open && !client.isMutating(mutationFilter)) setReplacement(null); }}><Dialog.Portal><Dialog.Overlay className="ar-delete-overlay" /><Dialog.Content className="ar-delete-dialog" onCloseAutoFocus={event => {
      event.preventDefault();
      if (document.activeElement === document.body && checkbox.current?.getClientRects().length) checkbox.current.focus({ preventScroll: true });
    }}>
      <DialogHeader title={<Dialog.Title>{t(m, "replaceTitle", { role })}</Dialog.Title>}><Dialog.Close asChild><DialogCloseButton label={t(m, "close")} disabled={busy} /></Dialog.Close></DialogHeader>
      <Dialog.Description>{t(m, "replaceProject", { project: projectName })} {t(m, "replaceDescription", { name: replacement.next.name, role })}</Dialog.Description>
      <p>{t(m, "replaceCurrent")}: {describe(replacement.old)}</p>
      <p>{t(m, "replaceNext")}: {describe(replacement.next)}</p>
      <footer><Button data-dialog-dismiss type="button" variant="outline" size="small" disabled={busy} onClick={() => setReplacement(null)}>{t(m, "cancel")}</Button><Button type="button" variant="primary" size="small" aria-disabled={busy} onClick={() => void commit(true, replacement.old, replacement.next)}>{t(m, busy ? "saving" : "replaceConfirm")}</Button></footer>
    </Dialog.Content></Dialog.Portal></Dialog.Root>}
  </>;
}
