import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { modelAssignmentsSchema, modelSaveSchema, modelTestSchema, type ModelSettings } from "../shared/model-settings.js";
import type { ModelSettingsStore } from "./model-settings.js";
import { testModelConnection } from "./model-test.js";
import type { ModelTransport } from "./model-transport.js";

interface ModelRouteContext {
  store: ModelSettingsStore;
  transport: ModelTransport;
  read(): Promise<ModelSettings>;
  changed(): void;
  onStop(cancel: () => void): () => void;
}

/** Both scopes use the same contract; only their readiness source and lifetime differ. */
export function registerModelRoutes(app: FastifyInstance, prefix: string, context: (request: FastifyRequest) => ModelRouteContext) {
  app.get(`${prefix}/model-settings`, (request, reply) => {
    z.object({}).strict().parse(request.query);
    reply.header("Cache-Control", "no-store");
    return context(request).read();
  });
  app.post(`${prefix}/models`, (request) => {
    const { store, changed } = context(request);
    const result = store.save(modelSaveSchema.parse(request.body));
    changed();
    return result;
  });
  app.post(`${prefix}/model-settings`, (request) => {
    const { store, changed } = context(request);
    const result = store.assign(modelAssignmentsSchema.parse(request.body));
    changed();
    return result;
  });
  app.post(`${prefix}/models/test`, async (request, reply) => {
    const { store, transport, onStop } = context(request);
    const { connection, previousKey } = store.draft(modelTestSchema.parse(request.body));
    const controller = new AbortController();
    const abort = () => controller.abort();
    const close = () => { if (!reply.raw.writableFinished) abort(); };
    const offStop = onStop(abort);
    request.raw.once("aborted", abort);
    reply.raw.once("close", close);
    if (request.raw.aborted || reply.raw.destroyed) close();
    try {
      return await testModelConnection(connection, { signal: controller.signal, previousKey, fetch: transport.fetchFor(connection) });
    } finally {
      offStop();
      request.raw.off("aborted", abort);
      reply.raw.off("close", close);
    }
  });
}
