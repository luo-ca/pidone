import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { transition, elapsed } from "./clock.mjs";

export async function handle(request, response, dir) {
  await mkdir(dir, { recursive: true });
  const path = join(dir, "clock.json");
  let state = { now: 0, total: 0, since: null, status: "ready" };
  try { state = JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (request.method === "POST") {
    let body = "";
    for await (const chunk of request) body += chunk;
    state = transition(state, JSON.parse(body));
    await writeFile(path, JSON.stringify(state));
  }
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ ...state, seconds: elapsed(state) }));
}
