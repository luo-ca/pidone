import { lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DeliveryWorkspace } from "../src/server/delivery-workspace.js";
import { repositoryGit, verifyProjectRepository, type ProjectRepository } from "../src/server/repository.js";

let temp: string, repo: string, dataDir: string, sha: string, project: ProjectRepository, signal: AbortSignal;
const git = (cwd: string, ...args: string[]) => repositoryGit(cwd, args, signal);
const service = () => new DeliveryWorkspace(dataDir, project);
const create = () => service().create(sha, signal);
const checkedOut = (directory: string) => git(directory, "rev-parse", "HEAD");
const registered = () => git(repo, "worktree", "list", "--porcelain", "-z");
async function retained(directory: string) {
  expect((await lstat(directory)).isDirectory()).toBe(true);
  expect(await registered()).toContain(`worktree ${directory.replaceAll("\\", "/")}\0`);
}

beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "pidone-delivery-workspace-"));
  repo = join(temp, "repo");
  dataDir = join(temp, "data");
  signal = new AbortController().signal;
  await mkdir(repo);
  await mkdir(dataDir);
  await git(repo, "init", "--initial-branch=main");
  await git(repo, "config", "user.name", "PiDone Test");
  await git(repo, "config", "user.email", "test@example.invalid");
  await git(repo, "config", "commit.gpgSign", "false");
  await writeFile(join(repo, ".gitignore"), "/dist/\n");
  await writeFile(join(repo, "source.txt"), "original\n");
  await git(repo, "add", "--", ".");
  await git(repo, "commit", "-m", "Initial version");
  sha = await checkedOut(repo);
  project = await verifyProjectRepository(repo, repositoryGit, signal);
});

afterEach(async () => { await rm(temp, { recursive: true, force: true }); });

describe("persistent delivery worktrees", () => {
  it("reopens the prepared commit in a fresh instance without updating the target; removes only that registration", async () => {
    const first = await create(), other = await create();
    await writeFile(join(first.worktree, "source.txt"), "actual candidate\n");
    await git(first.worktree, "commit", "-am", "Candidate change");
    const prepared = await checkedOut(first.worktree);
    expect(prepared).not.toBe(sha);
    expect(await checkedOut(repo)).toBe(sha);
    const rebound = await verifyProjectRepository(repo, repositoryGit, signal);
    const restarted = new DeliveryWorkspace(dataDir, rebound);
    const reopened = await restarted.open(JSON.parse(JSON.stringify(first.locator)), prepared, signal);
    expect(reopened).toBe(first.worktree);
    expect(await readFile(join(reopened, "source.txt"), "utf8")).toBe("actual candidate\n");
    await expect(restarted.open(first.locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CHANGED" });
    await restarted.remove(first.locator, prepared, signal);
    await expect(lstat(first.worktree)).rejects.toMatchObject({ code: "ENOENT" });
    await retained(other.worktree);
    expect(await restarted.open(other.locator, sha, signal)).toBe(other.worktree);
    expect(await checkedOut(repo)).toBe(sha);
  });

  it("rejects a new registration using the same path and detached SHA", async () => {
    const first = await create(), other = await create();
    await git(repo, "worktree", "remove", "--", first.worktree);
    await git(repo, "worktree", "add", "--detach", "--", first.worktree, sha);
    expect(await checkedOut(first.worktree)).toBe(sha);
    await expect(service().open(first.locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CHANGED" });
    await expect(service().remove(first.locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    await retained(first.worktree);
    await retained(other.worktree);
  });

  it("rejects a same-SHA branch rebind without removing the checkout or branch", async () => {
    const { locator, worktree } = await create();
    await git(worktree, "switch", "-c", "user-work");
    expect(await checkedOut(worktree)).toBe(sha);
    await expect(service().open(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CHANGED" });
    await expect(service().remove(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    expect(await git(worktree, "symbolic-ref", "--short", "HEAD")).toBe("user-work");
    await retained(worktree);
  });

  it("does not follow a replaced path into another candidate", async () => {
    const first = await create(), other = await create();
    await rename(first.worktree, `${first.worktree}-original`);
    await symlink(other.worktree, first.worktree, "junction");
    await expect(service().open(first.locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CHANGED" });
    await expect(service().remove(first.locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    expect((await lstat(first.worktree)).isSymbolicLink()).toBe(true);
    await retained(other.worktree);
  });

  it("ignores Git-ignored outputs for checks but preserves them during cleanup", async () => {
    const { locator, worktree } = await create();
    const output = join(worktree, "dist", "output.txt");
    await mkdir(join(worktree, "dist"));
    await writeFile(output, "could be a user file\n");
    await expect(service().open(locator, sha, signal)).resolves.toBe(worktree);
    await expect(service().remove(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    expect(await readFile(output, "utf8")).toBe("could be a user file\n");
    await retained(worktree);
  });

  it("rejects tracked edits hidden by index flags and ordinary untracked files", async () => {
    const { locator, worktree } = await create();
    const source = join(worktree, "source.txt");
    await git(worktree, "update-index", "--assume-unchanged", "source.txt");
    await writeFile(source, "unverified\n");
    expect(await git(worktree, "status", "--porcelain")).toBe("");
    await expect(service().open(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_DIRTY" });
    await expect(service().remove(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    expect(await readFile(source, "utf8")).toBe("unverified\n");
    await git(worktree, "update-index", "--no-assume-unchanged", "source.txt");
    await git(worktree, "restore", "--", "source.txt");
    await writeFile(join(worktree, "manual.txt"), "manual\n");
    await expect(service().open(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_DIRTY" });
  });

  it("works from a bound linked checkout, but does not accept a different binding in the same repository", async () => {
    const linked = join(temp, "bound-project");
    await git(repo, "worktree", "add", "-b", "bound-project", "--", linked, sha);
    const bound = await verifyProjectRepository(linked, repositoryGit, signal);
    const managed = new DeliveryWorkspace(dataDir, bound);
    const { locator, worktree } = await managed.create(sha, signal);
    await expect(service().open(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CHANGED" });
    await expect(service().remove(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    await expect(managed.open(locator, sha, signal)).resolves.toBe(worktree);
    await managed.remove(locator, sha, signal);
    await retained(linked);
  });

  it("rejects traversal or arbitrary paths before invoking Git", async () => {
    for (const locator of ["../other", repo]) {
      await expect(service().open(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CHANGED" });
      await expect(service().remove(locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    }
    expect(await checkedOut(repo)).toBe(sha);
  });

  it("reports a real Git cleanup failure and can retry without affecting other worktrees", async () => {
    const first = await create(), other = await create();
    await git(repo, "worktree", "lock", "--reason", "retain for test", "--", first.worktree);
    await expect(service().remove(first.locator, sha, signal)).rejects.toMatchObject({ code: "DELIVERY_WORKSPACE_CLEANUP_FAILED" });
    await retained(first.worktree);
    await retained(other.worktree);
    await git(repo, "worktree", "unlock", "--", first.worktree);
    await service().remove(first.locator, sha, signal);
    await retained(other.worktree);
  });
});
