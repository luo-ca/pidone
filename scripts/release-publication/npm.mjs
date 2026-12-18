import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { assertTagCheckout, checkedCommit, command, compareVersions, fileSha256, npmFile, npmPackage, output, publicationWorkflow, registry, releaseVersion, repository, sha256, summary } from "./common.mjs";
import { archiveManifest, checkSha256 } from "./artifacts.mjs";
import { assertRemoteTag, github, githubApi, githubPages, missingAssets, readRecord, verifyQualifiedRun } from "./github.mjs";

const registryPackage = registry + encodeURIComponent(npmPackage);
const waitMs = 15 * 60_000;

function integrity(bytes) {
  return "sha512-" + createHash("sha512").update(bytes).digest("base64");
}

export async function readRegistry(info, file, fetcher = fetch) {
  const expectedSha = fileSha256(file);
  const expectedIntegrity = integrity(readFileSync(file));
  const response = await fetcher(registryPackage + "?release_check=" + Date.now(), {
    headers: { Accept: "application/vnd.npm.install-v1+json", "Cache-Control": "no-cache" },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return { state: "absent" };
  if (!response.ok) throw new Error("npm metadata HTTP " + response.status);
  const packument = await response.json();
  const published = packument.versions?.[info.version];
  const tagVersion = packument["dist-tags"]?.[info.distTag];
  if (tagVersion) assert(compareVersions(tagVersion, info.version) <= 0,
    "npm " + info.distTag + " already points to a newer version: " + tagVersion);
  if (!published) return { state: "absent", tagVersion };
  assert.equal(published.version, info.version, "Registry version conflict.");
  assert.equal(published.dist?.integrity, expectedIntegrity, "Registry tarball integrity conflict.");
  if (tagVersion !== info.version) return { state: "tag-pending", tagVersion };

  const url = new URL(published.dist.tarball);
  assert.equal(url.origin + "/", registry, "Unexpected npm tarball origin.");
  assert.equal(url.pathname, "/@pphboy/pidone/-/pidone-" + info.version + ".tgz", "Unexpected npm tarball path.");
  const download = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
  if (!download.ok) throw new Error("npm tarball HTTP " + download.status);
  checkSha256(sha256(Buffer.from(await download.arrayBuffer())), expectedSha, "public npm tarball");
  return { state: "verified", tagVersion, sha256: expectedSha };
}

export function chooseNpmAction(observed, unresolved, info) {
  if (observed.state === "verified") return "complete";
  if (unresolved) return "observe";
  assert.equal(observed.state, "absent", "This npm version exists but its expected dist-tag is different.");
  if (observed.tagVersion)
    assert(compareVersions(observed.tagVersion, info.version) <= 0,
      "npm " + info.distTag + " already points to a newer version: " + observed.tagVersion);
  return "submit";
}

export function unresolvedNpmAttempts(runs, artifactsFor, submissionStepFor, currentAttempt) {
  for (const run of runs) {
    const names = new Set(artifactsFor(run.id).map(artifact => artifact.name));
    const attempts = new Set(Array.from({ length: run.run_attempt ?? 1 }, (_, index) => String(index + 1)));
    for (const name of names) {
      const attempt = /^npm-intent-(\d+)$/.exec(name)?.[1];
      if (attempt) attempts.add(attempt);
    }
    for (const attempt of attempts) {
      if (names.has("npm-rejected-" + attempt)) continue;
      const hasIntent = names.has("npm-intent-" + attempt);
      // The current decide step precedes both intent and submission.
      if (!hasIntent && currentAttempt && String(run.id) === currentAttempt.runId &&
          attempt === currentAttempt.attempt) continue;
      const step = submissionStepFor(run.id, attempt);
      // A skipped submission cannot have written to the registry.
      if (step?.conclusion === "skipped") continue;
      // Job history independently records execution after intent artifacts
      // expire or are deleted. Any started submission without a rejection
      // record may have reached the registry.
      const started = step && (step.started_at || step.status === "in_progress" ||
        step.status === "completed" || step.conclusion);
      if (hasIntent || started) return true;
    }
  }
  return false;
}

function previousAttempt(sha) {
  const runs = githubPages("actions/workflows/" + publicationWorkflow +
    "/runs?event=workflow_dispatch&head_sha=" + sha, "workflow_runs").filter(run => run.head_sha === sha);
  return unresolvedNpmAttempts(runs,
    id => githubPages("actions/runs/" + id + "/artifacts", "artifacts"),
    (id, attempt) => githubPages("actions/runs/" + id + "/attempts/" + attempt + "/jobs", "jobs")
      .flatMap(job => job.steps ?? []).find(step => step.name === "Submit verified npm archive"),
    { runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT },
  );
}

export function classifyPublish(status, text) {
  if (status === 0) return "accepted";
  // Explicit registry rejection is safe to submit again after correction.
  // Network errors and already-published responses stay unknown
  // until the public registry confirms the actual result.
  if (/\b(?:EOTP|ENEEDAUTH|E400|E401|E403|E404)\b/.test(text) &&
      !/previously published|already exists|cannot publish over/i.test(text)) return "rejected";
  return "uncertain";
}

export async function waitForPublication(read, { timeout = waitMs, now = Date.now, sleep = delay } = {}) {
  const deadline = now() + timeout;
  let latest;
  do {
    try {
      latest = await read();
      if (latest.state === "verified") return latest;
    } catch (error) {
      // Digest/version conflicts are assertions rather than transient reads.
      if (error?.code === "ERR_ASSERTION") throw error;
      latest = { state: "unavailable", reason: String(error.message) };
    }
    if (now() >= deadline) break;
    await sleep(Math.min(15_000, deadline - now()));
  } while (now() < deadline);
  throw new Error("npm publication remains unverified: " + JSON.stringify(latest) +
    ". GitHub Release is available; dispatch this tag again to observe the pending publication.");
}

function ensureNpmVersion() {
  const [major, minor, patch] = command("npm", ["--version"]).trim().split(".").map(Number);
  assert(major > 11 || major === 11 && (minor > 5 || minor === 5 && patch >= 1),
    "Trusted publishing requires npm 11.5.1 or later.");
}

function publicationContext() {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_REPOSITORY, repository);
  const info = releaseVersion(process.env.GITHUB_REF_NAME);
  const sha = checkedCommit(process.env.GITHUB_SHA);
  assertTagCheckout(info, sha);
  assertRemoteTag(info, sha);
  const release = github.view(info.tag);
  assert(release && !release.isDraft, "Publish the verified GitHub Release first.");
  const record = readRecord(release, info, sha);
  missingAssets(release, record);
  verifyQualifiedRun(github, record.runId, sha, record.jobs);
  const directory = join(process.env.RUNNER_TEMP, "pidone-npm");
  mkdirSync(directory, { recursive: true });
  const name = npmFile(info), file = join(directory, name);
  if (!existsSync(file)) github.downloadNpm(info.tag, name, directory);
  checkSha256(fileSha256(file), record.assets[name], name);
  const manifest = archiveManifest(file, name);
  assert.equal(manifest.version, info.version);
  assert.equal(manifest.name, npmPackage);
  assert.equal(manifest.repository?.url, "git+https://github.com/pphboy/pidone.git");
  assert.equal(manifest.publishConfig?.registry, registry);
  assert.equal(manifest.publishConfig?.access, "public");
  return { info, sha, record, directory, file };
}

function recordRejection(directory, version) {
  mkdirSync(directory, { recursive: true });
  output({ status: "rejected" });
  writeFileSync(join(directory, "rejected.json"), JSON.stringify({ version, state: "rejected" }) + "\n");
}

async function submit(info, sha, record, directory, file) {
  // Recheck immediately before the sole publish request; another channel may
  // have made the package visible after the earlier decision.
  try {
    const visible = await readRegistry(info, file);
    if (visible.state !== "absent") {
      output({ status: "observing" });
      summary("npm already reports " + info.version + "; verifying its public bytes and dist-tag.");
      return;
    }
    chooseNpmAction(visible, false, info);
    assertRemoteTag(info, sha);
    const release = github.view(info.tag);
    assert(release && !release.isDraft, "GitHub Release is no longer public.");
    assert.deepEqual(readRecord(release, info, sha), record, "GitHub Release evidence changed.");
    missingAssets(release, record);
    checkSha256(fileSha256(file), record.assets[npmFile(info)], npmFile(info));
    ensureNpmVersion();
  } catch (error) {
    recordRejection(directory, info.version);
    throw error;
  }
  const result = spawnSync("npm", [
    "publish", file, "--registry=" + registry, "--access=public", "--tag=" + info.distTag,
    "--ignore-scripts", "--fetch-retries=0", "--json",
  ], { encoding: "utf8", timeout: 120_000, cwd: directory, maxBuffer: 2 * 1024 * 1024 });
  const text = (result.stdout ?? "") + "\n" + (result.stderr ?? "");
  const status = classifyPublish(result.status, text);
  if (status === "rejected") {
    recordRejection(directory, info.version);
    throw new Error("npm rejected the request. Check this package's Trusted Publisher configuration: " +
      (text.match(/\b(?:EOTP|ENEEDAUTH|E401|E403)\b/)?.[0] ?? "authorization failure"));
  }
  output({ status });
  // Do not print raw publish diagnostics containing authentication details.
  summary("npm submission " + status + " for " + info.version + "; checking public registry.");
}

async function main() {
  const mode = process.argv[2];
  let context;
  try {
    context = publicationContext();
  } catch (error) {
    // The intent may already be persisted, but no publish request was sent.
    if (mode === "submit" && process.env.RUNNER_TEMP)
      recordRejection(join(process.env.RUNNER_TEMP, "pidone-npm"), process.env.GITHUB_REF_NAME);
    throw error;
  }
  const { info, sha, record, directory, file } = context;
  switch (mode) {
    case "decide": {
      const observed = await readRegistry(info, file);
      const action = chooseNpmAction(observed, observed.state === "verified" ? false : previousAttempt(sha), info);
      output({ action });
      if (action === "submit") {
        ensureNpmVersion();
        writeFileSync(join(directory, "intent.json"), JSON.stringify({
          version: info.version, sha, sha256: fileSha256(file),
        }) + "\n");
      }
      summary("npm " + info.tag + ": " + action + " (" + observed.state + ").");
      break;
    }
    case "submit":
      await submit(info, sha, record, directory, file);
      break;
    case "verify": {
      const verified = await waitForPublication(() => readRegistry(info, file));
      summary("npm " + npmPackage + "@" + info.version + " verified, " + info.distTag + " → " +
        verified.tagVersion + ", SHA-256 " + verified.sha256);
      break;
    }
    default:
      throw new Error("Expected decide, submit or verify.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
