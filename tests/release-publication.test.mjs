import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { archiveNames, command, fileSha256, npmFile, npmPackage, releaseVersion, sha256 } from "../scripts/release-publication/common.mjs";
import { checkSha256, verifyArchives } from "../scripts/release-publication/artifacts.mjs";
import { finishGithub, readRecord, releaseNotes, releaseRecord, verifyQualifiedRun } from "../scripts/release-publication/github.mjs";
import { chooseNpmAction, classifyPublish, readRegistry, unresolvedNpmAttempts, waitForPublication } from "../scripts/release-publication/npm.mjs";

const sha = "a".repeat(40);
const runId = "1234567";
const info = releaseVersion("0.9.0");
const jobs = ["npm-pack", "npm-install (ubuntu-22.04)", "npm-install (windows-2022)",
  "npm-install (macos-15-intel)", "npm-install (macos-15)", "native (ubuntu-22.04, linux-x64)", "native (windows-2022, win32-x64)"];

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "pidone-release-fixture-")); });
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); });

function archives(version = info) {
  const directory = join(root, "archives");
  const input = join(root, "source");
  mkdirSync(directory); mkdirSync(join(input, "pidone"), { recursive: true }); mkdirSync(join(input, "package"));
  const native = JSON.stringify({ name: "pidone", version: version.version });
  writeFileSync(join(input, "pidone/package.json"), native);
  writeFileSync(join(input, "package/package.json"), JSON.stringify({
    name: npmPackage, version: version.version,
    repository: { url: "git+https://github.com/pphboy/pidone.git" },
    publishConfig: { registry: "https://registry.npmjs.org/", access: "public" },
  }));
  command("tar", ["-czf", join(directory, npmFile(version)), "-C", input, "package/package.json"]);
  command("tar", ["-czf", join(directory, archiveNames(version)[0]), "-C", input, "pidone/package.json"]);
  writeFileSync(join(directory, archiveNames(version)[1]), zipSync({ "pidone/package.json": strToU8(native) }));
  return directory;
}

class FixtureGithub {
  constructor(directory) {
    this.directory = directory;
    this.release = null;
    this.calls = [];
    this.failedJob = null;
    this.runSha = sha;
    this.interruption = null;
  }
  view() { return structuredClone(this.release); }
  latestTag() { return undefined; }
  publishedTags() { return []; }
  ensureTag(info, commit) { if (this.runSha !== commit) throw Error("Candidate tag moved"); }
  run(id) {
    return { id, head_sha: this.runSha, event: "workflow_dispatch", path: ".github/workflows/publish-npm.yml" };
  }
  jobs() {
    return jobs.map((name, index) => ({ id: index + 11, name: "packages / " + name, conclusion: name === this.failedJob ? "failure" : "success" }));
  }
  downloadRun(id, directory) {
    this.calls.push(["download", id]);
    for (const name of this.names) copyFileSync(join(this.directory, name), join(directory, name));
  }
  createDraft(version, notesPath) {
    this.calls.push(["draft"]);
    this.release = { tagName: version.tag, isDraft: true, isPrerelease: version.prerelease,
      body: readFileSync(notesPath, "utf8"), url: "https://github.example/release", assets: [] };
  }
  upload(tag, path) {
    const name = path.split(/[\\/]/).at(-1);
    this.calls.push(["upload", name]);
    if (this.interruption === "before") throw Error("Network interrupted before upload");
    this.release.assets.push({ name, digest: "sha256:" + fileSha256(path) });
    if (this.interruption === "after") throw Error("Network interrupted after upload");
  }
  publish(version) {
    this.calls.push(["publish", version.prerelease]);
    this.release.isDraft = false;
  }
}

function fixture(version = info) {
  const directory = archives(version);
  const api = new FixtureGithub(directory);
  api.names = archiveNames(version);
  const npmSha = fileSha256(join(directory, npmFile(version)));
  const options = { runId, npmSha, notes: "## Changes\n\nA release note.", makeNotes: () => ({ text: "Generated", previous: "v0.8.0" }) };
  return { directory, api, options };
}

