// Real STDIO handshake fixture for the team picker. No browser/network access.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const record = process.argv[2];
const tool = (name, description) => ({ name, description, inputSchema: { type: "object", additionalProperties: false } });
const tools = [
  tool("browser_take_screenshot", "浏览器截图 / Take a browser screenshot"),
  tool("page_snapshot", "Read the accessibility tree"),
  ...Array.from({ length: 24 }, (_, index) => tool(`fixture_capability_with_a_long_name_${index}`, `Supplementary fixture tool ${index}`)),
];
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  appendFileSync(record, `${JSON.stringify({ event: method })}\n`);
  if (id === undefined) continue;
  const result = method === "initialize" ? {
    protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "team-matrix-fixture", version: "1.0" },
  } : method === "tools/list" ? { tools } : method === "ping" ? {} : undefined;
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error: { code: -32601, message: "Fixture only lists tools" } }) })}\n`);
}
