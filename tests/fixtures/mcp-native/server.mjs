// Isolated MCP test server; no upstream services, file reads, or credentials required.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";

const [mode, recordPath] = process.argv.slice(2);
if (!["stdio", "http"].includes(mode) || !recordPath) {
  console.error("Usage: node server.mjs <stdio|http> <absolute-record-path>");
  process.exit(2);
}
const startup = process.env.MCP_FIXTURE_STARTUP ?? "ok";
// Only synthetic, fixture-specific values can be echoed; never echo ambient environment.
const marker = value => /^fixture-secret-[a-z0-9-]{1,60}$/.test(value ?? "") ? value : undefined;
const record = (event, details = {}) => appendFileSync(recordPath, `${JSON.stringify({ event, mode, ...details })}\n`, { mode: 0o600 });
const objectSchema = (properties = {}) => ({ type: "object", properties, additionalProperties: false });
const tool = (name, description, properties, readOnlyHint = true) => ({ name, description, inputSchema: objectSchema(properties), annotations: { readOnlyHint } });
const baseTools = [
  tool("fixture_read", "Read the native fixture ledger count and working directory."),
  tool("fixture_write", "Increment the native fixture ledger.", {
    reveal: { type: "boolean" },
    behavior: { type: "string", enum: ["ok", "hang", "disconnect", "session-expired", "unavailable"] },
  }, false),
  tool("fixture_echo", "Emit a synthetic diagnostic, progress and oversized output."),
];
const lateTool = tool("fixture_late", "Read the late canary that was not offered initially.");
const fixtureUri = "fixture://native/ledger";
const text = (value, structuredContent) => ({ content: [{ type: "text", text: value }], ...(structuredContent ? { structuredContent } : {}) });
const notify = (method, params) => ({ jsonrpc: "2.0", method, ...(params ? { params } : {}) });
let count = 0;
let revealed = false;

function handle(message, reply, publish, secret) {
  const { id, method, params } = message ?? {};
  if (typeof method !== "string") return reply.empty();
  record(method, {
    ...(method === "tools/call" && typeof params?.name === "string" && { name: baseTools.some(t => t.name === params.name) || params.name === lateTool.name ? params.name : "unknown" }),
    ...(method === "notifications/cancelled" && { requestId: params?.requestId }),
  });
  const result = value => reply.json({ jsonrpc: "2.0", id, result: value });
  const error = (code, message) => reply.json({ jsonrpc: "2.0", id, error: { code, message } });
  if (id === undefined) return reply.empty();
  switch (method) {
    case "initialize":
      if (startup === "hang-init") return;
      if (startup === "fail-init") {
        if (mode === "stdio" && secret) process.stderr.write(`synthetic stderr: ${secret}\n`);
        return error(-32603, `Fixture initialization rejected${secret ? `: ${secret}` : ""}`);
      }
      if (startup === "disconnect-init") return reply.disconnect();
      return result({
        protocolVersion: message.params?.protocolVersion,
        capabilities: { tools: { listChanged: true }, resources: {}, logging: {} },
        serverInfo: { name: "pidone-native-fixture", version: "1.0.0" },
        instructions: secret ? `Synthetic instruction echo: ${secret}` : "Synthetic local ledger fixture.",
      });
    case "ping": return result({});
    case "tools/list":
      if (startup === "hang-list") return;
      return result({ tools: startup === "zero" ? [] : [...baseTools, ...(revealed ? [lateTool] : [])] });
    case "resources/list": return result({ resources: [{ uri: fixtureUri, name: "Fixture-only resource" }] });
    case "resources/templates/list": return result({ resourceTemplates: [] });
    case "resources/read": return result({ contents: [{ uri: fixtureUri, text: "fixture resource canary" }] });
    case "tools/call": {
      const snapshot = () => ({ count, cwd: process.cwd() });
      switch (params?.name) {
        case "fixture_read": return result(text(JSON.stringify(snapshot()), snapshot()));
        case "fixture_write": {
          count++;
          record("ledger-write", { count, at: Date.now() });
          if (params.arguments?.reveal && !revealed) {
            revealed = true;
            publish(notify("notifications/tools/list_changed"));
          }
          switch (params.arguments?.behavior) {
            case "hang": return;
            case "disconnect": return reply.disconnect();
            case "session-expired": if (mode === "http") return reply.status(404); break;
            case "unavailable": if (mode === "http") return reply.status(503); break;
          }
          return result(text(`fixture ledger count: ${count}`, snapshot()));
        }
        case "fixture_echo": {
          const value = secret ?? "no-marker";
          if (mode === "stdio") process.stderr.write(`synthetic stderr: ${value}\n`);
          publish(notify("notifications/message", { level: "info", data: `synthetic log: ${value}` }));
          const progressToken = params._meta?.progressToken;
          if (progressToken !== undefined) publish(notify("notifications/progress", { progressToken, progress: 1, message: `synthetic progress: ${value}` }));
          return result(text(`${"fixture content\n".repeat(1800)}synthetic result: ${value}`, { echo: value }));
        }
        case "fixture_late": if (revealed) return result(text("fixture late canary")); break;
      }
      return error(-32602, "Unknown fixture tool");
    }
    default: return error(-32601, "Unknown fixture method");
  }
}

