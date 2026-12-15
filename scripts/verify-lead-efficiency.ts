import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import { assertLeadPair, leadBuild, type LeadIdentity } from "./harness-comparison.js";
import { readConnection, runTrial } from "./harness-trial.js";
import { orchestrationFixture } from "./orchestration-fixture.js";
import { exec } from "./validation-process.js";
import { workspaceFixture, prepareWorkspace } from "./lead-workspace-fixture.js";
import { prepareDemo } from "./prepare-demo.js";

const [scenario, directory, variant, build, connection, mode] = process.argv.slice(2);
if ((scenario !== "local" && scenario !== "parallel" && scenario !== "chain" && scenario !== "workspace") ||
  (variant !== "A" && variant !== "B" && variant !== "C") || !directory || !build || !connection ||
  (mode && mode !== "legacy")) throw Error("Expected <scenario> <group> <A|B|C> <tree> <connection> [legacy]");
initializeAgentProcessEnvironment();
const group = resolve(directory), tree = resolve(build);
await mkdir(group, { recursive: true, mode: 0o700 });
const source = join(group, "source"), root = join(group, variant);
const fixture = scenario === "workspace" ? workspaceFixture : orchestrationFixture(scenario);
const todos = mode === "legacy" ? fixture.goal.criteria : fixture.todos;
const selected = readConnection(connection);
const previous: LeadIdentity[] = [];
for (const key of ["A", "B", "C"]) {
  try { previous.push(JSON.parse(await readFile(join(group, key, "identity.json"), "utf8"))); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
}
if (!previous.length) {
  await mkdir(source);
  if ("revision" in fixture) await prepareWorkspace(source);
  else {
    await prepareDemo(source);
    for (const [name, body] of Object.entries(fixture.files)) await writeFile(join(source, name), body);
    await exec("git", ["add", "."], { cwd: source });
    await exec("git", ["-c", "user.name=Validation", "-c", "user.email=validation@localhost",
      "commit", "--no-gpg-sign", "-m", "Seed " + scenario], { cwd: source });
  }
}
const material = (await exec("git", ["rev-parse", "HEAD"], { cwd: source })).stdout.trim();
const identity: LeadIdentity = {
  ...await leadBuild(tree), variant, material, model: selected.modelId, connection, thinking: "low",
  fixture: createHash("sha256").update(JSON.stringify({ ...fixture, todos })).digest("hex"),
};
for (const other of previous) assertLeadPair(other, identity);
await mkdir(root, { mode: 0o700 });
await writeFile(join(root, "identity.json"), JSON.stringify(identity, null, 2));
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());
await runTrial({
  root, tree, runtimeRoot: tree, source, identity, selected, stop, slots: 3, protectLocalNote: scenario === "workspace",
  goal: fixture.goal, todos, design: fixture.design
});
