import { useEffect, useRef, useState, type ReactNode } from "react";
import { Cpu, Settings } from "lucide-react";
import { useGlobalModelSettings } from "../api";
import { useI18n } from "../i18n";
import { modelUiMessages as m } from "../i18n/model-ui.messages";
import { Button, useNativeSelectEscape } from "./ui";
import { SettingsDialog } from "./model-settings";
import { FirstRunSetup } from "./first-run-setup";
import "./global-settings.css";

const skipPreference = "pidone.modelSetupSkipped";
function hasSkippedSetup() { try { return localStorage.getItem(skipPreference) === "true"; } catch { return false; } }
export function GlobalSettings({ children }: { children: (props: { gear: ReactNode; notice: ReactNode; keepProjectFocus(): void }) => ReactNode }) {
  const { t } = useI18n(); const query = useGlobalModelSettings();
  const [open, setOpen] = useState(false), [firstRun, setFirstRun] = useState(false);
  const gear = useRef<HTMLButtonElement>(null), opener = useRef<HTMLElement | null>(null), skipAutoOpen = useRef(false);
  const unconfigured = query.isSuccess && query.isFetchedAfterMount && query.data.source === "unconfigured";
  const checked = query.isFetchedAfterMount && !query.isFetching;
  useNativeSelectEscape();
  useEffect(() => { if (!checked || skipAutoOpen.current) return; skipAutoOpen.current = true; if (unconfigured && !hasSkippedSetup()) setFirstRun(true); }, [checked, unconfigured]);
  const show = (anchor: HTMLButtonElement) => { skipAutoOpen.current = true; opener.current = anchor; setOpen(true); void query.refetch({ cancelRefetch: false }); };
  const dismiss = () => { if (query.data?.source === "unconfigured") { try { localStorage.setItem(skipPreference, "true"); } catch { /* page-local skip remains */ } } setOpen(false); };
  const markFirstRunComplete = () => { try { localStorage.setItem(skipPreference, "true"); } catch { /* page-local skip remains */ } };
  const dismissFirstRun = () => { markFirstRunComplete(); setFirstRun(false); };
  const title = t(m, "globalSettings");
  return <>{children({
    gear: <Button ref={gear} type="button" className="model-settings-trigger global-settings-trigger" data-model-settings-trigger aria-label={title} data-action-hint={title} aria-haspopup="dialog" aria-expanded={open} onClick={e => show(e.currentTarget)}><Settings size={18} aria-hidden="true" /></Button>,
    notice: unconfigured && <div className="global-model-notice"><Cpu size={16} aria-hidden="true" /><p role="status">{t(m, "homeSetupNotice")}</p><Button type="button" size="small" aria-haspopup="dialog" onClick={e => show(e.currentTarget)}>{t(m, "connectModel")}</Button></div>,
    keepProjectFocus: () => { skipAutoOpen.current = true; },
  })}<SettingsDialog open={open} onClose={dismiss} opener={opener} query={query} />{firstRun && <FirstRunSetup open onClose={dismissFirstRun} onCompleted={markFirstRunComplete} query={query} />}</>;
}
