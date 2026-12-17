// Isolated fixture for the built CLI. Only ordinary production routes are used.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export async function startSkillsFixture(port: number) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "pidone-skills-production-")));
  const home = join(root, "home"), repo = join(root, "skills-demo");
  const url = `http://127.0.0.1:${port}`;
  let child: ReturnType<typeof spawn> | undefined;
  let exited: Promise<unknown> | undefined;
  const close = async () => {
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    await rm(root, { recursive: true, force: true });
  };
  const write = async (path: string, content: string) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, content); };
  const external = join(home, ".claude/skills/external-guide");
  const importDir = join(root, "directory-import");
  try {
    await write(join(external, "SKILL.md"), "---\nname: external-guide\ndescription: Read-only field guide.\n---\n\n# External field guide\n");
    await write(join(external, "references/notes.md"), "# External notes\n");
    await mkdir(join(home, ".agents/skills"), { recursive: true });
    await symlink(external, join(home, ".agents/skills/external-guide"), "junction");
    await write(join(importDir, "SKILL.md"), "---\nname: directory-import\ndescription: Imported from a real folder.\n---\n\n# Directory import\n");
    await write(join(importDir, "references/checklist.md"), "# Imported checklist\n");
    await write(join(repo, "openspec/config.yaml"), "schema: spec-driven\n");
    await write(join(repo, ".claude/skills/project-guide/SKILL.md"), "---\nname: project-guide\ndescription: Project-local guide.\n---\n\n# Project guide\n");
    execFileSync("git", ["init", "--initial-branch=main", repo]);
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "fixture"]);
    child = spawn(process.execPath, ["dist/server/cli.js", "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"], env: {
      ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"),
      XDG_CONFIG_HOME: join(home, ".config"), PI_CODING_AGENT_DIR: join(home, ".pi/agent"),
    } });
    exited = Promise.race([once(child, "exit"), once(child, "error")]).catch(() => {});
    let log = "";
    const remember = (chunk: Buffer) => { log = (log + chunk.toString()).slice(-4000); };
    child.stderr?.on("data", remember);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Built PiDone CLI did not start: ${log}`)), 8000);
      child!.stdout?.on("data", chunk => {
        remember(chunk);
        if (log.includes(`PiDone: ${url}`)) { clearTimeout(timer); resolve(); }
      });
      void exited!.then(() => { clearTimeout(timer); reject(new Error(`Built PiDone CLI exited: ${log}`)); });
    });
    const post = async (path: string, data: object) => {
      const response = await fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
      return response.json();
    };
    for (let i = 1; i <= 13; i++) {
      await post("/api/skills", { name: `field-guide-${String(i).padStart(2, "0")}`, description: "Delivery manual for sample projects." });
    }
    const skill = await post("/api/skills", { name: "field-guide-14", description: "Delivery manual for sample projects." });
    await post(`/api/skills/${skill.id}/files`, { path: "references/checklist.md", content: "# Release checklist\n\nReview the release notes before shipping.\n" });
    const { id } = await post("/api/projects", { path: repo });
    await post(`/api/projects/${id}/start`, {});
    return { url, id: id as string, skillId: skill.id as string, importDir, external, close };
  } catch (error) { await close(); throw error; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixture = await startSkillsFixture(Number(process.env.PORT ?? 4310));
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void fixture.close().then(() => process.exit(0)); });
  console.log(`Skills preview: ${fixture.url}/projects/${fixture.id} (settings → global → Skills)`);
}
