// A transaction keeps previous data on exceptions. failAt simulates a storage failure.
export function repository(initial = [], failAt = -1) {
  let saved = structuredClone(initial);
  return {
    all() { return structuredClone(saved); },
    transaction(fn) {
      const next = structuredClone(saved);
      let writes = 0;
      fn(row => {
        if (++writes === failAt) throw new Error("storage failure");
        if (next.some(r => r.id === row.id)) throw new Error("duplicate id");
        next.push(structuredClone(row));
      });
      saved = next;
    }
  };
}
