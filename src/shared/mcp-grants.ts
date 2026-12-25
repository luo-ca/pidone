import { z } from "zod";
import { roleSchema, type Role } from "./contracts.js";
import {
  mcpGrantSchema, mcpServerIdSchema, mcpToolScopeSchema, mcpVersionSchema,
  type McpServerView, type McpToolScope,
} from "./mcp-servers.js";

const unique = <T>(items: T[], key: (item: T) => string) => new Set(items.map(key)).size === items.length;
const nonemptyNames = mcpToolScopeSchema.shape.toolNames.min(1)
  .refine(names => unique(names, name => name));

/** The durable ceiling for one actor; no settings write version, aliases or future selections. */
export const mcpRoleScopeSchema = z.array(mcpToolScopeSchema.refine(scope => scope.toolNames.length > 0)).max(1000)
  .refine(scopes => unique(scopes, scope => scope.serverId));
export type McpRoleScope = z.infer<typeof mcpRoleScopeSchema>;

const changeSchema = z.discriminatedUnion("action", [
  mcpGrantSchema.safeExtend({ action: z.literal("set"), expectedServerVersion: mcpVersionSchema, toolNames: nonemptyNames }),
  // Omit toolNames to remove the whole stored reference, even if its server no longer exists.
  z.strictObject({ action: z.literal("remove"), serverId: mcpServerIdSchema, toolNames: nonemptyNames.optional() }),
]);
export const mcpRoleGrantUpdateSchema = z.strictObject({
  role: roleSchema,
  expectedVersion: mcpVersionSchema,
  changes: z.array(changeSchema).min(1).max(1000).refine(changes => unique(changes, change => change.serverId)),
});
export const mcpProjectGrantUpdateSchema = z.strictObject({
  roles: z.array(mcpRoleGrantUpdateSchema).min(1).max(3).refine(roles => unique(roles, entry => entry.role)),
});
export type McpProjectGrantUpdate = z.infer<typeof mcpProjectGrantUpdateSchema>;

/** Safe, lightweight project-setting catalog; settings for the target live in the global library. */
export type McpGrantCandidate = Pick<McpServerView, "id" | "name" | "enabled" | "version" | "connectionVersion" | "type" | "lastTest" | "inventory"> & {
  grantable: boolean;
};
export interface McpStoredGrantView extends McpToolScope {
  /** Names no longer in a safe inventory are omitted; removal by server ID is always possible. */
  unavailableToolCount: number;
  status: "available" | "disabled" | "target-changed" | "deleted" | "inventory-unavailable";
}
export interface McpRoleGrantView {
  version: number;
  assignments: McpStoredGrantView[];
}
export interface McpProjectGrantView {
  servers: McpGrantCandidate[];
  roles: Record<Role, McpRoleGrantView>;
}
export interface McpRoleGrantSnapshot {
  /** For editing or validating a draft only. Store just scopes in an accepted task/actor ceiling. */
  version: number;
  scopes: McpRoleScope;
}
