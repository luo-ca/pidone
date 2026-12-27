import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ModelSettings } from "../../shared/model-settings";
import { useI18n } from "../i18n";
import { globalSkillLoadingMessages as m } from "../i18n/global-skill-loading.messages";
import { Button, DialogCloseButton, DialogHeader, isComposingKey, restoreDialogFocus } from "./ui";
import { GlobalSkillLoading, type GlobalSkillLoadResult } from "./global-skill-loading";
import { useToast } from "./toast";
import { ModelConfiguration, type ModelWrite } from "./model-configuration";
import { dismissModelListOnBackdrop, dismissModelListOnEscape, keepModelListBackdropFocus } from "./model-list";

export function FirstRunSetup({ open, onClose, onCompleted, query }: { open: boolean; onClose(): void; onCompleted(): void; query: UseQueryResult<ModelSettings, Error> }) {
  const { t } = useI18n(); const [panel, setPanel] = useState<"skills" | "model" | "done">("skills");
  const [count, setCount] = useState(0), [pending, setPending] = useState<ModelWrite>(null);
  const doneButton = useRef<HTMLButtonElement>(null), skillsTab = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const restoreSkills = useRef(false);
  const returnToSkills = () => {
    restoreSkills.current = true;
    setPanel("skills");
  };
  // A save can resolve before React has enabled the tab again. Restore focus
  // only after the owning panel is visible and its controls have unlocked.
  useLayoutEffect(() => {
    if (!open) restoreSkills.current = false;
    if (!restoreSkills.current || pending || panel !== "skills") return;
    restoreSkills.current = false;
    skillsTab.current?.focus({ preventScroll: true });
  }, [open, pending, panel]);
  const toast = useToast();
  const skillsVisit = useRef(0);
  const visitAtSubmit = skillsVisit.current;
  const skillsSaved = ({ addedCount }: GlobalSkillLoadResult) => {
    onCompleted();
    // A newer visit (including returning from a first model save) owns navigation.
    if (!dialog.current || skillsVisit.current !== visitAtSubmit) {
      toast(t(m, "done", { count: addedCount }));
      return;
    }
    setCount(addedCount);
    setPanel("done");
  };
  useEffect(() => { if (panel === "done") doneButton.current?.focus(); }, [panel]);
  return <Dialog.Root open={open} onOpenChange={value => { if (!value && !pending) onClose(); }}><Dialog.Portal><Dialog.Overlay className="model-settings-overlay" onMouseDown={e => keepModelListBackdropFocus(e, dialog.current)}/><Dialog.Content ref={dialog} className="model-settings-dialog first-run-dialog" onPointerDownOutside={e => dismissModelListOnBackdrop(e, dialog.current)} onInteractOutside={e => { if (pending) e.preventDefault(); }} onEscapeKeyDown={e => {
    if (isComposingKey(e)) { e.preventDefault(); return; }
    if (panel === "model" && dismissModelListOnEscape(e, dialog.current)) return;
    if (pending) e.preventDefault();
  }} onCloseAutoFocus={e => { e.preventDefault(); restoreDialogFocus(document.querySelector<HTMLElement>("[data-model-settings-trigger]")); }}>
    <DialogHeader className="model-settings-heading" title={<Dialog.Title>{t(m, "welcome")}</Dialog.Title>}><Dialog.Close asChild><DialogCloseButton disabled={!!pending} label={t(m, "close")} /></Dialog.Close></DialogHeader><Dialog.Description className="sr-only">{t(m, "intro")}</Dialog.Description>
    {panel !== "done" && <div className="first-run-tabs"><button ref={skillsTab} type="button" aria-pressed={panel === "skills"} disabled={!!pending} onClick={() => setPanel("skills")}>{t(m, "skills")}</button><button type="button" aria-pressed={panel === "model"} disabled={!!pending} onClick={() => { skillsVisit.current++; setPanel("model"); }}>{t(m, "model")}</button></div>}
    <div className="first-run-body"><div className="first-run-panel" hidden={panel !== "skills"}><GlobalSkillLoading mode="firstRun" onCancel={onClose} onSaved={skillsSaved}/></div><div className="first-run-panel first-run-model" hidden={panel !== "model"}><ModelConfiguration scope="global" visible={open && panel === "model"} query={query} pending={pending} setPending={setPending} onClose={returnToSkills} onFirstSaved={returnToSkills} homeSetup /></div>{panel === "done" && <div className="first-run-done" role="status"><h2>{t(m, "done", { count })}</h2><p>{t(m, "doneInfo")}</p><Button ref={doneButton} type="button" variant="primary" onClick={onClose}>{t(m, "finish")}</Button></div>}</div>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
