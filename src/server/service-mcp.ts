import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { mcpServerIdSchema, mcpVersionSchema } from "../shared/mcp-servers.js";
import { projectIdSchema } from "../shared/projects.js";
import type { ServiceConfig } from "./config.js";
import { McpTestService, type McpTestOwner } from "./mcp-test.js";
import { projectApiPrefix, untilRequestCloses } from "./project-request.js";
import type { ProjectAccess } from "./project-runtime.js";
import { AppError } from "./store.js";

// Credential-bearing requests must not log unsanitized paths, query strings or parser diagnostics.
export function isServiceMcpRequest(request: FastifyRequest) {
  const isMcpPath = (path: string) => /^\/api\/(?:projects\/[^/]+\/)?mcp(?:\/|$)/.test(path) ||
    /^\/api\/projects\/[^/]+\/tasks\/[^/]+\/mcp-team(?:\/|$)/.test(path);
  const path = request.url.split("?", 1)[0] ?? "";
  if (isMcpPath(request.routeOptions.url ?? "") || isMcpPath(path)) return true;
  try { return isMcpPath(decodeURI(path)); } catch { return false; }
}

const version = z.strictObject({ expectedVersion: mcpVersionSchema });
const testIdSchema = z.uuid();
const decision = z.strictObject({ ...version.shape, testId: testIdSchema, confirmed: z.literal(true) });
const cancellation = z.strictObject({ testId: testIdSchema });
const emptyQuery = z.strictObject({});
const invalid = () => new AppError(400, "MCP_INVALID_INPUT", "MCP 请求格式无效");
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid();
  return parsed.data;
}

export function registerServiceMcpRoutes(app: FastifyInstance, config: ServiceConfig, projects: ProjectAccess) {
  const tests = projects.mcpTests ?? new McpTestService(config.root);
  const off = tests.library.subscribe(() => {
    try { projects.broadcast("mcp"); }
    catch { app.log.warn("MCP change notification failed"); }
  });
  app.addHook("preClose", async () => { await tests.stop(); });
  app.addHook("onClose", async () => {
    off();
    if (!projects.mcpTests) tests.library.close();
  });
  const serverId = (request: FastifyRequest) => parse(mcpServerIdSchema, (request.params as { serverId?: string }).serverId);
  const library = tests.library;
  for (const prefix of ["/api", projectApiPrefix]) {
    const base = `${prefix}/mcp`;
    const one = `${base}/:serverId`;
    const projectId = (request: FastifyRequest) => prefix === projectApiPrefix
      ? parse(projectIdSchema, (request.params as { projectId?: string }).projectId)
      : undefined;
    const projectExists = async (request: FastifyRequest) => {
      parse(emptyQuery, request.query);
      const id = projectId(request);
      if (id) await projects.get(id); // shared configuration reads and writes never use a Runtime lease
    };
    const owner = async (request: FastifyRequest, verify = true): Promise<McpTestOwner> => {
      parse(emptyQuery, request.query);
      const id = projectId(request);
      if (!id) return { kind: "global" };
      if (!projects.mcpTestProject) throw new AppError(503, "MCP_TEST_CONFIGURATION", "无法核对项目测试目录");
      return { kind: "project", projectId: id, binding: await projects.mcpTestProject(id, verify) };
    };
    app.get(base, async request => { await projectExists(request); return library.list(); });
    app.get(one, async request => { await projectExists(request); return library.detail(serverId(request)); });
    app.post(base, async (request, reply) => { await projectExists(request); return reply.code(201).send(library.create(request.body)); });
    app.post(`${base}/import`, { bodyLimit: 6 * 512 * 1024 + 1024 }, async (request, reply) => {
      await projectExists(request);
      return reply.code(201).send(library.importJson(request.body));
    });
    app.put(one, async request => { await projectExists(request); return library.edit(serverId(request), request.body); });
    app.post(`${one}/enabled`, async request => { await projectExists(request); return library.setEnabled(serverId(request), request.body); });
    app.post(`${one}/delete`, async (request, reply) => {
      await projectExists(request);
      library.delete(serverId(request), parse(version, request.body).expectedVersion);
      return reply.code(204).send();
    });
    app.post(`${one}/test/preview`, async request => {
      const { expectedVersion } = parse(version, request.body);
      return tests.prepare(serverId(request), expectedVersion, await owner(request));
    });
    app.post(`${one}/test/confirm`, async (request, reply) => {
      const { testId, expectedVersion } = parse(decision, request.body);
      return untilRequestCloses(request, reply, () => () => {}, async signal =>
        tests.confirm(serverId(request), testId, expectedVersion, await owner(request), signal));
    });
    app.post(`${one}/test/cancel`, async (request, reply) => {
      const { testId } = parse(cancellation, request.body);
      const result = await tests.cancel(serverId(request), testId, await owner(request, false));
      return result ?? reply.code(204).send();
    });
  }
}
