import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { attachmentLimits } from "../shared/contracts.js";
import { fileCreateSchema, fileSaveSchema, resourcePathSchema, skillCreateSchema, skillDeleteSchema, skillImportSchema, targetDeleteSchema } from "../shared/agent-resources.js";
import { AgentResources } from "./agent-resources.js";
import { serviceSkillsDir, type ServiceConfig } from "./config.js";
import type { ProjectAccess } from "./project-runtime.js";

export function registerServiceSkillsRoutes(app: FastifyInstance, config: ServiceConfig, projects: ProjectAccess) {
  const resources = new AgentResources({ globalSkillsDir: serviceSkillsDir(config) });
  const params = z.object({ id: z.string().regex(/^S-[a-z0-9]+$/) });
  const id = (request: { params: unknown }) => params.parse(request.params).id;
  const shared = <T extends { roles: unknown; selectionVersion: unknown }>({ roles: _roles, selectionVersion: _version, ...value }: T) => value;
  const changed = () => {
    try { projects.broadcast("skills"); }
    catch (error) { app.log.error({ err: error }, "Skill change notification failed"); }
  };
  app.addHook("onClose", async () => resources.close());
  app.get("/api/skills", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return resources.library();
  });
  app.get("/api/skills/:id", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return shared(await resources.detail(id(request)));
  });
  app.get("/api/skills/:id/file", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const { path } = z.object({ path: resourcePathSchema }).strict().parse(request.query);
    return resources.readFile(id(request), path);
  });
  app.post("/api/skills", async request => {
    const result = await resources.createSkill(skillCreateSchema.parse(request.body));
    changed(); return shared(result);
  });
  app.post("/api/skills/import", { bodyLimit: attachmentLimits.requestBytes }, async request => {
    const result = await resources.importSkill(skillImportSchema.parse(request.body));
    changed(); return shared(result);
  });
  app.post("/api/skills/:id/files", async request => {
    const input = fileCreateSchema.parse(request.body);
    const result = await resources.createFile(id(request), input.path, input.content);
    changed(); return result;
  });
  app.post("/api/skills/:id/file", async request => {
    const input = fileSaveSchema.parse(request.body);
    const result = await resources.saveFile(id(request), input.path, input.content, input.expectedVersion);
    changed(); return result;
  });
  app.post("/api/skills/:id/delete", async request => {
    const input = targetDeleteSchema.parse(request.body);
    const result = await resources.deleteTarget(id(request), input.path, input.expectedVersion);
    changed(); return result;
  });
  app.post("/api/skills/:id/delete-skill", async request => {
    const input = skillDeleteSchema.parse(request.body);
    const result = await resources.deleteSkill(id(request), input.expectedVersion);
    changed(); return result;
  });
}