// The production publication job runs on Ubuntu with tar and unzip.
describe.skipIf(process.platform === "win32")("qualified archives and GitHub Release", () => {
  it("checks manifest versions, missing archives and expected npm digests", () => {
    const { directory, options } = fixture();
    const assets = verifyArchives(directory, info, options.npmSha);
    expect(Object.keys(assets)).toEqual(archiveNames(info));
    expect(() => verifyArchives(directory, info, "0".repeat(64))).toThrow(/SHA-256 mismatch/);
    expect(() => verifyArchives(directory, releaseVersion("0.8.0"), options.npmSha)).toThrow();
    const manifest = join(root, "source/package/package.json");
    writeFileSync(manifest, JSON.stringify({ name: npmPackage, version: "0.8.0" }));
    command("tar", ["-czf", join(directory, npmFile(info)), "-C", join(root, "source"), "package/package.json"]);
    expect(() => verifyArchives(directory, info, options.npmSha)).toThrow(/version mismatch/i);
    expect(() => verifyArchives(join(root, "missing"), info, options.npmSha)).toThrow();
  });

  it("publishes all three matching verified attachments and retains explicit English notes", () => {
    const { api, options } = fixture();
    const published = finishGithub(api, info, sha, options);
    expect(published.isDraft).toBe(false);
    expect(published.assets).toHaveLength(3);
    expect(published.body).toContain("A release note.");
    expect(published.body).toContain("/compare/v0.8.0...v0.9.0");
    expect(published.body).toContain("/actions/runs/" + runId);
    const record = readRecord(published, info, sha);
    expect(api.calls.at(-1)).toEqual(["publish", false]);
    expect(record.assets[npmFile(info)]).toBe(options.npmSha);
    expect(() => readRecord(published, info, "b".repeat(40))).toThrow(/another version or commit/);
  });

  it("does not create a draft from the wrong source or incomplete platform checks", () => {
    const { api, options } = fixture();
    api.runSha = "b".repeat(40);
    expect(() => finishGithub(api, info, sha, options)).toThrow(/another source/);
    api.runSha = sha;
    api.failedJob = jobs.at(-1);
    expect(() => finishGithub(api, info, sha, options)).toThrow(/did not pass/);
    expect(api.release).toBeNull();
  });

  it("resumes a partial draft using its original verified run and does not re-upload an existing attachment", () => {
    const { api, directory, options } = fixture();
    const assets = verifyArchives(directory, info, options.npmSha);
    const record = releaseRecord(info, sha, runId, assets, verifyQualifiedRun(api, runId, sha));
    api.release = { tagName: info.tag, isDraft: true, isPrerelease: false,
      body: releaseNotes(info, record, "Original notes"), assets: [
        { name: archiveNames(info)[0], digest: "sha256:" + assets[archiveNames(info)[0]] },
      ] };
    const published = finishGithub(api, info, sha, { ...options, runId: "9876" });
    expect(published.isDraft).toBe(false);
    expect(published.assets).toHaveLength(3);
    expect(published.body).toContain("Original notes");
    expect(api.calls[0]).toEqual(["download", runId]);
    expect(api.calls).not.toContainEqual(["upload", archiveNames(info)[0]]);
    api.calls = [];
    expect(finishGithub(api, info, sha, { ...options, runId: "9876" }).isDraft).toBe(false);
    expect(api.calls).toEqual([]);
  });

  it("handles interrupted downloads and an uploaded attachment whose response was lost", () => {
    const { api, options } = fixture();
    let downloads = 0;
    const download = api.downloadRun.bind(api);
    api.downloadRun = (id, directory) => { if (++downloads === 1) throw Error("Network failure"); download(id, directory); };
    api.interruption = "after";
    expect(finishGithub(api, info, sha, options).assets).toHaveLength(3);
    expect(downloads).toBe(2);
  });

  it("stops on a conflicting attachment or interrupted upload before publication", () => {
    const { api, options } = fixture();
    api.interruption = "before";
    expect(() => finishGithub(api, info, sha, options)).toThrow(/Network interrupted/);
    expect(api.release.isDraft).toBe(true);
    api.release.assets.push({ name: archiveNames(info)[0], digest: "sha256:" + "c".repeat(64) });
    api.interruption = null;
    expect(() => finishGithub(api, info, sha, options)).toThrow(/SHA-256 mismatch/);
    expect(api.release.isDraft).toBe(true);
    expect(api.calls.some(call => call[0] === "publish")).toBe(false);
  });

  it("does not move the stable GitHub release backward to an older prepared candidate", () => {
    const { api, options } = fixture();
    api.latestTag = () => "v0.10.0";
    expect(() => finishGithub(api, info, sha, options)).toThrow(/newer release/);
    expect(api.calls).toEqual([]);
  });

  it("rechecks the actual tag before making a fully uploaded draft public", () => {
    const { api, options } = fixture();
    const upload = api.upload.bind(api);
    api.upload = (tag, path) => {
      upload(tag, path);
      if (api.release.assets.length === 3) api.runSha = "b".repeat(40);
    };
    expect(() => finishGithub(api, info, sha, options)).toThrow(/Candidate tag moved/);
    expect(api.release.isDraft).toBe(true);
  });

  it.each(["removed attachment", "changed digest", "changed evidence"])("keeps a draft closed after %s before publication", change => {
    const { api, options } = fixture();
    const ensure = api.ensureTag.bind(api);
    api.ensureTag = (version, commit) => {
      ensure(version, commit);
      if (api.release?.assets.length !== 3) return;
      if (change === "removed attachment") api.release.assets.pop();
      if (change === "changed digest") api.release.assets[0].digest = "sha256:" + "c".repeat(64);
      if (change === "changed evidence") api.release.body = "Changed by editor";
    };
    expect(() => finishGithub(api, info, sha, options)).toThrow();
    expect(api.release.isDraft).toBe(true);
    expect(api.calls.some(call => call[0] === "publish")).toBe(false);
  });

  it("preserves pre-release status and falls back to generated notes", () => {
    const version = releaseVersion("0.9.0-rc.1");
    const { api, options } = fixture(version);
    const published = finishGithub(api, version, sha, { ...options, notes: "" });
    expect(published.isPrerelease).toBe(true);
    expect(published.body).toContain("Generated");
    expect(api.calls.at(-1)).toEqual(["publish", true]);
  });
});

