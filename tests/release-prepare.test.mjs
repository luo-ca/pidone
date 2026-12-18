import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertTagCheckout, command, compareVersions, git, releaseVersion } from "../scripts/release-publication/common.mjs";
import { prepareRelease } from "../scripts/release-publication/prepare.mjs";

let root, remote, project, initial;

function commit(cwd, message) {
  git(["add", "."], cwd);
  git(["-c", "user.name=Release fixture", "-c", "user.email=fixture@localhost",
    "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", message], cwd);
}

function prepare(version, cwd = project, sha = initial, ref = "refs/heads/main") {
  return prepareRelease(version, { cwd, ref, expectedSha: sha });
}

function remoteHead() {
  return git(["rev-parse", "refs/heads/main"], remote);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pidone-release-prepare-"));
  remote = join(root, "remote.git");
  project = join(root, "project");
  const hooks = join(root, "empty-hooks");
  mkdirSync(hooks);
  mkdirSync(project);
  git(["init", "--quiet", "--bare", "--initial-branch=main", remote], root);
  git(["init", "--quiet", "--initial-branch=main"], project);
  git(["config", "core.hooksPath", hooks], project);
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "pidone", version: "0.8.0", private: true }, null, 2) + "\n");
  mkdirSync(join(project, ".github/workflows"), { recursive: true });
  writeFileSync(join(project, ".github/workflows/publish-npm.yml"), "name: Fixture publication\n");
  commit(project, "Current source");
  initial = git(["rev-parse", "HEAD"], project);
  git(["remote", "add", "origin", remote], project);
  git(["push", "--quiet", "origin", "main"], project);
});

afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); });

