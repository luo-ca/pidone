import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readConnection, runTrial } from "./harness-trial.js";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import { thinkingFixture } from "./harness-thinking-fixture.js";
import { prepareDemo } from "./prepare-demo.js";
import { exec } from "./validation-process.js";
import { assertPair, buildIdentity } from "./harness-comparison.js";

const [mode, scenario, dir, oldTree, newTree, connectionId, first] = process.argv.slice(2);
if ((mode !== "roles" && mode !== "end-to-end") || (scenario !== "tooltip" && scenario !== "parallel" && scenario !== "thinking") ||
    !dir || !oldTree || !newTree || !connectionId || (first !== "baseline" && first !== "candidate"))
  throw Error("Expected <roles|end-to-end> <tooltip|parallel|thinking> <fresh-dir> <old-tree> <new-tree> <connection-id> <baseline|candidate>");
initializeAgentProcessEnvironment();
const output = resolve(dir);
await mkdir(output, { mode: 0o700 });
const source = await prepareDemo(join(output, "source"));
const parallel = scenario === "parallel";
const thinking = scenario === "thinking";
const goal = thinking ? thinkingFixture.goal : {
  title: "修复提示定位",
  goal: "本地独立演示页。点击 Works 显示提示，修复提示偏离按钮的问题。无外部依赖，使用 node test.mjs 验证，node server.mjs 启动。" +
    (parallel ? "修改前先独立保存旧版定位证据，并独立更新使用说明。实现须等基线；文档与基线之间无依赖。" : ""),
  criteria: [
    ...(parallel ? ["修改前读取 index.html 并在 baseline.txt 记录原来的定位方式与偏移值。", "在 usage.md 说明如何点击 Works 显示提示。"] : []),
    "仅修改 index.html 的定位样式，让提示以按钮容器为基准，左对齐并位于其下方。原定向测试 node test.mjs 通过。",
    "正式候选及整合后检查通过，整合后实际浏览器点击 #works 后 #tip 可见且文字为 Works help。",
  ],
};
const files = thinking ? thinkingFixture.files : {
  "index.html": '<!doctype html><meta charset="utf-8"><title>Works</title><style>#anchor{display:inline-block;position:relative;margin:80px}#tip{position:fixed;left:300px;top:12px;white-space:nowrap}</style><span id="anchor"><button id="works" onclick="document.getElementById(\'tip\').hidden=false">Works</button><span hidden id="tip">Works help</span></span>',
  "test.mjs": `import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const css=readFileSync('index.html','utf8').replace(/\\s/g,'').match(/#tip\\{([^}]+)\\}/)[1];
for (const rule of ['position:absolute','left:0','top:100%']) assert(css.includes(rule),rule);console.log('position checked');`,
  "server.mjs": `import {createServer} from 'node:http';import {readFileSync} from 'node:fs';
createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(readFileSync('index.html'))}).listen(+process.env.PORT,process.env.HOST);`,
};
for (const [name, body] of Object.entries(files)) await writeFile(join(source, name), body);
await exec("git", ["add", "."], { cwd: source });
await exec("git", ["-c", "user.name=Validation", "-c", "user.email=validation@localhost", "commit", "--no-gpg-sign", "-m", "Seed tooltip"], { cwd: source });
const baseSha = (await exec("git", ["rev-parse", "HEAD"], { cwd: source })).stdout.trim();
const selected = readConnection(connectionId);
const baseline = await buildIdentity(resolve(oldTree)), candidate = await buildIdentity(resolve(newTree));
const fixed = { material: baseSha, model: selected.modelId, thinking: "low" as const };
const identities = {
  baseline: { ...baseline, ...fixed, runtime: mode === "roles" ? candidate.runtime : baseline.runtime },
  candidate: { ...candidate, ...fixed },
};
assertPair(mode, identities.baseline, identities.candidate);
const order = first === "candidate" ? ["candidate", "baseline"] as const : ["baseline", "candidate"] as const;
await writeFile(join(output, "pair.json"), JSON.stringify({ mode, scenario, order, identities }, null, 2));
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());
for (const variant of order) {
  if (stop.signal.aborted) break;
  const root = join(output, variant);
  const tree = resolve(variant === "candidate" ? newTree : oldTree);
  const runtimeRoot = mode === "roles" ? resolve(newTree) : tree;
  const identity = identities[variant];
  await runTrial({ root, tree, runtimeRoot, source, identity, selected, stop, goal, todos: goal.criteria.slice(0, -1),
    design: thinking ? thinkingFixture.design : "保留 DOM 和点击交互，使用已有相对定位容器，提示使用绝对定位，left 为 0、top 为 100%。" });
}
