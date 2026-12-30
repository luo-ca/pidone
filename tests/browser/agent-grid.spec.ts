import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentResourcesView, ProjectSkillSummary } from "../../src/shared/agent-resources";
import type { Role } from "../../src/shared/contracts";

// The shared E2E fixture has no project MCP authority. Use the production project
// manager with a controlled SDK and an empty, isolated local MCP library.
const test = base.extend<{ project: { id: string; url: string; resources: string } }>({
  project: async ({}, use) => {
    const { buildServer } = await import("../../src/server/app.js");
    const { serviceConfig } = await import("../../src/server/config.js");
    const { freePort } = await import("../../src/server/preview.js");
    const { prepareServiceRoot, ProjectRegistry } = await import("../../src/server/project-registry.js");
    const { ProjectRuntimeManager } = await import("../../src/server/project-runtime.js");
    const { Runtime } = await import("../../src/server/runtime.js");
    const { controlledFactory } = await import("../fakes.js");
    const { gitProject, tempDir } = await import("../helpers.js");
    const root = await tempDir(), repo = await gitProject();
    const config = prepareServiceRoot(serviceConfig(await freePort(), join(root, "data"), join(root, "pi")));
    const registry = new ProjectRegistry(config);
    const projects = new ProjectRuntimeManager(config, registry, (cfg, store) =>
      new Runtime(cfg, store, controlledFactory(cfg, store, async () => "Controlled actor finished.").factory));
    const app = await buildServer(config, projects, { logger: false });
    try {
      await writeFile(join(repo, "AGENTS.md"), "# Fixture project instructions\n\nRead-only in settings.\n");
      const { id } = await projects.add(repo);
      await projects.start(id);
      const url = await app.listen({ host: config.host, port: config.port });
      await use({ id, url, resources: `/api/projects/${id}/agent-resources` });
    } finally {
      try { await app.close(); }
      finally { registry.close(); await Promise.all([root, repo].map(path => rm(path, { recursive: true, force: true }))); }
    }
  },
  baseURL: async ({ project }, use) => use(project.url),
});
const roles = ["Main", "TaskLead", "Worker"] as const;
const counts = [8, 4, 2];
const preview = [3, 3, 2];
const longName = "accessibility-and-internationalization-reference-for-workbench";
const standardSkills = ["api-review", "design-check", "log-reader", "docs-edit", "release-notes", "table-layout", "test-review", "workbench-flow"];
const copy = {
  "zh-CN": { settings: "设置", chooseSkills: (name: string) => `为 ${name} 选择 Skills`, chooseMcp: (name: string) => `为 ${name} 选择 MCP`,
    edit: (name: string) => `编辑 ${name} 角色指令`, selected: (n: number) => `已选 ${n}`, more: (n: number) => `展开其余 ${n} 项`, less: "收起",
    emptyMcp: "未分配", project: "查看项目通用指令", reader: "项目通用指令", close: "关闭", mcpError: /无法读取项目 MCP 授权/,
    rows: ["Skills", "MCP", "角色指令", "思考强度"], level: "高", main: "在 Main 对话中设置", worker: "按次委派时指定",
    scope: "本项目所有 TaskLead 共用思考强度。修改仅对从空闲开始的新调用生效，进行中的调用及已排队续接不变。", defaults: "所有 Worker 共用本项目的默认配置。" },
  en: { settings: "Settings", chooseSkills: (name: string) => `Select Skills for ${name}`, chooseMcp: (name: string) => `Select MCP for ${name}`,
    edit: (name: string) => `Edit ${name} role instructions`, selected: (n: number) => `Selected: ${n}`, more: (n: number) => `Show ${n} more`, less: "Show less",
    emptyMcp: "Not assigned", project: "View project instructions", reader: "Project instructions", close: "Close", mcpError: /Could not load project MCP grants/,
    rows: ["Skills", "MCP", "Role instructions", "Thinking level"], level: "High", main: "Set in Main chat", worker: "Set per delegation",
    scope: "All TaskLeads in this project share the thinking level. Changes apply only to new calls started from idle; active calls and queued continuations keep their level.", defaults: "All Workers share this project’s defaults." },
};
type Locale = keyof typeof copy;
const button = (root: Locator | Page, name: string) => root.getByRole("button", { name, exact: true });
const group = (dialog: Locator, name: string) => dialog.getByRole("region", { name, exact: true });
const field = (role: Locator, name: string) => role.locator(`[data-field=${name}]`);
const items = (role: Locator) => field(role, "skills").getByRole("listitem");
const read = async (request: APIRequestContext, resources: string) => (await request.get(resources)).json() as Promise<AgentResourcesView>;
async function select(request: APIRequestContext, resources: string, role: Role, skill: ProjectSkillSummary, selected: boolean) {
  const response = await request.post(`${resources}/roles/${role}/skills`, { data: { skillId: skill.id, selected, expectedVersion: skill.selectionVersion } });
  expect(response.ok(), await response.text()).toBe(true);
}
async function seed(request: APIRequestContext, resources: string, names: readonly string[], assignments: readonly number[] = counts) {
  for (const name of names) {
    const response = await request.post(`${resources}/skills`, { data: { name, description: "Isolated configuration fixture." } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  for (const [index, role] of (["main", "taskLead", "worker"] as const).entries()) {
    const { skills } = await read(request, resources);
    for (const name of names.slice(0, assignments[index])) await select(request, resources, role, skills.find(skill => skill.name === name)!, true);
  }
}
async function open(page: Page, id: string, lang: Locale, width: number) {
  await page.addInitScript(value => localStorage.setItem("pidone.language", value), lang);
  await page.setViewportSize({ width, height: width >= 1000 ? 900 : 780 });
  await page.goto(`/projects/${id}`);
  const trigger = button(page, copy[lang].settings);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: copy[lang].settings, exact: true });
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  return { dialog, trigger };
}
async function checkAligned(dialog: Locator) {
  const columns = await dialog.locator(".ar-team-role").evaluateAll(nodes => nodes.map(role => ({
    name: role.querySelector("h3")!.textContent,
    x: role.getBoundingClientRect().left,
    rows: Array.from(role.querySelectorAll<HTMLElement>("[data-field]")).map(row => {
      const { top, bottom } = row.getBoundingClientRect();
      const action = row.querySelector("button");
      return { field: row.dataset.field, top, bottom, actionTop: action?.getBoundingClientRect().top };
    }),
  })));
  expect(columns.map(column => column.name)).toEqual(roles);
  expect(columns.every(({ x }, i) => !i || x > columns[i - 1]!.x)).toBe(true);
  for (let row = 0; row < 4; row++) {
    const first = columns[0]!.rows[row]!;
    expect(columns.map(column => [column.rows[row]!.top, column.rows[row]!.bottom])).toEqual(Array(3).fill([first.top, first.bottom]));
    if (row < 3) expect(columns.map(column => column.rows[row]!.actionTop)).toEqual(Array(3).fill(first.actionTop));
  }
  return columns[0]!.rows.map(({ field, top, bottom }) => ({ field, top, bottom }));
}
async function summaryGeometry(heading: Locator) {
  return heading.evaluate(el => {
    const text = el.firstElementChild!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects());
    const control = el.lastElementChild!.getBoundingClientRect();
    return { lines: lines.length, textTop: lines[0]!.top, actionTop: control.top, height: el.getBoundingClientRect().height, actionHeight: control.height };
  });
}
async function fullyReachable(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  expect(await target.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
}

for (const lang of ["zh-CN", "en"] as const) {
  const n = copy[lang];
  test(`${lang}: 960×640 first paint, independent Skills and role actions`, async ({ page, request, project }, info) => {
    await seed(request, project.resources, standardSkills);
    const thinking = await request.put(`/api/projects/${project.id}/tasklead/settings`, { data: { thinkingLevel: "high" } });
    expect(thinking.ok(), await thinking.text()).toBe(true);
    const initial = await read(request, project.resources);
    const { dialog, trigger } = await open(page, project.id, lang, 1280);
    const scroll = dialog.locator(".ar-team-scroll");
    const levelButton = dialog.locator('[data-action="open-thinking"]');
    await expect(levelButton).toBeEnabled();
    await expect(levelButton).toContainText(n.level);
    await expect(levelButton).toHaveAccessibleDescription(n.scope);
    await expect(dialog.locator(".ar-team-row-label")).toHaveText(n.rows);
    await expect(dialog.getByText(n.main, { exact: true })).toBeVisible();
    await expect(dialog.getByText(n.worker, { exact: true })).toBeVisible();
    await expect(dialog.locator(".ar-team-notes")).toContainText(n.defaults);
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    for (const [i, name] of roles.entries()) {
      const role = group(dialog, name);
      await expect(field(role, "skills")).toContainText(n.selected(counts[i]!));
      const assigned = initial.roles.find(config => config.role.toLowerCase() === name.toLowerCase())!.skillIds;
      await expect(items(role)).toHaveText(assigned.slice(0, preview[i]).map(id => initial.skills.find(skill => skill.id === id)!.name));
      const mcp = field(role, "mcp");
      await expect(mcp.getByText(n.emptyMcp, { exact: true })).toBeVisible();
      await expect(mcp.getByRole("list")).toHaveCount(0);
      const summary = await summaryGeometry(mcp.locator(".ar-group-heading"));
      expect(summary.lines).toBe(1);
      expect(summary.height).toBe(summary.actionHeight);
    }
    const window = (await dialog.boundingBox())!, visible = (await scroll.boundingBox())!;
    expect([window.width, window.height]).toEqual([960, 640]);
    const geometry = await scroll.evaluate(root => ({ scrollTop: root.scrollTop, clientHeight: root.clientHeight, scrollHeight: root.scrollHeight,
      top: root.getBoundingClientRect().top, bottom: root.getBoundingClientRect().bottom,
      items: Array.from(root.querySelectorAll(".ar-team-header h3, .ar-role-skills li, .ar-thinking-trigger, .ar-team-notes p")).map(el => ({ text: el.textContent, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom })),
    }));
    expect(geometry.scrollTop).toBe(0);
    for (const item of geometry.items) {
      expect(item.top).toBeGreaterThanOrEqual(visible.y);
      expect(item.bottom).toBeLessThanOrEqual(visible.y + visible.height);
    }
    const measurement = { window, ...geometry, rows: await checkAligned(dialog) };
    await info.attach("agent-first-screen-measurements", { body: JSON.stringify(measurement, null, 2), contentType: "application/json" });
    console.log(`${lang} Agent geometry: ${JSON.stringify(measurement)}`);
    await page.screenshot({ path: info.outputPath(`agent-${lang}-first-screen.png`) });

    const main = group(dialog, "Main"), taskLead = group(dialog, "TaskLead"), worker = group(dialog, "Worker");
    await button(main, n.more(5)).press("Enter");
    await expect(button(main, n.less)).toHaveAttribute("aria-expanded", "true");
    await expect(items(main)).toHaveCount(8);
    await expect(items(taskLead)).toHaveCount(3);
    await button(taskLead, n.more(1)).click();
    await expect(items(main)).toHaveCount(8);
    await expect(items(taskLead)).toHaveCount(4);
    await expect(items(worker)).toHaveCount(2);
    await expect(worker.locator("[aria-expanded]")).toHaveCount(0);
    await checkAligned(dialog);
    await page.screenshot({ path: info.outputPath(`agent-${lang}-expanded.png`) });
    await button(main, n.less).press("Enter");
    await expect(button(main, n.more(5))).toBeFocused();
    await expect(items(main)).toHaveCount(3);
    await expect(items(taskLead)).toHaveCount(4);
    await checkAligned(dialog);
    await button(taskLead, n.less).click();
    expect((await read(request, project.resources)).roles).toEqual(initial.roles);

    const childDialogNames = [`Worker · Skills`, `Worker · MCP`, lang === "en" ? "Worker · Role instructions" : "Worker · 角色指令"];
    for (const [i, action] of [n.chooseSkills("Worker"), n.chooseMcp("Worker"), n.edit("Worker")].entries()) {
      const actionButton = button(worker, action);
      await expect(actionButton).toHaveText("");
      await expect(actionButton.locator("svg")).toHaveCount(1);
      await expect(actionButton).not.toHaveAttribute("title");
      await actionButton.hover();
      await expect(dialog.locator('.positioned-tool-hint[data-hover-tip-mode="pointer"]')).toHaveText(action);
      await actionButton.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(actionButton).toBeFocused();
      await expect(actionButton).toHaveCSS("outline-style", "solid");
      await expect(actionButton).toHaveCSS("outline-width", "2px");
      await expect(dialog.locator('.positioned-tool-hint[data-hover-tip-mode="keyboard"]')).toHaveText(action);
      await page.keyboard.press("Enter");
      const child = page.getByRole("dialog", { name: childDialogNames[i], exact: true });
      await expect(child).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(child).toHaveCount(0);
      await expect(actionButton).toBeFocused();
      await fullyReachable(actionButton);
      await expect(dialog.locator(".positioned-tool-hint")).toHaveCount(0);
    }
    const projectAction = button(dialog, n.project);
    await projectAction.press("Enter");
    const reader = page.getByRole("dialog", { name: n.reader, exact: true });
    await expect(reader.getByRole("button")).toHaveCount(1);
    await expect(button(reader, n.close)).toBeVisible();
    await expect(reader.getByRole("textbox")).toHaveCount(0);
    await expect(reader.getByRole("heading", { name: "Fixture project instructions" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(projectAction).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

  for (const width of [360, 390]) test(`${lang}: ${width}px stacked roles, full names and keyboard reach`, async ({ page, request, project }, info) => {
    await seed(request, project.resources, [longName, ...standardSkills.slice(1)]);
    const { dialog, trigger } = await open(page, project.id, lang, width);
    const agent = dialog.getByRole("tab", { name: "Agent", exact: true });
    await agent.press("Home");
    await expect(agent).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("ArrowRight");
    await expect(agent).toBeFocused();
    await expect(agent).toHaveAttribute("aria-selected", "true");
    const parents = roles.map(name => group(dialog, name));
    await expect(dialog.locator('[data-action="open-thinking"]')).toBeEnabled();
    for (const parent of parents) await expect(parent.locator(".ar-team-local-label")).toHaveText(n.rows);
    const boxes = await Promise.all(parents.map(parent => parent.boundingBox()));
    expect(boxes.every((box, i) => box && box.x === boxes[0]!.x && (!i || box.y >= boxes[i - 1]!.y + boxes[i - 1]!.height))).toBe(true);
    await expect(dialog.locator(".ar-team-row-labels")).toBeHidden();
    const longItem = button(parents[0]!, longName);
    await expect(longItem).toBeInViewport({ ratio: 1 });
    const nameSize = await longItem.locator(".ar-overview-name").evaluate(el => ({ client: el.clientWidth, scroll: el.scrollWidth, lines: el.clientHeight / parseFloat(getComputedStyle(el).lineHeight) }));
    expect(nameSize.scroll).toBeLessThanOrEqual(nameSize.client + 1);
    expect(nameSize.lines).toBeGreaterThan(1);
    expect(await dialog.locator(".ar-team-scroll").evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`agent-${lang}-${width}.png`) });
    const worker = parents[2]!;
    const edit = button(worker, n.edit("Worker"));
    await edit.press("Enter");
    await expect(page.locator(".ar-instruction-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(edit).toBeFocused();
    await fullyReachable(edit);
    await dialog.locator(".ar-team-notes").scrollIntoViewIfNeeded();
    await expect(dialog.getByText(n.defaults)).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByText(n.scope)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}

test("mixed English allocations fit as roles stack within the same settings shell", async ({ page, request, project }, info) => {
  await seed(request, project.resources, [standardSkills[0]!], [1, 0, 0]);
  const { dialog, trigger } = await open(page, project.id, "en", 1280);
  const parents = roles.map(name => group(dialog, name));
  const level = dialog.locator('[data-action="open-thinking"]');
  await expect(level).toBeEnabled();
  const measurements = [];
  for (const [width, stacked] of [[1280, false], [900, false], [850, true], [770, true], [701, true]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(dialog.locator(".ar-team-row-labels")).toHaveCSS("display", stacked ? "none" : "grid");
    const nav = dialog.getByRole("tab", { name: "Agent", exact: true });
    await expect(nav).toHaveAttribute("aria-selected", "true");
    const boxes = await Promise.all(parents.map(parent => parent.boundingBox()));
    expect((await nav.boundingBox())!.x).toBeLessThan(boxes[0]!.x);
    const skills: Awaited<ReturnType<typeof summaryGeometry>>[] = [];
    const mcp: typeof skills = [];
    for (const [i, parent] of parents.entries()) {
      const skillField = field(parent, "skills"), mcpField = field(parent, "mcp");
      await expect(skillField.getByText(i ? "None selected" : copy.en.selected(1), { exact: true })).toBeVisible();
      await expect(mcpField.getByText(copy.en.emptyMcp, { exact: true })).toBeVisible();
      for (const [row, measured] of [[skillField, skills], [mcpField, mcp]] as const) {
        const summary = await summaryGeometry(row.locator(".ar-group-heading"));
        expect(summary.lines).toBe(1);
        expect(summary.height).toBe(summary.actionHeight);
        measured.push(summary);
      }
      if (stacked) {
        expect(boxes[i]!.x).toBe(boxes[0]!.x);
        if (i) expect(boxes[i]!.y).toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.height);
        await expect(parent.locator(".ar-team-local-label")).toHaveText(copy.en.rows);
      }
    }
    if (!stacked) {
      await checkAligned(dialog);
      expect(skills.map(row => row.textTop)).toEqual(Array(3).fill(skills[0]!.textTop));
    }
    const thinkingBox = (await level.boundingBox())!, fieldBox = (await field(parents[1]!, "thinking").boundingBox())!;
    expect(thinkingBox.x + thinkingBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width);
    const scroll = await dialog.locator(".ar-team-scroll").evaluate(el => ({ client: el.clientWidth, content: el.scrollWidth }));
    expect(scroll.content).toBeLessThanOrEqual(scroll.client);
    measurements.push({ width, skills, mcp, scroll });
    await page.screenshot({ path: info.outputPath(`agent-en-mixed-${width}.png`) });
  }
  await info.attach("agent-mixed-measurements", { body: JSON.stringify(measurements, null, 2), contentType: "application/json" });
  console.log(`Mixed Agent geometry: ${JSON.stringify(measurements)}`);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("an opener below the preview is revealed on return, then replaced by its role's selector when a delayed update removes it", async ({ page, request, project }) => {
  const itemName = `z-${longName}`;
  await seed(request, project.resources, [...standardSkills.slice(0, 7), itemName]);
  const { dialog } = await open(page, project.id, "en", 1280);
  const main = group(dialog, "Main"), selectMain = button(main, copy.en.chooseSkills("Main"));
  await button(main, copy.en.more(5)).click();
  const longItem = button(main, itemName);
  expect((await items(main).allTextContents()).indexOf(itemName)).toBeGreaterThanOrEqual(3);
  expect(await longItem.locator(".ar-overview-name").evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await longItem.hover();
  await expect(dialog.locator(".positioned-tool-hint")).toHaveText(itemName);
  await longItem.press("Enter");
  const picker = page.getByRole("dialog", { name: "Main · Skills", exact: true });
  const checkbox = picker.getByRole("checkbox", { name: new RegExp(`^main select ${itemName}`) });
  await expect(checkbox).toBeChecked();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${project.resources}/roles/main/skills`, async route => { await gate; await route.continue(); }, { times: 1 });
  try {
    await checkbox.click();
    await expect(checkbox).toHaveAttribute("aria-busy", "true");
    await page.keyboard.press("Escape");
    await expect(longItem).toBeFocused();
    await fullyReachable(longItem);
  } finally { release(); }
  await expect(longItem).toHaveCount(0);
  await expect(selectMain).toBeFocused();
  await fullyReachable(selectMain);
  await expect(items(main)).toHaveCount(7);
  await expect(items(group(dialog, "TaskLead"))).toHaveCount(3);
  await expect(items(group(dialog, "Worker"))).toHaveCount(2);
});

test("MCP loading and failed reads do not report an empty allocation", async ({ page, project }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${project.resources}/mcp-grants`, async route => { await gate; await route.fulfill({ status: 503, json: { message: "fixture MCP read rejected" } }); });
  try {
    const { dialog } = await open(page, project.id, "en", 1280);
    const main = group(dialog, "Main"), mcp = field(main, "mcp");
    await expect(mcp.getByRole("status")).toHaveText("Reading project MCP grants…");
    await expect(mcp.getByText(copy.en.emptyMcp)).toHaveCount(0);
    release();
    await expect(mcp.getByRole("alert")).toHaveText(copy.en.mcpError);
    await expect(mcp.getByText(copy.en.emptyMcp)).toHaveCount(0);
    await button(mcp, copy.en.chooseMcp("Main")).click();
    await expect(page.getByRole("dialog", { name: "Main · MCP", exact: true }).getByRole("alert")).toHaveText(copy.en.mcpError);
  } finally { release(); }
});
