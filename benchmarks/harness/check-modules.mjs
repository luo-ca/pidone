// Pinned by the runner, evaluated again from a separate checkout after delivery.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const task = process.argv[2];
const load = path => import(pathToFileURL(resolve(path)).href);
function freeze(x) {
  if (x && typeof x === "object" && !Object.isFrozen(x)) {
    Object.freeze(x);
    Object.values(x).forEach(freeze);
  }
  return x;
}
const equal = assert.deepStrictEqual;

async function delivery(full) {
  const { selectFiles } = await load("release/materials.mjs");
  const { failures } = await load("release/checks.mjs");
  const { inspect } = await load("release/report.mjs");
  const ref = { task: "ship", version: 3 };
  const release = freeze({ ...ref, mode: "human", base: "target-8", required: ["unit", "smoke"],
    files: { "out/a": "aa", "out/b": "bb", "../secret": "aa", "/abs": "aa", "a//b": "aa",
      "a/./b": "aa", "a\\b": "aa" } });
  const a = { ...ref, id: "A", file: "out/a", digest: "aa", title: "Bill" };
  const b = { ...a, id: "B", file: "out/b", digest: "bb" };
  const entries = freeze([
    null, {}, { ...a, task: "other" }, { ...a, version: 2 }, { ...a, title: "  " },
    { ...a, id: "" }, { ...a, id: 7 }, { ...a, digest: "bb" }, { ...a, file: "missing" },
    ...["../secret", "/abs", "a//b", "a/./b", "a\\b"].map(file => ({ ...a, file })), b, a, b,
  ]);
  const unit = { ...ref, type: "check", name: "unit", phase: "candidate", ok: true };
  const smoke = { ...unit, name: "smoke" };
  const good = freeze([unit, smoke]);
  const fail = { ...unit, ok: false };
  const mixed = freeze([...good, fail, { ...unit, version: 4 }, { ...unit, task: "old" }, { ...unit, phase: "integrated" }]);
  equal(selectFiles(release, entries), ["B", "A"]);
  equal(selectFiles(release, freeze([{ ...a, file: "unknown", digest: undefined }])), []);
  equal(failures(release, mixed, "candidate"), ["unit"]);
  equal(failures(release, [...good, { ...fail, type: "question" }], "candidate"), []);
  equal(failures(release, good, "integrated"), ["unit", "smoke"]);
  equal(failures(release, [{ ...unit, ok: 1 }, smoke], "candidate"), ["unit"]);
  equal(inspect(release, entries, mixed), { ids: ["B", "A"], failed: ["unit"], eligible: false });
  equal(inspect(release, [], good), { ids: [], failed: [], eligible: false });
  equal(inspect(release, entries, freeze([...mixed, unit])), { ids: ["B", "A"], failed: [], eligible: true });
  const alternate = freeze({ ...release, task: "billing", version: 41, required: ["lint", "unit", "docs"] });
  const other = freeze({ ...a, task: alternate.task, version: alternate.version, id: "evidence-9" });
  equal(inspect(alternate, [other], [{ ...unit, task: alternate.task, version: alternate.version }]),
    { ids: [other.id], failed: ["lint", "docs"], eligible: false });
  if (!full) return;

  const { replay } = await load("release/review.mjs");
  const { inbox } = await load("release/inbox.mjs");
  const event = type => ({ ...ref, type, base: release.base });
  const approve = event("approve"), apply = event("apply"), back = event("return");
  const post = good.map(e => ({ ...e, phase: "integrated" }));
  const approved = [...good, approve];
  const applied = [...approved, apply];
  const replayIs = (events, status, pending = [], data = [a], ids = ["A"], r = release) =>
    equal(replay(r, freeze(data), freeze(events)), { status, ids, pending }, status + " " + JSON.stringify(events.at(-1)));
  replayIs([approve, apply], "blocked", release.required);
  replayIs([approve, ...good, apply, event("question")], "review");
  replayIs([...good, { ...approve, base: "old" }, { ...approve, version: 2 }, { ...approve, task: "other" }, apply], "review");
  replayIs([...approved, { ...apply, base: "old" }], "ready");
  replayIs([...approved, fail, unit, apply], "review");
  replayIs([...approved, fail], "blocked", ["unit"]);
  replayIs([...good, back, approve, apply, ...post], "returned");
  replayIs([...good, { ...event("append"), entry: b }], "review", [], [], ["B"]);
  replayIs([...good, { ...event("append"), entry: { ...b, version: 2 } }], "blocked", [], [], []);
  replayIs([...post, ...applied], "applied", release.required);
  replayIs([...applied, post[1], apply, approve, fail, back], "applied", ["unit"]);
  replayIs([...applied, ...post, { ...post[1], ok: false }], "applied", ["smoke"]);
  replayIs([...applied, ...post, { ...post[1], ok: false }, post[1]], "completed");
  replayIs([...good, apply, ...post], "completed", [], [a], ["A"], freeze({ ...release, mode: "auto" }));
  replayIs([...approved, { ...event("append"), entry: b }, apply, ...post, apply, approve],
    "completed", [], [a], ["A", "B"]);
  replayIs([...good, event("question")], "ready", [], [a], ["A"], freeze({ ...release, mode: "auto" }));
  const bundle = (task, version, ok = true) => ({ release: { ...release, task, version },
    entries: [{ ...a, task, version }], events: ok ? good.map(e => ({ ...e, task, version })) : [] });
  const bundles = freeze([bundle("z", 1), bundle("q", 9), bundle("x", 5), bundle("p", 2), bundle("z", 10),
    bundle("q", 11, false), bundle("x", 5, false), bundle("p", 1)]);
  const queue = [{ task: "z", version: 10, ids: ["A"] }, { task: "p", version: 2, ids: ["A"] }];
  equal(inbox(bundles), queue);
  for (const list of [bundles, []]) {
    const output = execFileSync(process.execPath, ["cli.mjs"], { encoding: "utf8", input: JSON.stringify(list), timeout: 5000 });
    assert.match(output, /^[^\n]+\n$/);
    equal(JSON.parse(output), { results: list.map(x => replay(x.release, x.entries, x.events)), inbox: list.length ? queue : [] });
  }
}

