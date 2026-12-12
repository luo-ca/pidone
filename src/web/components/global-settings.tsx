import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Cpu, Settings } from "lucide-react";
import { useGlobalModelSettings } from "../api";
import { useI18n } from "../i18n";
import { modelUiMessages as m } from "../i18n/model-ui.messages";
import { settingsMessages } from "../i18n/settings.messages";
import { ModelConfiguration, type ModelWrite } from "./model-configuration";
import { Button, DialogCloseButton, DialogHeader, useNativeSelectEscape } from "./ui";
import "./model-settings.css";
import "./global-settings.css";

const skipPreference = "pidone.modelSetupSkipped";
function hasSkippedSetup() {
  try { return localStorage.getItem(skipPreference) === "true"; }
  catch { return false; }
}

export function GlobalSettings({ children }: {
  children: (props: { gear: ReactNode; notice: ReactNode; keepProjectFocus(): void }) => ReactNode;
}) {
  const { t } = useI18n();
  const query = useGlobalModelSettings();
  const [open, setOpen] = useState(false), [pending, setPending] = useState<ModelWrite>(null);
  const [checking, setChecking] = useState(false);
  const gear = useRef<HTMLButtonElement>(null), opener = useRef<HTMLButtonElement>(null);
  const skipAutoOpen = useRef(false);
  const unconfigured = query.isSuccess && query.isFetchedAfterMount && query.data.source === "unconfigured";
  const checked = query.isFetchedAfterMount && !query.isFetching;
  useNativeSelectEscape();

  useEffect(() => {
    if (!checked || skipAutoOpen.current) return;
    // Only the initial confirmed result can open the dialog automatically.
    skipAutoOpen.current = true;
    if (unconfigured && !hasSkippedSetup()) setOpen(true);
  }, [checked, unconfigured]);

  const show = (anchor: HTMLButtonElement) => {
    skipAutoOpen.current = true;
    opener.current = anchor;
    setChecking(true);
    setOpen(true);
    // A manual visit gets a fresh read rather than using the dashboard's prior snapshot.
    void query.refetch({ cancelRefetch: false }).finally(() => setChecking(false));
  };
  const dismiss = () => {
    if (pending) return;
    if (query.data?.source === "unconfigured") {
      try { localStorage.setItem(skipPreference, "true"); }
      catch { /* skipAutoOpen still applies until this page is left. */ }
    }
    setOpen(false);
  };
  const title = t(m, "globalSettings");
  return <Dialog.Root open={open} onOpenChange={(value) => { if (!value) dismiss(); }}>
    {children({
      gear: <Button ref={gear} type="button" className="model-settings-trigger global-settings-trigger" aria-label={title} title={title} aria-haspopup="dialog" aria-expanded={open} onClick={(event) => show(event.currentTarget)}><Settings size={18} aria-hidden="true" /></Button>,
      notice: unconfigured && <div className="global-model-notice">
        <Cpu size={16} aria-hidden="true" /><p role="status">{t(m, "homeSetupNotice")}</p>
        <Button type="button" size="small" aria-haspopup="dialog" onClick={(event) => show(event.currentTarget)}>{t(m, "connectModel")}</Button>
      </div>,
      // Never interrupt project management if the initial read resolves after interaction.
      keepProjectFocus: () => { skipAutoOpen.current = true; },
    })}
    <Dialog.Portal>
      <Dialog.Overlay className="model-settings-overlay" />
      <Dialog.Content className="model-settings-dialog global-settings-dialog"
        onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }}
        onInteractOutside={(event) => { if (pending) event.preventDefault(); }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = opener.current;
          (target?.isConnected && target.getClientRects().length ? target : gear.current)?.focus({ preventScroll: true });
          opener.current = null;
        }}>
        <DialogHeader title={<Dialog.Title>{title}</Dialog.Title>}>
          <Dialog.Close asChild><DialogCloseButton disabled={!!pending} label={t(settingsMessages, "close")} /></Dialog.Close>
        </DialogHeader>
        <Dialog.Description className="sr-only">{t(m, "globalScope")}</Dialog.Description>
        <div className="global-settings-body">
          <nav className="global-settings-nav" aria-label={t(settingsMessages, "categories")} role="tablist">
            <Button type="button" size="default" role="tab" id="global-settings-model-tab" aria-controls="global-settings-models" aria-selected="true"><Cpu size={16} aria-hidden="true" />{t(settingsMessages, "models")}</Button>
          </nav>
          <section className="global-settings-panel" id="global-settings-models" role="tabpanel" aria-labelledby="global-settings-model-tab">
            {checking ? <p className="model-settings-loading" role="status">{t(m, "loading")}</p>
              : <ModelConfiguration scope="global" query={query} pending={pending} setPending={setPending} onClose={dismiss} onFirstSaved={() => setOpen(false)} />}
          </section>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
