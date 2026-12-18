import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  checkedCommit, command, git, output, publicationWorkflow, releaseVersion, repository, summary,
} from "./common.mjs";

function remoteTag(cwd, info) {
  const ref = "refs/tags/" + info.tag;
  const rows = git(["ls-remote", "origin", ref, ref + "^{}"], cwd).split("\n").filter(Boolean);
  const refs = new Map(rows.map(row => row.split("\t").reverse()));
  if (!refs.has(ref)) return undefined;
  return checkedCommit(refs.get(ref + "^{}") ?? refs.get(ref));
}

export function prepareRelease(version, { cwd, ref, expectedSha }) {
  const info = releaseVersion(version);
  assert.equal(ref, "refs/heads/main", "Start Prepare release on main.");
  assert.equal(git(["rev-parse", "HEAD"], cwd), checkedCommit(expectedSha), "Unexpected starting checkout.");
  assert.equal(git(["status", "--porcelain"], cwd), "", "Release preparation requires a clean checkout.");
  git(["fetch", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main"], cwd);
  const main = git(["rev-parse", "refs/remotes/origin/main"], cwd);

  const existing = remoteTag(cwd, info);
  if (existing) {
    git(["fetch", "--no-tags", "origin", "refs/tags/" + info.tag], cwd);
    const sha = git(["rev-parse", "FETCH_HEAD^{commit}"], cwd);
    assert.equal(sha, existing, "Version tag changed during preparation.");
    git(["merge-base", "--is-ancestor", sha, main], cwd);
    const manifest = JSON.parse(git(["show", sha + ":package.json"], cwd));
    assert.equal(manifest.version, info.version, "Existing tag has the wrong manifest version.");
    try {
      git(["cat-file", "-e", sha + ":.github/workflows/" + publicationWorkflow], cwd);
    } catch {
      throw new Error("This existing tag predates the publication workflow. Preserve it and use its original release procedure.");
    }
    return { ...info, sha, existing: true };
  }

  assert.equal(main, expectedSha, "main advanced after dispatch. Start again from the intended commit.");
  const packagePath = join(cwd, "package.json");
  const manifest = JSON.parse(readFileSync(packagePath, "utf8"));
  if (manifest.version !== info.version) {
    manifest.version = info.version;
    writeFileSync(packagePath, JSON.stringify(manifest, null, 2) + "\n");
    git(["add", "--", "package.json"], cwd);
    git([
      "-c", "user.name=github-actions[bot]",
      "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "-c", "commit.gpgsign=false",
      "commit", "-m", "chore(release): prepare PiDone " + info.version,
    ], cwd);
  }

  const sha = checkedCommit(git(["rev-parse", "HEAD"], cwd));
  git(["cat-file", "-e", sha + ":.github/workflows/" + publicationWorkflow], cwd);
  git(["tag", "--no-sign", info.tag, sha], cwd);
  // Ordinary atomic push binds the candidate and reserves its tag together.
  // A concurrent main or tag update makes the entire push fail.
  git(["push", "--atomic", "origin", "HEAD:refs/heads/main", "refs/tags/" + info.tag], cwd);
  assert.equal(remoteTag(cwd, info), sha, "Remote version tag did not match the candidate.");
  return { ...info, sha, existing: false };
}

export function dispatchRelease(info, { notes, publishNpm }) {
  const result = command("gh", [
    "workflow", "run", publicationWorkflow, "--repo", repository,
    "--ref", info.tag, "--json",
  ], { input: JSON.stringify({ release_notes: notes ?? "", publish_npm: String(publishNpm) }) }).trim();
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.env.GITHUB_ACTIONS, "true", "Run this entry through GitHub Actions.");
  assert.equal(process.env.GITHUB_REPOSITORY, repository, "Unexpected release repository.");
  const info = prepareRelease(process.env.RELEASE_VERSION, {
    cwd: process.cwd(), ref: process.env.GITHUB_REF, expectedSha: process.env.GITHUB_SHA,
  });
  output({ tag: info.tag, sha: info.sha });
  summary("Prepared " + info.tag + " at " + info.sha + ". The tag identifies the candidate until publication completes.");
  const result = dispatchRelease(info, {
    notes: process.env.RELEASE_NOTES, publishNpm: process.env.PUBLISH_NPM === "true",
  });
  summary("Dispatched [Publish tagged release](https://github.com/" + repository +
    "/actions/workflows/" + publicationWorkflow + "?query=branch%3A" + encodeURIComponent(info.tag) + ")." +
    (result ? "\n" + result : ""));
}
