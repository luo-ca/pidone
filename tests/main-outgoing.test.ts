import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAgentSession, ModelRuntime } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import { AgentFactory } from "../src/server/agents.js";
import { evidenceFingerprint } from "../src/server/delivery-evidence.js";
import { outgoingDirectory } from "../src/server/outgoing-files.js";
import { Runtime } from "../src/server/runtime.js";
import { now, Store } from "../src/server/store.js";
import type { Message, ReplyActivity, TaskEvent } from "../src/shared/contracts.js";
import type { DeliveryEvidence, DeliveryMaterial, DeliveryVersion } from "../src/shared/delivery.js";
import { orderChatHistory } from "../src/web/chat-history.js";
import { controlledFactory, invoke, toolData, waitFor } from "./fakes.js";
import { exec, taskFixture, tempDir, testConfig } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";
import { attachFixtureRuntime, buildFixtureServer, fixtureApi, fixtureProjectId } from "./project-server.js";

const headers = { host: "127.0.0.1:4310" };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+h/jcAAAAASUVORK5CYII=", "base64");
const video = Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 109, 112, 52, 50]);
const body = "Here are the exact materials.";
const messageUrl = (sessionId: string) => `${fixtureApi}/sessions/${sessionId}/messages`;

function evidenceFixture(revision: number, id: string, kind: "screenshot" | "video" | "document" | "file",
  name: string, data: Buffer | string, view: DeliveryMaterial["view"], mimeType: string) {
  const bytes = Buffer.from(data);
  const material: DeliveryMaterial = { name, view, mimeType, available: true, ...evidenceFingerprint(bytes) };
  const base = { id, title: id, description: `Fixture ${revision}`, createdAt: now(), phase: "candidate" as const, material };
  return { item: (kind === "screenshot" ? { ...base, kind, checkRef: "browser-check" } : { ...base, kind }) satisfies DeliveryEvidence, bytes };
}

// Seed only the earlier, published-review fixture. The new outgoing message is
// actually composed through the SDK and written by Runtime, not fixture SQL.
async function publishFixture(store: Store, dataDir: string, taskId: string, revision: number,
  evidence: DeliveryEvidence[], contents: Record<string, Buffer>) {
  const version: DeliveryVersion = { taskId, revision, candidateSha: String(revision).repeat(40), goalRevision: 1,
    summary: `Fixture review ${revision}`, evidenceCount: evidence.length, submittedAt: now(), phase: "changes_requested",
    verification: "web", usage: "View frozen fixture", limitations: [], unverified: [], evidence, decision: null,
    invalidation: null, application: null, synchronization: null, blockedReason: null, attentionMessageId: null, completedAt: null };
  const directory = join(dataDir, "delivery-evidence", taskId, String(revision));
  await mkdir(directory, { recursive: true });
  for (const [id, bytes] of Object.entries(contents)) await writeFile(join(directory, id), bytes);
  store.raw.prepare(`UPDATE task_deliveries SET isCurrent = 0 WHERE taskId = ?`).run(taskId);
  store.raw.prepare(`INSERT INTO task_deliveries (taskId, revision, candidateId, isCurrent, prepared, version) VALUES (?, ?, ?, 1, '{}', ?)`)
    .run(taskId, revision, `${taskId}-${revision}`, JSON.stringify(version));
  return directory;
}