describe("npm publication recovery", () => {
  function packageFixture(tagVersion = info.version, data = Buffer.from("verified npm archive")) {
    const file = join(root, npmFile(info));
    writeFileSync(file, data);
    const sri = "sha512-" + createHash("sha512").update(data).digest("base64");
    const packument = { "dist-tags": { latest: tagVersion }, versions: {
      [info.version]: { version: info.version, dist: { integrity: sri,
        tarball: "https://registry.npmjs.org/@pphboy/pidone/-/pidone-0.9.0.tgz" } },
    } };
    const fetcher = async url => new Response(
      String(url).includes("/-/pidone-") ? data : JSON.stringify(packument), { status: 200 });
    return { file, data, packument, fetcher };
  }

  it("matches public npm version, latest and the actual tarball checksum", async () => {
    const { file, fetcher, data } = packageFixture();
    const actual = await readRegistry(info, file, fetcher);
    expect(actual).toMatchObject({ state: "verified", tagVersion: info.version, sha256: sha256(data) });
    expect(chooseNpmAction(actual, true, info)).toBe("complete");
  });

  it("rejects incorrect registry metadata, tarball bytes and the wrong dist-tag", async () => {
    const { file, packument, fetcher } = packageFixture("0.8.0");
    const observed = await readRegistry(info, file, fetcher);
    expect(observed).toEqual({ state: "tag-pending", tagVersion: "0.8.0" });
    expect(() => chooseNpmAction(observed, false, info)).toThrow(/dist-tag/);
    expect(chooseNpmAction(observed, true, info)).toBe("observe");
    packument["dist-tags"].latest = info.version;
    await expect(readRegistry(info, file, async url => new Response(
      String(url).includes("/-/pidone-") ? "changed bytes" : JSON.stringify(packument)))).rejects.toThrow(/SHA-256 mismatch/);
    packument.versions[info.version].dist.integrity = "sha512-wrong";
    await expect(readRegistry(info, file, fetcher)).rejects.toThrow(/integrity conflict/);
  });

  it("distinguishes a fresh submission from a prior uncertain one and explicit rejected attempts", () => {
    const runs = [{ id: 11 }, { id: 12 }];
    const names = list => list.map(name => ({ name }));
    const known = id => names(id === 11 ? ["npm-intent-1", "npm-rejected-1"] : []);
    expect(unresolvedNpmAttempts(runs, known, () => undefined)).toBe(false);
    const pending = id => id === 11 ? known(id) : names(["npm-intent-2"]);
    expect(unresolvedNpmAttempts(runs, pending, () => undefined)).toBe(true);
    expect(unresolvedNpmAttempts(runs, pending, () => ({ conclusion: "skipped" }))).toBe(false);
    expect(chooseNpmAction({ state: "absent" }, false, info)).toBe("submit");
    expect(chooseNpmAction({ state: "absent" }, true, info)).toBe("observe");
    expect(() => chooseNpmAction({ state: "absent", tagVersion: "0.10.0" }, false, info)).toThrow(/newer version/);
    expect(classifyPublish(0, "Your package is being processed")).toBe("accepted");
    expect(classifyPublish(1, "npm error code EOTP")).toBe("rejected");
    expect(classifyPublish(1, "npm error code ENEEDAUTH")).toBe("rejected");
    expect(classifyPublish(1, "npm error code E404")).toBe("rejected");
    expect(classifyPublish(1, "npm error code E403 You cannot publish over the previously published versions")).toBe("uncertain");
    expect(classifyPublish(1, "ECONNRESET")).toBe("uncertain");
  });

  it("observes a started submission in historical jobs even after its intent artifact disappears", () => {
    const old = { id: 91, run_attempt: 2 };
    const step = (id, attempt) => attempt === "2"
      ? { status: "completed", conclusion: "failure", started_at: "2026-12-01T12:00:00Z" }
      : { conclusion: "skipped" };
    const unresolved = unresolvedNpmAttempts([old], () => [], step);
    expect(unresolved).toBe(true);
    expect(chooseNpmAction({ state: "absent" }, unresolved, info)).toBe("observe");
    expect(unresolvedNpmAttempts([old], () => [{ name: "npm-rejected-2" }], step)).toBe(false);
    expect(unresolvedNpmAttempts([old], () => [], () => ({ conclusion: "skipped" }))).toBe(false);
  });

  it("does not mistake a current queued submission for a historical attempt", () => {
    const run = { id: 91, run_attempt: 3 };
    const checked = [];
    const unresolved = unresolvedNpmAttempts([run], () => [], (id, attempt) => {
      checked.push(attempt);
      return { conclusion: "skipped" };
    }, { runId: "91", attempt: "3" });
    expect(unresolved).toBe(false);
    expect(checked).toEqual(["1", "2"]);
    expect(chooseNpmAction({ state: "absent" }, unresolved, info)).toBe("submit");
  });

  it("waits for an accepted submission without reissuing it, and records unresolved state on timeout", async () => {
    let now = 0, reads = 0;
    const options = { timeout: 45000, now: () => now, sleep: async ms => { now += ms; } };
    const verified = await waitForPublication(async () => {
      reads++;
      return reads < 3 ? { state: "absent" } : { state: "verified", sha256: "a".repeat(64) };
    }, options);
    expect(verified.state).toBe("verified");
    expect(reads).toBe(3);
    now = 0;
    await expect(waitForPublication(async () => ({ state: "absent", tagVersion: "0.8.0" }), options))
      .rejects.toThrow(/remains unverified.*0.8.0/);
  });

  it("stops immediately on a registry identity conflict", async () => {
    const failure = Object.assign(new Error("Tarball integrity conflict"), { code: "ERR_ASSERTION" });
    await expect(waitForPublication(async () => { throw failure; }, { timeout: 30_000, sleep: async () => { throw Error("unexpected wait"); } }))
      .rejects.toBe(failure);
  });
});

