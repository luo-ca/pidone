import type { FastifyInstance } from "fastify";
import { serviceModelSettingsFile, type ServiceConfig } from "./config.js";
import { registerModelRoutes } from "./model-routes.js";
import { ModelSettingsStore } from "./model-settings.js";
import { createModelTransport } from "./model-transport.js";
import type { ProjectAccess } from "./project-runtime.js";
import { AppError } from "./store.js";

export function registerServiceModelRoutes(app: FastifyInstance, config: ServiceConfig, projects: ProjectAccess) {
  const store = new ModelSettingsStore(serviceModelSettingsFile(config));
  const transport = createModelTransport();
  const pendingRequests = new Set<{ cancel(): void; done: Promise<void> }>();
  let closing = false;
  registerModelRoutes(app, "/api", () => {
    if (closing) throw new AppError(503, "SERVICE_CLOSING", "PiDone 服务正在关闭");
    return {
      store, transport, piDir: config.piDir,
      changed: () => projects.broadcast("models"),
      onStop: cancel => {
        let finish!: () => void;
        const request = { cancel, done: new Promise<void>(resolve => { finish = resolve; }) };
        pendingRequests.add(request);
        return () => { pendingRequests.delete(request); finish(); };
      },
    };
  });
  // Abort before Fastify waits for outstanding HTTP responses, independently
  // of any project shutdown; no project lease owns these requests.
  app.addHook("preClose", async () => {
    closing = true;
    const requests = [...pendingRequests];
    for (const request of requests) request.cancel();
    await Promise.all(requests.map(request => request.done));
    try { await transport.close(); }
    finally { store.close(); }
  });
}
