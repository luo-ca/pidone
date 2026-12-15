import { expect, test, type Page } from "@playwright/test";
import type { DeliverySummary, Message, Snapshot, Task } from "../../src/shared/contracts";

const project = "/projects/P-000000000001";
const api = `/api${project}`;

async function seed(page: Page, language: "en" | "zh-CN", sessionId: string, split = false) {
  await page.addInitScript(({ projectId, language, sessionId, split }) => {
    localStorage.setItem("pidone.language", language);
    localStorage.setItem(`pidone-ui:${projectId}`, JSON.stringify({
      version: 0,
      state: { sessionId, ...(split ? { splitWork: "board" } : {}) },
    }));
  }, { projectId: project.split("/").at(-1), language, sessionId, split });
}

test("review policy is keyboard-selectable, retained on real creation failure and saved on retry", async ({ page, request }, info) => {
  const setup = await request.post("/__test/prototype-reader/setup");
  expect(setup.ok(), await setup.text()).toBeTruthy();
  const { session, pending, history } = await setup.json();
  const proposalId = pending.proposalId as string;
  const createdTaskId = `T-${proposalId.slice(2)}`;
  const confirmations: unknown[] = [];
  page.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith(`${api}/sessions/${session.id}/confirm`)) confirmations.push(req.postDataJSON());
  });
  const block = (blocked: boolean) => request.post("/__test/proposal/workspace-conflict", { data: { proposalId, blocked } });
  try {
    await seed(page, "en", session.id);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(project);
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    const proposalCard = (id: string) => page.locator(`[data-proposal-id="${id}"]`);
    await proposalCard(history.proposalId).getByRole("button", { name: "View proposal" }).click();
    const old = page.getByRole("dialog", { name: history.title });
    await expect(old.getByRole("checkbox", { name: "Require human review before merge" })).toHaveCount(0);
    await expect(old.getByRole("button", { name: "Create and run" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    const entry = proposalCard(proposalId).getByRole("button", { name: "View proposal" });
    await entry.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: pending.title });
    const option = dialog.getByRole("checkbox", { name: "Require human review before merge" });
    const create = dialog.getByRole("button", { name: "Create and run", exact: true });
    await expect(option).not.toBeChecked();
    await expect(dialog.getByText("Verification: pass tests, run the app, and check browser behavior.")).toBeVisible();
    await option.focus();
    await page.keyboard.press("Space");
    await expect(option).toBeChecked();
    expect(await option.evaluate(node => getComputedStyle(node).outlineWidth)).toBe("2px");
    await expect(dialog.getByText("After verification passes and evidence is submitted, wait for your approval to merge.")).toBeVisible();
    await page.screenshot({ path: info.outputPath("proposal-en-390.png") });

    await dialog.getByRole("button", { name: "Show file directory" }).click();
    await dialog.locator(".proposal-prototype-button").first().click();
    await expect(dialog.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
    expect(confirmations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog.locator(".prototype-render")).toHaveCount(0);
    await expect(option).toBeChecked();

    expect((await block(true)).ok()).toBeTruthy();
    const failed = page.waitForResponse(res => res.url().endsWith(`${api}/sessions/${session.id}/confirm`));
    await create.click();
    expect((await failed).status()).toBe(409);
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(option).toBeChecked();
    await expect(create).toBeEnabled();
    expect((await block(false)).ok()).toBeTruthy();
    const retried = page.waitForResponse(res => res.url().endsWith(`${api}/sessions/${session.id}/confirm`));
    await create.click();
    const saved = await retried;
    expect(saved.ok(), await saved.text()).toBeTruthy();
    await expect(dialog).toBeHidden();
    expect(confirmations).toEqual(Array(2).fill({ proposalId, action: "confirm", approval: "human" }));
    const snapshot: Snapshot = await (await request.get(`${api}/snapshot`)).json();
    expect(snapshot.tasks.find(task => task.originMainSessionId === session.id)?.deliveryPolicy)
      .toEqual({ approval: "human", evidenceRequired: true });
  } finally {
    await block(false);
    // The successful confirmation starts a real TaskLead. Stop it before
    // removing its originating Main fixture, including on assertion failure.
    const created = await request.get(`${api}/tasks/${createdTaskId}`);
    if (created.ok()) expect((await request.post(`${api}/tasks/${createdTaskId}/delete`, { data: {} })).ok()).toBeTruthy();
    await request.post("/__test/prototype-reader/cleanup");
  }
});

