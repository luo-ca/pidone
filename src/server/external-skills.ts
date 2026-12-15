import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import type { GlobalSkillSummary, SkillScope, SkillSource } from "../shared/agent-resources.js";

export interface ExternalRoot { directory: string; anchor: string; source: SkillSource }
export interface ExternalSkill extends GlobalSkillSummary { disableModelInvocation: boolean }
export type ScanStatus = "ready" | "partial" | "failed";
export interface ExternalScan { skills: ExternalSkill[]; scanStatus: ScanStatus }

/** Path API injection permits platform path construction tests without pretending to run Windows IO. */
export function externalRoots(options: { scope: SkillScope; projectRoot?: string; home?: string; env?: NodeJS.ProcessEnv; paths?: typeof path }): ExternalRoot[] {
  const p = options.paths ?? path;
  const home = options.home ?? os.homedir();
  const env = options.env ?? process.env;
  if (options.scope === "project") {
    if (!options.projectRoot) throw new Error("projectRoot required");
    return ([ [".claude", "claude"], [".codex", "codex"], [".agents", "shared"] ] as const)
      .map(([dir, source]) => ({ anchor: options.projectRoot!, directory: p.join(options.projectRoot!, dir, "skills"), source }));
  }
  const claude = env.CLAUDE_CONFIG_DIR || p.join(home, ".claude");
  const codex = env.CODEX_HOME || p.join(home, ".codex");
  const config = env.XDG_CONFIG_HOME || p.join(home, ".config");
  return [
    { anchor: env.CLAUDE_CONFIG_DIR ? claude : home, directory: p.join(claude, "skills"), source: "claude" },
    { anchor: env.CODEX_HOME ? codex : home, directory: p.join(codex, "skills"), source: "codex" },
    { anchor: home, directory: p.join(home, ".agents", "skills"), source: "shared" },
    { anchor: env.XDG_CONFIG_HOME ? config : home, directory: p.join(config, "agents", "skills"), source: "universal" },
  ];
}

