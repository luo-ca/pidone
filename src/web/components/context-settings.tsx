import { useId, useState } from "react";
import { compactionThreshold, type ContextSettings } from "../../shared/model-settings";
import { useI18n } from "../i18n";
import { contextMessages as m } from "../i18n/context.messages";
import { modelUiMessages } from "../i18n/model-ui.messages";
import { formatToken } from "../tokens";
import { Button, Select } from "./ui";

const windows = [128000, 256000, 512000, 1000000];
const percentages = [80, 90];
const valid = (value: number, limit = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= 1 && value <= limit;

export function ContextField({ field, value, onChange }: {
  field: "defaultWindow" | "window" | "percent"; value: number | null; onChange(value: number | null): void;
}) {
  const { t, locale } = useI18n();
  const error = useId();
  const ratio = field === "percent";
  const choices = ratio ? percentages : windows;
  const [custom, setCustom] = useState(value !== null && !choices.includes(value));
  const invalid = value === null || !valid(value, ratio ? 99 : undefined);
  return <div className="context-field">
    <label>{t(m, field)}
      <Select aria-label={t(m, field)} autoFocus={field === "defaultWindow"}
        value={custom ? "custom" : value ?? "auto"} onChange={e => {
          const next = e.currentTarget.value;
          setCustom(next === "custom");
          onChange(next === "auto" ? null : next === "custom" ? value ?? 0 : Number(next));
        }}>
        {field === "window" && <option value="auto">{t(m, "automatic")}</option>}
        {choices.map(option => <option key={option} value={option}>{ratio ? option + "%" : formatToken(option, locale)}</option>)}
        <option value="custom">{t(m, "custom")}</option>
      </Select>
    </label>
    {custom && <label>{t(m, ratio ? "ratio" : "tokens")}
      <input type="number" inputMode="numeric" min={1} max={ratio ? 99 : Number.MAX_SAFE_INTEGER} step={1} required
        aria-label={t(m, ratio ? "ratio" : "tokens")} aria-invalid={invalid} aria-describedby={invalid ? error : undefined}
        value={value || ""} onChange={e => onChange(e.currentTarget.valueAsNumber || 0)} />
      {invalid && <span id={error} role="alert">{t(m, ratio ? "invalidPercent" : "invalidWindow")}</span>}
    </label>}
  </div>;
}

export function ThresholdPreview({ window, context }: { window: number; context: ContextSettings }) {
  const { t, locale } = useI18n();
  if (!context.autoCompact || !valid(window) || !valid(context.thresholdPercent, 99)) return null;
  const at = compactionThreshold(window, context.thresholdPercent);
  const amount = at.toLocaleString(locale);
  return <small className="context-preview" aria-live="polite" data-action-hint={t(m, "exact", { amount })}>
    <span aria-hidden="true">{t(m, "preview", { amount: formatToken(at, locale)! })}</span>
    <span className="sr-only">{t(m, "preview", { amount })}</span>
  </small>;
}

export function ContextForm({ initial, saving, unavailable, onSave, onCancel }: {
  initial: ContextSettings; saving: boolean; unavailable: boolean; onSave(context: ContextSettings): void; onCancel(): void;
}) {
  const { t } = useI18n();
  const [context, setContext] = useState(initial);
  const { defaultWindow, autoCompact, thresholdPercent } = context;
  const ready = !unavailable && !saving && valid(defaultWindow) && (!autoCompact || valid(thresholdPercent, 99));
  return <form className="context-form" onSubmit={event => {
    event.preventDefault();
    if (ready) onSave({
      ...context, thresholdPercent: valid(thresholdPercent, 99) ? thresholdPercent : initial.thresholdPercent,
    });
  }}>
    <fieldset disabled={saving}>
      <ContextField field="defaultWindow" value={defaultWindow} onChange={n => setContext({ ...context, defaultWindow: n! })} />
      <div className="context-toggle"><span>{t(m, "autoCompact")}</span>
        <button type="button" className="notification-toggle" role="switch" aria-label={t(m, "autoCompact")}
          aria-checked={autoCompact} onClick={() => setContext({ ...context, autoCompact: !autoCompact })}><i /></button>
      </div>
      {autoCompact && <ContextField field="percent" value={thresholdPercent} onChange={n => setContext({ ...context, thresholdPercent: n! })} />}
      <ThresholdPreview context={context} window={defaultWindow} />
    </fieldset>
    <div className="model-settings-form-actions">
      <Button variant="primary" size="small" type="submit" disabled={!ready}>{saving ? t(modelUiMessages, "saving") : t(m, "save")}</Button>
      <Button variant="ghost" size="small" type="button" disabled={saving} onClick={onCancel}>{t(modelUiMessages, "cancel")}</Button>
    </div>
  </form>;
}
