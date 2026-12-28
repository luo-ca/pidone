import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Globe, RotateCcw, Search, Terminal, Unplug, Wrench } from "lucide-react";
import type { McpCredentialField, McpLastTest, McpServerView, McpTestPreviewTarget, McpToolSummary } from "../../shared/mcp-servers";
import { useI18n } from "../i18n";
import { mcpSettingsMessages as m } from "../i18n/mcp-settings.messages";
import { Button, cn } from "./ui";
import "./mcp-settings.css";

export type McpSplitServer = Pick<McpServerView, "id" | "name" | "enabled" | "lastTest" | "inventory"> & { type?: McpServerView["type"] };

type IconButtonProps = React.ComponentProps<typeof Button> & { label: string };
export function McpIconButton({ label, className, ...props }: IconButtonProps) {
  return <Button type="button" className={cn("mcp-icon", className)} aria-label={label} data-tooltip={label} {...props} />;
}

export function mcpMatchesSearch(server: McpSplitServer, search: string) {
  const query = search.trim().toLowerCase();
  return !query || [server.name, ...(server.inventory?.tools.flatMap(tool => [tool.name, tool.description ?? ""]) ?? [])]
    .some(text => text.toLowerCase().includes(query));
}

export function mcpTestStatus(test: McpLastTest | null) {
  if (!test) return "untested";
  if (test.status !== "success") return test.status;
  return test.toolCount ? "passed" : "zero";
}

