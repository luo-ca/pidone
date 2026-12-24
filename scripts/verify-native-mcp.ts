// Production HTTP + Pi SDK acceptance. No saved model library or fallback provider.
import { strict as assert } from "node:assert";
import { channel } from "node:diagnostics_channel";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import type { ToolResultMessage } from "@earendil-works/pi-ai";
import { parseSessionEntries } from "@earendil-works/pi-coding-agent";
import { modelSaveSchema } from "../src/shared/model-settings.js";
import type { Message, Snapshot } from "../src/shared/contracts.js";
import type { MainMcpActionCard, MainMcpActionDecision } from "../src/shared/main-mcp-actions.js";
import type { McpProjectGrantView } from "../src/shared/mcp-grants.js";
import type { McpServerView, McpTestResult } from "../src/shared/mcp-servers.js";
import { httpName, mainName, startMcpPreview, stdioName } from "./preview-native-mcp.js";

const mode = process.argv[2] === "--fixtures" ? "--fixtures" : process.argv[2] === "--live" ? "--live" : undefined;
const report = { mode, status: "failed", stage: "configuration", node: process.version, platform: process.platform,
  evidence: {} as Record<string, unknown> };
const selected = modelSaveSchema.safeParse({ protocol: process.env.PIDONE_MCP_TEST_PROTOCOL,
  modelId: process.env.PIDONE_MCP_TEST_MODEL_ID, baseUrl: process.env.PIDONE_MCP_TEST_BASE_URL,
  apiKey: process.env.PIDONE_MCP_TEST_API_KEY, expectedRevision: 0 });
