import { type ComponentPropsWithRef, type RefObject } from "react";
import { Search, X } from "lucide-react";
import { useI18n } from "../i18n";
import { workspaceMessages } from "../i18n/workspace.messages";
import { Button, cn } from "./ui";
import "./skills-settings-controls.css";

export function SkillIcon({ label, className, variant, ...props }: ComponentPropsWithRef<"button"> & { label: string; variant?: "primary" }) {
  return <Button type="button" variant={variant} className={cn("ar-skill-icon", className)} aria-label={label} data-tip={label} data-hover-tip {...props} />;
}

export function SkillsSearch({ label, placeholder = label, value, onChange, inputRef, autoFocus, searchbox }: {
  label: string;
  placeholder?: string;
  value: string;
  onChange(value: string): void;
  inputRef: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
  searchbox?: boolean;
}) {
  const { t } = useI18n();
  return <div className="search-field skills-settings-search">
    <Search size={14} aria-hidden="true" />
    <input ref={inputRef} autoFocus={autoFocus} role={searchbox ? "searchbox" : undefined} inputMode={searchbox ? "search" : undefined} aria-label={label} placeholder={placeholder} value={value}
      onChange={event => onChange(event.target.value)} />
    {value && <SkillIcon label={t(workspaceMessages, "clearSearch")} onClick={() => { onChange(""); inputRef.current?.focus(); }}>
      <X size={14} aria-hidden="true" />
    </SkillIcon>}
  </div>;
}
