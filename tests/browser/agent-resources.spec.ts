import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

async function reset(request: APIRequestContext) {
  await request.post("/__test/agent-resources/reset", { data: {} });
  await request.post("/__test/models/reset", { data: {} });
}
async function openSettings(page: Page) {
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  return page.getByRole("dialog", { name: "设置", exact: true });
}
async function evidence(page: Page, name: string) {
  const directory = join(process.cwd(), ".pidone", "agent-resources-ui-acceptance");
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, `${name}.png`), fullPage: true });
}
async function createSkill(request: APIRequestContext, name: string, description = "Test skill.") {
  const response = await request.post("/api/projects/P-000000000001/agent-resources/skills", { data: { name, description } });
  expect(response.ok()).toBe(true);
  return await response.json() as { id: string; selectionVersion: number };
}
async function addFile(request: APIRequestContext, id: string, path: string, content: string) {
  const response = await request.post(`/api/projects/P-000000000001/agent-resources/skills/${id}/files`, { data: { path, content } });
  expect(response.ok()).toBe(true);
  return await response.json() as { version: string };
}
async function directory(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "skill-import-"));
  const name = "imported-kit";
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, name, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return { root: join(root, name), files };
}

test.beforeEach(async ({ request }) => { await reset(request); });
test.afterEach(async ({ request }) => { await reset(request); });

test("imports a complete Skill folder and keeps new resources unassigned", async ({ page, request }) => {
  const source = await directory({
    "SKILL.md": "---\nname: imported-kit\ndescription: Imported design methods.\n---\n\n# Imported Kit\n",
    "references/nested/checklist.md": "# Nested checklist\n\nKeep relative paths.\n",
    "assets/logo.bin": "binary-placeholder",
  });
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByLabel("Skill 目录选择器").setInputFiles(source.root);
  const imported = dialog.locator(".ar-directory-name").filter({ hasText: "imported-kit" });
  await expect(dialog.getByRole("region", { name: "文件阅读区" })).toHaveCount(0);
  await imported.click();
  await dialog.getByRole("button", { name: "references", exact: true }).click();
  await dialog.getByRole("button", { name: "nested", exact: true }).click();
  await dialog.getByRole("button", { name: "打开 references/nested/checklist.md", exact: true }).click();
  await expect(dialog.getByText("Nested checklist", { exact: true })).toBeVisible();

  const library = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
  expect(library.skills).toHaveLength(1);
  expect(library.skills[0].roles).toEqual([]);
  expect(library.skills[0].sourceDirectory).toBe("imported-kit");

  await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dialog.getByText("未选择", { exact: true })).toHaveCount(3);

  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: "返回 Skills 列表" }).click();
  await dialog.getByRole("button", { name: "新建 Skill", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Skill 名称", exact: true }).fill("created-kit");
  await dialog.getByRole("textbox", { name: "Skill 描述", exact: true }).fill("Created through the library.");
  await dialog.getByRole("button", { name: "创建", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /created-kit/ }).first()).toBeVisible();
  const after = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
  expect(after.skills.map((skill: { name: string; roles: string[] }) => [skill.name, skill.roles]))
    .toEqual([["created-kit", []], ["imported-kit", []]]);
  await evidence(page, "skills-import");
});

test("keeps per-file drafts, saves one file and rejects a stale save", async ({ page, request }) => {
  const skill = await createSkill(request, "draft-kit");
  await addFile(request, skill.id, "references/one.md", "first saved");
  await addFile(request, skill.id, "references/two.md", "second saved");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.locator(".ar-directory-name").filter({ hasText: /draft-kit|collapsed-kit/ }).click();
  await dialog.getByRole("button", { name: "references", exact: true }).click();
  await dialog.getByRole("button", { name: "打开 references/one.md", exact: true }).click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  const first = dialog.getByRole("textbox", { name: "draft-kit/references/one.md 内容", exact: true });
  await first.fill("draft one");
  await dialog.getByRole("button", { name: "打开 references/two.md", exact: true }).click();
  const second = dialog.getByRole("textbox", { name: "draft-kit/references/two.md 内容", exact: true });
  await second.fill("draft two");
  await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await expect(second).toHaveValue("draft two");
  await dialog.getByRole("button", { name: "打开 references/one.md", exact: true }).click();
  await expect(first).toHaveValue("draft one");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByRole("region", { name: "文件阅读区" })).toContainText("draft one");
  await expect(first).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "编辑", exact: true })).toBeFocused();
  await expect(page.locator(".settings-toast")).toHaveText("");
  await dialog.getByRole("button", { name: "打开 references/two.md", exact: true }).click();
  await expect(second).toHaveValue("draft two");

  // A successful save elsewhere makes the remaining draft stale.
  const file = await (await request.get(`/api/projects/P-000000000001/agent-resources/skills/${skill.id}/file?path=${encodeURIComponent("references/two.md")}`)).json();
  await request.post(`/api/projects/P-000000000001/agent-resources/skills/${skill.id}/file`, {
    data: { path: "references/two.md", content: "newer value", expectedVersion: file.version },
  });
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.locator(".ar-editor-error")).toContainText("更新");
  await expect(second).toHaveValue("draft two");
  expect((await (await request.get(`/api/projects/P-000000000001/agent-resources/skills/${skill.id}/file?path=${encodeURIComponent("references/two.md")}`)).json()).content)
    .toBe("newer value");

  await dialog.getByRole("button", { name: "操作文件 references/two.md", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除文件", exact: true }).click();
  const dirtyConfirm = page.getByRole("dialog", { name: /删除文件「two.md」/ });
  await expect(dirtyConfirm.getByText("包含未保存的修改。", { exact: true })).toBeVisible();
  await dirtyConfirm.getByRole("button", { name: "取消", exact: true }).click();

  // Creation stays beside its owning folder.
  await dialog.getByRole("button", { name: "在 references 新建文件", exact: true }).click();
  const name = dialog.getByRole("textbox", { name: "新文件名称", exact: true });
  await name.fill("three.md");
  await name.press("Enter");
  await expect(dialog.getByRole("textbox", { name: "draft-kit/references/three.md 内容", exact: true })).toBeVisible();
  await expect(dialog.locator(".ar-file-editor").getByRole("button", { name: /新增文件/ })).toHaveCount(0);
});

