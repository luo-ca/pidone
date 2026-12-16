import { navigate } from "./panel/navigation.mjs";
import { edit } from "./settings/editor.mjs";
import { search, key } from "./commands/palette.mjs";
export function update(s, e) {
  if (s.panel.work !== e.work) return s;
  if (e.type === "key") {
    if (s.query === null) return s;
    const result = key(search(s.commands, e.work, s.query), s.index, e);
    if (e.key === "Enter" && (!result.run || result.run !== e.expectedId)) return s;
    if (!result.close) return { ...s, index: result.index };
    return { ...s, query: null, index: -1, executed: result.run ? [...s.executed, result.run] : s.executed };
  }
  if (["edit", "save", "ack"].includes(e.type)) return { ...s, editor: edit(s.editor, e) };
  return { ...s, panel: navigate(s.panel, e) };
}
