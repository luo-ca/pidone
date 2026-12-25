import { z } from "zod";

export const mcpServerIdSchema = z.string().regex(/^MCP-[a-f0-9]{32}$/, "无效的 MCP 服务器标识");
export const mcpVersionSchema = z.number().int().positive().safe();
export const mcpServerRevisionSchema = z.object({ serverId: mcpServerIdSchema, expectedVersion: mcpVersionSchema }).strict();
const reservedKeys = new Set(["__proto__", "constructor", "prototype"]);
export const mcpServerNameSchema = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "MCP 服务器名称仅允许字母、数字、下划线和连字符")
  .refine(name => !reservedKeys.has(name.toLowerCase()), "MCP 服务器名称不可使用保留字");
export const mcpNamespaceKey = (name: string) => name.toLowerCase().replaceAll("-", "_");

const variablePart = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
export const mcpVariableNames = (value: string) => [...new Set(Array.from(value.matchAll(variablePart), match => match[1]!))];
const executableSyntax = /(?:^\s*!|`|\$[A-Za-z_0-9{([@$!*?#-]|%[A-Za-z_][A-Za-z0-9_]*%)/;
const control = /[\u0000-\u001f\u007f]/;
const literal = z.string().max(4096).refine(value => !control.test(value) && !executableSyntax.test(value), "连接目标必须是字面量，不支持表达式或控制字符");
const requiredLiteral = literal.refine(value => value.trim().length > 0, "连接目标不能为空");
const credentialValue = (validCharacters: (value: string) => boolean) => z.string().max(8192).refine(value =>
  validCharacters(value) && !value.includes("\\${") && value.trim() !== "[REDACTED]" &&
  !executableSyntax.test(value.replace(variablePart, "_")),
  "凭据值仅支持字面量和 ${VAR} 引用");
const envKey = z.string().max(128).regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
// Target, routing and connection-handling headers belong to the transport.
const reservedHeader = /^(?:host|connection|content-length|transfer-encoding|proxy-.*|upgrade|te|trailer|keep-alive|mcp-session-id|mcp-protocol-version|last-event-id)$/i;
const headerKey = z.string().max(128).regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/).refine(key => !reservedHeader.test(key), "不允许覆盖传输专用请求头");
function dictionary<T extends z.ZodType>(key: z.ZodString, value: T) {
  return z.unknown().refine(input => {
    if (!input || typeof input !== "object" || Array.isArray(input)) return false;
    if (![Object.prototype, null].includes(Object.getPrototypeOf(input))) return false;
    const keys = Object.keys(input);
    return keys.length <= 64 && new Set(keys.map(key => key.trim().toLowerCase())).size === keys.length &&
      keys.every(name => !reservedKeys.has(name.trim().toLowerCase()));
  }, "字段映射无效、存在冲突或超过限制").pipe(z.record(key, value));
}
const envSchema = dictionary(envKey, credentialValue(value => !value.includes("\0")));
const headersSchema = dictionary(headerKey, credentialValue(value => !control.test(value) && /^[\x20-\xff]*$/.test(value)));
const stdioFields = { command: requiredLiteral, args: z.array(literal).max(128).optional(), cwd: requiredLiteral.optional() };
const httpFields = { url: requiredLiteral.refine(value => {
  if (!/^https?:\/\//i.test(value) || value !== value.trim() || /[\\?#]/.test(value)) return false;
  const url = URL.canParse(value) ? new URL(value) : null;
  return !!url?.hostname && !url.username && !url.password;
}, "请提供不带账号、查询参数或片段的 HTTP(S) 地址").transform(value => new URL(value).href) };
const common = { enabled: z.boolean().optional() };
const stdioSchema = z.object({ ...common, type: z.literal("stdio").optional(), ...stdioFields, env: envSchema.optional() }).strict();
const httpSchema = z.object({ ...common, type: z.enum(["http", "streamable-http"]).optional(), ...httpFields, headers: headersSchema.optional() }).strict();
const createFields = { name: mcpServerNameSchema };
export const mcpCreateSchema = z.union([stdioSchema.extend(createFields), httpSchema.extend(createFields)]);
export type McpCreate = z.input<typeof mcpCreateSchema>;

function credentialEdit<T extends z.ZodType>(values: T) {
  return z.discriminatedUnion("action", [z.object({ action: z.literal("retain") }).strict(),
    z.object({ action: z.literal("clear") }).strict(), z.object({ action: z.literal("replace"), values }).strict()]);
}
const editFields = { ...createFields, expectedVersion: mcpVersionSchema };
/** Full target replacement; omitting args/cwd removes them. Credential disposition is explicit. */
export const mcpEditSchema = z.discriminatedUnion("type", [
  z.object({ ...editFields, type: z.literal("stdio"), ...stdioFields, env: credentialEdit(envSchema) }).strict(),
  z.object({ ...editFields, type: z.literal("http"), ...httpFields, headers: credentialEdit(headersSchema) }).strict(),
]);
export type McpEdit = z.input<typeof mcpEditSchema>;
export const mcpSetEnabledSchema = z.object({ expectedVersion: mcpVersionSchema, enabled: z.boolean() }).strict();

export const mcpImportSchema = z.object({ mcpServers: dictionary(mcpServerNameSchema, z.union([stdioSchema, httpSchema])) }).strict()
  .refine(input => Object.keys(input.mcpServers).length > 0, "导入至少需要一项配置");
export const mcpImportJsonSchema = z.object({ source: z.string().min(1).max(512 * 1024) }).strict();

/** Exact object keys are checked before JSON.parse's last-key-wins behavior can affect a write. */
export function parseMcpImportJson(source: string): unknown {
  let parsed: unknown;
  try { parsed = JSON.parse(source); }
  catch { throw new SyntaxError("Invalid MCP configuration JSON"); }
  const objects: Set<string>[] = [];
  for (const token of source.matchAll(/"(?:[^"\\]|\\[\s\S])*"[ \t\r\n]*:?|[{}]/g)) {
    if (token[0] === "{") objects.push(new Set());
    else if (token[0] === "}") objects.pop();
    else if (token[0].endsWith(":")) {
      const key: string = JSON.parse(token[0].slice(0, -1));
      const keys = objects.at(-1)!;
      if (keys.has(key)) throw new SyntaxError("Duplicate configuration key");
      keys.add(key);
    }
  }
  return parsed;
}

export interface McpCredentialField { key: string; variables: string[] }
export type McpPublicTarget =
  | { type: "stdio"; command: string; args: string[]; cwd?: string }
  | { type: "http"; url: string };
export interface McpToolSummary { name: string; description?: string }
export interface McpToolInventory { version: number; connectionVersion: number; testedAt: string; tools: McpToolSummary[] }
export const mcpTestFailureSchema = z.enum(["configuration", "connection", "timeout", "invalid-tools", "close"]);
export type McpTestFailure = z.infer<typeof mcpTestFailureSchema>;
export type McpTestOutcome =
  | { status: "success"; toolCount: number }
  | { status: "failed"; reason: McpTestFailure }
  | { status: "cancelled" };
export type McpLastTest = McpTestOutcome & { finishedAt: string };
export interface McpServerView {
  id: string;
  name: string;
  enabled: boolean;
  version: number;
  connectionVersion: number;
  type: McpPublicTarget["type"];
  /** Null if a known secret now occurs in a non-credential field; never confirm this target. */
  target: McpPublicTarget | null;
  credentialFields: McpCredentialField[];
  lastTest: McpLastTest | null;
  inventory: McpToolInventory | null;
}
export type McpTestPreviewTarget = Exclude<McpPublicTarget, { type: "stdio" }> |
  (Extract<McpPublicTarget, { type: "stdio" }> & { actualCwd: string });
export interface McpTestPreview {
  serverId: string;
  expectedVersion: number;
  connectionVersion: number;
  name: string;
  target: McpTestPreviewTarget;
  credentialFields: McpCredentialField[];
  risk: "local-program" | "network";
}
export interface McpTestResult {
  serverId: string;
  testedVersion: number;
  result: McpLastTest;
  inventory: McpToolInventory | null;
}

const toolName = z.string().min(1).max(128).regex(/^[A-Za-z0-9_.-]+$/).refine(name => !reservedKeys.has(name));
/** New grants bind to a tested inventory; existing grants/snapshots use the narrower stable identity. */
export const mcpToolScopeSchema = z.object({
  serverId: mcpServerIdSchema, connectionVersion: mcpVersionSchema, toolNames: z.array(toolName).max(1000),
}).strict().refine(scope => new Set(scope.toolNames).size === scope.toolNames.length, "工具选择不能重复");
export const mcpGrantSchema = z.object({ ...mcpToolScopeSchema.shape, inventoryVersion: mcpVersionSchema }).strict()
  .refine(scope => new Set(scope.toolNames).size === scope.toolNames.length, "工具选择不能重复");
export type McpToolScope = z.infer<typeof mcpToolScopeSchema>;
export type McpGrant = z.infer<typeof mcpGrantSchema>;