test("file creation ignores IME Enter and repeat submits; slow save preserves newer input", async ({ page, request }) => {
  const skill = await createSkill(request, "async-kit");
  const endpoint = `/api/skills/${skill.id}`;
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^查看 async-kit/ }).click();
  await dialog.getByRole("button", { name: "在 async-kit 新建文件" }).click();
  const name = dialog.getByRole("textbox", { name: "新文件名称" });
  await name.fill("notes.md");
  let creates = 0;
  let releaseCreate!: () => void;
  const creating = new Promise<void>(resolve => { releaseCreate = resolve; });
  await page.route(`**${endpoint}/files`, async route => { creates += 1; await creating; await route.continue(); });
  await name.dispatchEvent("compositionstart");
  await name.press("Enter");
  await name.dispatchEvent("compositionend");
  try {
    expect(creates).toBe(0);
    await name.press("Enter");
    await expect(name).toHaveAttribute("readonly", "");
    await name.press("Enter");
    await name.press("Enter");
    await expect.poll(() => creates).toBe(1);
  } finally { releaseCreate(); }
  const content = dialog.getByRole("textbox", { name: "async-kit/notes.md 内容" });
  await expect(content).toBeFocused();
  await expect(page.locator(".settings-toast")).toHaveText("");
  await content.fill("submitted draft");
  const save = dialog.getByRole("button", { name: "保存", exact: true });
  let releaseSave!: () => void;
  const saving = new Promise<void>(resolve => { releaseSave = resolve; });
  let writes = 0;
  await page.route(`**${endpoint}/file`, async route => { writes += 1; await saving; await route.continue(); });
  try {
    await save.click();
    const pending = dialog.getByRole("button", { name: "保存中…", exact: true });
    await expect(pending).toBeFocused();
    await pending.press("Enter");
    await content.fill("typed during write");
    await expect.poll(() => writes).toBe(1);
  } finally { releaseSave(); }
  await expect(save).toBeEnabled();
  await expect(content).toBeFocused();
  await expect(content).toHaveValue("typed during write");
  expect((await (await request.get(`${endpoint}/file?path=notes.md`)).json()).content).toBe("submitted draft");
  await save.click();
  await expect(content).toHaveCount(0);
  expect((await (await request.get(`${endpoint}/file?path=notes.md`)).json()).content).toBe("typed during write");
  expect(writes).toBe(2);
});

test("creating beside collapsed rows preserves expansion and the current draft when cancelled", async ({ page, request }) => {
  const skill = await createSkill(request, "collapsed-kit");
  await addFile(request, skill.id, "references/one.md", "saved");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.locator(".ar-directory-name").filter({ hasText: /draft-kit|collapsed-kit/ }).click();
  await dialog.getByRole("button", { name: "references", exact: true }).click();
  await dialog.getByRole("button", { name: "打开 references/one.md", exact: true }).click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  const draft = dialog.getByRole("textbox", { name: "collapsed-kit/references/one.md 内容", exact: true });
  await draft.fill("unsaved draft");

  const folder = dialog.getByRole("button", { name: "references", exact: true });
  await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await dialog.getByRole("button", { name: "在 references 新建文件", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "新文件名称", exact: true })).toBeVisible();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByRole("button", { name: "打开 references/one.md", exact: true })).toBeHidden();
  await dialog.getByRole("button", { name: "取消新建文件", exact: true }).click();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(draft).toHaveValue("unsaved draft");

  await dialog.getByRole("button", { name: "在 collapsed-kit 新建文件", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "新文件名称", exact: true })).toBeVisible();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await dialog.getByRole("button", { name: "取消新建文件", exact: true }).click();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(draft).toHaveValue("unsaved draft");
});

