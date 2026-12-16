import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { cp, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { runtimeDigest, runtimeEntry, harnessDigest } from "../harness-comparison.js";
import { exec } from "../validation-process.js";
import type { Variant } from "./records.js";

export const node = promisify(execFile);
const require = createRequire(import.meta.url);
export const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

export interface PinnedCheck {
  readonly path: string;
  readonly digest: string;
}

export async function pinCheck(source: string, path: string): Promise<PinnedCheck> {
  const bytes = await readFile(source);
  await writeFile(path, bytes, { mode: 0o400, flag: "wx" });
  return { path, digest: hash(bytes) };
}

export async function readPinnedCheck(check: PinnedCheck, path = check.path) {
  const bytes = await readFile(path);
  if (hash(bytes) !== check.digest) throw new Error("验收脚本与批次启动时的摘要不一致。");
  return bytes;
}

export async function git(cwd: string, ...args: string[]) {
  const result = await exec("git", args, { cwd });
  return result.stdout.trimEnd();
}

export async function checkout(repository: string, commit: string, target: string) {
  await git(repository, "clone", "--quiet", "--no-local", "--no-checkout", "--", repository, target);
  await git(target, "remote", "remove", "origin");
  await git(target, "checkout", "--quiet", "--detach", commit);
  if (await git(target, "rev-parse", "HEAD") !== commit) throw new Error("检出的提交与指定引用不一致。");
}

async function checkRolePackages(directory: string) {
  for (const role of ["main", "task-lead", "worker"]) {
    const pkg = join(directory, role);
    const manifest = JSON.parse(await readFile(join(pkg, "package.json"), "utf8"));
    const extensions = manifest.pi?.extensions;
    if (!Array.isArray(extensions) || !extensions.includes("./index.ts") || !(await readFile(join(pkg, "instructions.md"), "utf8")).trim())
      throw new Error(`引用中的 ${role} 角色包缺少当前 Runtime 所需的入口。`);
    await readFile(join(pkg, "index.ts"));
  }
}

async function buildRuntime(repo: string, tree: string) {
  const tsup = require.resolve("tsup/package.json");
  const cli = join(dirname(tsup), require(tsup).bin.tsup);
  await symlink(join(repo, "node_modules"), join(tree, "node_modules"), "junction");
  await node(process.execPath, [cli, "scripts/comparison-runtime.ts", "--format", "esm", "--target", "node24", "--out-dir", "dist/server"], { cwd: tree });
  return runtimeDigest(tree);
}

// Explicit custom Harness settings also change the Runtime scope projection.
// Stage each variant in the default location so the only difference is routing.
export async function strategyPackages(defaultRoles: string, root: string, routing: boolean) {
  const relative = "task-lead/instructions.md";
  const source = await readFile(join(defaultRoles, relative), "utf8");
  const section = /^## Execution Strategy Gate\r?\n[\s\S]*?(?=^## 开始实施\r?$)/gm;
  if (!routing && !source.includes("## Execution Strategy Gate")) return;
  if (source.match(section)?.length !== 1) throw new Error("Expected a unique TaskLead strategy section");
  const common = source.replace(section, "");
  const stage = async (name: string, rule: string) => {
    const folder = join(root, name);
    const roles = join(folder, "dist/harness");
    await cp(defaultRoles, roles, { recursive: true });
    const instructions = source.replace(section, `## Execution Strategy Gate\n\n${rule}\n\n`);
    if (instructions.replace(section, "") !== common) throw new Error("TaskLead instructions differ outside the strategy section");
    await writeFile(join(roles, relative), instructions);
    return { roles, digest: await harnessDigest(folder) };
  };
  const team = await stage("team-build", "本次必须使用 Multi，将实施委派给 Worker，按实际依赖选择最少的分工。");
  const solo = routing ? await stage("solo-build", "本次必须使用 Single，由 TaskLead 独立实现、测试和修复，不委派 Worker。") : undefined;
  return { team, solo, commonHarness: hash(common) };
}

export async function prepareBuild(repo: string, root: string, baselineRef?: string, useBaselineRuntime = false, routing = false) {
  if (useBaselineRuntime && !baselineRef) throw new Error("--baseline-runtime requires --baseline <git-ref>");
  const candidate = await git(repo, "rev-parse", "--verify", "HEAD^{commit}");
  const baseline = baselineRef ? await git(repo, "rev-parse", "--verify", "--end-of-options", `${baselineRef}^{commit}`) : null;
  const candidateTree = join(root, "build");
  await checkout(repo, candidate, candidateTree);
  const dependencyFile = "pnpm-lock.yaml";
  if (!(await readFile(join(candidateTree, dependencyFile))).equals(await readFile(join(repo, dependencyFile))))
    throw new Error("当前依赖锁文件与 HEAD 不同。请用已提交版本和对应的依赖运行。");
  const candidateRoles = join(candidateTree, "src/harness");
  await checkRolePackages(candidateRoles);
  const baselineTree = join(root, "baseline");
  let baselineRoles: string | null = null;
  let baselineRuntime: string | undefined;
  const comparisonDeps = ["@earendil-works/pi-coding-agent", "@earendil-works/pi-ai"];
  if (baseline) {
    await checkout(repo, baseline, baselineTree);
    const dependencies = async (directory: string) => JSON.parse(await readFile(join(directory, "package.json"), "utf8")).dependencies;
    const [current, previous] = await Promise.all([dependencies(candidateTree), dependencies(baselineTree)]);
    if (comparisonDeps.some(dep => current?.[dep] !== previous?.[dep]))
      throw new Error("基线使用了不同的 Pi SDK 依赖版本，无法与候选 Runtime 做角色包对照。");
    if (useBaselineRuntime) {
      if (!(await readFile(join(baselineTree, dependencyFile))).equals(await readFile(join(candidateTree, dependencyFile))))
        throw new Error("基线 Runtime 与候选的依赖锁文件不同。");
      baselineRuntime = await buildRuntime(repo, baselineTree);
    }
    baselineRoles = join(baselineTree, "src/harness");
    await checkRolePackages(baselineRoles);
    await cp(baselineRoles, join(baselineTree, "dist/harness"), { recursive: true });
  }
  const baselineHarness = baselineRoles ? await harnessDigest(join(root, "baseline")) : null;

  const runtime = await buildRuntime(repo, candidateTree);
  const defaultRoles = join(candidateTree, "dist/harness");
  await cp(candidateRoles, defaultRoles, { recursive: true });
  const solo = join(root, "solo");
  await cp(join(repo, "benchmarks/harness/solo"), solo, { recursive: true });
  const soloFiles = await Promise.all((await readdir(solo)).sort().map(async name => [name, hash(await readFile(join(solo, name)))]));
  const packages = await strategyPackages(defaultRoles, root, routing);
  const productionHarness = await harnessDigest(candidateTree);
  const soloHarness = packages?.solo?.digest ?? hash(JSON.stringify(soloFiles));
  const teamHarness = packages?.team.digest ?? productionHarness;
  return {
    packages, productionHarness, candidate, baseline, runtime, baselineRuntime, teamHarness, soloHarness, baselineHarness, candidateTree, baselineTree, baselineRoles, defaultRoles, solo,
  };
}

export type BenchmarkBuild = Awaited<ReturnType<typeof prepareBuild>>;

export async function runtimeForSample(build: BenchmarkBuild, root: string, mode: Variant | boolean) {
  const baseline = mode === "baseline" || mode === true;
  await mkdir(join(root, "dist/server"), { recursive: true });
  await writeFile(join(root, "package.json"), '{"type":"module"}\n');
  const oldRuntime = baseline ? build.baselineRuntime : undefined;
  const tree = oldRuntime ? build.baselineTree : build.candidateTree;
  await cp(join(tree, runtimeEntry), join(root, runtimeEntry));
  const selected = mode === "auto" ? undefined : mode === "solo" ? build.packages?.solo : build.packages?.team;
  const roles = baseline ? build.baselineRoles! : selected?.roles ?? build.defaultRoles;
  await cp(roles, join(root, "dist/harness"), { recursive: true });
  await symlink(join(build.candidateTree, "node_modules"), join(root, "node_modules"), "junction");
  if (await runtimeDigest(root) !== (oldRuntime ?? build.runtime) ||
      await harnessDigest(root) !== (baseline ? build.baselineHarness : selected?.digest ?? build.productionHarness))
    throw new Error("隔离构建的 Runtime 或角色包摘要发生变化。");
  return await import(pathToFileURL(join(root, runtimeEntry)).href) as typeof import("../comparison-runtime.js");
}

export async function writeJson(path: string, data: unknown) {
  const staging = path + "." + randomUUID() + ".tmp";
  await writeFile(staging, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  try { await rename(staging, path); }
  finally { await rm(staging, { force: true }); }
}