test("a replacement new proposal resets the option; goal changes show verification without a policy selector", async ({ page, request }, info) => {
  const setup = await request.post("/__test/prototype-reader/setup");
  expect(setup.ok(), await setup.text()).toBeTruthy();
  const { session, pending, task } = await setup.json();
  const pendingPath = `${api}/sessions/${session.id}/messages`;
  const messages: Message[] = await (await request.get(pendingPath)).json();
  const source = messages.find(message => message.role === "assistant" && message.proposal?.id === pending.proposalId)!;
  const replacement = { ...source, id: "msg-ed0101", proposal: { ...source.proposal!, id: "P-ed0101", title: "新提案" } };
  const change: Message = { ...source, id: "msg-ed0102", proposal: {
    ...source.proposal!, review: undefined, id: "P-ed0102", title: "目标修改", taskId: task.id, verification: "non_application",
  } };
  let replaced = false;
  try {
    await page.route(`**${pendingPath}`, async route => {
      await route.fulfill({ json: replaced ? [...messages, replacement, change] : messages });
    });
    const originalConfirm = `${api}/sessions/${session.id}/confirm`;
    await page.route(`**${originalConfirm}`, async route => {
      replaced = true;
      await route.fulfill({ status: 409, json: { code: "PROPOSAL_CHANGED", error: "提案已经更新" } });
    });
    await page.route(`**${api}/snapshot`, async route => {
      const response = await request.get(`${api}/snapshot`);
      const snapshot: Snapshot = await response.json();
      await route.fulfill({ json: replaced ? { ...snapshot, pendingMainActionIds: [replacement.id, change.id] } : snapshot });
    });
    await seed(page, "zh-CN", session.id);
    await page.goto(project);
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await page.locator(`[data-proposal-id="${pending.proposalId}"]`).getByRole("button", { name: "查看提案" }).click();
    const original = page.getByRole("dialog", { name: pending.title });
    await original.getByRole("checkbox", { name: "合并前需要人工验收" }).check();
    await page.screenshot({ path: info.outputPath("proposal-zh-desktop.png") });
    await original.getByRole("button", { name: "创建并执行" }).click();
    await expect(original.getByText("历史提案 · 仅供回看")).toBeVisible();
    await expect(original.getByRole("checkbox", { name: "合并前需要人工验收" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    const goal = page.locator(`[data-proposal-id="${change.proposal!.id}"]`);
    await expect(goal.getByText("核验要求：检查已确认的文件、报告或命令成果。")).toBeVisible();
    await expect(goal.getByRole("checkbox")).toHaveCount(0);
    await page.locator(`[data-proposal-id="${replacement.proposal.id}"]`).getByRole("button", { name: "查看提案" }).click();
    const revised = page.getByRole("dialog", { name: replacement.proposal.title });
    await expect(revised.getByRole("checkbox", { name: "合并前需要人工验收" })).not.toBeChecked();
    const attempt = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith(originalConfirm));
    await revised.getByRole("button", { name: "创建并执行" }).click();
    expect((await attempt).postDataJSON()).toEqual({ proposalId: replacement.proposal.id, action: "confirm", approval: "auto" });
  } finally {
    await request.post("/__test/prototype-reader/cleanup");
  }
});

// Use the real workbench and server fixture with a controlled Snapshot response
// for the new delivery facts. This exercises rendering, not Runtime transitions.
test("four equal columns render real DTO fields and horizontal overflow stays on the board", async ({ page, request }, info) => {
  const setup = await request.post("/__test/elapsed/setup");
  expect(setup.ok(), await setup.text()).toBeTruthy();
  const ids = await setup.json();
  let status: Task["status"] = "pending_review";
  let summary: DeliverySummary = {
    revision: 3, summary: "已核对导出的 3 条记录。", evidenceCount: 2,
    submittedAt: "2026-01-01T12:15:00.000Z", phase: "pending_review",
  };
  try {
    await page.route(`**${api}/snapshot`, async route => {
      const snapshot: Snapshot = await (await request.get(`${api}/snapshot`)).json();
      await route.fulfill({ json: { ...snapshot, tasks: snapshot.tasks.map(task => task.id === ids.timed ? {
        ...task, status, implementationStarted: true, deliverySummary: summary, tags: ["汇总"],
        elapsed: { state: "recorded", revision: 10, accumulatedMs: 12_000, runningSince: null },
      } : task) } });
    });
    await seed(page, "zh-CN", ids.session, true);
    await page.goto(project);
    const board = page.getByRole("region", { name: "任务看板", exact: true });
    const columns = board.locator(":scope > section");
    await expect(columns).toHaveCount(4);
    expect(await columns.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label"))))
      .toEqual(["待开始", "进行中", "待审核", "已完成"]);
    const card = `.task-card[data-task-id="${ids.timed}"]`;
    const target = board.locator(card);
    const review = board.getByRole("region", { name: "待审核" });
    await expect(review.locator(card)).toBeVisible();
    await expect(target.getByText(summary.summary)).toBeVisible();
    await expect(target.getByText("2 份证据")).toBeVisible();
    await expect(target.locator("time")).toHaveAttribute("datetime", summary.submittedAt);
    const elapsed = target.locator("[data-elapsed-seconds]");
    await expect(elapsed).toHaveAttribute("data-elapsed-seconds", "12");
    await expect(page.getByRole("separator", { name: "调整左侧 Chat 宽度" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await board.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => board.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
    const layout = await board.evaluate(node => ({
      boardCanScroll: node.scrollWidth > node.clientWidth,
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
      widths: Array.from(node.children, item => item.getBoundingClientRect().width),
    }));
    expect(layout.boardCanScroll).toBe(true);
    expect(layout.pageOverflow).toBe(false);
    expect(new Set(layout.widths).size).toBe(1);
    await target.scrollIntoViewIfNeeded();
    await expect(elapsed).toHaveAttribute("data-elapsed-seconds", "12");
    await page.screenshot({ path: info.outputPath("board-zh-390.png") });
    await target.focus();
    await page.keyboard.press("Enter");
    const details = page.getByRole("dialog", { name: "Task 详情" });
    await expect(details.locator("[data-initial-tab=review]")).toHaveAttribute("data-initial-review-revision", "3");
    await page.keyboard.press("Escape");
    await expect(target).toBeFocused();

    await target.locator("button[data-tag='汇总']").click();
    await expect(target.locator("button[data-tag='汇总']")).toHaveAttribute("aria-pressed", "true");
    await expect(board.locator(".task-card")).toHaveCount(1);
    await target.locator("button[data-tag='汇总']").click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole("searchbox", { name: "搜索任务" }).fill("汇总");
    await expect(board.locator(".task-card")).toHaveCount(1);
    await page.screenshot({ path: info.outputPath("board-zh-docked.png") });

    summary = { ...summary, evidenceCount: 4 };
    await page.reload();
    await expect(target.getByText("4 份证据")).toBeVisible();
    for (const [next, phase, column] of [
      ["running", "changes_requested", "进行中"], ["running", "applying", "进行中"],
      ["failed", "blocked", "进行中"], ["completed", "completed", "已完成"],
    ] as const) {
      status = next;
      summary = { ...summary, phase };
      await page.reload();
      await expect(board.getByRole("region", { name: column, exact: true }).locator(card)).toBeVisible();
    }
  } finally {
    await request.post("/__test/elapsed/cleanup");
  }
});
