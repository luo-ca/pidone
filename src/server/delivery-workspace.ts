import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { samePath } from "./project-registry.js";
import { repositoryGit, type ProjectRepository } from "./repository.js";
import { AppError, errorText } from "./store.js";

/** Internal Store reference, never a path or an input accepted from clients. */
export type DeliveryWorkspaceLocator = string;

const locatorPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const shaPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const blocked = (message: string) => new AppError(409, "DELIVERY_WORKSPACE_CHANGED", message);
const canonical = async (path: string) => isAbsolute(path) && samePath(path, await realpath(path));
const trimLine = (value: string) => value.replace(/\r?\n$/, "");

async function identity(path: string, kind: "directory" | "file") {
  const info = await lstat(path, { bigint: true });
  if (!(kind === "directory" ? info.isDirectory() : info.isFile()) || !await canonical(path))
    throw blocked("候选工作区或 Git 元数据路径已变化");
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`;
}

interface WorkspacePaths {
  directory: string;
  worktree: string;
  owner: string;
}

/** Requires a currently verified, bound project repository. Callers own the Task's
 * locator/revision association and serialize use, including stopping preview before removal. */
export class DeliveryWorkspace {
  constructor(private readonly dataDir: string, private readonly project: ProjectRepository) {}

  private async paths(locator: DeliveryWorkspaceLocator, create = false): Promise<WorkspacePaths> {
    if (typeof locator !== "string" || !locatorPattern.test(locator)) throw blocked("无效的候选工作区引用");
    const root = join(await realpath(this.dataDir), "delivery-workspaces");
    if (create) await mkdir(root, { recursive: true, mode: 0o700 });
    await identity(root, "directory");
    const directory = join(root, locator);
    return { directory, worktree: join(directory, "worktree"), owner: join(directory, "owner.json") };
  }

  private async ownership(paths: WorkspacePaths, sha: string, signal: AbortSignal) {
    if (!shaPattern.test(sha)) throw blocked("候选提交版本无效");
    signal.throwIfAborted();
    const { directory, worktree } = paths;
    const worktreeId = await identity(worktree, "directory");
    const marker = join(worktree, ".git");
    const markerId = await identity(marker, "file");
    const { git } = this.project;
    const commonDir = await realpath(await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], undefined, signal));
    const markerLine = trimLine(await readFile(marker, "utf8"));
    if (!markerLine.startsWith("gitdir: ")) throw blocked("候选工作区没有有效的 Git 登记");
    const gitDir = resolve(worktree, markerLine.slice("gitdir: ".length));
    const linkedDirs = join(commonDir, "worktrees");
    if (!samePath(dirname(gitDir), linkedDirs)) throw blocked("候选工作区不属于绑定的 Git 仓库");
    const gitDirId = await identity(gitDir, "directory");
    const backlink = join(gitDir, "gitdir");
    await identity(backlink, "file");
    if (!samePath(resolve(gitDir, trimLine(await readFile(backlink, "utf8"))), marker))
      throw blocked("Git 登记未指回候选工作区");

    const list = await git(["worktree", "list", "--porcelain", "-z"], undefined, signal);
    const entries = list.split("\0\0").map(entry => entry.split("\0")).filter(([name]) =>
      name?.startsWith("worktree ") && isAbsolute(name.slice(9)) && samePath(name.slice(9), worktree));
    const entry = entries[0];
    if (entries.length !== 1 || !entry?.includes("detached") || !entry.includes(`HEAD ${sha}`) ||
        entry.some(field => /^(?:branch |prunable(?: |$))/.test(field)))
      throw blocked("候选工作区未登记为指定提交的 detached HEAD");

    const [actualRoot, actualGitDir, actualCommonDir, actualSha] = (await repositoryGit(worktree,
      ["rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir", "HEAD"], signal)).split(/\r?\n/);
    const matches = (actual: string | undefined, expected: string) => actual && isAbsolute(actual) && samePath(actual, expected);
    if (!matches(actualRoot, worktree) || !matches(actualGitDir, gitDir) || !matches(actualCommonDir, commonDir) || actualSha !== sha ||
        await repositoryGit(worktree, ["symbolic-ref", "--quiet", "HEAD"], signal, undefined, 1))
      throw blocked("候选工作区仓库、分支或提交已变化");

    // Persist a restart-stable fingerprint, not just a path which Git could
    // reuse for a newly registered worktree at the same location and SHA.
    return JSON.stringify([this.project.root, this.project.gitDir, commonDir, gitDir,
      await identity(commonDir, "directory"), await identity(directory, "directory"), worktreeId, gitDirId, markerId]);
  }

  private async clean(worktree: string, signal: AbortSignal, removing: boolean) {
    const env = { GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" };
    // Status alone trusts these per-index flags and could hide modified files.
    const index = await repositoryGit(worktree, ["ls-files", "-v", "-z"], signal, env);
    const status = await repositoryGit(worktree, ["-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z",
      "--untracked-files=all", "--ignore-submodules=none", ...(removing ? ["--ignored=matching"] : [])], signal, env);
    if (status || index.split("\0").some(entry => /^[a-zS] /.test(entry)))
      throw new AppError(409, "DELIVERY_WORKSPACE_DIRTY", "候选工作区存在本地内容或无法核实的索引条目，已保留");
  }

  async create(startSha: string, signal: AbortSignal): Promise<{ locator: DeliveryWorkspaceLocator; worktree: string }> {
    signal.throwIfAborted();
    if (!shaPattern.test(startSha)) throw blocked("候选起点提交无效");
    const locator = randomUUID();
    const paths = await this.paths(locator, true);
    await mkdir(paths.directory, { mode: 0o700 });
    try {
      await this.project.git(["worktree", "add", "--detach", "--", paths.worktree, startSha], undefined, signal);
      const ownership = await this.ownership(paths, startSha, signal);
      await this.clean(paths.worktree, signal, false);
      signal.throwIfAborted();
      await writeFile(paths.owner, ownership, { flag: "wx", mode: 0o600 });
      return { locator, worktree: paths.worktree };
    } catch (error) {
      // A failed checkout or hook may have already created files or partially
      // registered the worktree. Do not force-remove a resource we cannot prove.
      try { await rmdir(paths.directory); }
      catch (cleanupError) {
        throw new AppError(409, "DELIVERY_WORKSPACE_PREPARE_FAILED",
          `无法准备候选工作区 ${paths.worktree}，残留内容已保留。\n${errorText(error)}\n${errorText(cleanupError)}`);
      }
      throw error;
    }
  }

  private async verify(paths: WorkspacePaths, locator: DeliveryWorkspaceLocator, sha: string, signal: AbortSignal) {
    await identity(paths.owner, "file");
    if (await readFile(paths.owner, "utf8") !== await this.ownership(paths, sha, signal))
      throw blocked(`候选工作区登记 ${locator} 已变化`);
  }

  async open(locator: DeliveryWorkspaceLocator, sha: string, signal: AbortSignal): Promise<string> {
    try {
      const paths = await this.paths(locator);
      await this.verify(paths, locator, sha, signal);
      await this.clean(paths.worktree, signal, false);
      await this.verify(paths, locator, sha, signal);
      signal.throwIfAborted();
      return paths.worktree;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof AppError && error.code !== "GIT_FAILED") throw error;
      throw blocked(`无法核实候选工作区。\n${errorText(error)}`);
    }
  }

  async remove(locator: DeliveryWorkspaceLocator, sha: string, signal: AbortSignal): Promise<void> {
    try {
      const paths = await this.paths(locator);
      await this.verify(paths, locator, sha, signal);
      // Git's non-force removal protects ordinary untracked files, but not all
      // ignored files. Do not treat ignored build outputs as safe to delete.
      await this.clean(paths.worktree, signal, true);
      await this.verify(paths, locator, sha, signal);
      await this.project.git(["worktree", "remove", "--", paths.worktree], undefined, signal);
      await unlink(paths.owner);
      await rmdir(paths.directory);
    } catch (error) {
      throw new AppError(409, "DELIVERY_WORKSPACE_CLEANUP_FAILED", `候选工作区清理未完成。\n${errorText(error)}`);
    }
  }
}
