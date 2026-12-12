import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Activity, Bell, Bot, Cpu, Languages, Settings, Sparkles, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useModelSettings } from "../api";
import { Button, DialogCloseButton, DialogHeader, Select } from "./ui";
import { useI18n, type LanguagePreference } from "../i18n";
import { commonMessages } from "../i18n/common.messages";
import { settingsMessages } from "../i18n/settings.messages";
import { modelUiMessages as m } from "../i18n/model-ui.messages";
import { presentError } from "../presentation";
import { NotificationSettings } from "./notification-settings";
import { DiagnosticsSettings } from "./diagnostics-settings";
import { TrashSettings } from "./trash-settings";
import { AgentSettings, SkillsSettings } from "./agent-resources";
import { ModelUsage } from "./model-usage";
import { ModelConfiguration, type ModelWrite } from "./model-configuration";
import "./model-settings.css";

export const isModelConfigurationError = (code?: string) => [
  "MODEL_CONFIGURATION_REQUIRED", "MODEL_INTERFACE_UNSUPPORTED",
  "MODEL_SETTINGS_UNAVAILABLE", "INVALID_MODEL_REFERENCE",
].includes(code ?? "");

const categories = [
  { id: "models", icon: Cpu },
  { id: "skills", icon: Sparkles },
  { id: "agent", icon: Bot },
  { id: "notifications", icon: Bell },
  { id: "trash", icon: Trash2 },
  { id: "language", icon: Languages },
  { id: "diagnostics", icon: Activity },
] as const;
type Category = typeof categories[number]["id"];
const languageChoices = [
  ["auto", "followBrowser"],
  ["zh-CN", "chinese"],
  ["en", "english"],
] as const;
const Context = createContext<{
  query: ReturnType<typeof useModelSettings>; open: boolean; setOpen(open: boolean): void;
  openSettings(anchor?: HTMLElement): void; opener: React.RefObject<HTMLElement | null>;
} | null>(null);
export const useModelConfiguration = () => useContext(Context)!;

export function ModelSettingsProvider({ children }: { children: React.ReactNode }) {
  const query = useModelSettings(), client = useQueryClient();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => { void client.invalidateQueries({ queryKey: ["main-settings"] }); }, [query.data?.revision, client]);
  const openSettings = (anchor?: HTMLElement) => {
    opener.current = anchor ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setOpen(true);
    void query.refetch({ cancelRefetch: false });
  };
  return <Context.Provider value={{ query, open, setOpen, openSettings, opener }}>{children}<ModelSettingsDialog /></Context.Provider>;
}
export function ModelSettingsButton() {
  const { openSettings } = useModelConfiguration();
  const { t } = useI18n();
  return <Button type="button" className="model-settings-trigger" data-model-settings-trigger aria-label={t(settingsMessages, "settings")} title={t(settingsMessages, "settings")} aria-haspopup="dialog"
    onClick={(event) => openSettings(event.currentTarget)}><Settings size={16} aria-hidden="true" /></Button>;
}
export function ModelSetupNotice() {
  const { query, openSettings } = useModelConfiguration();
  const { t, locale } = useI18n();
  if (query.isPending || (query.data?.effective.main.configured && !query.error)) return null;
  return <div className="model-settings-notice" role="status"><Cpu size={15} /><span>{query.error ? t(m, "setupError", { error: presentError(locale, query.error) }) : t(m, "setupNotice")}</span>
    <button type="button" onClick={(event) => openSettings(event.currentTarget)}>{t(m, "configure")}</button></div>;
}

