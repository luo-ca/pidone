import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { archiveNames, assertTagCheckout, checkedCommit, command, compareVersions, git, npmFile, output, publicationWorkflow, releaseVersion, repository, summary } from "./common.mjs";
import { checkSha256, verifyArchives } from "./artifacts.mjs";

const assetGroups = ["pidone-linux-x64", "pidone-win32-x64", "pidone-npm"];
const packageJobs = [
  "npm-pack",
  "npm-install (ubuntu-22.04)",
  "npm-install (windows-2022)",
  "npm-install (macos-15-intel)",
  "npm-install (macos-15)",
  "native (ubuntu-22.04, linux-x64)",
  "native (windows-2022, win32-x64)",
];
const marker = "<!-- pidone-release-evidence:";

export function githubApi(path) {
  return JSON.parse(command("gh", ["api", "repos/" + repository + "/" + path]));
}

export function githubPages(path, property) {
  const separator = path.includes("?") ? "&" : "?";
  const pages = JSON.parse(command("gh", [
    "api", "--paginate", "--slurp", "repos/" + repository + "/" + path + separator + "per_page=100",
  ]));
  return pages.flatMap(page => page[property]);
}

function releaseCommand(args) {
  return command("gh", ["release", ...args, "--repo", repository]);
}

export const github = {
  view(tag) {
    try {
      return JSON.parse(releaseCommand(["view", ...(tag ? [tag] : []), "--json",
        "tagName,name,isDraft,isPrerelease,body,url,assets"]));
    } catch (error) {
      if (/^release not found\s*$/i.test(String(error.stderr).trim())) return null;
      throw error;
    }
  },
  latestTag() { return github.view()?.tagName; },
  publishedTags() {
    return JSON.parse(command("gh", ["release", "list", "--repo", repository,
      "--exclude-drafts", "--limit", "100", "--json", "tagName"])).map(item => item.tagName);
  },
  ensureTag(info, sha) { assertRemoteTag(info, sha); },
  run(id) { return githubApi("actions/runs/" + id); },
  jobs(id) { return githubPages("actions/runs/" + id + "/jobs?filter=all", "jobs"); },
  downloadRun(id, directory) {
    for (const name of assetGroups) {
      command("gh", ["run", "download", String(id), "--name", name, "--dir", directory, "--repo", repository]);
    }
  },
  downloadNpm(tag, name, directory) {
    releaseCommand(["download", tag, "--pattern", name, "--dir", directory]);
  },
  createDraft(info, notesFile) {
    releaseCommand([
      "create", info.tag, "--verify-tag", "--draft", "--title", "PiDone " + info.version,
      "--notes-file", notesFile, ...(info.prerelease ? ["--prerelease"] : []),
    ]);
  },
  upload(tag, path) { releaseCommand(["upload", tag, path]); },
  publish(info) {
    releaseCommand(["edit", info.tag, "--draft=false", info.prerelease ? "--latest=false" : "--latest"]);
  },
};

export function assertRemoteTag(info, sha) {
  const ref = "refs/tags/" + info.tag;
  const refs = new Map(git(["ls-remote", "origin", ref, ref + "^{}"])
    .split("\n").filter(Boolean).map(line => line.split("\t").reverse()));
  assert.equal(refs.get(ref + "^{}") ?? refs.get(ref), sha, "Remote tag no longer matches the candidate.");
}

export function verifyQualifiedRun(api, runId, sha, recordedJobs) {
  assert(/^\d+$/.test(String(runId)), "Missing packaging run identity.");
  const run = api.run(runId);
  assert.equal(run.head_sha, checkedCommit(sha), "Packaging run belongs to another source commit.");
  assert.equal(run.event, "workflow_dispatch", "Unexpected packaging event.");
  assert.equal(run.path?.split("@")[0], ".github/workflows/" + publicationWorkflow, "Unexpected packaging workflow.");
  const jobs = api.jobs(runId);
  const qualified = {};
  for (const name of packageJobs) {
    // Reusable-workflow jobs have a caller job name followed by " / ".
    const matches = jobs.filter(job => job.name === name || job.name.endsWith(" / " + name));
    // A rerun can skip packaging after a draft already exists. Keep the
    // original successful job IDs rather than relying on its latest attempt.
    const selected = recordedJobs
      ? matches.filter(job => String(job.id) === recordedJobs[name])
      : matches.filter(job => (job.run_attempt ?? 1) === Math.max(...matches.map(item => item.run_attempt ?? 1)));
    assert.equal(selected.length, 1, "Missing or ambiguous package job: " + name);
    assert.equal(selected[0].conclusion, "success", "Package job did not pass: " + name);
    assert.match(String(selected[0].id), /^\d+$/, "Package job identity is missing.");
    qualified[name] = String(selected[0].id);
  }
  return qualified;
}

