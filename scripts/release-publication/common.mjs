import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const repository = "pphboy/pidone";
export const npmPackage = "@pphboy/pidone";
export const registry = "https://registry.npmjs.org/";
export const publicationWorkflow = "publish-npm.yml";

export function releaseVersion(input) {
  const version = String(input ?? "").replace(/^v/, "");
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(version);
  assert(match && match[0] === version && !(match[4]?.split(".").some(part => /^0\d+$/.test(part))),
    "Enter a version such as 0.9.0 or 0.9.0-rc.1.");
  return { version, tag: "v" + version, prerelease: !!match[4], distTag: match[4] ? "next" : "latest" };
}

export function compareVersions(left, right) {
  const split = value => releaseVersion(value).version.split(/-(.*)/s);
  const [a, aPre] = split(left), [b, bPre] = split(right);
  const compare = (x, y) => x < y ? -1 : x > y ? 1 : 0;
  const aCore = a.split(".").map(BigInt), bCore = b.split(".").map(BigInt);
  for (let i = 0; i < 3; i++) {
    const result = compare(aCore[i], bCore[i]);
    if (result) return result;
  }
  if (aPre === undefined || bPre === undefined) return compare(aPre === undefined, bPre === undefined);
  const aIds = aPre.split("."), bIds = bPre.split(".");
  for (let i = 0; i < Math.min(aIds.length, bIds.length); i++) {
    const x = aIds[i], y = bIds[i];
    const xNumeric = /^\d+$/.test(x), yNumeric = /^\d+$/.test(y);
    const result = xNumeric && yNumeric ? compare(BigInt(x), BigInt(y))
      : xNumeric !== yNumeric ? compare(yNumeric, xNumeric) : compare(x, y);
    if (result) return result;
  }
  return compare(aIds.length, bIds.length);
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function fileSha256(path) {
  assert(statSync(path).isFile(), "Not an archive: " + path);
  return sha256(readFileSync(path));
}

export function npmFile(info) {
  return "pphboy-pidone-" + info.version + ".tgz";
}

export function archiveNames(info) {
  return [
    "pidone-" + info.version + "-linux-x64.tar.gz",
    "pidone-" + info.version + "-win32-x64.zip",
    npmFile(info),
  ];
}

export function checkedCommit(value) {
  assert(value?.length === 40 && /^[0-9a-f]{40}$/.test(value), "Expected a full Git commit SHA.");
  return value;
}

export function command(file, args, options = {}) {
  return execFileSync(file, args, {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    ...options,
  });
}

export function git(args, cwd = process.cwd()) {
  return command("git", args, { cwd }).trim();
}

export function output(values) {
  if (!process.env.GITHUB_OUTPUT) return;
  for (const [key, value] of Object.entries(values)) {
    assert(!/[\r\n]/.test(String(value)), "A workflow output must be one line.");
    appendFileSync(process.env.GITHUB_OUTPUT, key + "=" + value + "\n");
  }
}

export function summary(message) {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + "\n");
}

export function sourceVersion(cwd = process.cwd()) {
  const version = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).version;
  const info = releaseVersion(version);
  assert.equal(version, info.version, "Manifest must contain a plain version without a v prefix.");
  return info;
}

export function assertTagCheckout(info, expectedSha, { cwd = process.cwd(), ref = process.env.GITHUB_REF } = {}) {
  assert.equal(ref, "refs/tags/" + info.tag, "Publish workflow must run on the requested version tag.");
  assert.equal(git(["rev-parse", "HEAD"], cwd), checkedCommit(expectedSha), "Checkout differs from the workflow commit.");
  assert.equal(git(["rev-parse", info.tag + "^{commit}"], cwd), expectedSha, "Tag differs from the workflow commit.");
  assert.equal(sourceVersion(cwd).version, info.version, "Manifest version differs from the version tag.");
}
