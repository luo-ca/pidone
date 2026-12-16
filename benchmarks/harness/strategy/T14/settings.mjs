// Per-page storage. Set localStorage.failNext to the page id to reject one save.
export function settings(id) {
  return {
    load() { return JSON.parse(localStorage.getItem("settings." + id) || "null"); },
    async save(value) {
      if (localStorage.getItem("failNext") === id) {
        localStorage.removeItem("failNext");
        throw new Error("保存失败");
      }
      localStorage.setItem("settings." + id, JSON.stringify(value));
    }
  };
}