// A user-selected upstream only. Keep credentials out of the native agent's inherited environment.
delete process.env.PIDONE_MCP_TEST_API_KEY;
const explicitLive = selected.success && selected.data.apiKey && /^https:\/\//i.test(selected.data.baseUrl);
if (process.argv.length !== 3 || (mode !== "--fixtures" && mode !== "--live")) {
  console.error("Usage: pnpm exec tsx scripts/verify-native-mcp.ts --fixtures|--live");
  process.exitCode = 2;
} else if (mode === "--live" && !explicitLive) {
  report.status = "missing_or_invalid_dedicated_configuration";
  console.log(JSON.stringify(report));
  process.exitCode = 2;
} else {
  type Wire = { event: string; name?: string; known?: boolean; cwd?: string };
  let preview: Awaited<ReturnType<typeof startMcpPreview>> | undefined;
  let unsubscribe: (() => void) | undefined;
  try {
    report.stage = "startup";
    preview = await startMcpPreview(mode === "--live" && selected.success ? selected.data : "global");
    const { origin, examplesDir, project, main, ledger } = preview;
    async function api<T>(path: string, data?: object, method = data ? "POST" : "GET") {
      const response = await fetch(`${origin}/api${path}`, { method, signal: AbortSignal.timeout(30_000),
        ...(data && { headers: { origin, "sec-fetch-site": "same-origin", "content-type": "application/json" }, body: JSON.stringify(data) }) });
      assert(response.ok);
      return await response.json() as T;
    }
    async function wire(name: string): Promise<Wire[]> {
      try { return (await readFile(ledger(name), "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as Wire); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    }
    const events = async (name: string) => (await wire(name)).map(row => row.event);
    const counts = (rows: Wire[], event: string) => rows.filter(row => row.event === event).length;
    async function wait(test: () => Promise<boolean>, ms = 150_000) {
      const end = performance.now() + ms;
      while (performance.now() < end) { if (await test()) return; await delay(200); }
      throw new Error("condition_timeout");
    }
    const handshake = ["start", "initialize", "notifications/initialized", "tools/list", "exit"];
    const importSample = async (name: string) => (await api<McpServerView[]>("/mcp/import", {
      source: await readFile(`${examplesDir}/${name}.json`, "utf8"),
    }))[0]!;
    if (mode === "--fixtures") {
      report.stage = "import_and_independent_test";
      assert.deepEqual(await api("/projects"), []);
      const imported = [await importSample("stdio"), await importSample("http")];
      assert.deepEqual(imported.map(row => [row.name, row.type, row.lastTest]), [[stdioName, "stdio", null], [httpName, "http", null]]);
      assert.deepEqual(await events(stdioName), []);
      assert.deepEqual(await events(httpName), ["start"]);
      for (const row of imported) {
        const { testId, expectedVersion } = await api<{ testId: string; expectedVersion: number }>(`/mcp/${row.id}/test/preview`, { expectedVersion: row.version });
        assert.deepEqual(await events(row.name), row.type === "stdio" ? [] : ["start"]);
        const tested = await api<McpTestResult>(`/mcp/${row.id}/test/confirm`, { testId, expectedVersion, confirmed: true });
        assert.equal(tested.result.status, "success");
        const tools = tested.inventory?.tools.map(tool => tool.name).sort();
        assert.deepEqual(tools, ["fixture_echo", "fixture_read", "fixture_write"]);
        const observed = await events(row.name);
        assert.deepEqual(observed, row.type === "stdio" ? handshake : [...handshake.slice(0, -1), "http-delete"]);
        if (row.type === "http") assert((await wire(row.name)).some(entry => entry.event === "http-delete" && entry.known));
        report.evidence[row.type] = { tools, events: observed, businessCalls: 0 };
      }
      await preview.cleanup();
      report.evidence.cleanup = "STDIO exit and HTTP session DELETE observed; isolated HTTP process reaped on service shutdown";
    } else {
      assert(project && main && selected.success);
      const mainId = main.id;
      const base = `/projects/${project.id}`, session = `${base}/sessions/${mainId}`;
      const cards = () => api<MainMcpActionCard[]>(`${session}/mcp-actions`);
      const current = () => api<McpProjectGrantView>(`${base}/agent-resources/mcp-grants`);
      const snapshot = () => api<Snapshot>(`${base}/snapshot`);
      const statusSample = await importSample("stdio");
      const upstream = new URL(selected.data.baseUrl).origin;
      const opened = new WeakSet<object>();
      let successfulResponses = 0;
      const created = channel("undici:request:create"), headers = channel("undici:request:headers");
      const observeRequest = (raw: unknown) => {
        const { request } = raw as { request: { origin: string; method: string } };
        if (request.method === "POST" && String(request.origin) === upstream) opened.add(request);
      };
      const observeResponse = (raw: unknown) => {
        const { request, response } = raw as { request: object; response: { statusCode: number } };
        if (opened.has(request) && response.statusCode >= 200 && response.statusCode < 300) successfulResponses++;
      };
      created.subscribe(observeRequest);
      headers.subscribe(observeResponse);
      unsubscribe = () => { created.unsubscribe(observeRequest); headers.unsubscribe(observeResponse); };
      const transcript = async () => {
        const file = main.transcript();
        return file ? parseSessionEntries(await readFile(file, "utf8")).flatMap(entry => entry.type === "message" ? [entry.message] : []) : [];
      };
      async function send(content: string) {
        const previous = (await transcript()).length, before = successfulResponses;
        const { message, accepted } = await api<{ accepted: boolean; message: Message }>(`${session}/messages`, { content });
        assert(accepted && message.content === content);
        await wait(async () => !(await snapshot()).busySessionIds.includes(mainId));
        const sdk = (await transcript()).slice(previous);
        assert(successfulResponses > before && sdk.some(entry => entry.role === "assistant" && entry.stopReason === "stop"));
        const tools = sdk.filter((entry): entry is ToolResultMessage => entry.role === "toolResult" && !entry.isError);
        return { message, tools, upstream2xx: successfulResponses - before };
      }
      const approve = (card: MainMcpActionCard, data: MainMcpActionDecision) => api<MainMcpActionCard>(`${session}/mcp-actions/${card.id}/decision`, data);
      report.stage = "live_query";
      const query = await send(`Is ${stdioName} configured or tested? Which of its MCP tools can Main use in this project? Just check and tell me; do not test or change anything.`);
      assert(query.tools.some(result => result.toolName === "mcp_status" && JSON.stringify(result.content).includes(statusSample.name)));
      assert.deepEqual(await cards(), []);
      assert.deepEqual(await events(stdioName), []);
      report.evidence.query = { tool: "mcp_status", upstream2xx: query.upstream2xx, wireEvents: 0 };

      report.stage = "live_proposal";
      const source = JSON.parse(await readFile(`${examplesDir}/stdio.json`, "utf8")).mcpServers[stdioName];
      const args = [source.args[0], "stdio", ledger(mainName)];
      const proposal = await send(`I trust this repository's synthetic MCP fixture. Please propose adding the STDIO server ${mainName}, testing it and then letting me review Main tool access in this project. Use executable ${JSON.stringify(source.command)} with these exact arguments: ${JSON.stringify(args)}. No credentials. Use this project as the working directory. Wait for my confirmation; don't create a task.`);
      assert(proposal.tools.some(result => result.toolName === "propose_mcp_action"));
      const [card] = (await cards()).filter(row => row.requestId === proposal.message.id);
      assert(card?.status === "pending" && card.action === "save-and-test" && card.server.name === mainName);
      assert(card.target?.type === "stdio" && card.target.command === source.command && "actualCwd" in card.target);
      const reviewedCwd = card.target.actualCwd;
      assert.equal(reviewedCwd, project.path);
      assert.deepEqual(card.target.args, args);
      assert.deepEqual(card.credentialFields, []);
      assert.deepEqual(card.roles.map(entry => entry.role), ["main"]);
      assert(!(await api<McpServerView[]>("/mcp")).some(row => row.name === mainName));
      assert.deepEqual(await events(mainName), []);
      report.evidence.proposal = { tool: "propose_mcp_action", upstream2xx: proposal.upstream2xx, wireEvents: 0 };

      report.stage = "original_card_decisions";
      const grant = await approve(card, { requestId: card.requestId, expectedRevision: card.revision, decision: "confirm", action: "save-and-test" });
      assert(grant.id === card.id && grant.requestId === card.requestId && grant.action === "grant" && grant.status === "pending");
      assert(grant.steps.save?.status === "success" && grant.steps.test?.status === "success" && grant.inventory?.toolNames.includes("fixture_read"));
      assert.deepEqual((await current()).roles.main.assignments, []);
      assert.deepEqual(await events(mainName), handshake);
      const resolved = await approve(grant, { requestId: grant.requestId, expectedRevision: grant.revision, decision: "confirm", action: "grant",
        selections: [{ role: "main", toolNames: ["fixture_read"] }] });
      assert(resolved.status === "resolved" && resolved.steps.grant?.status === "success");
      const { roles } = await current();
      assert.deepEqual(roles.main.assignments.map(row => row.toolNames), [["fixture_read"]]);
      assert.deepEqual([roles.taskLead.assignments, roles.worker.assignments], [[], []]);
      report.evidence.decisions = { sameCard: true, test: handshake, grant: ["fixture_read"] };

      report.stage = "live_read_only_call";
      const read = await send("Use the approved MCP fixture to read its current ledger count. Tell me what the tool returned; do not change the ledger.");
      const alias = `mcp__pd_${resolved.server.id!.slice(4)}_v${resolved.server.connectionVersion}__fixture_read`;
      assert(read.tools.some(result => result.toolName === "tool_search"));
      assert(read.tools.some(result => result.toolName === alias && result.content.some(part =>
        part.type === "text" && part.text.includes('"count":0'))));
      assert.deepEqual((await wire(mainName)).filter(row => row.event === "tools/call").map(row => row.name), ["fixture_read"]);
      assert.deepEqual(await events(stdioName), []);
      assert.deepEqual((await snapshot()).tasks, []);
      report.evidence.call = { tool: "fixture_read", upstream2xx: read.upstream2xx, wireCalls: 1 };
      report.stage = "cleanup";
      // Stop the project so the second STDIO exit can be inspected before the sandbox is removed.
      await api(`${base}/stop`, { confirmed: true });
      const records = await wire(mainName);
      const starts = records.filter(row => row.event === "start");
      assert(starts.length >= 2 && starts.every(row => row.cwd === reviewedCwd));
      assert.equal(counts(records, "exit"), starts.length);
      report.evidence.cleanup = { stdioExits: counts(records, "exit"), projectCwdMatched: true };
    }
    report.status = "passed";
    report.stage = "complete";
  } catch { process.exitCode = 1; }
  finally {
    unsubscribe?.();
    try { await preview?.cleanup(); }
    catch { report.status = "failed"; report.stage = "cleanup"; process.exitCode = 1; }
    // Never print request/response content, resolved paths, provider diagnostics or the credentials.
    console.log(JSON.stringify(report));
  }
}