export function McpSplit<T extends McpSplitServer>({ servers, selectedId, reading, onInspect, onBack, actions, filter, empty, rowControl, rowSummary, detail }: {
  servers: readonly T[];
  selectedId?: string;
  reading: boolean;
  onInspect(id: string): void;
  onBack(): void;
  actions?: React.ReactNode;
  filter?: { control: React.ReactNode; matches(server: T): boolean; reset(): void };
  empty?: React.ReactNode;
  rowControl?(server: T): React.ReactNode;
  rowSummary?(server: T): React.ReactNode;
  detail(server: T): React.ReactNode;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [focus, setFocus] = useState<"list" | "detail" | null>(null);
  const list = useRef<HTMLUListElement>(null), back = useRef<HTMLButtonElement>(null), searchBox = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const matches = servers.filter(server => (!filter || filter.matches(server)) && mcpMatchesSearch(server, search));
  const current = matches.find(server => server.id === selectedId) ?? matches[0];
  const showDetail = !!current && reading;

  useLayoutEffect(() => {
    if (focus === "detail" && showDetail && back.current?.getClientRects().length) back.current.focus({ preventScroll: true });
    if (focus === "list" && !showDetail) {
      const row = list.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
      (row ?? searchBox.current)?.focus({ preventScroll: true });
    }
    if (focus) setFocus(null);
  }, [focus, showDetail]);

  return <div className="mcp-split" data-reading={showDetail}>
    <div className="mcp-toolbar">
      <label className="search-field mcp-search"><Search size={15} aria-hidden="true" /><input ref={searchBox} data-mcp-search type="search" aria-label={t(m, "search")} placeholder={t(m, "search")} value={search} onChange={event => { setSearch(event.target.value); onBack(); }} /></label>
      {filter?.control}{actions && <div className="mcp-actions">{actions}</div>}
    </div>
    <div className="mcp-columns" data-empty={!current}>
      <ul ref={list} className="mcp-list" aria-label={t(m, "servers")} hidden={!current}>
        {matches.map(server => {
          const Icon = server.type === "stdio" ? Terminal : server.type === "http" ? Globe : Unplug;
          const status = server.enabled ? mcpTestStatus(server.lastTest) : "off";
          return <li key={server.id} className="mcp-server-row" data-current={current?.id === server.id}>
            {rowControl?.(server)}
            <button type="button" className="mcp-server-name" aria-label={server.name} aria-current={current?.id === server.id || undefined} aria-controls={headingId} data-action-hint={server.name} onClick={() => { setFocus("detail"); onInspect(server.id); }}>
              <Icon size={16} aria-hidden="true" /><span><strong>{server.name}</strong><small data-status={status}>{rowSummary?.(server) ?? t(m, status)}</small></span><ChevronRight size={14} aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul>
      {current ? <section className="mcp-detail" id={headingId} aria-label={t(m, "details")}>
        <div className="mcp-detail-heading">
          <McpIconButton ref={back} className="mcp-back" label={t(m, "back")} data-mcp-back onClick={() => { setFocus("list"); onBack(); }}><ArrowLeft size={16} aria-hidden="true" /></McpIconButton>
          <h4 data-action-hint={current.name}>{current.name}</h4>
        </div>
        <div className="mcp-detail-scroll" key={current.id}>{detail(current)}</div>
      </section> : <div className="mcp-empty">
        {servers.length ? <><Search size={22} aria-hidden="true" /><p>{t(m, "noMatch")}</p><McpIconButton label={t(m, "clearSearch")} onClick={() => { setSearch(""); filter?.reset(); searchBox.current?.focus({ preventScroll: true }); }}><RotateCcw size={16} aria-hidden="true" /></McpIconButton></>
          : (empty ?? <><Unplug size={22} aria-hidden="true" /><p>{t(m, "empty")}</p></>)}
      </div>}
    </div>
  </div>;
}

/** For the enclosing dialog's onEscapeKeyDown; nested dialogs keep their own Escape behavior. */
export function dismissMcpDetailOnEscape(event: { preventDefault(): void }, root: HTMLElement | null) {
  const back = root?.querySelector<HTMLButtonElement>('.mcp-split[data-reading="true"] [data-mcp-back]');
  if (!back?.getClientRects().length) return false;
  event.preventDefault();
  back.click();
  return true;
}

export function McpCheck({ label, mixed, className, ...props }: Omit<React.ComponentProps<"input">, "type" | "title"> & { label: string; mixed?: boolean }) {
  return <label className="mcp-check" data-action-hint={label}>
    <input {...props} type="checkbox" aria-label={label} data-action-hint={label} className={`disabled:pointer-events-none${className ? ` ${className}` : ""}`}
      ref={node => { if (node) node.indeterminate = !!mixed; }} />
  </label>;
}

export function McpCredentialFields({ fields }: { fields: McpCredentialField[] }) {
  const { t } = useI18n();
  if (!fields.length) return <p className="mcp-note">{t(m, "noCredentials")}</p>;
  return <div className="mcp-credentials"><p>{t(m, "clearFields")}</p><ul>{fields.map(({ key, variables }) => <li key={key}><code>{key}</code>{variables.map(variable => <code key={variable}>{`\${${variable}}`}</code>)}</li>)}</ul></div>;
}

export function McpTarget({ target, fields }: { target: McpServerView["target"] | McpTestPreviewTarget; fields: McpCredentialField[] }) {
  const { t } = useI18n();
  if (!target) return <p className="mcp-feedback" data-tone="warning">{t(m, "hiddenTarget")}</p>;
  return <div className="mcp-target"><dl>
    {target.type === "http" ? <><dt>{t(m, "url")}</dt><dd><code>{target.url}</code></dd></> : <>
      <dt>{t(m, "command")}</dt><dd><code>{target.command}</code></dd>
      <dt>{t(m, "args")}</dt><dd>{target.args.length ? <code>{JSON.stringify(target.args)}</code> : t(m, "noArgs")}</dd>
      <dt>{t(m, "actualCwd" in target ? "actualCwd" : "cwd")}</dt><dd>{"actualCwd" in target ? <code>{target.actualCwd}</code> : target.cwd ? <code>{target.cwd}</code> : t(m, "defaultCwd")}</dd>
    </>}
  </dl><McpCredentialFields fields={fields} /></div>;
}

/** When provided, selection acts only on the tools passed in, never on unseen tools. */
export function McpToolList({ tools, checked, onToolChange, toolDisabled, toolLabel }: {
  tools: readonly McpToolSummary[];
  checked?: readonly string[];
  onToolChange?(name: string, checked: boolean): void;
  toolDisabled?(name: string): boolean;
  toolLabel?(name: string): string;
}) {
  const { t } = useI18n();
  if (!tools.length) return <p className="mcp-note">{t(m, "zeroTools")}</p>;
  return <ul className="mcp-tools" aria-label={t(m, "toolCount", { count: tools.length })}>
    {tools.map(tool => <li key={tool.name}>
      {onToolChange ? <McpCheck label={toolLabel?.(tool.name) ?? t(m, "selectTool", { name: tool.name })} checked={checked?.includes(tool.name) ?? false} disabled={toolDisabled?.(tool.name)} onChange={e => onToolChange(tool.name, e.target.checked)} /> : <Wrench size={14} aria-hidden="true" />}
      <span><code>{tool.name}</code>{tool.description && <small>{tool.description}</small>}</span>
    </li>)}
  </ul>;
}
