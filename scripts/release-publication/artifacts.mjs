import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { archiveNames, command, fileSha256, git, npmFile, npmPackage, output, registry, sourceVersion } from "./common.mjs";

export function checkSha256(actual, expected, name) {
  assert.match(expected ?? "", /^[0-9a-f]{64}$/, "Missing or invalid expected SHA-256 for " + name);
  assert.equal(actual, expected, "SHA-256 mismatch for " + name);
}

export function npmArchiveSha(directory, info, expected) {
  const name = npmFile(info);
  const sha = fileSha256(join(directory, name));
  if (expected !== undefined) checkSha256(sha, expected, name);
  return sha;
}

export function archiveManifest(path, name) {
  const member = name.startsWith("pphboy-") ? "package/package.json" : "pidone/package.json";
  const args = name.endsWith(".zip") ? ["-p", path, member] : ["-xOf", path, member];
  return JSON.parse(command(name.endsWith(".zip") ? "unzip" : "tar", args));
}

export function verifyArchives(directory, info, expectedNpmSha, expectedAssets) {
  const assets = {};
  for (const name of archiveNames(info)) {
    const path = join(directory, name);
    const manifest = archiveManifest(path, name);
    assert.equal(manifest.version, info.version, "Archive version mismatch for " + name);
    if (name === npmFile(info)) {
      assert.equal(manifest.name, npmPackage);
      assert.equal(manifest.publishConfig?.registry, registry);
      assert.equal(manifest.publishConfig?.access, "public");
      assert.equal(manifest.repository?.url, "git+https://github.com/pphboy/pidone.git");
    } else {
      assert.equal(manifest.name, "pidone");
    }
    const sha = fileSha256(path);
    if (name === npmFile(info)) checkSha256(sha, expectedNpmSha, name);
    if (expectedAssets) checkSha256(sha, expectedAssets[name], name);
    assets[name] = sha;
  }
  return assets;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  switch (process.argv[2]) {
    case "checkout":
      assert.equal(git(["rev-parse", "HEAD"]), process.env.EXPECTED_CHECKOUT, "Package checkout is not the selected commit.");
      break;
    case "npm-sha": {
      const sha = npmArchiveSha(process.argv[3], sourceVersion());
      output({ sha256: sha });
      console.log("npm tarball SHA-256 " + sha);
      break;
    }
    case "npm-check": {
      assert(process.env.EXPECTED_NPM_SHA256, "Expected npm archive SHA-256 is absent.");
      const sha = npmArchiveSha(process.argv[3], sourceVersion(), process.env.EXPECTED_NPM_SHA256);
      console.log("Verified npm archive SHA-256 " + sha);
      break;
    }
    default:
      throw new Error("Expected checkout, npm-sha or npm-check.");
  }
}
