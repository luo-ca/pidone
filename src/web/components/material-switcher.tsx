import { useI18n, defineMessages } from "../i18n";
import { ReaderIcon } from "./reader-tools";
import { Maximize2, Minimize2 } from "lucide-react";

const messages = defineMessages(
  { material: "阅读资料", expand: "放大阅读", restore: "还原阅读" },
  { material: "Reading material", expand: "Expand reader", restore: "Restore reader" },
);
export function MaterialSwitcher({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  const { t } = useI18n();
  if (options.length < 2) return null;
  return <select className="material-switcher" aria-label={t(messages, "material")} value={value} onChange={event => onChange(event.currentTarget.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
}
export function prototypeMaterialLabels(items: { title: string; path: string }[]) {
  const labels = items.map(item => {
    const version = /-v(\d+)\/?$/.exec(item.path)?.[1];
    return version ? `${item.title} · v${version}` : item.title;
  });
  return labels.map((label, index) => labels.filter(other => other === label).length > 1 ? `${label} · ${items[index]!.path}` : label);
}
export function ReaderExpand({ expanded, onClick }: { expanded: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return <ReaderIcon label={t(messages, expanded ? "restore" : "expand")} onClick={onClick} data-reader-expand>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</ReaderIcon>;
}
