import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import {
  executionPresetDeleteSchema, executionPresetEditSchema, executionPresetFieldsSchema, executionPresetIdSchema,
  taskExecutionTeamInputSchema, taskMcpTeamInputSchema,
} from "../shared/execution-presets.js";
import { executionCandidates, ExecutionSelectionError, validateExecutionPreset } from "./execution-presets.js";
import { projectRuntime } from "./project-request.js";
import { AppError } from "./store.js";
import { TaskMcpSelectionError } from "./mcp-grants.js";

const noQuery = z.strictObject({});
const taskId = z.string().regex(/^[A-Za-z0-9-]{1,128}$/);
const taskIdFor = (request: FastifyRequest) => input(taskId, (request.params as { id: unknown }).id);
const idFor = (request: FastifyRequest) => executionPresetIdSchema.parse((request.params as { id: unknown }).id);
function input<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  // Don't reflect arbitrary extra field names from an invalid request.
  if (!result.success) throw new AppError(400, "INVALID_INPUT", "执行方案请求格式不正确");
  return result.data;
}

export function registerExecutionPresetRoutes(app: FastifyInstance) {
  const read = {
    onRequest: async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "private, no-store");
      input(noQuery, request.query);
    },
  };
  const write = {
    ...read,
    errorHandler: (error: Error & { code?: string }, request: FastifyRequest, reply: FastifyReply) => {
      if (error instanceof ExecutionSelectionError || error instanceof TaskMcpSelectionError)
        return reply.code(error.status).send({ code: error.code, message: error.message, issues: error.issues });
      if (error.code === "FST_ERR_CTP_INVALID_JSON_BODY" || error.code === "FST_ERR_CTP_EMPTY_JSON_BODY")
        return reply.code(400).send({ code: "INVALID_INPUT", message: "执行方案请求格式不正确" });
      return app.errorHandler(error, request, reply);
    },
  };
  app.get("/tasks/:id/execution-team", read, request => ({ team: projectRuntime(request).taskExecutionTeam(taskIdFor(request)) }));
  app.post("/tasks/:id/execution-team", write, async request => ({
    team: await projectRuntime(request).applyTaskExecutionTeam(taskIdFor(request), input(taskExecutionTeamInputSchema, request.body)),
  }));
  app.get("/tasks/:id/mcp-team", read, request => projectRuntime(request).taskMcpTeam(taskIdFor(request)));
  app.post("/tasks/:id/mcp-team", write, request =>
    projectRuntime(request).applyTaskMcpTeam(taskIdFor(request), input(taskMcpTeamInputSchema, request.body)));
  app.get("/execution-team-candidates", read, request => executionCandidates(projectRuntime(request).factory));
  app.get("/execution-presets", read, request => ({ presets: projectRuntime(request).factory.modelSettingsStore.listExecutionPresets() }));
  app.post("/execution-presets", write, async (request, reply) => {
    const fields = input(executionPresetFieldsSchema, request.body);
    const { factory } = projectRuntime(request);
    await validateExecutionPreset(factory, fields);
    return reply.code(201).send(factory.modelSettingsStore.saveExecutionPreset(fields));
  });
  app.post("/execution-presets/:id", write, async request => {
    const id = idFor(request);
    const { expectedVersion, ...fields } = input(executionPresetEditSchema, request.body);
    const { factory } = projectRuntime(request);
    await validateExecutionPreset(factory, fields);
    return factory.modelSettingsStore.saveExecutionPreset(fields, { id, expectedVersion });
  });
  app.post("/execution-presets/:id/delete", write, async (request, reply) => {
    const id = idFor(request);
    const { expectedVersion } = input(executionPresetDeleteSchema, request.body);
    projectRuntime(request).factory.modelSettingsStore.deleteExecutionPreset(id, expectedVersion);
    return reply.code(204).send();
  });
}
