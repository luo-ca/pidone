import { z } from "zod";
import type { SkillScope, SkillSource } from "./agent-resources.js";
import type { McpRoleGrantSnapshot, McpRoleScope } from "./mcp-grants.js";
import { mcpToolScopeSchema } from "./mcp-servers.js";

export const executionRoles = ["taskLead", "worker"] as const;
export type ExecutionRole = typeof executionRoles[number];
const roles = <T extends z.ZodType>(item: T) => z.strictObject({ taskLead: item, worker: item });
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
export const managedExecutionModelSchema = z.strictObject({
  source: z.literal("managed"), connectionId: z.string().regex(/^MC-[0-9a-f]{12}$/), fingerprint,
});
export const executionModelSchema = z.discriminatedUnion("source", [
  managedExecutionModelSchema,
  z.strictObject({ source: z.literal("legacy"), provider: z.string().min(1), modelId: z.string().min(1), fingerprint }),
]);
export const executionSkillIdsSchema = z.array(z.string().regex(/^S-(?:[0-9a-f]{12}|x[0-9a-f]{64})$/))
  .refine(ids => new Set(ids).size === ids.length, "Duplicate Skill identity");
export const executionTeamSelectionSchema = roles(z.strictObject({ model: executionModelSchema, skillIds: executionSkillIdsSchema }));
// Keep the wire/store parser independent of the project-role settings module
// (which imports the shared role contract and would form an initialization cycle).
const executionMcpScopeSchema: z.ZodType<McpRoleScope> = z.array(mcpToolScopeSchema.refine(scope => scope.toolNames.length > 0))
  .max(1000).refine(scopes => new Set(scopes.map(scope => scope.serverId)).size === scopes.length);
export const executionTeamSchema = executionTeamSelectionSchema.extend({
  // Omission is the legacy no-MCP selection. An explicit selection covers both roles, even when empty.
  mcp: roles(executionMcpScopeSchema).optional(),
});
export type ExecutionMcpReview = Record<ExecutionRole, McpRoleGrantSnapshot>;
export const taskExecutionTeamInputSchema = z.strictObject({ expectedTeam: executionTeamSelectionSchema.nullable(), team: executionTeamSelectionSchema });

export type ManagedExecutionModel = z.infer<typeof managedExecutionModelSchema>;
export type ExecutionModel = z.infer<typeof executionModelSchema>;
export type ExecutionTeamSelection = z.infer<typeof executionTeamSelectionSchema>;
export type ExecutionTeam = z.infer<typeof executionTeamSchema>;
export type TaskExecutionTeamInput = z.infer<typeof taskExecutionTeamInputSchema>;
export const executionPresetIdSchema = z.string().regex(/^EP-[0-9a-f]{12}$/);
const version = z.number().int().positive();
export const executionPresetFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  models: roles(managedExecutionModelSchema),
  // Omission = models only; two present empty arrays = clear shared selection.
  skills: roles(executionSkillIdsSchema).optional(),
});
export const executionPresetSchema = executionPresetFieldsSchema.extend({ id: executionPresetIdSchema, version });
export const executionPresetEditSchema = executionPresetFieldsSchema.extend({ expectedVersion: version });
export const executionPresetDeleteSchema = z.strictObject({ expectedVersion: version, confirmed: z.literal(true) });
export type ExecutionPresetFields = z.infer<typeof executionPresetFieldsSchema>;
export type ExecutionPreset = z.infer<typeof executionPresetSchema>;

export interface ExecutionSkillOption {
  id: string;
  name: string;
  description: string;
  scope: SkillScope;
  sources: SkillSource[];
  available: boolean;
}
export type ExecutionSkillIssue = {
  code: "SKILL_UNAVAILABLE" | "SKILL_NOT_LOADED" | "SKILL_PROJECT_ONLY" | "SKILL_NAME_CONFLICT";
  skillId: string;
  name?: string;
};
export type ExecutionSelectionIssue = { role: ExecutionRole } & (
  | ({ kind: "skill" } & ExecutionSkillIssue)
  | { kind: "model"; code: string; message: string }
);
export interface ExecutionModelOption {
  ref: ExecutionModel;
  modelId: string;
  /** Managed protocol or Pi provider. No full endpoint or route credentials. */
  provider: string;
  endpointHost?: string; // Keep ref.connectionId available to distinguish otherwise identical managed labels.
}
export type ExecutionSkillDefaults = Record<ExecutionRole, { skillIds: string[]; projectSkillIds: string[] }>;
export interface ExecutionCandidates {
  models: ExecutionModelOption[];
  skills: ExecutionSkillOption[];
  defaults: Record<ExecutionRole, ExecutionSkillDefaults[ExecutionRole] & { model: ExecutionModel | null }>;
  issues: ExecutionSelectionIssue[];
}

/** Re-expand models/Skills from destination defaults, not the outgoing draft. Keep invalid IDs visible for correction.
 * A caller applying a preset to an existing team draft keeps that draft's MCP selection separately.
 */
export function applyExecutionPreset(preset: ExecutionPresetFields, defaults: ExecutionSkillDefaults): ExecutionTeamSelection {
  const role = (key: ExecutionRole) => ({
    model: preset.models[key],
    skillIds: preset.skills ? [...new Set([...preset.skills[key], ...defaults[key].projectSkillIds])] : [...defaults[key].skillIds],
  });
  return { taskLead: role("taskLead"), worker: role("worker") };
}

/** Only project-scoped resources are omitted. Keep invalid/unknown shared refs so saving cannot silently drop them. */
export function portableExecutionPreset(name: string, team: ExecutionTeam, includeSkills: boolean, skills: readonly ExecutionSkillOption[]): ExecutionPresetFields | null {
  const { taskLead, worker } = team;
  if (taskLead.model.source !== "managed" || worker.model.source !== "managed") return null;
  const projectIds = new Set(skills.filter(skill => skill.scope === "project").map(skill => skill.id));
  return {
    name, models: { taskLead: taskLead.model, worker: worker.model },
    ...(includeSkills && { skills: {
      taskLead: taskLead.skillIds.filter(id => !projectIds.has(id)),
      worker: worker.skillIds.filter(id => !projectIds.has(id)),
    } }),
  };
}

export function executionModelsEqual(a: ExecutionModel, b: ExecutionModel): boolean {
  return a.fingerprint === b.fingerprint && (a.source === "managed"
    ? b.source === "managed" && a.connectionId === b.connectionId
    : b.source === "legacy" && a.provider === b.provider && a.modelId === b.modelId);
}
