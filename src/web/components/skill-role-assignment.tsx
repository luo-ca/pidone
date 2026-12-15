import React, { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [replacement, setReplacement] = useState<{ old: ProjectSkillSummary; next: ProjectSkillSummary } | null>(null);
  const checkbox = React.useRef<HTMLInputElement>(null);
  const sourceName = (source: string) => ({ pidone: "PiDone", claude: "Claude", codex: "Codex", shared: "Shared (.agents)", universal: "Universal" } as Record<string, string>)[source] ?? source;
  const describe = (item: ProjectSkillSummary) => `${item.sources.map(sourceName).join(" + ")} · ${t(m, item.scope === "global" ? "globalScope" : "projectScope")} · ${item.directory}`;
  const roleLabel = { main: "Main", taskLead: "TaskLead", worker: "Worker" }[role];
  const selected = library.roles.find(item => item.role === role)?.skillIds.includes(skill.id) ?? false;
  const commit = async (checked: boolean, old?: ProjectSkillSummary, next = skill) => {
    setBusy(true); setError(null);
    try {
      await api(`/api/agent-resources/roles/${role}/skills`, {
        skillId: next.id, selected: checked, expectedVersion: next.selectionVersion,
        ...(old ? { replace: { skillId: old.id, expectedVersion: old.selectionVersion } } : {}),
      });
      await client.invalidateQueries({ queryKey: ["agent-resources"] });
      setReplacement(null);
    } catch (failure) {
      setError(failure);
      setReplacement(null);
      await client.invalidateQueries({ queryKey: ["agent-resources"] });
    } finally { setBusy(false); }
  };
  return <>
    <label className="ar-matrix-check"><input ref={checkbox} type="checkbox" checked={selected} disabled={busy || (!selected && !skill.available)} aria-label={t(m, "selectSkill", { role, name: `${skill.name} (${skill.sources.join(", ")}, ${skill.directory})` })} onChange={event => {
      const checked = event.target.checked;
      const old = checked ? library.skills.find(item => item.id !== skill.id && item.name === skill.name && library.roles.find(entry => entry.role === role)?.skillIds.includes(item.id)) : undefined;
      if (old) setReplacement({ old: { ...old }, next: { ...skill } }); else void commit(checked);
    }} /><span>{roleLabel}</span></label>
    {error != null && <span className="ar-matrix-assignment-error" role="alert">{t(m, "operationError", { error: presentError(locale, error) })}</span>}
    {replacement && <Dialog.Root open onOpenChange={open => { if (!open) setReplacement(null); }}><Dialog.Portal><Dialog.Overlay className="ar-delete-overlay" /><Dialog.Content className="ar-delete-dialog" onCloseAutoFocus={event => { event.preventDefault(); checkbox.current?.focus(); }}>
      <DialogHeader title={<Dialog.Title>{t(m, "replaceTitle", { role })}</Dialog.Title>}><Dialog.Close asChild><DialogCloseButton label={t(m, "close")} /></Dialog.Close></DialogHeader>
      <Dialog.Description>{t(m, "replaceProject", { project: projectName })} {t(m, "replaceDescription", { name: replacement.next.name, role })}</Dialog.Description>
      <p>{t(m, "replaceCurrent")}: {describe(replacement.old)}</p>
      <p>{t(m, "replaceNext")}: {describe(replacement.next)}</p>
      <footer><Button data-dialog-dismiss type="button" variant="outline" size="small" onClick={() => setReplacement(null)}>{t(m, "cancel")}</Button><Button type="button" variant="primary" size="small" disabled={busy} onClick={() => void commit(true, replacement.old, replacement.next)}>{t(m, "replaceConfirm")}</Button></footer>
    </Dialog.Content></Dialog.Portal></Dialog.Root>}
  </>;
}