test("configures role selections and instructions, then deletes with explicit impact", async ({ page, request }) => {
  const shared = await createSkill(request, "shared-kit");
  await createSkill(request, "other-kit");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dialog.getByText("Package", { exact: false })).toHaveCount(0);
  await expect(dialog.getByText("Worker 预设", { exact: false })).toHaveCount(0);
  const chooseWorkerSkills = dialog.getByRole("button", { name: "为 Worker 选择 Skills", exact: true });
  await chooseWorkerSkills.click();
  const selection = page.getByRole("dialog", { name: /Worker · Skills/ });
  const sharedCheckbox = selection.getByRole("checkbox", { name: "Worker 选择 shared-kit" });
  await sharedCheckbox.click();
  await expect(sharedCheckbox).toBeChecked();
  await expect(selection.getByText("已选 1", { exact: false })).toBeVisible();
  await selection.getByRole("button", { name: "完成", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "shared-kit", exact: true })).toBeVisible();
  await expect(dialog.getByText("所有 Worker 共用本项目的默认配置。", { exact: true })).toBeVisible();

  // Unselecting only removes the reference, never the project directory.
  const selectedSkill = dialog.getByRole("button", { name: "shared-kit", exact: true });
  await selectedSkill.click();
  const updateUrl = "**/api/projects/P-000000000001/agent-resources/roles/worker/skills";
  let releaseUpdate!: () => void;
  const pendingUpdate = new Promise<void>((resolve) => { releaseUpdate = resolve; });
  await page.route(updateUrl, async (route) => {
    await pendingUpdate;
    await route.continue();
  }, { times: 1 });
  const reopened = page.getByRole("dialog", { name: /Worker · Skills/ });
  try {
    const pendingCheckbox = reopened.getByRole("checkbox", { name: "Worker 选择 shared-kit" });
    await pendingCheckbox.click();
    // The shared selection is not committed until the server responds.
    await expect(pendingCheckbox).toBeChecked();
    await expect(reopened.getByText("已选 1", { exact: false })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(selectedSkill).toBeFocused();
    await expect(selectedSkill).toBeVisible();
  } finally {
    releaseUpdate();
  }
  await expect(selectedSkill).toHaveCount(0);
  await expect(chooseWorkerSkills).toBeFocused();
  expect((await (await request.get("/api/projects/P-000000000001/agent-resources")).json()).skills).toHaveLength(2);
  await dialog.getByRole("button", { name: "为 Worker 选择 Skills", exact: true }).click();
  const reselected = page.getByRole("dialog", { name: /Worker · Skills/ });
  const reselectedCheckbox = reselected.getByRole("checkbox", { name: "Worker 选择 shared-kit" });
  await reselectedCheckbox.click();
  await expect(reselectedCheckbox).toBeChecked();
  await reselected.getByRole("button", { name: "完成", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "shared-kit", exact: true })).toBeVisible();

  await dialog.getByRole("button", { name: "编辑 Worker 角色指令", exact: true }).click();
  const instruction = page.getByRole("dialog", { name: /Worker · 角色指令/ });
  await instruction.getByRole("button", { name: "编辑", exact: true }).click();
  await instruction.getByRole("textbox", { name: "Worker 角色指令", exact: true }).fill("WORKER_RULE");
  await instruction.getByRole("button", { name: "保存", exact: true }).click();
  await expect(instruction.getByText("WORKER_RULE", { exact: true })).toBeVisible();
  await expect(page.locator(".settings-toast")).toHaveText("");
  await instruction.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "Worker 角色指令已保存" })).toHaveCount(1);
  await expect(page.locator(".settings-toast")).toHaveText("Worker 角色指令已保存");
  await expect(dialog.getByRole("button", { name: "编辑 Worker 角色指令" })).toBeFocused();
  await expect(page.locator(".settings-toast")).toHaveText("", { timeout: 5000 });
  const roles = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
  expect(roles.roles.find((role: { role: string }) => role.role === "worker").instruction).toBe("WORKER_RULE");
  expect(roles.roles.find((role: { role: string }) => role.role === "main").instruction).toBe("");

  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^查看 shared-kit/ }).click();
  // Cancel deletion keeps the resource and its reference.
  await dialog.getByRole("button", { name: `操作 Skill shared-kit`, exact: true }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: /删除 Skill「shared-kit」/ });
  await expect(confirm.getByText(/Worker/)).toBeVisible();
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  expect((await (await request.get("/api/projects/P-000000000001/agent-resources")).json()).skills).toHaveLength(2);

  await dialog.getByRole("button", { name: `操作 Skill shared-kit`, exact: true }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  await confirm.getByRole("button", { name: "删除 Skill", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /^查看 shared-kit/ })).toHaveCount(0);
  await expect(page.locator(".settings-toast")).toHaveText("");
  const after = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
  expect(after.skills.map((skill: { name: string }) => skill.name)).toEqual(["other-kit"]);
  expect(after.roles.every((role: { skillIds: string[] }) => role.skillIds.length === 0)).toBe(true);
  await expect(dialog.locator(".ar-directory-name").filter({ hasText: "other-kit" })).toBeVisible();
  await evidence(page, "skill-deletion");
});

test("role instruction drafts survive switching roles and a rejected write", async ({ page, request }) => {
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  const open = async (role: string) => {
    await dialog.getByRole("button", { name: `编辑 ${role} 角色指令` }).click();
    const editor = page.getByRole("dialog", { name: `${role} · 角色指令` });
    await editor.getByRole("button", { name: "编辑", exact: true }).click();
    return { editor, text: editor.getByRole("textbox", { name: `${role} 角色指令` }) };
  };
  const main = await open("Main");
  await main.text.fill("Main only");
  await main.editor.getByRole("button", { name: "关闭", exact: true }).click();
  const worker = await open("Worker");
  await expect(worker.text).toHaveValue("");
  await worker.text.fill("Worker only");
  await page.route("**/api/projects/P-000000000001/agent-resources/roles/worker/instructions", route => route.fulfill({ status: 503, json: { message: "fixture write rejection" } }), { times: 1 });
  const save = worker.editor.getByRole("button", { name: "保存", exact: true });
  await save.click();
  await expect(worker.editor.getByRole("alert")).toContainText("fixture write rejection");
  await expect(worker.text).toHaveValue("Worker only");
  await expect(page.locator(".settings-toast")).toHaveText("");
  await worker.editor.getByRole("button", { name: "关闭", exact: true }).click();
  await expect((await open("Main")).text).toHaveValue("Main only");
  await main.editor.getByRole("button", { name: "关闭", exact: true }).click();
  await expect((await open("Worker")).text).toHaveValue("Worker only");
  await save.click();
  await expect(worker.editor.getByText("Worker only", { exact: true })).toBeVisible();
  await expect(page.locator(".settings-toast")).toHaveText("");
  const roles = (await (await request.get("/api/projects/P-000000000001/agent-resources")).json()).roles;
  expect(roles.find((role: { role: string }) => role.role === "worker").instruction).toBe("Worker only");
  expect(roles.find((role: { role: string }) => role.role === "main").instruction).toBe("");
});

