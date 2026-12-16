import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { efficiencyTasks, original, sourceCommit, type EfficiencyId } from "../../benchmarks/harness/efficiency.js";
import { hash, node, type PinnedCheck } from "./checkout.js";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const base = join(repo, "benchmarks/harness");
export async function pinEfficiency(id: EfficiencyId, path: string): Promise<PinnedCheck> {
  const script = (name: string) => readFile(join(base, name), "utf8");
  let code: string;
  if (id === "D01" || id === "D03" || id === "D05") {
    code = (await script("check-strategy.mjs")).replaceAll(original[id], id);
  } else if (id === "D06b") {
    code = await script("efficiency/archive.mjs");
  } else {
    const scenario = await script("efficiency/" + id + ".mjs");
    const { files } = efficiencyTasks[id];
    const locked = await Promise.all(protectedFiles(id).map(async name => {
      // Build the same host from the pinned object, never from a submitted checkout.
      const original = files[name] ?? (await node("git", ["show", sourceCommit + ":" + name], { cwd:repo })).stdout;
      const content = name === host(id) ? mount(id, original) : original;
      return [name, hash(content.replaceAll("\r\n","\n"))];
    }));
    code = (await script("efficiency/browser.mjs"))
      .replace("/* locked files */", () => JSON.stringify(locked))
      .replace("/* scenario */", () => scenario);
  }
  await writeFile(path, code, { mode:0o400, flag:"wx" });
  return { path, digest:hash(code) };
}

// Never copy the developer's checkout, settings, old plans, or fixture answers.
export async function projectSnapshot(project: string, id: "D02" | "D04b" | "D06b") {
  const archive = join(project, "input.tar");
  try {
    await node("git", ["archive", "--format=tar", "-o", archive, sourceCommit, "--",
      "src", "package.json", "pnpm-lock.yaml", "tsconfig.json", "vite.config.ts", "vitest.config.ts", "index.html",
      "scripts/copy-harness.mjs", "scripts/validation-process.ts", "scripts/https-preview-proxy.ts",
      "scripts/isolated-playwright.ts", "playwright.config.ts", "tests/browser", "tests/e2e-server.ts",
      "tests/e2e-ownership.ts", "tests/evolution-fixture.ts", "tests/project-server.ts", "tests/model-http.ts",
      "tests/monitor.test.ts", "tests/evolution-layout.test.ts", "tests/i18n.test.ts",
      "tests/task-elapsed-store.test.ts", "tests/helpers.ts", "tests/fakes.ts"], {cwd:repo});
    await node("tar", ["-xf",archive], {cwd:project});
  } finally { await rm(archive,{force:true}); }
  if (id === "D06b") return;
  const file = join(project, host(id));
  await writeFile(file, mount(id,await readFile(file,"utf8")));
}

type WebQuestion = "D02" | "D04b";
const host = (id: WebQuestion) => id === "D02" ? "src/web/main.tsx" : "src/web/components/delivery-review.tsx";
export function protectedFiles(id: WebQuestion) {
  return ["preview.html","preview.tsx","server.mjs",host(id),"index.html","package.json","pnpm-lock.yaml"];
}

function mount(id: WebQuestion, source: string) {
  const patched = id === "D02"
    ? 'import { Panel } from "./components/panel";\n' + source
      .replace('<div className="workspace">', '<Panel project={project.path} locale={locale==="en"?"en":"zh"} tasks={filtered} openTask={openBoardTask}>\n        <div className="workspace">')
      .replace("        </div>\n      </main>", "        </div>\n        </Panel>\n      </main>")
    : 'import { Panel } from "./panel";\n' + source.replace("return <TaskDeliveryReview key={props.task.id} {...props} />;",
      'const { locale } = useI18n();\n  return <Panel key={props.task.id} project={props.task.id} locale={locale==="en"?"en":"zh"} tasks={[props.task]} openTask={()=>{}}><TaskDeliveryReview {...props} /></Panel>;');
  if (!patched.includes("</Panel>")) throw Error("PiDone fixture mount missing");
  return patched;
}

export async function seedCommit(project: string) {
  const stamp = "2026-01-01T00:00:00Z";
  const env = { ...process.env, GIT_AUTHOR_DATE:stamp, GIT_COMMITTER_DATE:stamp };
  const git = async (...args: string[]) => (await node("git",args,{cwd:project,env})).stdout.trim();
  const tree = await git("write-tree");
  const sha = await git("-c","user.name=Benchmark","-c","user.email=benchmark@localhost","-c","commit.gpgsign=false",
    "commit-tree",tree,"-m","Seed benchmark task");
  await git("update-ref","HEAD",sha);
  return sha;
}