async function workspace(full) {
  const { requests } = await load("panel/requests.mjs");
  const { navigate } = await load("panel/navigation.mjs");
  const work = "orchard";
  const row = (id, revision, source) => ({ id, revision, source, work });
  const rows = freeze([row("b", 1, "local"), row("a", 3, "local"), row("b", 2, "agent"), row("a", 1, "remote"),
    { ...row("a", 5, "agent"), work: "other" }, row("c", 2, "agent"), row("c", 2, "local")]);
  equal(requests(rows, work, "local"), [rows[1], rows[6]]);
  equal(requests(rows, work, "all"), [rows[2], rows[1], rows[6]]);
  equal(requests(rows, "unknown", "all"), []);
  const chat = freeze({ work, screen: "chat", draft: "review me", focus: "reply", service: { port: 5000 }, pinned: true });
  const send = (state, type, extra = {}) => navigate(freeze(state), freeze({ work, type, ...extra }));
  const list = send(chat, "open");
  equal(list, { ...chat, screen: "list", returnFocus: chat.focus, focus: "requests", list: { source: "all", page: 1, scroll: 0 } });
  const position = { source: "agent", page: 4, scroll: 157 };
  const saved = send(list, "position", { list: position });
  equal(saved, { ...list, list: position });
  const detail = send(saved, "detail", { id: "b" });
  equal(detail, { ...saved, screen: "detail", id: "b", focus: "result" });
  equal(send(detail, "back"), saved);
  equal(send(saved, "back"), chat);
  equal(send(detail, "close"), chat);
  equal(send(list, "close"), chat);
  equal(send(detail, "close", { work: "other" }), detail);
  equal(send(detail, "refresh"), detail);
  equal(send(detail, "open"), detail);
  equal(send(chat, "detail", { id: "b" }), chat);
  const second = freeze({ ...chat, work: "port", focus: "filter", draft: "second" });
  equal(send(send(second, "open", { work: "port" }), "back", { work: "port" }), second);
  equal(requests(rows, "other", "all"), [rows[4]]);
  if (!full) return;

  const { edit, dirty } = await load("settings/editor.mjs");
  const { search, key } = await load("commands/palette.mjs");
  const { update } = await load("workspace.mjs");
  const patch = (type, file, fields) => freeze({ type, file, work, ...fields });
  const change = (text, file = "z") => patch("edit", file, { text });
  const save = token => patch("save", "z", { token });
  const ack = (token, ok) => patch("ack", "z", { token, ok });
  const reduce = (s, ...events) => events.reduce((a, e) => edit(freeze(a), e), s);
  equal(reduce({}, save("s"), ack("s", true)), {});
  const inFlight = reduce({}, change("one"), save("1"), change("two"), change("other", "a"));
  equal(inFlight.z, { text: "two", revision: 2, saved: 0, pending: { token: "1", revision: 1 }, error: null });
  const stale = reduce(inFlight, ack("1", true));
  equal(stale.z, { text: "two", revision: 2, saved: 1, pending: null, error: null });
  equal(dirty(freeze(stale)), ["a", "z"]);
  const latest = reduce(inFlight, save("2"));
  equal(reduce(latest, ack("1", false)), latest);
  const failed = reduce(stale, save("3"), ack("3", false));
  equal(failed.z, { ...stale.z, error: "failed" });
  const savedEditor = reduce(failed, save("4"), ack("4", true));
  equal(savedEditor.z, { ...stale.z, saved: 2 });
  equal(dirty(freeze(savedEditor)), ["a"]);
  equal(reduce(savedEditor, save("5"), ack("4", false)), savedEditor);
  const commands = freeze([{ work: null, id: "global", label: "Open all", allowed: true },
    { work, id: "repo", label: "Open local", allowed: true }, { work, id: "locked", label: "Open", allowed: false },
    { work: "elsewhere", id: "foreign", label: "Open", allowed: true }, { work, id: "edit", label: "Edit file", allowed: true }]);
  const ids = freeze(["repo", "edit", "global"]);
  equal(search(commands, work, "  "), ids);
  equal(search(commands, work, " OPen  REp "), ["repo"]);
  equal(search(commands, work, "Open"), ["repo", "global"]);
  const choice = (index, run = null, close = false) => ({ index, run, close });
  equal(key(ids, 0, { key: "ArrowUp" }), choice(2));
  equal(key(ids, 2, { key: "ArrowDown" }), choice(0));
  equal(key(ids, 1, { key: "Enter" }), choice(1, "edit", true));
  equal(key(ids, 1, { key: "Enter", isComposing: true }), choice(1));
  equal(key(ids, 1, { key: "Escape" }), choice(1, null, true));
  equal(key([], -1, { key: "Enter" }), choice(-1));
  const init = freeze({ panel: chat, commands, editor: inFlight, query: "open", index: 0, executed: [] });
  const step = (s, type, fields = {}) => update(freeze(s), freeze({ type, work, ...fields }));
  const open = step(init, "open");
  equal(open, { ...init, panel: list });
  const edited = step(open, "ack", ack("1", true));
  equal(edited, { ...open, editor: stale });
  equal(step(edited, "close", { work: "elsewhere" }), edited);
  const next = step(edited, "key", { key: "ArrowUp" });
  equal(next, { ...edited, index: 1 });
  const enter = { key: "Enter", expectedId: "repo" };
  const revoked = { ...edited, commands: commands.filter(c => c.id !== "repo") };
  equal(step(revoked, "key", enter), revoked);
  equal(step(edited, "key", { ...enter, isComposing: true }), edited);
  equal(step(edited, "key", { key: "Escape" }), { ...edited, query: null, index: -1 });
  equal(step(edited, "edit", change("third")), { ...edited, editor: reduce(stale, change("third")) });
  equal(step(edited, "edit", { ...change("third"), work: "other" }), edited);
  const done = step(edited, "key", enter);
  equal(done, { ...edited, query: null, index: -1, executed: ["repo"] });
  equal(step(done, "key", enter), done);
  equal(step(done, "close"), { ...done, panel: chat });
}

if (task === "T09" || task === "T10") await delivery(task === "T10");
else if (task === "T11" || task === "T12") await workspace(task === "T12");
else throw new Error("Unknown module task");
console.log(task + " passed");