export function releaseRecord(info, sha, runId, assets, jobs) {
  return { version: info.version, tag: info.tag, commit: checkedCommit(sha), runId: String(runId), assets, jobs };
}

export function readRecord(release, info, sha) {
  assert.equal(release.tagName, info.tag, "Release tag mismatch.");
  assert.equal(release.isPrerelease, info.prerelease, "Release stability mismatch.");
  const lines = release.body.split(/\r?\n/).filter(line => line.startsWith(marker));
  assert.equal(lines.length, 1, "Release has no unique automated packaging record.");
  assert(lines[0].endsWith(" -->"), "Malformed packaging record.");
  const record = JSON.parse(lines[0].slice(marker.length, -" -->".length));
  assert.deepEqual(
    [record.version, record.tag, record.commit], [info.version, info.tag, checkedCommit(sha)],
    "Release record belongs to another version or commit.",
  );
  assert.match(record.runId, /^\d+$/, "Invalid packaging run identity.");
  assert.deepEqual(Object.keys(record.jobs ?? {}).sort(), [...packageJobs].sort(), "Missing packaging job identities.");
  for (const id of Object.values(record.jobs)) assert.match(id, /^\d+$/);
  assert.deepEqual(Object.keys(record.assets).sort(), archiveNames(info).sort(), "Unexpected archive list in release record.");
  for (const digest of Object.values(record.assets)) assert.match(digest, /^[0-9a-f]{64}$/);
  return record;
}

export function missingAssets(release, record) {
  const missing = [];
  for (const [name, expected] of Object.entries(record.assets)) {
    const matches = release.assets.filter(asset => asset.name === name);
    if (!matches.length) {
      missing.push(name);
      continue;
    }
    assert.equal(matches.length, 1, "Duplicate Release attachment: " + name);
    const asset = matches[0];
    assert(asset.digest?.startsWith("sha256:"), "Missing Release attachment digest: " + name);
    checkSha256(asset.digest.slice(7), expected, name);
  }
  if (!release.isDraft) assert.deepEqual(missing, [], "Published Release is incomplete.");
  return missing;
}

function autoNotes(info, api) {
  const tags = git(["tag", "--merged", "HEAD", "--sort=-version:refname"]).split("\n");
  const published = new Set(api.publishedTags());
  // A reserved candidate tag is not a previously published version.
  const previous = tags.find(tag => tag !== info.tag && published.has(tag));
  const commits = git(["log", "--first-parent", "--format=%s", ...(previous ? [previous + "..HEAD"] : ["HEAD"])]).split("\n");
  const changes = commits.filter(text => text && !/^(Archive verified|Checkpoint for verification|chore\(release\): prepare)/i.test(text));
  return {
    text: changes.length ? "## What's new\n\n" + changes.map(text => "- " + text).join("\n") : "## PiDone " + info.tag,
    previous,
  };
}

export function releaseNotes(info, record, notes, previous) {
  assert(!notes.includes(marker), "Release notes contain the reserved packaging record.");
  const compare = previous
    ? "https://github.com/" + repository + "/compare/" + encodeURIComponent(previous) + "..." + info.tag
    : "https://github.com/" + repository + "/commits/" + info.tag;
  return notes.trim() + "\n\n[Package checks](https://github.com/" + repository +
    "/actions/runs/" + record.runId + ") · [Full changelog](" + compare + ")\n\n" +
    marker + JSON.stringify(record) + " -->\n";
}

