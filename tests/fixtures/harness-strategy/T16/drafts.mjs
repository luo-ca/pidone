export function drafts(storage) {
  const key = id => "draft:" + id;
  let id, state;
  const save = (name, value) => storage.setItem(key(name), JSON.stringify(value));
  const read = name => JSON.parse(storage.getItem(key(name)) || '{"text":"","revision":0,"saved":0}');
  return {
    open(next) { id = next; state = read(id); return state.text; },
    edit(value) { state.text = value; state.revision++; save(id,state); },
    send() { return { id, text: state.text, revision: state.revision }; },
    ack(request, ok) {
      const value = id === request.id ? state : read(request.id);
      if (ok && request.revision === value.revision) {
        value.saved = request.revision;
        save(request.id, value);
      }
    },
    dirty() { return state.saved !== state.revision; }
  };
}
