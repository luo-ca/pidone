// Record only synthetic test values; never dump the inherited environment.
import { writeFileSync } from "node:fs";

const [observationPath, fixturePath, recordPath, ...args] = process.argv.slice(2);
writeFileSync(observationPath, JSON.stringify({
  cwd: process.cwd(), args,
  syntheticReferenceIsLiteral: process.env.MCP_FIXTURE_VALUE === "prefix:${MCP_TRANSPORT_OTHER} $(not-a-command):suffix",
  inheritedCanary: Object.hasOwn(process.env, "MCP_TRANSPORT_HOST_CANARY"),
  inheritedRuntimeFlags: Object.hasOwn(process.env, "NODE_OPTIONS"),
  hasPath: !!process.env.PATH,
}));
process.argv = [process.execPath, fixturePath, "stdio", recordPath];
await import(new URL("../mcp-native/server.mjs", import.meta.url));