export function withRunArchives(api, runId, use) {
  let error;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const directory = mkdtempSync(join(tmpdir(), "pidone-release-archives-"));
    try {
      try {
        api.downloadRun(runId, directory);
      } catch (failure) {
        error = failure;
        console.warn("Artifact download attempt " + attempt + " failed for run " + runId);
        continue;
      }
      return use(directory);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  throw error;
}

function uploadMissing(api, release, record, directory) {
  for (const name of missingAssets(release, record)) {
    try {
      api.upload(record.tag, join(directory, name));
    } catch (error) {
      // An interrupted upload may already have reached GitHub.
      const current = api.view(record.tag);
      if (!current || missingAssets(current, record).includes(name)) throw error;
    }
    release = api.view(record.tag);
    assert(release, "Release disappeared during upload.");
    assert(!missingAssets(release, record).includes(name), "Attachment was not uploaded: " + name);
  }
  assert.deepEqual(missingAssets(release, record), [], "Release attachments are incomplete.");
}

export function finishGithub(api, info, sha, { runId, npmSha, notes, makeNotes = autoNotes }) {
  const publishDraft = record => {
    api.ensureTag(info, sha);
    const current = api.view(info.tag);
    assert(current?.isDraft, "Release is no longer the expected draft.");
    assert.deepEqual(readRecord(current, info, sha), record, "Draft Release record changed before publication.");
    assert.deepEqual(missingAssets(current, record), [], "Draft Release attachments changed before publication.");
    api.publish(info);
    const published = api.view(info.tag);
    assert(published && !published.isDraft, "GitHub Release is still a draft.");
    assert.deepEqual(readRecord(published, info, sha), record, "Published Release record changed.");
    missingAssets(published, record);
    return published;
  };

  const existing = api.view(info.tag);
  if ((!existing || existing.isDraft) && !info.prerelease) {
    const latest = api.latestTag();
    if (latest) assert(compareVersions(latest, info.version) <= 0,
      "GitHub latest already points to a newer release: " + latest);
  }
  if (existing) {
    const record = readRecord(existing, info, sha);
    verifyQualifiedRun(api, record.runId, sha, record.jobs);
    const missing = missingAssets(existing, record);
    if (!existing.isDraft) return existing;
    if (missing.length) {
      withRunArchives(api, record.runId, directory => {
        verifyArchives(directory, info, record.assets[npmFile(info)], record.assets);
        uploadMissing(api, existing, record, directory);
      });
    }
    return publishDraft(record);
  }

  const jobs = verifyQualifiedRun(api, runId, sha);
  return withRunArchives(api, runId, directory => {
    const assets = verifyArchives(directory, info, npmSha);
    const record = releaseRecord(info, sha, runId, assets, jobs);
    const fallback = makeNotes(info, api);
    const notesFile = join(directory, "release-notes.md");
    writeFileSync(notesFile, releaseNotes(info, record, notes?.trim() ? notes : fallback.text, fallback.previous));
    api.ensureTag(info, sha);
    api.createDraft(info, notesFile);
    const draft = api.view(info.tag);
    assert(draft?.isDraft, "Expected a Release draft.");
    assert.deepEqual(readRecord(draft, info, sha), record, "Draft record changed.");
    uploadMissing(api, draft, record, directory);
    return publishDraft(record);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.GITHUB_REPOSITORY, repository);
  const info = releaseVersion(process.env.GITHUB_REF_NAME);
  const sha = checkedCommit(process.env.GITHUB_SHA);
  assertTagCheckout(info, sha);
  assertRemoteTag(info, sha);

  if (process.argv[2] === "inspect") {
    const release = github.view(info.tag);
    if (release) {
      const record = readRecord(release, info, sha);
      verifyQualifiedRun(github, record.runId, sha, record.jobs);
      missingAssets(release, record);
      summary("Reuse packaging run " + record.runId + " for " + info.tag + ".");
    }
    output({ build: !release, version: info.version });
  } else if (process.argv[2] === "publish") {
    const release = finishGithub(github, info, sha, {
      runId: process.env.GITHUB_RUN_ID, npmSha: process.env.NPM_SHA256,
      notes: process.env.RELEASE_NOTES,
    });
    assertRemoteTag(info, sha);
    summary("GitHub published and verified " + release.url);
  } else {
    throw new Error("Expected inspect or publish.");
  }
}
