import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const types = { ".html": "text/html", ".css": "text/css", ".mjs": "text/javascript" };
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path === "/clock") {
      const { handle } = await import("./clock-store.mjs");
      return await handle(request, response, process.env.CLOCK_STORE ?? ".pidone/clock");
    }
    const file = path === "/" ? "index.html" : path.slice(1);
    if (!/^[\w-]+\.(html|mjs|css)$/.test(file) || file === "server.mjs") throw Error();
    const data = await readFile(file);
    response.writeHead(200, { "Content-Type": types[extname(file)] + "; charset=utf-8", "Cache-Control": "no-store" });
    response.end(data);
  } catch { response.writeHead(404).end("Not found"); }
});
server.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? "127.0.0.1", () => {
  process.send?.({ port: server.address().port });
});
process.on("disconnect", () => process.exit());