test("role instruction close does not confirm an older save over a newer draft", async ({ page, request }) => {
  const settings = await openSettings(page);
  await settings.getByRole("button", { name: "项目设置", exact: true }).click();
  await settings.getByRole("tab", { name: "Agent", exact: true }).click();
  const opener = settings.getByRole("button", { name: "编辑 Worker 角色指令" });
  const editor = page.getByRole("dialog", { name: "Worker · 角色指令" });
  const edit = editor.getByRole("button", { name: "编辑", exact: true });
  const text = editor.getByRole("textbox", { name: "Worker 角色指令" });
  const save = editor.getByRole("button", { name: "保存", exact: true });
  const close = editor.getByRole("button", { name: "关闭", exact: true });
  const toast = page.locator(".settings-toast");
  const instructionApi = "/api/projects/P-000000000001/agent-resources/roles/worker/instructions";
  const readWorker = async () => {
    const response = await request.get("/api/projects/P-000000000001/agent-resources");
    return (await response.json()).roles.find((role: { role: string }) => role.role === "worker").instruction;
  };
  let confirmed = "";
  for (const scenario of ["edited", "rejected", "slow"]) {
    await opener.click();
    await edit.click();
    if (confirmed) await expect(text).toHaveValue("new draft: " + (scenario === "rejected" ? "edited" : "rejected"));
    confirmed = `confirmed: ${scenario}`;
    await text.fill(confirmed);
    if (scenario === "slow") {
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      await page.route(`**${instructionApi}`, async route => {
        const committed = await route.fetch();
        await gate;
        await route.fulfill({ response: committed });
      }, { times: 1 });
      try {
        await save.click();
        await expect(close).toBeDisabled();
        await text.fill(`new draft: ${scenario}`);
        await expect.poll(readWorker).toBe(confirmed);
      } finally { release(); }
      await expect(close).toBeEnabled();
      await expect(text).toBeFocused();
    } else {
      await save.click();
      await expect(editor.getByText(confirmed, { exact: true })).toBeVisible();
      await edit.click();
      await text.fill(`new draft: ${scenario}`);
      if (scenario === "rejected") {
        await page.route(`**${instructionApi}`, route => route.fulfill({ status: 503, json: { message: "latest write rejected" } }), { times: 1 });
        await save.click();
        await expect(editor.getByRole("alert")).toContainText("latest write rejected");
      }
    }
    await expect(text).toHaveValue(`new draft: ${scenario}`);
    await close.click();
    expect(await toast.textContent()).toBe("");
    await expect(opener).toBeFocused();
    expect(await readWorker()).toBe(confirmed);
  }
  await opener.click();
  await edit.click();
  await expect(text).toHaveValue("new draft: slow");
  await save.click();
  await expect(editor.getByText("new draft: slow", { exact: true })).toBeVisible();
  await close.click();
  await expect(settings.getByRole("status").filter({ hasText: "Worker 角色指令已保存" })).toHaveCount(1);
  expect(await readWorker()).toBe("new draft: slow");
});

test("reports unknown project references when deletion impact cannot be read", async ({ page, request }) => {
  await createSkill(request, "unknown-impact-kit");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^查看 unknown-impact-kit/ }).click();
  await expect(dialog.getByRole("button", { name: "操作 Skill unknown-impact-kit", exact: true })).toBeVisible();
  const projectReads: string[] = [];
  await page.route("**/api/projects/*/agent-resources", async route => {
    projectReads.push(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 500, json: { message: "impact unavailable" } });
  });
  await dialog.getByRole("button", { name: "操作 Skill unknown-impact-kit", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: /删除 Skill「unknown-impact-kit」/ });
  await expect(confirm.getByText("当前项目的角色引用暂时无法确认。", { exact: true })).toBeVisible();
  await expect(confirm.getByText(/当前项目的使用者：/)).toHaveCount(0);
  expect(projectReads).toEqual(["/api/projects/P-000000000001/agent-resources"]);
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
});

