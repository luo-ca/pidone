import { z } from "zod";
import { roleSchema, type Role } from "./contracts.js";
import {
  mcpCreateSchema, mcpServerRevisionSchema, mcpToolScopeSchema, mcpVersionSchema,
  type McpCredentialField, type McpLastTest, type McpPublicTarget, type McpTestFailure, type McpTestPreviewTarget,
} from "./mcp-servers.js";

const unique = <T>(values: readonly T[]) => new Set(values).size === values.length;
const grantRoles = z.array(roleSchema).min(1).max(3).refine(unique);
const referenceOnly = mcpCreateSchema.refine(config => "command" in config
  ? Object.values(config.env ?? {}).every(value => /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value))
  : Object.values(config.headers ?? {}).every(value => /^(?:Bearer )?\$\{[A-Za-z_][A-Za-z0-9_]*\}$/i.test(value)),
"Use environment variable references, not credentials, in Main");

/** Main tool input. Existing targets must be selected by their verified identity and revision, not a display name. */
export const proposeMainMcpActionSchema = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("add"), config: referenceOnly, test: z.boolean().optional(), roles: grantRoles.optional() })
    .refine(input => (!input.roles || input.test === true) && (!input.test || input.config.enabled !== false)),
  z.strictObject({ operation: z.literal("test"), ...mcpServerRevisionSchema.shape, roles: grantRoles.optional() }),
  z.strictObject({ operation: z.literal("grant"), ...mcpServerRevisionSchema.shape, roles: grantRoles }),
]);

/** SDK tool input projection. Use input mode because the canonical create schema normalizes HTTP URLs.
 * The executor must still call MainMcpActions.propose with the raw `proposal` value. */
export const proposeMainMcpToolParameters = z.toJSONSchema(z.strictObject({ proposal: proposeMainMcpActionSchema }), { io: "input" });

export const mainMcpActionSchema = z.enum(["save", "test", "save-and-test", "grant"]);
export type MainMcpAction = z.infer<typeof mainMcpActionSchema>;
const selection = z.strictObject({ role: roleSchema, toolNames: mcpToolScopeSchema.shape.toolNames.min(1).refine(unique) });
export type MainMcpGrantSelection = z.infer<typeof selection>;
const decisionFields = { requestId: z.string().min(1).max(128), expectedRevision: mcpVersionSchema };
/** User decision input only. Never expose this schema as an Agent tool. */
export const mainMcpActionDecisionSchema = z.union([
  z.strictObject({ ...decisionFields, decision: z.literal("confirm"), action: z.enum(["save", "test", "save-and-test"]) }),
  z.strictObject({ ...decisionFields, decision: z.literal("confirm"), action: z.literal("grant"),
    selections: z.array(selection).min(1).max(3).refine(choices => unique(choices.map(choice => choice.role))) }),
  z.strictObject({ ...decisionFields, decision: z.literal("cancel"), action: mainMcpActionSchema }),
]);
export type MainMcpActionDecision = z.infer<typeof mainMcpActionDecisionSchema>;

export type MainMcpStep = "save" | "test" | "grant";
export type MainMcpStepResult =
  | { status: "not-run" | "running" | "cancelled" | "unknown" }
  | { status: "success" }
  | { status: "failed"; reason: McpTestFailure | "conflict" | "stale" | "unavailable" | "no-tools" };

export interface MainMcpActionCard {
  id: string;
  projectId: string;
  sessionId: string;
  requestId: string;
  createdAt: string;
  expiresAt: string;
  revision: number;
  action: MainMcpAction;
  status: "pending" | "applying" | "cancelling" | "resolved" | "cancelled" | "expired";
  server: {
    id: string | null;
    name: string;
    type: McpPublicTarget["type"];
    enabled: boolean;
    version: number | null;
    connectionVersion: number | null;
  };
  /** STDIO tests show the resolved executable and actualCwd; null means it cannot be safely shown. */
  target: McpPublicTarget | McpTestPreviewTarget | null;
  credentialFields: McpCredentialField[];
  risk: "local-program" | "network";
  steps: Partial<Record<MainMcpStep, MainMcpStepResult>>;
  lastTest: McpLastTest | null;
  roles: { role: Role; expectedVersion: number; previousToolNames: string[] }[];
  /** Exact names only, not descriptions, instructions, schemas or a wildcard. */
  inventory: { version: number; toolNames: string[] } | null;
  /** A nonempty selection replaces that role's grant for this server. Omitted roles are unchanged. */
  selections?: MainMcpGrantSelection[];
}
