import { test, expect, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ExecutionCandidates, ExecutionPreset, ExecutionTeam } from "../../src/shared/execution-presets";

interface Project { id: string; taskId: string; taskTitle: string; emptyId: string; repo: string; local: string; localId: string }
interface Fixture { projects: [Project, Project]; leadModelId: string; workerModelId: string; shared: { id: string; name: string } }
const projectPath = (project: Project) => `/api/projects/${project.id}`;
const teamPath = (project: Project, taskId = project.taskId) => `${projectPath(project)}/tasks/${taskId}/execution-team`;
const presetPath = (project: Project) => `${projectPath(project)}/execution-presets`;
const picker = (page: Page) => page.locator("dialog.ep-task-picker");
const trigger = (page: Page) => page.locator('[data-task-execution-team="trigger"]');
const selection = (page: Page) => picker(page).locator('.ep-plan-choice[aria-pressed="true"]');
const byPlan = (page: Page, name: string) => picker(page).locator(".ep-plan-choice").filter({ has: page.getByText(name, { exact: true }) });
const saved = async (request: APIRequestContext, project: Project, taskId?: string) => {
  const response = await request.get(teamPath(project, taskId));
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json() as { team: ExecutionTeam | null }).team;
};
const list = async (request: APIRequestContext, project: Project) => (await (await request.get(presetPath(project))).json() as { presets: ExecutionPreset[] }).presets;
const setup = async (request: APIRequestContext): Promise<Fixture> => {
  const response = await request.post("/__test/execution-handoff", { data: { taskTeam: true } });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
};
const copy = {
  en: { team: "Team", board: "Task board", evolution: "Task evolution", switch: "Switch execution preset", open: "Execution preset", inherited: "Inherits project configuration", current: "Current configuration", browse: "View the selected team’s models and Skills", apply: "Apply to this task", adjust: "Adjust team for this task", search: "Search Skills, servers or tools", next: "Next members", filter: "Filter execution members", restore: "Restore configuration before editing", back: "Back to presets, keep this selection", adjusted: "My adjustments", defaults: "Default configuration", undo: "Undo switch and restore adjustments", success: "Updated Models and Skills. They apply to TaskLead’s next call when idle", worker: "Worker model" },
  "zh-CN": { team: "团队", board: "任务看板", evolution: "任务演进", switch: "切换执行方案", open: "执行方案", inherited: "沿用项目配置", current: "当前配置", browse: "查看所选团队的模型和 Skills", apply: "应用到本任务", adjust: "调整本次执行团队", search: "搜索 Skills、服务器或工具", next: "下一组成员", filter: "筛选执行成员", restore: "恢复调整前的配置", back: "返回方案列表，保留选择", adjusted: "本次调整", defaults: "默认配置", undo: "撤销切换，找回本次调整", success: "本任务的模型与 Skills 已更新", worker: "Worker 模型" },
} as const;
type Language = keyof typeof copy;
const button = (page: Page, name: string) => picker(page).getByRole("button", { name, exact: true });
async function openTeam(page: Page, project: Project, language: Language, width = 1440, entry: "board" | "evolution" | "direct" = "board", taskId = project.taskId) {
  await page.addInitScript(locale => { localStorage.setItem("pidone.language", locale); }, language);
  await page.setViewportSize({ width, height: width === 360 ? 740 : 900 });
  await page.goto(`/projects/${project.id}${entry === "direct" ? `?task=${taskId}` : ""}`);
  if (entry !== "direct") {
    await page.getByRole("navigation", { name: language === "en" ? "Workspace navigation" : "工作区导航" }).getByRole("button", { name: copy[language][entry], exact: true }).click();
    await page.locator(`${entry === "board" ? ".task-card" : ".evolution-task"}[data-task-id="${taskId}"]`).click();
  }
  const details = page.locator(".task-details-sheet");
  await details.getByRole("tab", { name: copy[language].team, exact: true }).click();
  return details;
}
async function selectModel(element: Locator, name: string, connection: string) {
  const select = element.getByRole("combobox", { name, exact: true });
  const option = select.locator("option").filter({ hasText: connection.slice(3) });
  await select.selectOption((await option.getAttribute("value"))!);
}