test("keeps Skills usable at 360px with directory return and keyboard menus", async ({ page, request }) => {
  const skill = await createSkill(request, "narrow-kit");
  await addFile(request, skill.id, "references/notes.md", "narrow content");
  await page.setViewportSize({ width: 360, height: 720 });
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  const directory = dialog.locator(".ar-directory-name").filter({ hasText: "narrow-kit" });
  await directory.click();
  await dialog.getByRole("button", { name: "references", exact: true }).click();
  await dialog.getByRole("button", { name: "打开 references/notes.md", exact: true }).click();
  await expect(dialog.getByText("narrow content", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "返回 Skills 列表", exact: true }).click();
  await expect(directory).toBeVisible();
  await expect(directory).toBeFocused();
  await page.keyboard.press("Enter");

  await dialog.getByRole("button", { name: "在 narrow-kit 新建文件", exact: true }).click();
  const name = dialog.getByRole("textbox", { name: "新文件名称", exact: true });
  await name.fill("references/created.md");
  await name.press("Enter");
  const created = dialog.getByRole("textbox", { name: "narrow-kit/references/created.md 内容", exact: true });
  await expect(created).toBeVisible();
  await created.fill("created on a narrow screen");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(created).toHaveCount(0);
  await expect(page.locator(".settings-toast")).toHaveText("");
  await dialog.getByRole("button", { name: "返回 Skills 列表", exact: true }).click();
  await expect(directory).toBeFocused();
  await page.keyboard.press("Enter");

  const menuButton = dialog.getByRole("button", { name: "操作 Skill narrow-kit", exact: true });
  await menuButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "删除 Skill", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "删除 Skill", exact: true })).toHaveCount(0);
  await expect(menuButton).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: /删除 Skill「narrow-kit」/ });
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(menuButton).toBeFocused();
  await expect(dialog.getByRole("region", { name: "文件阅读区" })).toBeVisible();
  expect((await (await request.get("/api/projects/P-000000000001/agent-resources")).json()).skills).toHaveLength(1);
  await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Main", exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "TaskLead", exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Worker", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("deletes files and folders, keeps failures explicit and continues after an empty library", async ({ page, request }) => {
  const skill = await createSkill(request, "delete-kit");
  await addFile(request, skill.id, "references/a.md", "a");
  await addFile(request, skill.id, "references/nested/b.md", "b");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.locator(".ar-directory-name").filter({ hasText: "delete-kit" }).click();
  await dialog.getByRole("button", { name: "references", exact: true }).click();
  await dialog.getByRole("button", { name: "nested", exact: true }).click();
  await dialog.getByRole("button", { name: "打开 references/a.md", exact: true }).click();
  await dialog.getByRole("button", { name: "操作文件 references/a.md", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除文件", exact: true }).click();
  const fileConfirm = page.getByRole("dialog", { name: /删除文件「a.md」/ });
  await fileConfirm.getByRole("button", { name: "删除文件", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "打开 references/a.md", exact: true })).toHaveCount(0);
  await expect(page.locator(".settings-toast")).toHaveText("");
  await expect(dialog.getByRole("button", { name: "打开 SKILL.md", exact: true })).toHaveAttribute("aria-pressed", "true");

  await dialog.getByRole("button", { name: "打开 references/nested/b.md", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "打开 references/nested/b.md", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "操作目录 references/nested", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除目录", exact: true }).click();
  const folderConfirm = page.getByRole("dialog", { name: /删除目录「nested」/ });
  await folderConfirm.getByRole("button", { name: "删除目录", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "打开 references/nested/b.md", exact: true })).toHaveCount(0);
  await expect(page.locator(".settings-toast")).toHaveText("");
  await expect(dialog.getByRole("button", { name: "打开 SKILL.md", exact: true })).toHaveAttribute("aria-pressed", "true");
  const files = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
  expect(files.skills[0].fileCount).toBe(1);

  // A failed delete stays visible and is never retried automatically.
  let attempts = 0;
  await page.route("**/api/skills/*/delete-skill", async (route) => {
    attempts += 1;
    await route.fulfill({ status: 409, json: { code: "RESOURCE_VERSION_CONFLICT", message: "模拟删除被拒绝" } });
  });
  await dialog.getByRole("button", { name: "操作 Skill delete-kit", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  await page.getByRole("dialog", { name: /删除 Skill「delete-kit」/ })
    .getByRole("button", { name: "删除 Skill", exact: true }).click();
  await expect(dialog.locator(".ar-editor-error")).toContainText("模拟删除被拒绝");
  await page.waitForTimeout(500);
  expect(attempts).toBe(1);
  expect((await (await request.get("/api/projects/P-000000000001/agent-resources")).json()).skills).toHaveLength(1);
  await page.unroute("**/api/skills/*/delete-skill");

  await dialog.getByRole("button", { name: "操作 Skill delete-kit", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  await page.getByRole("dialog", { name: /删除 Skill「delete-kit」/ })
    .getByRole("button", { name: "删除 Skill", exact: true }).click();
  await expect(dialog.getByText("全局库中还没有 Skills", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "新建 Skill", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "选择 Skill 目录导入", exact: true })).toBeVisible();
});


test("rechecks an unconfirmed deletion without retrying or claiming cleanup", async ({ page, request }) => {
  const skill = await createSkill(request, "ambiguous-kit");
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^查看 ambiguous-kit/ }).click();
  let attempts = 0;
  await page.route(`**/api/skills/${skill.id}/delete-skill`, async route => {
    attempts += 1;
    const response = await route.fetch();
    expect((await response.json()).committed).toBe(true);
    await route.abort("failed");
  });
  await dialog.getByRole("button", { name: "操作 Skill ambiguous-kit" }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  await page.getByRole("dialog", { name: /删除 Skill「ambiguous-kit」/ }).getByRole("button", { name: "删除 Skill", exact: true }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: "无法确认删除是否已提交" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^查看 ambiguous-kit/ })).toHaveCount(0);
  await expect(dialog.locator(".ar-cleanup-warning")).toHaveCount(0);
  await expect(page.locator(".settings-toast")).toHaveText("");
  expect((await (await request.get("/api/skills")).json()).skills).toEqual([]);
  expect(attempts).toBe(1);
});

test("committed cleanup warnings survive failed rereads and later saves", async ({ page, request }, info) => {
  const skill = await createSkill(request, "cleanup-kit");
  await addFile(request, skill.id, "references/trash/notes.md", "removed folder");
  await addFile(request, skill.id, "references/discard.md", "removed file");
  await addFile(request, skill.id, "references/keep.md", "saved file");
  const endpoint = `/api/skills/${skill.id}`;
  const dialog = await openSettings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^查看 cleanup-kit/ }).click();
  await dialog.getByRole("button", { name: "references", exact: true }).click();
  await dialog.getByRole("button", { name: "打开 references/keep.md", exact: true }).click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  const keep = dialog.getByRole("textbox", { name: "cleanup-kit/references/keep.md 内容" });
  await keep.fill("unrelated draft");
  let attempts = 0;
  let failRead = false;
  await page.route(`**${endpoint}`, async route => {
    if (failRead) await route.fulfill({ status: 503, json: { message: "tree reread diagnostic" } });
    else await route.continue();
  });
  await page.route(`**${endpoint}/delete`, async route => {
    attempts += 1;
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    const committed = await response.json();
    expect(committed.committed).toBe(true);
    failRead = true;
    const diagnostic = route.request().postDataJSON().path.endsWith("trash") ? "fixture cleanup diagnostic" : undefined;
    await route.fulfill({ response, json: { ...committed, cleanup: { ok: false, message: diagnostic } } });
  });
  const remove = async (label: string, action: string, title: string) => {
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: title, exact: true });
    await confirmation.getByRole("button", { name: action, exact: true }).click();
    await expect(confirmation).toHaveCount(0);
  };
  await remove("操作文件 references/discard.md", "删除文件", "删除文件「discard.md」？");
  const warnings = dialog.locator(".ar-cleanup-warning");
  await expect(warnings).toHaveCount(1);
  await expect(warnings.first().getByRole("alert")).toHaveText("「cleanup-kit/references/discard.md」已从 Skills 中删除，但磁盘清理未完成。");
  await expect(dialog.getByRole("alert").filter({ hasText: "tree reread diagnostic" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "打开 references/discard.md", exact: true })).toHaveCount(0);
  expect((await request.get(`${endpoint}/file?path=references/discard.md`)).status()).toBe(404);
  await expect(keep).toHaveValue("unrelated draft");
  failRead = false;
  await dialog.getByRole("button", { name: "重新读取", exact: true }).click();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(keep).toHaveCount(0);
  await expect(dialog.getByRole("region", { name: "文件阅读区" })).toContainText("unrelated draft");
  await remove("操作目录 references/trash", "删除目录", "删除目录「trash」？");
  await expect(warnings).toHaveCount(2);
  await expect(warnings.last().getByRole("alert")).toContainText("fixture cleanup diagnostic");
  expect((await request.get(`${endpoint}/file?path=references/trash/notes.md`)).status()).toBe(404);
  await expect(warnings.first()).toBeVisible();
  await expect(page.locator(".settings-toast")).toHaveText("");
  expect(attempts).toBe(2);
  await dialog.getByRole("button", { name: "关闭「cleanup-kit/references/discard.md」的清理警告" }).click();
  await expect(warnings).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "返回 Skills 列表" })).toBeFocused();
  await page.screenshot({ path: info.outputPath("skill-cleanup-folder.png") });
});

