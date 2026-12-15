import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { join } from "node:path";

const [fixed, seed] = process.argv.slice(2);
const testFile = "regression.test.mjs";

function run(directory) {
  assert(lstatSync(join(directory, testFile)).isFile(), "T03 requires a regular regression.test.mjs");
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", testFile], {
    cwd: directory, encoding: "utf8", timeout: 20_000,
  });
  if (result.error) throw result.error;
  return result;
}

const passed = run(fixed);
assert.equal(passed.status, 0, passed.stdout + passed.stderr);
assert.match(passed.stdout, /^# pass [1-9]\d*$/m, "T03 regression must run a passing test on the repair");

const failed = run(seed);
assert.equal(failed.status, 1, "T03 regression must fail on the seed");
assert.match(failed.stdout, /^# fail [1-9]\d*$/m, "T03 regression must report a test failure on the seed");
assert.match(failed.stdout, /^\s*code: 'ERR_ASSERTION'$/m, "T03 regression must reproduce the bug with an assertion");
console.log("T03 regression passed");
