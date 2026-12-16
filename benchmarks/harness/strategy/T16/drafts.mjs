// Storage has getItem and setItem. Each request is a snapshot, not a live object.
export function drafts(storage) {
  let id, text = "", revision = 0;
  return {
    open(next) { id = next; text = storage.getItem("draft") || ""; return text; },
    edit(value) { text = value; revision++; },
    send() { return { id, text, revision }; },
    ack(request, ok) { if (ok) storage.setItem("draft", request.text); },
    dirty() { return false; }
  };
}
