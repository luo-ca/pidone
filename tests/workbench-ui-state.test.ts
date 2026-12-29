import { afterEach, expect, it, vi } from "vitest";
import type { ChatReference } from "../src/shared/contracts";

const key = "pidone-ui:P-000000000001";
const fileRef: ChatReference = { kind: "file", path: "src/main.ts", workspace: "project", start: 0, end: 9 };
const file = () => ({ id: "in-memory", file: new File(["not durable"], "readme.txt") });

async function start(saved?: string, blocked = false, projectId = "P-000000000001", entries = new Map<string, string>()) {
  vi.resetModules();
  const storageKey = `pidone-ui:${projectId}`;
  if (saved !== undefined) entries.set(storageKey, saved);
  vi.stubGlobal("location", { pathname: `/projects/${projectId}` });
  const getItem = vi.fn((name: string) => { if (blocked) throw new Error("denied"); return entries.get(name) ?? null; });
  const setItem = vi.fn((name: string, next: string) => { if (blocked) throw new Error("denied"); entries.set(name, next); });
  vi.stubGlobal("localStorage", { getItem, setItem, removeItem: vi.fn() });
  const state = await import("../src/web/state");
  return { ...state, setItem, getItem, saved: () => entries.has(storageKey) ? JSON.parse(entries.get(storageKey)!).state : undefined };
}

afterEach(() => vi.unstubAllGlobals());

it("does not serialize or write identical persistent fields during fragments, Worker feedback and same-value preferences", async () => {
  const { useUI, setItem, getItem } = await start(JSON.stringify({ version: 0, state: {
    sessionId: "main", standaloneChat: true, sidebarWidth: 460, drafts: { main: "@file draft" }, references: { main: [fileRef] },
  } }));
  expect(getItem).toHaveBeenCalledWith(key);
  const after = useUI.getState();
  expect(after).toMatchObject({ view: "chat", sessionId: "main", sidebarWidth: 460, drafts: { main: "@file draft" }, references: { main: [fileRef] } });
  const stringify = vi.spyOn(JSON, "stringify");
  try {
    for (let i = 0; i < 90; i++) after.set({ streams: { other: String(i) } });
    for (let i = 0; i < 6; i++) after.set({ activeWorkers: { workers: [{ id: `worker-${i}`, name: "Worker" }] } });
    after.editDraft("main", "@file draft", [{ ...fileRef }]);
    after.set({ sidebarWidth: 460, lastWork: "memory", showSessions: true });
    expect(stringify).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  } finally { stringify.mockRestore(); }
});

it("persists actual draft, reference, selection and layout edits immediately, but keeps attachments and answer drafts in the page", async () => {
  const { useUI, setItem, saved, clearDeletedSession } = await start();
  const state = useUI.getState();
  state.addFiles("main", [file()]);
  state.questionDraft("main:question", { text: "transient" });
  expect(setItem).not.toHaveBeenCalled();
  state.editDraft("main", "@file draft", [fileRef]);
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(saved()).toMatchObject({ drafts: { main: "@file draft" }, references: { main: [fileRef] } });
  state.editDraft("main", "@file draft", [{ ...fileRef, workspace: "another" }]);
  expect(setItem).toHaveBeenCalledTimes(2);
  state.set({ sessionId: "main", view: "files", split: true, sidebarWidth: 510, knownMainSessionIds: ["main", "next"] });
  expect(setItem).toHaveBeenCalledTimes(3);
  expect(setItem.mock.calls.every(([name]) => name === key)).toBe(true);
  expect(saved()).toEqual({
    sessionId: "main", knownMainSessionIds: ["main", "next"], drafts: { main: "@file draft" },
    references: { main: [{ ...fileRef, workspace: "another" }] }, sidebarWidth: 510, splitWork: "files", standaloneChat: false,
  });
  expect(useUI.getState().files.main).toHaveLength(1);
  state.sent("main", "@file draft", ["in-memory"], [fileRef]);
  expect(setItem).toHaveBeenCalledTimes(3); // a late send must not clear the newer reference
  expect(useUI.getState().files.main).toHaveLength(0);
  clearDeletedSession("main", "next");
  expect(saved()).toMatchObject({ sessionId: "next", knownMainSessionIds: ["next"], drafts: {}, references: {} });
  expect(useUI.getState().questionDrafts).toEqual({});
});

it("migrates the legacy split on read and saves only a current view without losing project preferences", async () => {
  const preferences = { sessionId: "another", knownMainSessionIds: ["main", "another"], sidebarWidth: 490,
    drafts: { another: "retained", main: "separate draft" }, references: { another: [fileRef] }, splitWork: "evolution", standaloneChat: false };
  const entries = new Map([[key, JSON.stringify({ version: 0, state: preferences })]]);
  const restored = await start(undefined, false, "P-000000000001", entries);
  const state = restored.useUI.getState();
  expect(state).toMatchObject({ sessionId: "another", view: "board", lastWork: "board", split: true, sidebarWidth: 490,
    drafts: preferences.drafts, references: preferences.references });
  state.set({ eventsOpen: true });
  expect(restored.setItem).not.toHaveBeenCalled();
  expect(restored.saved().splitWork).toBe("evolution");
  state.set({ sidebarWidth: 510 });
  expect(restored.saved()).toEqual({ ...preferences, splitWork: "board", sidebarWidth: 510 });

  const other = await start(undefined, false, "P-000000000002", entries);
  expect(other.useUI.getState()).toMatchObject({ sessionId: null, view: "board", split: false, sidebarWidth: 380, drafts: {} });
  other.useUI.getState().set({ view: "files", lastWork: "files", split: true });
  expect(other.setItem.mock.calls[0]?.[0]).toBe("pidone-ui:P-000000000002");
  const reloaded = await start(undefined, false, "P-000000000001", entries);
  expect(reloaded.useUI.getState()).toMatchObject({ sessionId: "another", view: "board", lastWork: "board", split: true,
    sidebarWidth: 510, drafts: preferences.drafts, references: preferences.references });
});

it.each([
  ["files", false, "files", "files", true],
  ["memory", false, "memory", "memory", true],
  ["invalid", false, "board", "board", false],
  ["invalid", true, "chat", "board", false],
  [null, true, "chat", "board", false],
])("keeps existing behavior for splitWork=%s, standaloneChat=%s", async (splitWork, standaloneChat, view, lastWork, split) => {
  const { useUI } = await start(JSON.stringify({ version: 0, state: { splitWork, standaloneChat, sidebarWidth: 490, sessionId: "main", drafts: { main: "draft" } } }));
  expect(useUI.getState()).toMatchObject({ view, lastWork, split, sidebarWidth: 490, sessionId: "main", drafts: { main: "draft" } });
});

it("keeps editing when persisted data cannot be read or written", async () => {
  const { useUI, setItem } = await start(undefined, true);
  useUI.getState().set({ streams: { main: "transient" } });
  expect(setItem).not.toHaveBeenCalled();
  useUI.getState().editDraft("main", "still editable", []);
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(useUI.getState().drafts.main).toBe("still editable");
});

it("does not overwrite malformed storage on a transient notification", async () => {
  const { useUI, setItem } = await start("{malformed");
  useUI.getState().set({ eventsConnected: true });
  expect(setItem).not.toHaveBeenCalled();
  useUI.getState().draft("main", "first real change");
  expect(setItem).toHaveBeenCalledTimes(1);
});