async function capture(page: Page, info: TestInfo, file: string) {
  const output = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
  if (output) await mkdir(output, { recursive: true });
  await page.screenshot({ path: output ? join(output, file) : info.outputPath(file), animations: "disabled" });
}

for (const [language, width, entry] of [["zh-CN", 1440, "board"], ["en", 1440, "evolution"], ["en", 360, "board"], ["zh-CN", 360, "board"]] as const) {
  test(`task preset surface ${language} ${width}px via ${entry}: inspect, adjust, restore, undo, cancel and apply`, async ({ page, request }, info) => {
    const fixture = await setup(request);
    const project = fixture.projects[0];
    const words = copy[language];
    const reads: string[] = [], writes: unknown[] = [];
    page.on("request", req => {
      if (req.url().endsWith(teamPath(project))) (req.method() === "POST" ? writes.push(req.postDataJSON()) : reads.push(req.url()));
    });
    const detail = await openTeam(page, project, language, width, entry);
    const roster = detail.locator(".task-team-roster");
    const filter = detail.getByRole("combobox", { name: words.filter });
    await filter.selectOption(`${project.taskId}-member-1`);
    await detail.getByRole("button", { name: words.next, exact: true }).click();
    await expect.poll(() => roster.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await expect(detail.getByRole("button", { name: words.next, exact: true })).toBeDisabled();
    const rosterTop = await roster.evaluate(node => node.scrollTop);
    const stream = detail.locator(".team-log .log-stream");
    await expect(stream.locator(".log-entry").first()).toBeVisible();
    await stream.hover();
    await page.mouse.wheel(0, -200);
    await expect(detail.locator(".task-team-log-heading button").last()).toBeVisible();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const logAnchor = await stream.locator(".log-entry").first().getAttribute("data-key");
    if (width > 360) {
      await stream.locator(".task-team-log-open").first().click();
      await expect(detail.locator(".task-team-reader")).toBeVisible();
    }
    const reader = detail.locator(".task-team-reader-scroll");
    if (width > 360) await reader.evaluate(node => { node.scrollTop = 180; });
    const readTop = width > 360 ? await reader.evaluate(node => node.scrollTop) : null;
    expect(reads).toHaveLength(0);
    expect(await saved(request, project)).toBeNull();
    await expect(trigger(page)).toHaveAccessibleName(words.switch);
    await expect(trigger(page).locator("svg")).toHaveCount(1);
    await trigger(page).hover();
    await expect(trigger(page).locator(".ep-tooltip")).toBeVisible();
    // Enter from the keyboard, with the same hint as on hover.
    await trigger(page).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(trigger(page)).toBeFocused();
    await expect(trigger(page)).toHaveCSS("outline-width", "2px");
    await expect(trigger(page).locator(".ep-tooltip")).toBeVisible();
    await page.keyboard.press("Enter");
    const popover = picker(page);
    await expect(popover).toHaveAccessibleName(words.open);
    await expect(selection(page)).toContainText(words.inherited);
    await expect(selection(page)).toBeFocused();
    await expect(button(page, words.apply)).toBeDisabled();
    await expect(button(page, words.apply)).toBeInViewport();
    await button(page, words.browse).click();
    await expect(popover.locator(".ep-task-skills")).toContainText(project.local);
    await expect(popover.locator(".ep-task-skills")).toContainText(fixture.shared.name);
    await capture(page, info, `team-${language}-${width}-preview.png`);

    await button(page, words.adjust).click();
    const nativeSelect = popover.getByRole("combobox", { name: words.worker });
    if (await nativeSelect.evaluate(() => CSS.supports("selector(select:open)") && CSS.supports("appearance: base-select"))) {
      await nativeSelect.click();
      await expect(popover.locator("select:open")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(popover.locator("select:open")).toHaveCount(0);
      await expect(popover).toHaveAttribute("data-page", "adjust");
    }
    const search = popover.getByRole("searchbox", { name: words.search });
    await search.fill(project.local);
    const local = popover.locator('[data-skill-scope="project"]').filter({ hasText: project.local });
    await expect(local).toBeVisible();
    const worker = local.getByRole("checkbox").nth(1);
    await expect(worker).toBeChecked();
    await worker.uncheck();
    await selectModel(popover, words.worker, fixture.leadModelId);
    await expect(button(page, words.apply)).toBeEnabled();
    expect(await popover.evaluate(node => [document.documentElement.scrollWidth - innerWidth, node.scrollWidth - node.clientWidth,
      ...Array.from(node.querySelectorAll(".ep-scroll")).map(panel => panel.scrollWidth - panel.clientWidth)])).toEqual([0, 0, 0]);
    await capture(page, info, `team-${language}-${width}-editor.png`);
    await search.focus();
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(worker).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(button(page, words.adjust)).toBeFocused();
    await expect(selection(page)).toContainText(words.adjusted);
    await byPlan(page, words.defaults).click();
    await expect(button(page, words.apply)).toBeDisabled();
    await button(page, words.undo).click();
    await expect(selection(page)).toContainText(words.adjusted);
    await button(page, words.adjust).click();
    await button(page, words.restore).click();
    await expect(worker).toBeChecked();
    await worker.uncheck();
    await button(page, words.back).click();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
    expect(writes).toHaveLength(0);
    await expect(filter).toHaveValue(`${project.taskId}-member-1`);
    expect(await roster.evaluate(node => node.scrollTop)).toBe(rosterTop);
    if (readTop !== null) expect(await reader.evaluate(node => node.scrollTop)).toBe(readTop);
    else await expect(stream.locator(".log-entry").first()).toHaveAttribute("data-key", logAnchor!);

    await trigger(page).click();
    await expect(selection(page)).toContainText(words.inherited);
    await expect(button(page, words.apply)).toBeDisabled();
    await button(page, words.adjust).click();
    await selectModel(popover, words.worker, fixture.leadModelId);
    if (width < 400) await button(page, words.back).click();
    // Two activations of the same in-flight apply produce a single result.
    await button(page, words.apply).evaluate((node: HTMLButtonElement) => { node.click(); node.click(); });
    await expect(trigger(page)).toBeFocused();
    const toast = page.locator(".settings-toast");
    const announcer = page.locator("[data-toast-announcer]");
    await expect(toast).toContainText(words.success);
    await expect(detail.locator("[data-toast-announcer]")).toContainText(words.success);
    await expect(announcer).toHaveCount(1);
    const toastBox = (await toast.boundingBox())!;
    expect(Math.abs(toastBox.x + toastBox.width / 2 - width / 2)).toBeLessThan(2);
    expect(toastBox.x).toBeGreaterThanOrEqual(16);
    expect(toastBox.x + toastBox.width).toBeLessThanOrEqual(width - 15);
    await capture(page, info, `team-${language}-${width}-applied.png`);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual({ expectedTeam: null, team: await saved(request, project) });
    if (readTop !== null) await expect(reader).toContainText("historical/model");
    await trigger(page).click();
    await expect(selection(page)).toContainText(words.current);
    await expect(button(page, words.apply)).toBeDisabled();
    await expect(popover.locator(".settings-toast")).toContainText(words.success);
    await expect(popover.locator("[data-toast-announcer]")).toBeEmpty();
    const [notification, apply] = await Promise.all([toast.boundingBox(), button(page, words.apply).boundingBox()]);
    expect(notification).toBeTruthy();
    expect(apply).toBeTruthy();
    expect(notification!.y >= apply!.y + apply!.height || notification!.y + notification!.height <= apply!.y ||
      notification!.x >= apply!.x + apply!.width || notification!.x + notification!.width <= apply!.x).toBe(true);
    await page.mouse.click(7, 7);
    await expect(popover).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
    expect(reads).toHaveLength(3);
    if (language === "en" && width === 1440) {
      // A separate apply with the same copy must still announce and have its own lifetime.
      await trigger(page).click();
      await expect(selection(page)).toContainText(words.current);
      await byPlan(page, words.defaults).click();
      await expect(button(page, words.apply)).toBeEnabled();
      await page.clock.install();
      await button(page, words.apply).click();
      await expect(detail.locator("[data-toast-announcer]")).toContainText(words.success);
      await page.clock.runFor(2600);
      await trigger(page).click();
      await button(page, words.adjust).click();
      await selectModel(popover, words.worker, fixture.leadModelId);
      await button(page, words.apply).click();
      await expect(detail.locator("[data-toast-announcer]")).toContainText(words.success);
      await page.clock.runFor(800);
      await expect(toast).toContainText(words.success);
      await page.clock.runFor(3200);
      await expect(toast).toBeEmpty();
      await expect(announcer).toBeEmpty();
      await expect(trigger(page)).toBeFocused();
      expect(writes).toHaveLength(3);
    }
  });
}

test("empty team, read failure, invalid selection and stale task application preserve the original and draft", async ({ page, request }) => {
  const fixture = await setup(request);
  const project = fixture.projects[0];
  const detail = await openTeam(page, project, "en", 1440, "direct", project.emptyId);
  await expect(detail.getByText("No members assigned")).toBeVisible();
  const path = teamPath(project, project.emptyId);
  await page.route(`**${path}`, route => route.fulfill({ status: 503, json: { code: "TASK_EXECUTION_TEAM_CORRUPT" } }), { times: 1 });
  await trigger(page).click();
  await expect(picker(page).getByRole("alert")).toContainText("Could not load this task’s saved execution configuration");
  await expect(picker(page).locator(".ep-plan-choice")).toHaveCount(0);
  await button(page, "Reload the task’s saved configuration").click();
  await expect(selection(page)).toContainText(copy.en.inherited);
  await button(page, copy.en.adjust).click();
  await selectModel(picker(page), copy.en.worker, fixture.leadModelId);
  await rm(join(project.repo, ".agents", "skills", project.local, "SKILL.md"));
  const skill = picker(page).getByRole("checkbox", { name: `Worker: ${project.local}`, exact: true });
  await button(page, copy.en.apply).click();
  await expect(picker(page).getByRole("alert")).toContainText(project.local);
  await expect(skill).toBeChecked();
  await expect(button(page, copy.en.apply)).toBeDisabled();
  await skill.uncheck();
  expect(await saved(request, project, project.emptyId)).toBeNull();

  const data = await (await request.get(`${projectPath(project)}/execution-team-candidates`)).json() as ExecutionCandidates;
  const other: ExecutionTeam = {
    taskLead: { model: data.defaults.worker.model!, skillIds: [] }, worker: { model: data.defaults.worker.model!, skillIds: [] },
  };
  const write = await request.post(path, { data: { expectedTeam: null, team: other } });
  expect(write.ok(), await write.text()).toBe(true);
  await button(page, copy.en.apply).click();
  await expect(picker(page).getByRole("alert")).toContainText("changed elsewhere");
  await expect(button(page, copy.en.apply)).toBeDisabled();
  const selectedModel = picker(page).getByRole("combobox", { name: copy.en.worker });
  await expect(selectedModel).toHaveAttribute("title", new RegExp(fixture.leadModelId.slice(3)));
  await button(page, "Reload the task’s saved configuration").click();
  await expect(picker(page).getByText("Latest saved configuration")).toBeVisible();
  expect(await saved(request, project, project.emptyId)).toEqual(other);
  await expect(button(page, copy.en.apply)).toBeDisabled();
  await button(page, "Reviewed; keep my selection").click();
  await expect(selectedModel).toHaveAttribute("title", new RegExp(fixture.leadModelId.slice(3)));

  // Simulate a lost response without allowing a duplicate write. First read and review.
  let failures = 0;
  await page.route(`**${path}`, route => {
    if (route.request().method() !== "POST") return route.continue();
    failures++;
    return route.fulfill({ status: 500, json: { code: "INTERNAL_ERROR" } });
  });
  await button(page, copy.en.apply).evaluate(node => { (node as HTMLButtonElement).click(); (node as HTMLButtonElement).click(); });
  await expect(picker(page).getByRole("alert")).toContainText("Could not confirm the task update");
  expect(failures).toBe(1);
  expect(await saved(request, project, project.emptyId)).toEqual(other);
  await page.unroute(`**${path}`);
  await button(page, "Reload the task’s saved configuration").click();
  await button(page, "Reviewed; keep my selection").click();
  await button(page, copy.en.apply).click();
  await expect(page.locator(".settings-toast")).toContainText(copy.en.success);
  expect(await saved(request, project, project.emptyId)).toMatchObject({ worker: { model: data.defaults.taskLead.model, skillIds: [] } });
  const deleted = await request.post(`${projectPath(project)}/tasks/${project.emptyId}/delete`, { data: {} });
  expect(deleted.ok(), await deleted.text()).toBe(true);
  await page.goto(`/projects/${project.id}`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Trash", exact: true }).click();
  await page.locator(".trash-row").filter({ hasText: project.emptyId }).locator("[data-trash-title]").click();
  await detail.getByRole("tab", { name: "Team", exact: true }).click();
  await expect(detail.locator(".badge.trashed")).toBeVisible();
  await expect(trigger(page)).toHaveCount(0);
});

test("personal library writes do not apply a task draft; newer and deleted sources do not replace it", async ({ page, context, request }, info) => {
  test.setTimeout(90_000);
  const fixture = await setup(request);
  const [a, b] = fixture.projects;
  const data = await (await request.get(`${projectPath(a)}/execution-team-candidates`)).json() as ExecutionCandidates;
  // The library is user-wide; clear earlier fixtures through the same API
  // before checking its real empty state in this isolated server.
  for (const preset of await list(request, a)) {
    const response = await request.post(`${presetPath(a)}/${preset.id}/delete`, { data: { confirmed: true, expectedVersion: preset.version } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await openTeam(page, a, "en");
  await page.route(`**${presetPath(a)}`, route => route.fulfill({ status: 503, json: { code: "EXECUTION_PRESETS_UNAVAILABLE" } }), { times: 1 });
  await trigger(page).click();
  await expect(picker(page).getByRole("alert")).toContainText("Could not load execution presets");
  await expect(picker(page).getByText("No execution presets yet.", { exact: false })).toHaveCount(0);
  await button(page, "Reload execution presets").click();
  await button(page, "Manage execution presets").click();
  await expect(picker(page).getByText("No execution presets yet.", { exact: false })).toBeVisible();
  await button(page, "New execution preset").click();
  const name = picker(page).getByRole("textbox", { name: "Preset name" });
  await name.fill("Cancelled preset");
  await page.keyboard.press("Escape");
  await expect(button(page, "New execution preset")).toBeFocused();
  expect(await list(request, a)).toEqual([]);
  await button(page, "New execution preset").click();
  await name.fill("Models only");
  await selectModel(picker(page), copy.en.worker, fixture.leadModelId);
  await button(page, "Save execution preset").click();
  await expect(button(page, "Edit “Models only”")).toBeFocused();
  await button(page, "Use “Models only” and return to task preview").click();
  await expect(selection(page)).toContainText("Models only");
  await expect(picker(page).locator('[data-execution-role="taskLead"] .ep-count')).toHaveText("1 Skills");
  expect(await saved(request, a)).toBeNull();

  await button(page, copy.en.adjust).click();
  await picker(page).getByRole("checkbox", { name: `TaskLead: ${fixture.shared.name}` }).uncheck();
  const saveAs = button(page, "Save as execution preset");
  await saveAs.click();
  await name.fill("Cancelled copy");
  await page.keyboard.press("Escape");
  await expect(saveAs).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name).toBeFocused();
  await name.fill(" models ONLY ");
  await expect(picker(page).getByText(`Not saved: ${a.local}`)).toBeVisible();
  await capture(page, info, "task-team-personal-copy.png");
  await button(page, "Save execution preset").click();
  await expect(picker(page).getByRole("alert")).toContainText("A preset already has this name");
  await expect(name).toHaveValue(" models ONLY ");
  await name.fill("Full selection");
  await name.press("Enter");
  await expect(saveAs).toBeFocused();
  await expect(picker(page).getByRole("checkbox", { name: `TaskLead: ${fixture.shared.name}` })).not.toBeChecked();
  await button(page, copy.en.back).click();
  await expect(selection(page)).toContainText("Full selection");
  expect(await saved(request, a)).toBeNull();

  const other = await context.newPage();
  await openTeam(other, b, "en");
  await trigger(other).click();
  await expect(byPlan(other, "Full selection")).toBeVisible();
  await byPlan(other, "Full selection").click();
  await expect(picker(other).locator('[data-execution-role="taskLead"] .ep-count')).toHaveText("0 Skills");
  await expect(picker(other).locator('[data-execution-role="worker"] .ep-count')).toHaveAttribute("title", `Available Skills: ${b.local}`);
  await button(other, "Manage execution presets").click();
  await button(other, "Edit “Full selection”").click();
  const otherName = picker(other).getByRole("textbox", { name: "Preset name" });
  await otherName.fill("Cancelled edit");
  await other.keyboard.press("Escape");
  await expect(button(other, "Edit “Full selection”")).toBeFocused();
  await other.keyboard.press("Enter");
  await otherName.fill("My newer edit");
  const original = (await list(request, a)).find(item => item.name === "Full selection")!;
  const changed = await request.post(`${presetPath(a)}/${original.id}`, { data: { name: "Saved elsewhere", models: original.models, skills: original.skills, expectedVersion: original.version } });
  expect(changed.ok(), await changed.text()).toBe(true);
  await button(other, "Save execution preset").click();
  await expect(picker(other).getByRole("alert")).toContainText("This preset has changed or been deleted");
  await expect(otherName).toHaveValue("My newer edit");
  await expect(button(other, "Save execution preset")).toBeDisabled();
  await button(other, "Use this version as the baseline; keep my edits").click();
  await selectModel(picker(other), copy.en.worker, fixture.workerModelId);
  await button(other, "Save execution preset").click();
  await expect(button(other, "Edit “My newer edit”")).toBeFocused();
  await button(other, copy.en.back).click();
  await expect(selection(other)).toContainText("Previous selection");
  await expect(picker(other).locator('[data-execution-role="worker"] .ep-summary-model')).toHaveAttribute("title", new RegExp(fixture.leadModelId.slice(3)));
  await byPlan(other, "My newer edit").click();
  await expect(selection(other)).toContainText("My newer edit");
  await expect(picker(other).locator('[data-execution-role="worker"] .ep-summary-model')).toHaveAttribute("title", new RegExp(fixture.workerModelId.slice(3)));

  await button(other, "Manage execution presets").click();
  const remove = button(other, "Delete “My newer edit”");
  await remove.click();
  await expect(button(other, "Cancel deletion")).toBeFocused();
  await other.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await remove.click();
  await button(other, "Confirm preset deletion").click();
  await expect(remove).toHaveCount(0);
  await button(other, copy.en.back).click();
  await expect(selection(other)).toContainText("Previous selection");
  await other.keyboard.press("Escape");
  expect(await saved(request, b)).toBeNull();
  expect(await list(request, a)).toMatchObject([{ name: "Models only", models: { worker: data.defaults.taskLead.model } }]);

  await trigger(other).click();
  await byPlan(other, "Models only").click();
  await button(other, copy.en.adjust).click();
  await picker(other).getByRole("checkbox", { name: `Worker: ${b.local}` }).uncheck();
  await button(other, copy.en.back).click();
  await button(other, copy.en.apply).click();
  await expect(trigger(other)).toBeFocused();
  expect(await saved(request, b)).toMatchObject({ worker: { model: data.defaults.taskLead.model, skillIds: [] } });
  expect(await saved(request, a)).toBeNull();
  expect((await list(request, b))[0]).not.toHaveProperty("skills");
  await other.close();
});
