import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import { prepareDemo } from "./prepare-demo.js";
import { exec } from "./validation-process.js";
import { assertSchedulingPair, buildIdentity, type SchedulingIdentity } from "./harness-comparison.js";
import { orchestrationFixture } from "./orchestration-fixture.js";
import { readConnection, runTrial } from "./harness-trial.js";

const [scenario, dir, variant, build, connection] = process.argv.slice(2);
if ((scenario !== "local" && scenario !== "parallel" && scenario !== "chain") ||
    !dir || (variant !== "A" && variant !== "B" && variant !== "C") || !build || !connection)
  throw Error("Expected <local|parallel|chain> <sample-dir> <A|B|C> <build-tree> <connection-id>");
initializeAgentProcessEnvironment();
const fixture = orchestrationFixture(scenario);
const root = resolve(dir, scenario);
await mkdir(root, { recursive: true, mode: 0o700 });
const source = join(root, "source");
const tree = resolve(build);
const selected = readConnection(connection);
const prior = await Promise.all(["A", "B", "C"].map(async group => {
  try { return JSON.parse(await readFile(join(root, group, "identity.json"), "utf8")) as SchedulingIdentity; }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
}));
if (!prior.some(Boolean)) {
  await mkdir(source);
  await prepareDemo(source);
  for (const [name, body] of Object.entries(fixture.files)) await writeFile(join(source, name), body);
  await exec("git", ["add", "."], { cwd: source });
  await exec("git", ["-c", "user.name=Validation", "-c", "user.email=validation@localhost",
    "commit", "--no-gpg-sign", "-m", "Seed " + scenario], { cwd: source });
}
const material = (await exec("git", ["rev-parse", "HEAD"], { cwd: source })).stdout.trim();
const identity: SchedulingIdentity = {
  ...await buildIdentity(tree), variant, material, model: selected.modelId, connection, thinking: "low",
  fixture: createHash("sha256").update(JSON.stringify(fixture)).digest("hex"),
};
for (const other of prior) if (other) assertSchedulingPair(other, identity);
const folder = join(root, variant);
await mkdir(folder, { mode: 0o700 });
await writeFile(join(folder, "identity.json"), JSON.stringify(identity, null, 2));
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());
await runTrial({ root: folder, tree, runtimeRoot: tree, source, identity, selected, stop,
  slots: variant === "C" ? 8 : 3, goal: fixture.goal, todos: fixture.todos, design: fixture.design });