it("requires an exact SHA-256 and all seven successful packaging jobs", () => {
  const api = {
    run: () => ({ head_sha: sha, event: "workflow_dispatch", path: ".github/workflows/publish-npm.yml" }),
    jobs: () => jobs.map((name, index) => ({ id: index + 1, name, conclusion: "success" })),
  };
  const recorded = verifyQualifiedRun(api, runId, sha);
  const rerun = { ...api, jobs: () => [...api.jobs(), ...api.jobs().map(job => ({
    ...job, id: job.id + 100, run_attempt: 2, conclusion: "skipped",
  }))] };
  expect(() => verifyQualifiedRun(rerun, runId, sha)).toThrow(/did not pass/);
  expect(verifyQualifiedRun(rerun, runId, sha, recorded)).toEqual(recorded);
  expect(() => verifyQualifiedRun({ ...api, jobs: () => api.jobs().slice(0, -1) }, runId, sha)).toThrow(/Missing/);
  expect(() => verifyQualifiedRun({ ...api, run: () => ({ ...api.run(), path: ".github/workflows/other.yml" }) }, runId, sha)).toThrow(/workflow/);
  expect(() => checkSha256("a".repeat(64), "b".repeat(64), "archive")).toThrow(/mismatch/);
  expect(() => checkSha256("a".repeat(64), "", "archive")).toThrow(/Missing/);
});