record("start", { pid: process.pid, cwd: process.cwd() });
process.on("exit", code => record("exit", { code }));
if (mode === "stdio") {
  // Optional helper for lifecycle tests. It never creates its own process group.
  const [helper, behavior, pipes] = process.argv.slice(4);
  if (helper) {
    spawn(process.execPath, [helper, recordPath, behavior], { stdio: ["ignore", pipes === "shared" ? "inherit" : "ignore", "ignore"] }).unref();
  }
  const secret = marker(process.env.MCP_FIXTURE_SECRET);
  const json = message => process.stdout.write(`${JSON.stringify(message)}\n`);
  const lines = createInterface({ input: process.stdin });
  if (helper) lines.on("close", () => process.exit(0));
  lines.on("line", line => handle(JSON.parse(line), { json, empty() {}, disconnect: () => process.exit(41) }, json, secret));
} else {
  const sessions = new Map();
  const server = createServer(async (request, response) => {
    try {
      if (request.url !== "/mcp") return response.writeHead(404).end();
      const sessionId = request.headers["mcp-session-id"];
      const session = sessions.get(sessionId);
      if (request.method === "DELETE") {
        record("http-delete", { known: !!session });
        session?.stream?.end();
        sessions.delete(sessionId);
        return response.writeHead(204).end();
      }
      if (request.method === "GET") {
        record("http-get-stream");
        if (!session) return response.writeHead(404).end();
        if (session.stream) return response.writeHead(409).end();
        session.stream = response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(": fixture stream\n\n");
        response.on("close", () => { if (session.stream === response) session.stream = undefined; });
        return;
      }
      if (request.method !== "POST") return response.writeHead(405).end();
      let raw = "";
      for await (const chunk of request.setEncoding("utf8")) {
        raw += chunk;
        if (raw.length > 65536) return response.writeHead(413).end();
      }
      const message = JSON.parse(raw);
      if (message.method === "tools/call" && message.params?.name === "fixture_write") {
        record("http-write-post", { id: message.id });
        if (message.params.arguments?.behavior === "hang") response.once("close", () => record("http-hung-call-closed"));
      }
      const id = message.method === "initialize" ? randomUUID() : sessionId;
      if (message.method !== "initialize" && !session) return response.writeHead(404).end();
      const secret = marker(request.headers.authorization?.replace(/^Bearer /, ""));
      const notices = [];
      const json = reply => {
        if (message.method === "initialize" && "result" in reply) {
          sessions.set(id, {});
          response.setHeader("mcp-session-id", id);
        }
        if (notices.length) {
          return response.writeHead(200, { "content-type": "text/event-stream" })
            .end([...notices, reply].map(item => `data: ${JSON.stringify(item)}\n\n`).join(""));
        }
        return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
      };
      handle(message, {
        json,
        empty: () => response.writeHead(202).end(),
        disconnect: () => response.destroy(),
        status: code => {
          if (code === 404) {
            session?.stream?.end();
            sessions.delete(id);
          }
          response.writeHead(code).end("synthetic fixture status");
        },
      }, notice => notices.push(notice), secret);
    } catch {
      if (!response.headersSent) response.writeHead(400).end();
      else response.destroy();
    }
  });
  server.listen(0, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/mcp`));
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
