import { afterEach, describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ExternalSkillsDiscovery, externalRoots, isWithin } from "../src/server/external-skills.js";
import { globalSkillLoadSchema } from "../src/shared/agent-resources.js";

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true }))); });
async function fixture() { const d = await fs.mkdtemp(path.join(os.tmpdir(), "skills-test-")); dirs.push(d); return d; }
async function skill(dir: string, name = "demo") { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: example\ndisable-model-invocation: true\n---\nprivate body`); }

describe("external discovery", () => {
  it("constructs Windows paths and checks drive and sibling boundaries", () => {
    const roots = externalRoots({ scope: "global", home: "C:\\Users\\a", env: { CODEX_HOME: "D:\\codex" }, paths: path.win32 as typeof path });
    expect(roots.map((x) => x.directory)).toEqual(["C:\\Users\\a\\.claude\\skills", "D:\\codex\\skills", "C:\\Users\\a\\.agents\\skills", "C:\\Users\\a\\.config\\agents\\skills"]);
    expect(isWithin("C:\\skills", "C:\\skills-other\\x", path.win32 as typeof path)).toBe(false);
    expect(isWithin("C:\\skills", "D:\\skills\\x", path.win32 as typeof path)).toBe(false);
    const override = externalRoots({ scope: "global", home: "/home/a", env: { CLAUDE_CONFIG_DIR: "/opt/c", CODEX_HOME: "/opt/d", XDG_CONFIG_HOME: "/opt/x" }, paths: path.posix as typeof path });
    expect(override.map(x => x.directory)).toEqual(["/opt/c/skills", "/opt/d/skills", "/home/a/.agents/skills", "/opt/x/agents/skills"]);
    for (const home of ["/home/a", "/Users/a"]) {
      const defaults = externalRoots({ scope: "global", home, env: {}, paths: path.posix as typeof path });
      expect(defaults.map(x => x.anchor)).toEqual([home, home, home, home]);
      expect(defaults.map(x => x.directory)).toEqual([".claude/skills", ".codex/skills", ".agents/skills", ".config/agents/skills"].map(dir => `${home}/${dir}`));
    }
    expect(externalRoots({ scope: "project", projectRoot: "C:\\work", paths: path.win32 as typeof path }).map(x => x.directory)).toEqual(["C:\\work\\.claude\\skills", "C:\\work\\.codex\\skills", "C:\\work\\.agents\\skills"]);
  });
  it("deduplicates aliases, isolates roots, revalidates identity and restores", async () => {
    const home = await fixture(); const roots = externalRoots({ scope: "global", home, env: {} });
    const target = path.join(roots[0]!.directory, "demo"); await skill(target);
    await fs.mkdir(path.dirname(roots[1]!.directory), { recursive: true });
    await fs.symlink(roots[0]!.directory, roots[1]!.directory, "dir");
    const outside = path.join(home, "outside"); await skill(outside, "outside");
    await fs.symlink(outside, path.join(roots[0]!.directory, "escape"), "dir");
    await skill(path.join(roots[0]!.directory, "node_modules", "hidden"));
    const discovery = new ExternalSkillsDiscovery("global", roots);
    const result = await discovery.refresh(); expect(result.scanStatus).toBe("ready"); expect(result.skills).toHaveLength(1);
    const item = result.skills[0]!; expect(item.sources).toEqual(["claude", "codex"]); expect(item.disableModelInvocation).toBe(true);
    expect(globalSkillLoadSchema.safeParse({ ids: [item.id, item.id], expectedRevision: 0 }).success).toBe(false);
    await fs.rename(target, `${target}-old`); await fs.symlink(outside, target, "dir");
    expect(await discovery.resolve(item.id)).toBeNull();
    await fs.unlink(target); await fs.rename(`${target}-old`, target);
    expect((await discovery.resolve(item.id))?.id).toBe(item.id);
  });
  it("treats absent fixed roots as empty without enumerating unrelated home paths", async () => {
    const home = await fixture();
    const roots = externalRoots({ scope: "global", home, env: {} });
    await skill(path.join(home, "unrelated", "skill"));
    const enumerate = vi.spyOn(fs, "readdir");
    try {
      await expect(new ExternalSkillsDiscovery("global", roots).refresh()).resolves.toEqual({ skills: [], scanStatus: "ready" });
      expect(enumerate).not.toHaveBeenCalled();
    } finally { enumerate.mockRestore(); }
  });
  it("ignores invalid and oversized frontmatter without reading supporting files", async () => {
    const home = await fixture(); const roots = externalRoots({ scope: "global", home, env: {} });
    const dir = path.join(roots[0]!.directory, "large"); await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "SKILL.md"), `---\ndescription: ${"a".repeat(70000)}\n---\nbody`);
    await skill(path.join(roots[0]!.directory, "ok"));
    const scan = await new ExternalSkillsDiscovery("global", roots).refresh();
    expect(scan.skills.map((s) => s.name)).toEqual(["demo"]);
  });
  it("isolates project identities and rejects rebound project roots", async () => {
    const home = await fixture(); const a = path.join(home, "a"), b = path.join(home, "b");
    await skill(path.join(a, ".claude", "skills", "same")); await skill(path.join(b, ".claude", "skills", "same"));
    const da = new ExternalSkillsDiscovery("project", externalRoots({ scope: "project", projectRoot: a }), a);
    const db = new ExternalSkillsDiscovery("project", externalRoots({ scope: "project", projectRoot: b }), b);
    const ia = (await da.refresh()).skills[0]!, ib = (await db.refresh()).skills[0]!;
    const global = new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home: a, env: {} }));
    const ig = (await global.refresh()).skills[0]!;
    expect(ia.id).not.toBe(ib.id); expect(ia.id).not.toBe(ig.id); expect(await da.resolve(ib.id)).toBeNull(); expect(await global.resolve(ia.id)).toBeNull();
    await fs.rename(a, `${a}-old`); await fs.symlink(b, a, "dir");
    expect(await da.resolve(ia.id)).toBeNull(); expect((await da.refresh()).skills).toHaveLength(0);
  });
  it("rejects internal targets and escape-and-return links, and checks relative files", async () => {
    const home = await fixture(); const roots = externalRoots({ scope: "global", home, env: {} });
    const root = roots[0]!.directory, ok = path.join(root, "ok"); await skill(ok);
    await fs.writeFile(path.join(ok, "support.txt"), "test");
    await skill(path.join(root, "node_modules", "hidden"), "hidden");
    await fs.symlink(path.join(root, "node_modules", "hidden"), path.join(root, "internal"), "dir");
    const outside = path.join(home, "outside"); await fs.mkdir(outside);
    await fs.symlink(ok, path.join(outside, "back"), "dir");
    await fs.symlink(outside, path.join(root, "escape"), "dir");
    await fs.symlink(path.join(home, "outside"), path.join(ok, "out"), "dir");
    const discovery = new ExternalSkillsDiscovery("global", roots); const scan = await discovery.refresh();
    expect(scan.skills.map(x => x.name)).toEqual(["demo"]); const id = scan.skills[0]!.id;
    expect(await discovery.resolveFile(id, "support.txt")).toBe(path.join(ok, "support.txt"));
    expect(await discovery.resolveFile(id, "../outside/back/SKILL.md")).toBeNull();
    expect(await discovery.resolveFile(id, "out/back/SKILL.md")).toBeNull();
    await fs.unlink(path.join(ok, "SKILL.md")); await fs.symlink(path.join(outside, "back", "support.txt"), path.join(ok, "SKILL.md"));
    expect(await discovery.resolve(id)).toBeNull();
  });
  it("parses SDK-compatible closing delimiters without a trailing newline", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    const dir = path.join(roots[0]!.directory, "one"); await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "SKILL.md"), "\uFEFF---\r\nname: one\r\ndescription: test\r\n---");
    expect((await new ExternalSkillsDiscovery("global", roots).refresh()).skills.map(x => x.name)).toEqual(["one"]);
  });
  it("reports real read failures without stopping other roots", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    await skill(path.join(roots[0]!.directory, "bad")); await skill(path.join(roots[1]!.directory, "good"));
    const original = fs.open.bind(fs);
    const spy = vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      if (String(args[0]).includes(`${path.sep}bad${path.sep}`)) throw Object.assign(new Error("denied"), { code: "EACCES" });
      return original(...args);
    });
    try {
      const scan = await new ExternalSkillsDiscovery("global", roots).refresh();
      expect(scan.scanStatus).toBe("partial"); expect(scan.skills).toHaveLength(1);
    } finally { spy.mockRestore(); }
  });
  it("marks inaccessible root as failed rather than empty", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    await fs.mkdir(roots[0]!.directory, { recursive: true });
    const original = fs.readdir.bind(fs);
    const spy = vi.spyOn(fs, "readdir").mockImplementation(async (...args: Parameters<typeof fs.readdir>) => {
      if (String(args[0]) === roots[0]!.directory) throw Object.assign(new Error("denied"), { code: "EACCES" });
      return original(...args);
    });
    try { expect((await new ExternalSkillsDiscovery("global", roots).refresh()).scanStatus).toBe("failed"); } finally { spy.mockRestore(); }
  });
  it("does not open support files or read body bytes", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    const dir = path.join(roots[0]!.directory, "demo"); await skill(dir); await fs.writeFile(path.join(dir, "support"), "secret");
    const open = fs.open.bind(fs); const spy = vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      expect(String(args[0])).toBe(path.join(dir, "SKILL.md"));
      const handle = await open(...args); const read = handle.read.bind(handle);
      vi.spyOn(handle, "read").mockImplementation(((...readArgs: [Buffer, number, number, number]) => {
        expect(readArgs[2]).toBe(1); expect(Number(readArgs[3])).toBeLessThan(("---\nname: demo\ndescription: example\ndisable-model-invocation: true\n---").length);
        return read(...readArgs);
      }) as typeof handle.read);
      return handle;
    });
    try { expect((await new ExternalSkillsDiscovery("global", roots).refresh()).skills).toHaveLength(1); } finally { spy.mockRestore(); }
  });
  it("retains independently reachable aliases and same-name identities", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    const root = roots[0]!.directory, target = path.join(root, "target"); await skill(target); await skill(path.join(root, "other"));
    await fs.symlink(target, path.join(root, "alias"), "dir");
    const discovery = new ExternalSkillsDiscovery("global", roots), scan = await discovery.refresh();
    expect(scan.skills).toHaveLength(2); const item = scan.skills.find(x => x.directory === target)!;
    await fs.unlink(path.join(root, "alias")); expect(await discovery.resolve(item.id)).not.toBeNull();
    await fs.rename(target, `${target}-moved`); expect(await discovery.resolve(item.id)).toBeNull();
  });
  it("rejects each actual escape-and-return hop and allows in-root chains", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    const root = roots[0]!.directory, good = path.join(root, "good"), outside = path.join(home, "outside");
    await skill(good); await fs.mkdir(outside);
    await fs.writeFile(path.join(good, "support"), "ok");
    await fs.symlink(good, path.join(outside, "back"), "dir");
    await fs.symlink(path.join(outside, "back"), path.join(root, "escape"), "dir");
    await fs.symlink(good, path.join(root, "alias1"), "dir");
    await fs.symlink(path.join(root, "alias1"), path.join(root, "alias2"), "dir");
    await fs.symlink("loop2", path.join(root, "loop1"), "dir");
    await fs.symlink("loop1", path.join(root, "loop2"), "dir");
    const discovery = new ExternalSkillsDiscovery("global", roots);
    const scan = await discovery.refresh(); expect(scan.scanStatus).toBe("ready"); expect(scan.skills).toHaveLength(1);
    const id = scan.skills[0]!.id;
    await fs.unlink(path.join(root, "alias1")); await fs.unlink(path.join(root, "alias2"));
    await fs.rename(good, `${good}-moved`);
    expect(await discovery.resolve(id)).toBeNull();
    await fs.rename(`${good}-moved`, good);
    await fs.symlink(path.join(good, "support"), path.join(outside, "fileback"));
    await fs.symlink(path.join(outside, "fileback"), path.join(good, "bad-support"));
    expect(await discovery.resolveFile(id, "bad-support")).toBeNull();
    expect(await discovery.resolveFile(id, "C:stream")).toBeNull();
    await fs.rename(path.join(good, "SKILL.md"), path.join(good, "header"));
    await fs.symlink(path.join(good, "header"), path.join(outside, "headerback"));
    await fs.symlink(path.join(outside, "headerback"), path.join(good, "SKILL.md"));
    expect(await discovery.resolve(id)).toBeNull(); expect((await discovery.refresh()).skills).toHaveLength(0);
    await fs.unlink(path.join(good, "SKILL.md")); await fs.rename(path.join(good, "header"), path.join(good, "SKILL.md"));
    // A configured scanning entrance that leaves the permitted roots and returns is rejected.
    await fs.mkdir(path.dirname(roots[1]!.directory), { recursive: true });
    await fs.symlink(root, path.join(outside, "rootback"), "dir");
    await fs.symlink(path.join(outside, "rootback"), roots[1]!.directory, "dir");
    const rescanned = await discovery.refresh(); expect(rescanned.skills[0]!.sources).toEqual(["claude"]);
  });
  it.skipIf(process.platform === "win32")("uses POSIX link target syntax and rejects traversal through a file", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    const root = roots[0]!.directory;
    await skill(path.join(root, "with\\slash"), "backslash");
    await fs.symlink("with\\slash", path.join(root, "alias"), "dir");
    await fs.writeFile(path.join(root, "file"), "not a directory");
    await fs.symlink("file/../with\\slash", path.join(root, "bad"), "dir");
    const discovery = new ExternalSkillsDiscovery("global", roots);
    const scan = await discovery.refresh();
    expect(scan.skills.map(s => s.name)).toEqual(["backslash"]);
    await fs.rm(path.join(root, "with\\slash"), { recursive: true });
    expect(await discovery.resolve(scan.skills[0]!.id)).toBeNull();
  });
  it.skipIf(process.platform === "win32")("does not trust an unverified direct root for aliases", async () => {
    const home = await fixture(), roots = externalRoots({ scope: "global", home, env: {} });
    const outside = path.join(home, "outside");
    await skill(path.join(outside, "skills", "demo"));
    await fs.symlink(outside, path.join(home, ".claude"), "dir");
    // Neither an alias chain nor another alias may establish a trusted direct root.
    await fs.rename(path.join(outside, "skills"), path.join(home, "real-skills"));
    await fs.mkdir(path.join(home, "actual-claude"));
    await fs.rename(path.join(home, "real-skills"), path.join(home, "actual-claude", "skills"));
    await fs.symlink(path.join(home, "actual-claude"), path.join(outside, "back"), "dir");
    await fs.unlink(path.join(home, ".claude"));
    await fs.symlink(path.join(outside, "back"), path.join(home, ".claude"), "dir");
    await fs.mkdir(path.dirname(roots[1]!.directory), { recursive: true });
    await fs.symlink(path.join(home, "actual-claude", "skills"), roots[1]!.directory, "dir");
    expect((await new ExternalSkillsDiscovery("global", roots).refresh()).skills).toHaveLength(0);
  });
  it.skipIf(process.platform !== "win32")("discovers Windows junction aliases", async () => {
    const home = await fixture(); const roots = externalRoots({ scope: "global", home, env: {} });
    await skill(path.join(roots[0]!.directory, "demo"));
    await fs.mkdir(path.dirname(roots[1]!.directory), { recursive: true });
    await fs.symlink(roots[0]!.directory, roots[1]!.directory, "junction");
    expect((await new ExternalSkillsDiscovery("global", roots).refresh()).skills[0]!.sources).toEqual(["claude", "codex"]);
  });
});