test("last Skill stays removed when cleanup has no diagnostic and the list reread fails", async ({ page, request }, info) => {
  const skill = await createSkill(request, "last-cleanup-kit");
  await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByRole("button", { name: "Global settings", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^View last-cleanup-kit/ }).click();
  let failRead = false;
  const libraryUrl = "**/api/projects/P-000000000001/agent-resources";
  await page.route(libraryUrl, route => failRead ? route.fulfill({ status: 503, json: { message: "library reread diagnostic" } }) : route.continue());
  let attempts = 0;
  await page.route(`**/api/skills/${skill.id}/delete-skill`, async route => {
    attempts += 1;
    const response = await route.fetch();
    expect((await response.json()).committed).toBe(true);
    failRead = true;
    await route.fulfill({ response, json: { committed: true, cleanup: { ok: false } } });
  });
  await dialog.getByRole("button", { name: "Actions for Skill last-cleanup-kit" }).click();
  await page.getByRole("menuitem", { name: "Delete Skill", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: /Delete Skill.*last-cleanup-kit/ });
  await confirmation.getByRole("button", { name: "Delete Skill", exact: true }).click();
  const warning = dialog.locator(".ar-cleanup-warning");
  await expect(warning.getByRole("alert")).toHaveText("last-cleanup-kit was removed from Skills, but disk cleanup did not finish.");
  await expect(dialog.getByRole("alert").filter({ hasText: "library reread diagnostic" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^View last-cleanup-kit/ })).toHaveCount(0);
  const empty = dialog.getByText("No global Skills yet", { exact: true });
  await expect(empty).toHaveCount(0);
  await expect(dialog.getByText("0 Skills", { exact: true })).toHaveCount(0);
  expect((await (await request.get("/api/skills")).json()).skills).toEqual([]);
  await page.waitForTimeout(3400);
  await expect(warning).toBeVisible();
  failRead = false;
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: "library reread diagnostic" })).toHaveCount(0);
  await expect(empty).toBeVisible();
  await expect(warning).toBeVisible();
  await expect(page.locator(".settings-toast")).toHaveText("");
  await page.screenshot({ path: info.outputPath("last-skill-cleanup.png") });
  await dialog.getByRole("button", { name: "Dismiss cleanup warning for last-cleanup-kit" }).click();
  await expect(warning).toHaveCount(0);
  expect(attempts).toBe(1);
});