function ModelSettingsDialog() {
  const { t, preference, setPreference, storageAvailable } = useI18n();
  const selectLanguageWithKeyboard = (event: React.KeyboardEvent<HTMLSelectElement>) => {
    const select = event.currentTarget;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (getComputedStyle(select).appearance !== "base-select" || select.matches(":open")) return;
    // Keep the closed select's native behavior of applying the language immediately.
    const last = languageChoices.length - 1;
    const previous = Math.max(0, select.selectedIndex - 1);
    const next = Math.min(last, select.selectedIndex + 1);
    const indexByKey: Partial<Record<string, number>> = {
      Home: 0, End: last, ArrowUp: previous, ArrowLeft: previous, ArrowDown: next, ArrowRight: next,
    };
    const index = indexByKey[event.key];
    if (index === undefined) return;
    event.preventDefault();
    if (index !== select.selectedIndex) setPreference(languageChoices[index]![0]);
  };
  const { query, open, setOpen, opener } = useModelConfiguration();
  const [pending, setPending] = useState<ModelWrite>(null);
  const [active, setActive] = useState<Category>("models");
  const [modelView, setModelView] = useState<"config" | "usage">("config");
  const [vertical, setVertical] = useState(() => window.matchMedia("(min-width:701px)").matches);
  const categoryButtons = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    const capture = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const nested = document.querySelector<HTMLElement>(".ar-delete-dialog, .ar-selection-dialog, .ar-instruction-dialog");
      if (!nested) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const previewDismiss = window.matchMedia("(max-width: 700px)").matches
        ? nested.querySelector<HTMLButtonElement>(".ar-preview [data-preview-dismiss]") : null;
      (previewDismiss ?? nested.querySelector<HTMLButtonElement>("[data-dialog-dismiss]"))?.click();
    };
    document.addEventListener("keydown", capture, true);
    return () => document.removeEventListener("keydown", capture, true);
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(min-width:701px)");
    const update = () => setVertical(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!open) { setActive("models"); setModelView("config"); }
  }, [open]);
  return <Dialog.Root open={open} onOpenChange={(value) => { if (!pending) setOpen(value); }}><Dialog.Portal>
    <Dialog.Overlay className="model-settings-overlay" />
    <Dialog.Content className="model-settings-dialog" data-active-category={active} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }}
      onInteractOutside={(event) => { if (pending) event.preventDefault(); }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const target = opener.current;
        if (target?.isConnected && target.getClientRects().length) target.focus();
        else document.querySelector<HTMLButtonElement>("[data-model-settings-trigger]")?.focus();
      }}>
      <DialogHeader className="model-settings-heading" title={<Dialog.Title>{t(settingsMessages, "settings")}</Dialog.Title>}>
        <Dialog.Close asChild>
          <DialogCloseButton disabled={!!pending} label={t(settingsMessages, "closeSettings")} title={t(settingsMessages, "close")} />
        </Dialog.Close>
      </DialogHeader>
      <Dialog.Description className="sr-only">{t(settingsMessages, "description")}</Dialog.Description>
      <div className="settings-body">
        <nav className="settings-nav" role="tablist" aria-label={t(settingsMessages, "categories")} aria-orientation={vertical ? "vertical" : "horizontal"}>
          {categories.map((category, index) => <button type="button" role="tab" key={category.id} id={`settings-tab-${category.id}`}
            aria-controls={`settings-panel-${category.id}`} aria-selected={active === category.id} tabIndex={active === category.id ? 0 : -1}
            ref={(element) => { categoryButtons.current[index] = element; }} onClick={() => setActive(category.id)}
            onKeyDown={(event) => {
              const forward = vertical ? "ArrowDown" : "ArrowRight",
                backward = vertical ? "ArrowUp" : "ArrowLeft";
              if (![forward, backward, "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? 0
                : event.key === "End" ? categories.length - 1
                : (index + (event.key === forward ? 1 : -1) + categories.length) % categories.length;
              setActive(categories[next]!.id); categoryButtons.current[next]?.focus();
            }}><category.icon size={15} /><span>{category.id === "language" ? t(commonMessages, "language") : t(settingsMessages, category.id)}</span></button>)}
        </nav>
        <div className="settings-content">
          <section role="tabpanel" className="settings-panel" id="settings-panel-models" aria-labelledby="settings-tab-models" hidden={active !== "models"}>
            <div className="model-view-tabs" role="tablist" aria-label={t(settingsMessages, "models")}>
              {(["config", "usage"] as const).map((view) => <button key={view} type="button" role="tab" id={`model-tab-${view}`} aria-controls={`model-panel-${view}`} aria-selected={modelView === view} tabIndex={modelView === view ? 0 : -1} onClick={() => setModelView(view)} onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? "config" : event.key === "End" ? "usage" : view === "config" ? "usage" : "config";
                setModelView(next); document.getElementById(`model-tab-${next}`)?.focus();
              }}>{t(m, view)}</button>)}
            </div>
            <div className="model-view-scroll" role="tabpanel" id="model-panel-config" aria-labelledby="model-tab-config" hidden={modelView !== "config"}>
              <ModelConfiguration scope="project" query={query} pending={pending} setPending={setPending} onClose={() => setOpen(false)} />
            </div>
            {open && <ModelUsage enabled={active === "models" && modelView === "usage"} hidden={modelView !== "usage"} />}
          </section>
          <section role="tabpanel" className="settings-panel settings-skills" id="settings-panel-skills" aria-labelledby="settings-tab-skills" hidden={active !== "skills"}>
            <SkillsSettings enabled={active === "skills"} />
          </section>
          <section role="tabpanel" className="settings-panel settings-agent" id="settings-panel-agent" aria-labelledby="settings-tab-agent" hidden={active !== "agent"}>
            <AgentSettings enabled={active === "agent"} />
          </section>
          <section role="tabpanel" className="settings-panel settings-notifications" id="settings-panel-notifications" aria-labelledby="settings-tab-notifications" hidden={active !== "notifications"}>
            <NotificationSettings />
          </section>
          <section role="tabpanel" className="settings-panel settings-language" id="settings-panel-language" aria-labelledby="settings-tab-language" hidden={active !== "language"}>
            <div className="language-settings">
              <h3 id="language-settings-title">{t(commonMessages, "language")}</h3>
              <p>{t(settingsMessages, "languageScope")}</p>
              <Select aria-labelledby="language-settings-title" value={preference} onKeyDown={selectLanguageWithKeyboard}
                onChange={(event) => setPreference(event.target.value as LanguagePreference)}>
                {languageChoices.map(([value, label]) =>
                  <option key={value} value={value}>{t(commonMessages, label)}</option>)}
              </Select>
              {!storageAvailable && <p role="status" className="language-storage">{t(commonMessages, "storageUnavailable")}</p>}
            </div>
          </section>
          <section role="tabpanel" className="settings-panel settings-export" id="settings-panel-diagnostics" aria-labelledby="settings-tab-diagnostics" hidden={active !== "diagnostics"}>
            {open && active === "diagnostics" && <DiagnosticsSettings />}
          </section>
          <section role="tabpanel" className="settings-panel settings-trash" id="settings-panel-trash" aria-labelledby="settings-tab-trash" hidden={active !== "trash"}>
            <TrashSettings enabled={active === "trash"} />
          </section>
        </div>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
