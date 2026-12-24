import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { McpGrantAuthority } from "./mcp-grants.js";
import { projectRuntime } from "./project-request.js";
import type { Runtime } from "./runtime.js";
import { AppError } from "./store.js";

const path = "/agent-resources/mcp-grants";
const emptyQuery = z.strictObject({});
const invalid = () => new AppError(400, "MCP_GRANTS_INVALID_INPUT", "项目 MCP 授权请求格式无效");

/** Mount inside registerRuntimeRoutes, under bindProjectRequests. Resolve from that request's Runtime only. */
export function registerMcpGrantRoutes(app: FastifyInstance, authorityFor: (runtime: Runtime) => McpGrantAuthority) {
  const read = {
    onRequest: async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "private, no-store");
      if (!emptyQuery.safeParse(request.query).success) throw invalid();
    },
  };
  app.get(path, read, request => authorityFor(projectRuntime(request)).view());
  app.put(path, {
    ...read,
    errorHandler(error, request, reply) {
      const code = (error as { code?: string }).code;
      if (code === "FST_ERR_CTP_INVALID_JSON_BODY" || code === "FST_ERR_CTP_EMPTY_JSON_BODY") {
        const safe = invalid();
        return reply.code(safe.status).send({ code: safe.code, message: safe.message });
      }
      return app.errorHandler(error, request, reply);
    },
  }, request => ({ versions: authorityFor(projectRuntime(request)).update(request.body) }));
}