it.each(["queued addition", "previously streamed paragraph"] as const)("persists one mixed SDK reply with a %s and serves exact copies after reopening", async mode => {
  const root = await tempDir(), project = join(root, "project"), dataDir = join(root, "data");
  await mkdir(project);
  await exec("git", ["init", "--quiet", "--initial-branch=main"], { cwd: project });
  await writeFile(join(project, "copy.md"), "Visible project copy\n");
  const config = testConfig(project, dataDir, 4310), db = join(dataDir, "project.sqlite");
  let store = new Store(db);
  const origin = store.createSession("Original Main"), other = store.createSession("Other Main");
  store.renameSession(origin.id, origin.name);
  store.message(origin.id, "assistant", "Existing history");
  // Recreate the database layout as released before the new nullable column.
  store.raw.exec("ALTER TABLE messages DROP COLUMN outgoing");
  store.close();
  store = new Store(db);
  const task = store.insertTask(taskFixture(store, { status: "paused", originMainSessionId: origin.id }));
  const generated = join(outgoingDirectory(dataDir, origin.id), "report.md");
  const ref = (evidenceId: string, revision = 1) => ({ source: "review", taskId: task.id, revision, evidenceId });
  const shot = evidenceFixture(1, "shot", "screenshot", "capture.png", png, "image", "image/png");
  const clip = evidenceFixture(1, "clip", "video", "capture.mp4", video, "video", "video/mp4");
  const report = evidenceFixture(1, "proof", "document", "proof.md", "Recorded evidence", "document", "text/plain; charset=utf-8");
  const old = evidenceFixture(1, "baseline", "document", "prior.md", "Earlier baseline", "document", "text/plain; charset=utf-8");
  const newer = evidenceFixture(1, "revised", "document", "after.md", "This version", "document", "text/plain; charset=utf-8");
  const compare = { id: "parent", kind: "comparison", title: "Compare", description: "Both sides", createdAt: now(), phase: "candidate",
    before: { evidenceId: old.item.id, material: old.item.material, title: "Baseline", codeSha: "0".repeat(40), deliveryRevision: null },
    after: { evidenceId: newer.item.id, kind: "document", material: newer.item.material, title: "This version", codeSha: "1".repeat(40), deliveryRevision: 1 },
  } satisfies DeliveryEvidence;
  const testEvidence = { id: "command", kind: "test", title: "A command", description: "No file", createdAt: now(), phase: "candidate",
    check: { checkRef: "test", command: root, output: root, exitCode: 0, truncated: false } } satisfies DeliveryEvidence;
  const directory = await publishFixture(store, dataDir, task.id, 1, [shot.item, clip.item, report.item, compare, testEvidence],
    Object.fromEntries([shot, clip, report, old, newer].map(value => [value.item.id, value.bytes])));
  const mixed = { content: body, attachments: [{ source: "generated", name: "report.md" }, ref("shot"), { source: "project", path: "copy.md" },
    ref("clip"), ref("proof")] };
  const question = "Please send me the generated report, project copy and review evidence.";
  const supplement = "An unrelated supplemental question.";
  const answer = "Answer to the supplemental question.";
  const narration = mode === "previously streamed paragraph" ? "The originals are ready." : undefined;
  const send = anthropicToolResponse("send_message", mixed, "tool_use", "sent-fixture");
  // In this mode the same provider turn saves an earlier paragraph before its attachment tool runs.
  const sendReply = narration ? anthropicTextResponse(narration).split("event: message_delta")[0] +
    send.slice(send.indexOf("event: content_block_start")).replaceAll('"index":0', '"index":1') : send;
  const requests: unknown[] = [];
  const replies = [anthropicToolResponse("write", { path: generated, content: "Generated report\n" }, "tool_use", "write-fixture"),
    anthropicToolResponse("send_message", { ...mixed, [root]: origin.id }, "tool_use", "rejected-fixture"),
    anthropicToolResponse("get_task", { taskId: task.id, reviewRevision: 1 }, "tool_use", "get-fixture"),
    sendReply, anthropicTextResponse(answer)];
  let releaseSend!: () => void;
  const holdSend = new Promise<void>(resolve => { releaseSend = resolve; });
  const model = createServer(async (req, res) => {
    let payload = "";
    for await (const chunk of req) payload += chunk;
    const index = requests.push(JSON.parse(payload)) - 1;
    if (index === 3) await holdSend;
    res.writeHead(200, { "content-type": "text/event-stream" }).end(replies[index] ?? anthropicTextResponse("Unexpected model call"));
  });
  model.listen(0, "127.0.0.1");
  await once(model, "listening");
  const address = model.address();
  if (!address || typeof address === "string") throw new Error("Fixture model has no port");
  let app: Awaited<ReturnType<typeof buildFixtureServer>> | undefined;
  let runtime: Runtime | undefined;
  try {
    const models = await ModelRuntime.create({ refreshOnCreate: false });
    models.registerProvider("outgoing-fixture", { baseUrl: `http://127.0.0.1:${address.port}`, apiKey: "offline", api: "anthropic-messages",
      models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 2000,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
    const factory = new AgentFactory(config, store, createAgentSession, { models, provider: "outgoing-fixture", model: "fixture" });
    runtime = new Runtime(config, store, factory);
    const events: TaskEvent[] = [], terminal: ReplyActivity[] = [];
    const activeReply = () => store.currentReplyActivities().find(item => item.sessionId === origin.id);
    const settled = () => !runtime!.snapshot().busySessionIds.includes(origin.id);
    let atCommit: ReplyActivity | undefined;
    store.onEvent(event => {
      if (event.sessionId !== origin.id) return;
      events.push(event);
      if ((event.data.message as Message | undefined)?.outgoing?.length) atCommit = activeReply();
    });
    store.onReplyActivity(event => { if (event.sessionId === origin.id && event.status !== "running") terminal.push(event); });
    const taskBefore = store.task(task.id), reviewBefore = store.deliveryVersion(task.id, 1);
    await runtime.send(origin.id, question);
    await waitFor(() => requests.length === 4);
    const a = store.messages(origin.id).find(row => row.content === question)!;
    const started = activeReply()!;
    expect(started.segment?.anchorUserMessageId).toBe(a.id);
    if (!narration) {
      await runtime.send(origin.id, supplement);
      await waitFor(() => runtime!.mainLayer.agents.get(origin.id)?.actor?.sdk.pendingMessageCount === 1);
    }
    releaseSend();
    await waitFor(settled);
    if (narration) {
      // The successful tool must not request another completion on its own.
      expect(requests).toHaveLength(4);
      await runtime.send(origin.id, supplement);
      await waitFor(settled);
    }
    expect(requests).toHaveLength(5);
    expect(JSON.stringify(requests[3])).not.toContain(supplement);
    expect(JSON.stringify(requests[4]).split(supplement)).toHaveLength(2);
    const recorded = store.messages(origin.id);
    const b = recorded.find(row => row.content === supplement)!;
    const sent = recorded.find(row => row.outgoing?.length)!;
    if (narration) {
      expect(recorded.find(row => row.content === narration)).toMatchObject({ id: started.segment!.id, anchorUserMessageId: a.id });
      expect(sent.id).not.toBe(started.segment!.id);
    } else expect(sent.id).toBe(started.segment!.id);
    expect(atCommit).toMatchObject({ id: started.id, segment: { id: sent.id, anchorUserMessageId: a.id } });
    expect(terminal).toEqual([
      expect.objectContaining({ id: started.id, status: "completed", segment: expect.objectContaining({ id: sent.id, anchorUserMessageId: a.id }),
        message: expect.objectContaining({ id: sent.id, outgoing: sent.outgoing }) }),
      expect.objectContaining({ status: "completed", message: expect.objectContaining({ anchorUserMessageId: b.id, content: answer }) }),
    ]);
    expect(store.messages(other.id)).toEqual([]);
    expect(orderChatHistory(recorded).map(row => row.content)).toEqual([
      "Existing history", question, ...(narration ? [narration] : []), body, supplement, answer,
    ]);
    expect(recorded[0]).toMatchObject({ content: "Existing history", outgoing: null });
    expect(sent).toMatchObject({ role: "assistant", type: "normal", content: body, anchorUserMessageId: a.id, taskId: null, delivery: null, reviewAttention: undefined,
      outgoing: [{ source: "generated" }, { source: "review", revision: 1, evidenceId: "shot" }, { source: "project" },
        { source: "review", evidenceId: "clip" }, { source: "review", evidenceId: "proof" }] });
    expect(events.filter(event => (event.data.message as Message | undefined)?.id === sent.id)).toEqual([
      expect.objectContaining({ data: expect.objectContaining({ message: expect.objectContaining({ outgoing: sent.outgoing }) }) }),
    ]);
    expect(events.filter(event => ["write", "send_message", "get_task"].includes(event.data.toolName ?? "")).map(event => [event.summary, event.data.output])).toEqual([
      ["write", undefined], ["write · 完成", undefined], ["send_message", undefined], ["send_message · 失败", undefined],
      ["get_task", undefined], ["get_task · 完成", undefined], ["send_message", undefined], ["send_message · 完成", undefined],
    ]);
    expect(JSON.stringify(events)).not.toContain(root);
    const safeModelResults = JSON.stringify(requests[3]);
    expect(safeModelResults).toContain("shareableReview");
    expect(safeModelResults).toContain("baselineRevision");
    expect(safeModelResults).not.toContain("decisionToken");
    const providerMessages = (requests[3] as { messages: { content?: { type: string; content?: unknown; tool_use_id?: string }[] }[] }).messages;
    const toolResult = (id: string) => providerMessages.flatMap(message => message.content ?? [])
      .find(item => item.type === "tool_result" && item.tool_use_id === id)?.content;
    expect(toolResult("rejected-fixture")).toBeDefined();
    expect(JSON.stringify(toolResult("rejected-fixture"))).not.toContain(root);
    expect(JSON.stringify(toolResult("get-fixture"))).not.toContain(root);
    expect(store.task(task.id)).toEqual(taskBefore);
    expect(store.deliveryVersion(task.id, 1)).toEqual(reviewBefore);
    expect((await readdir(join(dataDir, "attachments"))).sort()).toEqual(sent.attachments.map(file => file.id).sort());

    await rename(generated, `${generated}.moved`);
    await writeFile(generated, "Replacement generated file");
    await rm(join(project, "copy.md"));
    const first = evidenceFixture(2, "shot-new", "screenshot", "capture.png", Buffer.concat([png, Buffer.from("new")]), "image", "image/png");
    await publishFixture(store, dataDir, task.id, 2, [first.item], { [first.item.id]: first.bytes });
    await runtime.close();
    runtime = undefined;
    store.close();
    store = new Store(db);
    app = await buildFixtureServer(config, store, { logger: false });
    const read = (url: string) => app!.inject({ url, headers });
    const outgoing = (index: number, sessionId = origin.id) => `${messageUrl(sessionId)}/${sent.id}/outgoing/${index}`;
    const history = (await read(messageUrl(origin.id))).json<Message[]>();
    expect(orderChatHistory(history).map(message => message.id)).toEqual(orderChatHistory(recorded).map(message => message.id));
    expect(history.find(message => message.id === sent.id)).toMatchObject({ anchorUserMessageId: a.id, outgoing: sent.outgoing,
      replyActivity: { id: started.id, status: "completed", segment: { id: sent.id, anchorUserMessageId: a.id } } });
    for (const [name, expected] of [["report.md", "Generated report\n"], ["copy.md", "Visible project copy\n"]]) {
      const file = sent.attachments.find(file => file.name === name)!;
      const url = `${fixtureApi}/sessions/${origin.id}/attachments/${file.id}`;
      const response = await read(url);
      expect(response.statusCode).toBe(200);
      expect(response.body).toBe(expected);
      expect(response.headers["content-disposition"]).toContain(name);
      expect((await read(url.replace(origin.id, other.id))).statusCode).toBe(404);
    }
    // A size mismatch on the stored copy is not a successful download.
    const copied = sent.attachments[0]!;
    await writeFile(join(dataDir, "attachments", copied.id), "Oversized replacement bytes");
    const changedCopy = await read(`${fixtureApi}/sessions/${origin.id}/attachments/${copied.id}`);
    expect(changedCopy.statusCode).toBe(404);
    expect(changedCopy.body).not.toContain(root);
    for (const [index, item] of [[1, shot], [3, clip], [4, report]] as const) {
      const response = await read(outgoing(index));
      expect(response.statusCode).toBe(200);
      expect(response.rawPayload).toEqual(item.bytes);
      expect(response.headers).toMatchObject({ "content-type": item.item.material.mimeType, "cache-control": "private, no-store",
        "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'" });
      const download = await read(`${outgoing(index)}?download=1`);
      expect(download.rawPayload).toEqual(item.bytes);
      expect(download.headers["content-disposition"]).toBe(`attachment; filename*=UTF-8''${item.item.material.name}`);
    }
    expect((await read(outgoing(0))).statusCode).toBe(404);
    expect((await read(outgoing(1, other.id))).statusCode).toBe(404);
    expect((await read(outgoing(1).replace(fixtureProjectId, "P-000000000002"))).statusCode).toBe(404);
    expect((await read(`${outgoing(1)}?evidenceId=shot-new`)).statusCode).toBe(400);
    expect((await app.inject({ url: outgoing(1), headers: { ...headers, origin: "https://elsewhere.invalid" } })).statusCode).toBe(403);
    expect((await app.inject({ url: outgoing(1), headers: { host: "elsewhere.invalid" } })).statusCode).toBe(403);
    await writeFile(join(directory, "shot"), Buffer.alloc(png.length, 1));
    const unavailable = await read(`${outgoing(1)}?download=1`);
    expect(unavailable.statusCode).toBe(404);
    expect(unavailable.json()).toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    expect(unavailable.headers["content-disposition"]).toBeUndefined();
    expect(unavailable.body).not.toContain(root);
    expect((await read(`${fixtureApi}/tasks/${task.id}/deliveries/1`)).json()).toMatchObject({ version: { revision: 1 }, current: false, review: null });
  } finally {
    releaseSend();
    await app?.close();
    await runtime?.close();
    store.close();
    model.closeAllConnections();
    await new Promise<void>(resolve => model.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
}, 25_000);

it("rejects an invalid group before committing and binds both comparison sides independently", async () => {
  const root = await tempDir(), project = join(root, "project"), dataDir = join(root, "data");
  await mkdir(project);
  await exec("git", ["init", "--quiet", "--initial-branch=main"], { cwd: project });
  const config = testConfig(project, dataDir, 4310), store = new Store(join(dataDir, "project.sqlite"));
  const origin = store.createSession("Origin"), other = store.createSession("Other");
  const task = store.insertTask(taskFixture(store, { status: "paused", originMainSessionId: origin.id }));
  const taskChat = store.createSession(task.title, task.id);
  const foreign = store.insertTask(taskFixture(store, { status: "paused", originMainSessionId: other.id }));
  const generated = { source: "generated", name: "report.md" };
  const output = outgoingDirectory(dataDir, origin.id);
  await mkdir(output, { recursive: true });
  await writeFile(join(output, generated.name), "Original bytes");
  const ref = (evidenceId: string, revision = 2, taskId = task.id) => ({ source: "review", taskId, revision, evidenceId });
  const before = evidenceFixture(1, "prior", "document", "same.pdf", "Prior PDF", "download", "application/octet-stream");
  const after = evidenceFixture(2, "next", "document", "same.pdf", "Next PDF", "download", "application/octet-stream");
  const archive = evidenceFixture(2, "archive", "file", "export.zip", "Unrelated file", "download", "application/octet-stream");
  const fallbackReport = evidenceFixture(2, "report-file", "file", "report.txt", "Read-only report", "document", "text/plain; charset=utf-8");
  const corrupt = evidenceFixture(2, "corrupt", "document", "corrupt.md", "Original", "document", "text/plain; charset=utf-8");
  const comparison = { id: "comparison", kind: "comparison", title: "Comparison", description: "Both sides", createdAt: now(), phase: "candidate",
    before: { evidenceId: before.item.id, material: before.item.material, kind: "document", title: "Baseline", codeSha: "1".repeat(40), deliveryRevision: 1 },
    after: { evidenceId: after.item.id, material: after.item.material, kind: "document", title: "Candidate", codeSha: "2".repeat(40), deliveryRevision: 2 },
  } satisfies DeliveryEvidence;
  await publishFixture(store, dataDir, task.id, 1, [before.item], { prior: before.bytes });
  const directory = await publishFixture(store, dataDir, task.id, 2, [comparison, archive.item, fallbackReport.item, corrupt.item],
    { prior: before.bytes, next: after.bytes, archive: archive.bytes, "report-file": fallbackReport.bytes, corrupt: Buffer.from("Tampered") });
  await publishFixture(store, dataDir, foreign.id, 1, [before.item], { prior: before.bytes });
  const controlled = controlledFactory(config, store, async () => "");
  const runtime = new Runtime(config, store, controlled.factory);
  let app: Awaited<ReturnType<typeof buildFixtureServer>> | undefined;
  try {
    await runtime.send(origin.id, "Start the original Main");
    await runtime.send(other.id, "Start the other Main");
    await runtime.send(taskChat.id, "Start TaskLead");
    await waitFor(() => controlled.runs.length === 3 && !runtime.snapshot().busySessionIds.length);
    const actor = (id: string) => controlled.inputs.find(input => input.sessionId === id)!;
    expect(actor(taskChat.id).tools.some(def => def.name === "send_message")).toBe(false);
    const call = (args: unknown) => invoke(actor(origin.id), "send_message", args);
    const messagesBefore = store.messages(origin.id);
    const eventSeqBefore = store.lastSeq;
    const lookup = (taskId: string, revision?: number) => invoke(actor(origin.id), "get_task", { taskId, reviewRevision: revision });
    const exact = toolData(await lookup(task.id, 1));
    expect(exact).toMatchObject({ shareableReview: { revision: 1, materials: [{ evidenceId: "prior", name: "same.pdf" }] } });
    expect(JSON.stringify(exact)).not.toContain(root);
    expect(JSON.stringify(exact)).not.toContain("decisionToken");
    expect(toolData(await lookup(task.id))).toMatchObject({ shareableReview: { revision: 2,
      materials: [expect.objectContaining({ evidenceId: "prior", side: "before", baselineRevision: 1 }),
        expect.objectContaining({ evidenceId: "next", side: "after" }), expect.objectContaining({ evidenceId: "report-file" }),
        expect.objectContaining({ evidenceId: "corrupt" })] } });
    await expect(lookup(foreign.id, 1)).rejects.toMatchObject({ code: "OUTGOING_REVIEW_NOT_FOUND" });
    await expect(lookup(task.id, 99)).rejects.toMatchObject({ code: "DELIVERY_NOT_FOUND" });
    await expect(invoke(actor(other.id), "send_message", { content: body, attachments: [ref("prior", 1)] }))
      .rejects.toMatchObject({ code: "OUTGOING_REVIEW_NOT_FOUND" });
    for (const [args, code] of [
      [{ content: "  ", attachments: [generated] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, sessionId: other.id, attachments: [generated] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, id: "msg-000000000001", anchorUserMessageId: "msg-000000000002", attachments: [generated] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, attachments: [null] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, attachments: null }, "INVALID_SEND_MESSAGE"],
      [{ content: body, attachments: [generated, { ...ref("prior"), revision: "2" }] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, attachments: [generated, { ...ref("prior"), [root]: "unexpected" }] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, attachments: Array(6).fill(generated) }, "INVALID_SEND_MESSAGE"],
      [{ content: body, type: "completion", attachments: [generated] }, "INVALID_SEND_MESSAGE"],
      [{ content: body, type: "attention", attachments: [generated] }, "INVALID_OUTGOING_TYPE"],
      [{ content: body, attachments: [generated, ref("prior", 1, foreign.id)] }, "OUTGOING_REVIEW_NOT_FOUND"],
      [{ content: body, attachments: [generated, ref("next", 1)] }, "OUTGOING_EVIDENCE_NOT_FOUND"],
      [{ content: body, attachments: [generated, ref("comparison")] }, "OUTGOING_EVIDENCE_NOT_FOUND"],
      [{ content: body, attachments: [generated, ref("archive")] }, "OUTGOING_EVIDENCE_NOT_FOUND"],
      [{ content: body, attachments: [generated, ref("corrupt")] }, "DELIVERY_EVIDENCE_UNAVAILABLE"],
      [{ content: body, attachments: [generated, { ...generated, name: "missing.md" }] }, "OUTGOING_FILE_UNAVAILABLE"],
    ] as const) {
      await expect(call(args)).rejects.toMatchObject({ code, message: expect.not.stringContaining(root) });
    }
    expect(store.messages(origin.id)).toEqual(messagesBefore);
    expect(store.eventList().filter(event => event.seq > eventSeqBefore && event.kind === "message")).toEqual([]);
    await expect(readdir(join(dataDir, "attachments"))).rejects.toMatchObject({ code: "ENOENT" });
    store.raw.exec(`CREATE TRIGGER reject_outgoing BEFORE INSERT ON events WHEN json_type(NEW.data, '$.message.outgoing') = 'array'
      BEGIN SELECT RAISE(ABORT, 'Fixture blocked the final message event'); END;`);
    await expect(call({ content: body, attachments: [generated, ref("prior")] })).rejects.toMatchObject({ code: "OUTGOING_SAVE_FAILED" });
    expect(store.messages(origin.id)).toEqual(messagesBefore);
    expect(store.sessionAttachments(origin.id)).toEqual([]);
    expect(await readdir(join(dataDir, "attachments"))).toEqual([]);
    store.raw.exec("DROP TRIGGER reject_outgoing");
    const sent = toolData<{ messageId: string }>(await call({ content: body, attachments: [ref("prior"), ref("next")] }));
    const message = store.messages(origin.id).at(-1)!;
    expect(message).toMatchObject({ id: sent.messageId, outgoing: [
      { source: "review", revision: 2, side: "before", baselineRevision: 1 }, { source: "review", revision: 2, side: "after" }], attachments: [] });
    const textOnly = await call({ content: "Ordinary text" });
    expect(textOnly.terminate).toBeUndefined();
    expect(store.messages(origin.id).at(-1)).toMatchObject({ content: "Ordinary text", type: "normal", outgoing: null });
    await call({ content: "Existing attention", type: "attention" });
    expect(store.messages(origin.id).at(-1)).toMatchObject({ type: "attention", outgoing: null });
    app = await buildFixtureServer(config, store, { logger: false });
    attachFixtureRuntime(app, runtime);
    const read = (index: number) => app!.inject({ url: `${messageUrl(origin.id)}/${message.id}/outgoing/${index}`, headers });
    const baseline = await read(0), candidate = await read(1);
    expect(baseline.rawPayload).toEqual(before.bytes);
    expect(candidate.rawPayload).toEqual(after.bytes);
    expect(baseline.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''same.pdf");
    await rm(join(directory, "prior"));
    expect((await read(0)).json()).toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    expect((await read(1)).rawPayload).toEqual(after.bytes);
  } finally {
    await app?.close();
    await runtime.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