export function isWithin(root: string, target: string, p: typeof path = path): boolean {
  const rel = p.relative(root, target);
  return rel === "" || (!p.isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${p.sep}`));
}
const excluded = (name: string) => name.startsWith(".") || /^(node_modules|vendor|cache|__pycache__|dist|build)$/i.test(name);
const missing = (error: unknown) => ["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "");
export function externalSkillId(scope: SkillScope, directory: string, projectRoot?: string): string {
  if (scope === "project" && !projectRoot) throw new Error("projectRoot required");
  return `S-x${createHash("sha256").update(JSON.stringify([scope, scope === "project" ? projectRoot : null, directory])).digest("hex")}`;
}

/** Follow every link hop without normalizing away intermediate traversal. */
async function restrictedPath(base: string, parts: string[], allowed: (target: string) => boolean): Promise<string> {
  const original = base + path.sep + parts.join(path.sep);
  let current = base, pending = [...parts], hops = 0;
  while (pending.length) {
    const part = pending.shift()!;
    if (!part) continue;
    if (part === "." || part === "..") {
      if (!(await fs.stat(current)).isDirectory()) throw Object.assign(new Error("not a directory"), { code: "ENOTDIR" });
      if (part === ".") continue;
      current = path.dirname(current);
      if (!allowed(current)) throw Object.assign(new Error("outside boundary"), { code: "ELOOP" });
      continue;
    }
    const next = path.join(current, part);
    if (!allowed(next)) throw Object.assign(new Error("outside boundary"), { code: "ELOOP" });
    const stat = await fs.lstat(next);
    if (!stat.isSymbolicLink()) { current = next; continue; }
    if (++hops > 40) throw Object.assign(new Error("link depth"), { code: "ELOOP" });
    const target = await fs.readlink(next);
    if (path.isAbsolute(target)) {
      // Enter an allowed root directly, but retain the remaining components in order.
      const parsed = path.parse(target);
      const components = target.slice(parsed.root.length).split(path.sep === "\\" ? /[\\/]/ : /\//).filter(Boolean);
      let prefix = parsed.root, index = 0;
      while (index < components.length && !allowed(prefix)) {
        const component = components[index++]!;
        if (component === "." || component === "..") throw Object.assign(new Error("outside boundary"), { code: "ELOOP" });
        prefix = path.join(prefix, component);
      }
      if (!allowed(prefix)) throw Object.assign(new Error("outside boundary"), { code: "ELOOP" });
      current = prefix;
      pending = [...components.slice(index), ...pending];
    } else {
      pending = [...target.split(path.sep === "\\" ? /[\\/]/ : /\//), ...pending];
    }
  }
  const real = await fs.realpath(current);
  if (!allowed(real) || real !== await fs.realpath(original)) throw Object.assign(new Error("outside boundary or inconsistent resolution"), { code: "ELOOP" });
  return real;
}
const withinVisibleRoots = (roots: string[], target: string) => roots.some((root) => isWithin(root, target) && !path.relative(root, target).split(path.sep).some((part) => part && excluded(part)));

const HEADER_LIMIT = 64 * 1024;
async function metadata(directory: string): Promise<{ name: string; description: string; disableModelInvocation: boolean } | null> {
  const file = path.join(directory, "SKILL.md");
  try {
    const real = await restrictedPath(directory, ["SKILL.md"], (target) => isWithin(directory, target));
    if (!isWithin(directory, real) || !(await fs.stat(real)).isFile()) return null;
    const handle = await fs.open(real, "r");
    try {
      const buffer = Buffer.alloc(HEADER_LIMIT);
      let size = 0, complete = false;
      while (size < HEADER_LIMIT) {
        const { bytesRead } = await handle.read(buffer, size, 1, size);
        if (!bytesRead) break;
        size++;
        // SDK accepts BOM, CR/LF variants and any suffix after the closing ---.
        if (size >= 4 && buffer[size - 1] === 45 && buffer[size - 2] === 45 && buffer[size - 3] === 45 && (buffer[size - 4] === 10 || buffer[size - 4] === 13)) { complete = true; break; }
      }
      if (!complete) return null;
      let frontmatter: Record<string, unknown>;
      try { ({ frontmatter } = parseFrontmatter<Record<string, unknown>>(buffer.subarray(0, size).toString("utf8"))); } catch { return null; }
      const description = frontmatter.description;
      if (typeof description !== "string" || !description.trim()) return null;
      return { name: typeof frontmatter.name === "string" && frontmatter.name ? frontmatter.name : path.basename(directory), description, disableModelInvocation: frontmatter["disable-model-invocation"] === true };
    } finally { await handle.close(); }
  } catch (error) { if (missing(error)) return null; throw error; }
}

/** Per-service/per-project cache. IDs only resolve through the last discovery, never stored paths. */
export class ExternalSkillsDiscovery {
  private cache = new Map<string, { skill: ExternalSkill; paths: string[] }>();
  constructor(readonly scope: SkillScope, readonly roots: ExternalRoot[], readonly projectRoot?: string) {
    if (scope === "project" && !projectRoot) throw new Error("projectRoot required");
  }
  private async validRoots(onError: (e: unknown) => void = () => {}): Promise<{ root: ExternalRoot; real: string }[]> {
    const direct: { root: ExternalRoot; real: string }[] = [];
    const aliases: { root: ExternalRoot; real: string }[] = [];
    for (const root of this.roots) {
      try {
        const anchor = await fs.realpath(root.anchor);
        // A rebound project root must never redefine the project boundary.
        if (this.scope === "project" && anchor !== path.resolve(root.anchor)) continue;
        const relative = path.relative(root.anchor, root.directory);
        if (!relative || path.isAbsolute(relative) || relative.split(path.sep).includes("..")) continue;
        const real = await fs.realpath(root.directory);
        if (!(await fs.stat(real)).isDirectory() || real === anchor) continue;
        const expected = path.resolve(anchor, relative);
        if (real === expected && isWithin(anchor, real)) direct.push({ root, real });
        else aliases.push({ root, real });
      } catch (e) { if (!missing(e)) onError(e); }
    }
    const verified: typeof direct = [];
    for (const entry of [...direct, ...aliases]) {
      try {
        const anchor = await fs.realpath(entry.root.anchor);
        const relative = path.relative(entry.root.anchor, entry.root.directory);
        const parts = relative.split(path.sep);
        const parent = await restrictedPath(anchor, parts.slice(0, -1), (target) => isWithin(anchor, target));
        const trustedRoots = verified.filter((item) => direct.includes(item)).map((item) => item.real);
        const real = await restrictedPath(parent, parts.slice(-1), (target) => target === parent || target === path.join(parent, parts.at(-1)!) || (aliases.includes(entry) && withinVisibleRoots(trustedRoots, target)));
        if (real !== entry.real) continue;
        if (direct.includes(entry) || withinVisibleRoots(trustedRoots, real)) verified.push(entry);
      } catch (e) { if (!missing(e)) onError(e); }
    }
    return verified;
  }
  async refresh(): Promise<ExternalScan> {
    let errors = 0, successes = 0;
    const valid = await this.validRoots(() => { errors++; });
    const found = new Map<string, { skill: ExternalSkill; paths: string[] }>();
    for (const entry of valid) {
      const visit = async (lexical: string, ancestors = new Set<string>()): Promise<void> => {
        let real: string;
        try {
          const relative = path.relative(entry.root.directory, lexical);
          if (relative.split(path.sep).some((part) => part && excluded(part))) return;
          real = await restrictedPath(entry.real, relative.split(path.sep).filter(Boolean), (target) => withinVisibleRoots(valid.map((r) => r.real), target));
          if (ancestors.has(real)) return;
          const nextAncestors = new Set(ancestors).add(real);
          if (!(await fs.stat(real)).isDirectory()) return;
          const entries = await fs.readdir(real, { withFileTypes: true });
          successes++;
          if (entries.some((item) => item.name === "SKILL.md")) {
            const meta = await metadata(real);
            if (!meta) return;
            const id = externalSkillId(this.scope, real, this.projectRoot);
            const existing = found.get(id);
            if (existing) { if (!existing.skill.sources.includes(entry.root.source)) existing.skill.sources.push(entry.root.source); existing.paths.push(lexical); }
            else found.set(id, { skill: { id, ...meta, ownership: "external", scope: this.scope, sources: [entry.root.source], directory: real, available: true, sourceDirectory: "" }, paths: [lexical] });
            return;
          }
          for (const child of entries) if (!excluded(child.name) && (child.isDirectory() || child.isSymbolicLink())) await visit(path.join(lexical, child.name), nextAncestors);
        } catch (e) { if (!missing(e)) errors++; }
      };
      await visit(entry.root.directory);
    }
    this.cache = found;
    return { skills: [...found.values()].map((v) => v.skill), scanStatus: errors ? (successes ? "partial" : "failed") : "ready" };
  }
  /** Resolve an existing relative file only after revalidating the skill. Read-only; callers open it. */
  async resolveFile(id: string, relative: string): Promise<string | null> {
    if (!relative || path.isAbsolute(relative) || path.win32.isAbsolute(relative) || /^[a-z]:/i.test(relative) || relative.includes(":") || relative.split(/[\\/]/).some((part) => !part || part === "." || part === "..")) return null;
    const skill = await this.resolve(id);
    if (!skill) return null;
    try {
      const current = await restrictedPath(skill.directory, relative.split(/[\\/]/), (target) => isWithin(skill.directory, target));
      return (await fs.stat(current)).isFile() ? current : null;
    } catch { return null; }
  }
  /** Revalidate anchor, alias and real identity immediately before use. */
  async resolve(id: string): Promise<ExternalSkill | null> {
    const cached = this.cache.get(id);
    if (!cached) return null;
    const roots = await this.validRoots();
    for (const candidate of cached.paths) {
      try {
        const entry = roots.find((r) => isWithin(r.root.directory, candidate));
        if (!entry) continue;
        const parts = path.relative(entry.root.directory, candidate).split(path.sep).filter(Boolean);
        if (parts.some(excluded)) continue;
        const real = await restrictedPath(entry.real, parts, (target) => withinVisibleRoots(roots.map((r) => r.real), target));
        if (real !== cached.skill.directory || externalSkillId(this.scope, real, this.projectRoot) !== id) continue;
        const meta = await metadata(real);
        if (meta && meta.name === cached.skill.name) return { ...cached.skill, ...meta };
      } catch { /* invalidated */ }
    }
    return null;
  }
}