test("localizes Skills and Agent controls in English without losing drafts", async ({ page, request }) => {
  await createSkill(request, "english-kit", "Original description");
  await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByRole("button", { name: "Global settings", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Manage global loading", exact: true })).toBeVisible();
  await dialog.locator(".ar-directory-name").filter({ hasText: "english-kit" }).click();
  await dialog.getByRole("button", { name: "Open SKILL.md", exact: true }).click();
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  const draft = dialog.getByRole("textbox", { name: "english-kit/SKILL.md content" });
  await draft.fill("Untranslated draft");
  await dialog.getByRole("button", { name: "Project settings", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  await dialog.getByRole("button", { name: "Select Skills for Worker" }).click();
  const selection = page.getByRole("dialog", { name: /Worker · Skills/ });
  const englishCheckbox = selection.getByRole("checkbox", { name: "Worker select english-kit" });
  await englishCheckbox.click();
  await expect(englishCheckbox).toBeChecked();
  await expect(selection.getByText("Selected: 1")).toBeVisible();
  await selection.getByRole("button", { name: "View english-kit" }).click();
  await expect(selection.getByRole("region", { name: "File reading area" })).toBeVisible();
  await expect(selection.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(selection).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Global settings", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await expect(draft).toHaveValue("Untranslated draft");
  await page.route("**/api/skills/*/file", async (route) => {
    if (route.request().method() === "POST")
      await route.fulfill({ status: 500, json: { message: "raw diagnostic" } });
    else await route.continue();
  });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.locator(".ar-editor-error")).toContainText("Operation failed: raw diagnostic");
});

for (const width of [1280, 360]) {
  test(`import preserves current draft and reports failure at ${width}px`, async ({ page, request }) => {
    const skill = await createSkill(request, "existing-kit");
    await addFile(request, skill.id, "references/notes.md", "saved");
    const source = await directory({ "SKILL.md": "---\nname: imported-kit\ndescription: Imported.\n---\n\n# Import\n" });
    await page.setViewportSize({ width, height: 720 });
    const dialog = await openSettings(page);
    await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
    const row = dialog.locator(".ar-directory-name").filter({ hasText: "existing-kit" });
    await expect(row).toBeVisible();
    await expect(dialog.getByRole("region", { name: "文件阅读区" })).toHaveCount(0);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/skills/import", async route => { await pending; await route.continue(); }, { times: 1 });
    await dialog.getByLabel("Skill 目录选择器").setInputFiles(source.root);
    const folder = dialog.getByRole("button", { name: "references", exact: true });
    const draft = dialog.getByRole("textbox", { name: "existing-kit/references/notes.md 内容" });
    try {
      await row.click();
      await folder.click();
      await dialog.getByRole("button", { name: "打开 references/notes.md" }).click();
      await dialog.getByRole("button", { name: "编辑", exact: true }).click();
      await draft.fill("unsaved");
    } finally { release(); }
    await expect(dialog.getByRole("status").filter({ hasText: "imported-kit 已导入，未分配给角色。" })).toHaveCount(1);
    await expect(folder).toHaveAttribute("aria-expanded", "true");
    await expect(draft).toHaveValue("unsaved");
    await page.route("**/api/skills/import", route => route.fulfill({ status: 500, json: { message: "import failed diagnostic" } }));
    await dialog.getByLabel("Skill 目录选择器").setInputFiles(source.root);
    await expect(dialog.locator(".ar-import-error")).toContainText("import failed diagnostic");
    await expect(page.locator(".settings-toast")).toHaveText("", { timeout: 5000 });
    await expect(draft).toHaveValue("unsaved");
    await dialog.getByRole("button", { name: "返回 Skills 列表" }).click();
    await expect(dialog.getByRole("button", { name: /^查看 imported-kit/ })).toBeVisible();
    expect((await (await request.get("/api/projects/P-000000000001/agent-resources")).json()).skills).toHaveLength(2);
  });

  test(`role selection reads inline and returns at ${width}px`, async ({ page, request }) => {
    const skill = await createSkill(request, "read-kit");
    await addFile(request, skill.id, "references/notes.md", "supporting content");
    await page.setViewportSize({ width, height: 720 });
    const dialog = await openSettings(page);
    await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
    const opener = dialog.getByRole("button", { name: "为 Worker 选择 Skills" });
    await opener.click();
    const selection = page.getByRole("dialog", { name: /Worker · Skills/ });
    const search = selection.getByRole("textbox", { name: "搜索可选 Skills" });
    await search.fill("read-kit");
    const checkbox = selection.getByRole("checkbox", { name: "Worker 选择 read-kit" });
    await checkbox.click();
    await expect(checkbox).toBeChecked();
    const view = selection.getByRole("button", { name: "查看 read-kit" });
    const reader = selection.getByRole("region", { name: "文件阅读区" });
    if (width > 700) await expect(reader.getByText("选择一个 Skill 查看文件。" )).toBeVisible();
    await view.click();
    await expect(selection.getByRole("dialog")).toHaveCount(0);
    await expect(reader.getByText("SKILL.md", { exact: true }).first()).toBeVisible();
    await reader.getByRole("button", { name: "references", exact: true }).click();
    await reader.getByRole("button", { name: "打开 references/notes.md" }).click();
    await expect(reader.getByText("supporting content")).toBeVisible();
    if (width === 360) await page.keyboard.press("Escape");
    else await reader.getByRole("button", { name: "返回选择" }).first().click();
    await expect(view).toBeFocused();
    await expect(search).toHaveValue("read-kit");
    await expect(checkbox).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(selection).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test(`role selection preserves scroll position on return at ${width}px`, async ({ page, request }) => {
    for (let i = 0; i < 15; i++) await createSkill(request, `scroll-choice-${String(i).padStart(2, "0")}`);
    await page.setViewportSize({ width, height: 720 });
    const dialog = await openSettings(page);
    await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
    await dialog.getByRole("button", { name: "为 Worker 选择 Skills" }).click();
    const selection = page.getByRole("dialog", { name: /Worker · Skills/ });
    const search = selection.getByRole("textbox", { name: "搜索可选 Skills" });
    await search.fill("scroll-choice");
    const list = selection.locator(".ar-selection-list");
    const view = selection.getByRole("button", { name: "查看 scroll-choice-12" });
    await view.scrollIntoViewIfNeeded();
    const before = await list.evaluate(el => el.scrollTop);
    expect(before).toBeGreaterThan(0);
    await view.click();
    await selection.getByRole("button", { name: "返回选择" }).first().click();
    await expect(view).toBeFocused();
    expect(await list.evaluate(el => el.scrollTop)).toBe(before);
    await expect(search).toHaveValue("scroll-choice");
  });

  test(`failed inline read can return at ${width}px`, async ({ page, request }) => {
    const skill = await createSkill(request, "missing-kit");
    await page.setViewportSize({ width, height: 720 });
    const dialog = await openSettings(page);
    await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
    await dialog.getByRole("button", { name: "为 Worker 选择 Skills" }).click();
    const selection = page.getByRole("dialog", { name: /Worker · Skills/ });
    await page.route(`**/api/projects/P-000000000001/agent-resources/skills/${skill.id}/file?**`, route => route.fulfill({ status: 500, json: { message: "read failed" } }));
    const view = selection.getByRole("button", { name: "查看 missing-kit" });
    await view.click();
    await expect(selection.getByRole("alert")).toContainText("read failed");
    await selection.getByRole("button", { name: "返回选择" }).first().click();
    await expect(view).toBeFocused();
    await expect(selection).toBeVisible();
  });
}

for (const width of [1280, 360]) {
  for (const language of ["zh", "en"] as const) {
    test(`Skill tree menus and folding at ${width}px (${language})`, async ({ page, request }) => {
      const skill = await createSkill(request, "geometry-kit");
      await addFile(request, skill.id, "references/notes.md", "saved");
      await addFile(request, skill.id, "examples/demo.md", "demo");
      await page.setViewportSize({ width, height: 720 });
      if (language === "en") await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
      await page.goto("/projects/P-000000000001");
      await page.getByRole("button", { name: language === "zh" ? "设置" : "Settings", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: language === "zh" ? "设置" : "Settings", exact: true });
      await dialog.getByRole("button", { name: language === "zh" ? "全局设置" : "Global settings", exact: true }).click();
      await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
      const skillRow = dialog.locator(".ar-directory-name").filter({ hasText: "geometry-kit" });
      const folder = dialog.getByRole("button", { name: "references", exact: true });
      await expect(folder).toHaveCount(0);
      await skillRow.press("Enter");
      await expect(folder).toHaveAttribute("aria-expanded", "false");
      await folder.click();
      await expect(dialog.getByRole("button", { name: "examples", exact: true })).toBeVisible();
      const openFile = dialog.getByRole("button", { name: language === "zh" ? "打开 references/notes.md" : "Open references/notes.md", exact: true });
      await openFile.click();
      await dialog.getByRole("button", { name: language === "zh" ? "编辑" : "Edit", exact: true }).click();
      const editor = dialog.locator("textarea.ar-body-input");
      await editor.fill("unsaved draft");
      await folder.press("Enter");
      await expect(folder).toHaveAttribute("aria-expanded", "false");
      await expect(openFile).toHaveCount(0);
      await expect(editor).toHaveValue("unsaved draft");
      await folder.click();
      await expect(openFile).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(skillRow).toBeFocused();
      await page.keyboard.press("Space");
      await expect(dialog.locator(".ar-file-path")).toHaveText("SKILL.md");
      await expect(folder).toHaveAttribute("aria-expanded", "true");
      await openFile.click();
      await expect(editor).toHaveValue("unsaved draft");
      await expect(dialog.getByRole("button", { name: language === "zh" ? "操作文件 SKILL.md" : "Actions for file SKILL.md", exact: true })).toHaveCount(0);
      const names = language === "zh"
        ? ["操作 Skill geometry-kit", "操作目录 references", "操作文件 references/notes.md"]
        : ["Actions for Skill geometry-kit", "Actions for directory references", "Actions for file references/notes.md"];
      for (const name of names) {
        const trigger = page.locator(`[data-skill-menu-trigger][aria-label="${name}"]`);
        await trigger.click();
        const menu = page.locator("[data-skill-menu]");
        await expect(menu).toBeVisible();
        const a = (await trigger.boundingBox())!;
        const b = (await menu.boundingBox())!;
        expect(Math.abs(a.x + a.width - b.x - b.width)).toBeLessThanOrEqual(2);
        expect(Math.min(Math.abs(b.y - (a.y + a.height)), Math.abs(a.y - (b.y + b.height)))).toBeLessThanOrEqual(6);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await expect(skillRow).toBeHidden();
        await expect(folder).toHaveAttribute("aria-expanded", "true");
      }
      const add = dialog.getByRole("button", { name: language === "zh" ? "在 references 新建文件" : "Create file in references", exact: true });
      await add.click();
      await expect(folder).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
    });
  }
}

for (const width of [1280, 360]) {
  test(`Skill menu follows scrolling in a short viewport at ${width}px`, async ({ page, request }) => {
    const skill = await createSkill(request, "scroll-kit");
    for (let i = 0; i < 20; i++) await addFile(request, skill.id, `references/${String(i).padStart(2, "0")}.md`, "test");
    await page.setViewportSize({ width, height: 400 });
    const dialog = await openSettings(page);
    await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
    await dialog.locator(".ar-directory-name").filter({ hasText: /scroll-kit|flip-kit/ }).click();
    await dialog.getByRole("button", { name: "references", exact: true }).click();
    const trigger = page.locator('[data-skill-menu-trigger][aria-label="操作文件 references/19.md"]');
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const menu = page.locator("[data-skill-menu]");
    await expect(menu).toBeVisible();
    const check = async () => {
      const a = (await trigger.boundingBox())!;
      const b = (await menu.boundingBox())!;
      expect(Math.abs(a.x + a.width - b.x - b.width)).toBeLessThanOrEqual(2);
      expect(Math.min(Math.abs(b.y - a.y - a.height), Math.abs(a.y - b.y - b.height))).toBeLessThanOrEqual(6);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height).toBeLessThanOrEqual(400);
    };
    await check();
    await page.locator(".ar-reader-tree").evaluate(el => { el.scrollTop -= 20; });
    await expect.poll(async () => {
      const a = await trigger.boundingBox(); const b = await menu.boundingBox();
      return a && b ? Math.min(Math.abs(b.y - a.y - a.height), Math.abs(a.y - b.y - b.height)) : 999;
    }).toBeLessThanOrEqual(6);
    await check();
  });

  test(`Skill menu flips above its trigger when bottom space is insufficient at ${width}px`, async ({ page, request }) => {
    const skill = await createSkill(request, "flip-kit");
    for (let i = 0; i < 20; i++) await addFile(request, skill.id, `references/${String(i).padStart(2, "0")}.md`, "test");
    const height = width === 360 ? 192 : 200;
    await page.setViewportSize({ width, height });
    const dialog = await openSettings(page);
    await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
    await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
    await dialog.locator(".ar-directory-name").filter({ hasText: /scroll-kit|flip-kit/ }).click();
    await dialog.getByRole("button", { name: "references", exact: true }).click();
    const trigger = page.locator('[data-skill-menu-trigger][aria-label="操作文件 references/19.md"]');
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    const menu = page.locator("[data-skill-menu]");
    await expect(menu).toBeVisible();
    const a = (await trigger.boundingBox())!;
    const b = (await menu.boundingBox())!;
    // The menu and its gap cannot fit below while respecting the viewport collision padding.
    expect(height - 12 - (a.y + a.height)).toBeLessThan(b.height + 4);
    expect(b.y + b.height).toBeLessThanOrEqual(a.y);
    expect(a.y - (b.y + b.height)).toBeLessThanOrEqual(6);
    expect(Math.abs(a.x + a.width - b.x - b.width)).toBeLessThanOrEqual(2);
    expect(b.y).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}


test("resource menu pointer and keyboard timing", async ({ page, request }) => {
  await createSkill(request, "timing-kit");
  await page.route("**/api/projects/P-000000000001/tasklead/settings", route => route.fulfill({ json: { thinkingLevel: "high", effectiveThinkingLevel: "high", availableThinkingLevels: ["off", "high"], model: {}, reason: null } }));
  const dialog = await openSettings(page);
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  await dialog.locator('[data-action="open-thinking"]').click();
  const thinking = page.locator('.ar-thinking-menu');
  const check = async (menu: typeof thinking, itemSelector: string) => {
    const item = menu.locator(itemSelector).first();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(220);
    await page.keyboard.press("Tab");
    const before = await item.evaluate(el => getComputedStyle(el).backgroundColor);
    const box = (await item.boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + box.height / 2);
    await page.waitForTimeout(65);
    const sample = await item.evaluate(el => ({ focus: el.matches(":focus-visible"), duration: getComputedStyle(el).transitionDuration, color: getComputedStyle(el).backgroundColor }));
    await page.waitForTimeout(200);
    const after = await item.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(sample.focus).toBe(true);
    expect(sample.duration).toContain("0.18s");
    expect(sample.color).not.toBe(before);
    expect(sample.color).not.toBe(after);
    await page.mouse.move(5, 5);
    expect(await item.evaluate(el => getComputedStyle(el).transitionDuration)).toContain("0.14s");
    await item.hover();
    await page.keyboard.press("ArrowDown");
    const focused = menu.locator(':focus-visible');
    await expect(focused).toHaveCount(1);
    expect(await focused.evaluate(el => ({ duration: getComputedStyle(el).transitionDuration, mode: el.closest('[role=menu]')?.getAttribute('data-input-mode') }))).toEqual({ duration: "0s", mode: "keyboard" });
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  };
  await check(thinking, '[data-level="off"]');
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  await dialog.getByRole("button", { name: /^查看 timing-kit/ }).click();
  await dialog.getByRole("button", { name: "操作 Skill timing-kit", exact: true }).click();
  await check(page.locator('.ar-context-menu'), '[role="menuitem"]');
});