describe("release identity", () => {
  it("accepts stable and pre-release version inputs and preserves the intended tag", () => {
    expect(releaseVersion("0.9.0")).toEqual({ version: "0.9.0", tag: "v0.9.0", prerelease: false, distTag: "latest" });
    expect(releaseVersion("v0.9.0-rc.1").distTag).toBe("next");
    expect(compareVersions("0.10.0", "0.9.0")).toBe(1);
    expect(compareVersions("0.9.0-rc.2", "0.9.0-rc.10")).toBe(-1);
    expect(compareVersions("0.9.0", "0.9.0-rc.10")).toBe(1);
    expect(compareVersions("0.9.0-rc", "0.9.0-rc.1")).toBe(-1);
    for (const input of ["", "1.2", "01.2.3", "1.2.3-rc.01", "1.2.3\nmain", "1.2.3\n", "--force", "1.2.3+build"])
      expect(() => releaseVersion(input)).toThrow();
  });

  it("creates exactly one version commit and binds the tag to it", () => {
    const info = prepare("0.9.0");
    expect(info.existing).toBe(false);
    expect(remoteHead()).toBe(info.sha);
    expect(git(["rev-parse", "refs/tags/v0.9.0^{commit}"], remote)).toBe(info.sha);
    expect(git(["rev-parse", "HEAD^"], project)).toBe(initial);
    expect(git(["diff", "--name-only", initial, info.sha], project)).toBe("package.json");
    expect(JSON.parse(readFileSync(join(project, "package.json"), "utf8")).version).toBe("0.9.0");
    expect(() => assertTagCheckout(info, info.sha, { cwd: project, ref: "refs/tags/v0.9.0" })).not.toThrow();
    expect(() => assertTagCheckout(info, initial, { cwd: project, ref: "refs/tags/v0.9.0" })).toThrow(/Checkout differs/);
    expect(() => assertTagCheckout(info, info.sha, { cwd: project, ref: "refs/heads/main" })).toThrow(/version tag/);
  });

  it("reuses a reserved tag even when main has advanced", () => {
    const first = prepare("0.9.0");
    writeFileSync(join(project, "next.txt"), "later work");
    commit(project, "Later work");
    git(["push", "--quiet", "origin", "main"], project);
    const newer = git(["rev-parse", "HEAD"], project);
    const repeat = prepare("0.9.0", project, newer);
    expect(repeat).toMatchObject({ existing: true, sha: first.sha });
    expect(git(["rev-parse", "HEAD"], project)).toBe(newer);
    expect(remoteHead()).toBe(newer);
    expect(git(["rev-parse", "refs/tags/v0.9.0^{commit}"], remote)).toBe(first.sha);
  });

  it("reserves the current version without an empty commit", () => {
    const result = prepare("0.8.0");
    expect(result.sha).toBe(initial);
    expect(remoteHead()).toBe(initial);
    expect(git(["rev-parse", "refs/tags/v0.8.0"], remote)).toBe(initial);
  });

  it("rejects wrong branch, invalid version and an incomplete or mismatched tag", () => {
    expect(() => prepare("0.9.0", project, initial, "refs/heads/feature")).toThrow(/on main/);
    expect(() => prepare("0.9.0\n--force")).toThrow();
    git(["tag", "v0.9.0"], project);
    git(["push", "--quiet", "origin", "refs/tags/v0.9.0"], project);
    expect(() => prepare("0.9.0")).toThrow(/wrong manifest version/);
    expect(remoteHead()).toBe(initial);
    expect(git(["rev-parse", "refs/tags/v0.9.0"], remote)).toBe(initial);
  });

  it("does not create a tag or version commit when remote main already advanced", () => {
    const other = join(root, "other");
    git(["clone", "--quiet", remote, other], root);
    writeFileSync(join(other, "other.txt"), "concurrent work");
    commit(other, "Advance main");
    git(["push", "--quiet", "origin", "main"], other);
    const advanced = remoteHead();
    expect(() => prepare("0.9.0")).toThrow(/main advanced/);
    expect(remoteHead()).toBe(advanced);
    expect(git(["tag", "--list", "v0.9.0"], remote)).toBe("");
    expect(git(["rev-parse", "HEAD"], project)).toBe(initial);
  });

  it.skipIf(process.platform === "win32").each(["true", "false"])("the prep entry dispatches exactly the reserved tag with publish_npm=%s", publishNpm => {
    const bin = join(root, "bin"), capture = join(root, "dispatch.json");
    mkdirSync(bin);
    writeFileSync(join(bin, "gh"), [
      "#!/usr/bin/env node",
      'const fs = require("fs");',
      'const inputs = JSON.parse(fs.readFileSync(0,"utf8"));',
      'if (!Object.values(inputs).every(value => typeof value === "string")) throw Error("gh --json expects string inputs");',
      'fs.writeFileSync(process.env.FIXTURE_CAPTURE, JSON.stringify({args:process.argv.slice(2), inputs}));',
      'console.log("https://example.invalid/fixture-run");',
    ].join("\n") + "\n", { mode: 0o755 });
    const notes = "English notes\n" + 'Literal $(echo text), `echo text` and "quoted text".';
    command(process.execPath, [fileURLToPath(new URL("../scripts/release-publication/prepare.mjs", import.meta.url))], {
      cwd: project, env: { ...process.env,
        PATH: bin + delimiter + process.env.PATH, GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: "pphboy/pidone",
        GITHUB_REF: "refs/heads/main", GITHUB_SHA: initial, RELEASE_VERSION: "0.9.0",
        RELEASE_NOTES: notes, PUBLISH_NPM: publishNpm, FIXTURE_CAPTURE: capture,
        GITHUB_OUTPUT: join(root, "output"), GITHUB_STEP_SUMMARY: join(root, "summary"),
      },
    });
    const dispatched = JSON.parse(readFileSync(capture, "utf8"));
    expect(dispatched).toEqual({
      args: ["workflow", "run", "publish-npm.yml", "--repo", "pphboy/pidone", "--ref", "v0.9.0", "--json"],
      inputs: { release_notes: notes, publish_npm: publishNpm },
    });
    expect(readFileSync(join(root, "output"), "utf8")).toBe("tag=v0.9.0\nsha=" + remoteHead() + "\n");
    expect(git(["rev-parse", "refs/tags/v0.9.0"], remote)).toBe(remoteHead());
  });

  it.skipIf(process.platform === "win32")("an atomic push does not update main when the tag is rejected remotely", () => {
    const hook = join(remote, "hooks", "update");
    writeFileSync(hook, "#!/bin/sh\ncase \"$1\" in refs/tags/*) exit 1;; esac\nexit 0\n", { mode: 0o755 });
    expect(() => prepare("0.9.0")).toThrow();
    expect(remoteHead()).toBe(initial);
    expect(git(["tag", "--list", "v0.9.0"], remote)).toBe("");
  });
});
