import { AsyncLocalStorage } from "node:async_hooks";
import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from "node:fs";
import { posix, win32 } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  isJsonRpcRequest, isJsonRpcResponse, McpAuthRequiredError, McpHttpError, McpSessionExpiredError,
  StdioTransport, StreamableHttpTransport, type JsonRpcMessage, type McpTransport,
} from "@earendil-works/pi-mcp";

export type ManagedMcpTransportConfig =
  | { command: string; args?: readonly string[]; env?: Readonly<Record<string, string>>; cwd?: string }
  | { url: string; headers?: Readonly<Record<string, string>> };

export type McpTransportAccess =
  | { phase: "start" }
  | { phase: "send"; message: JsonRpcMessage }
  | { phase: "dispatch"; method: "POST"; message: JsonRpcMessage }
  | { phase: "dispatch"; method: "GET"; message?: JsonRpcMessage };

export interface ManagedMcpTransportOptions {
  /** Absolute owner directory, e.g. the managed test directory or the actual role cwd. */
  baseCwd: string;
  /** Bind an independent test to the actual directory shown before confirmation. */
  expectedCwd?: string;
  /** Bind an independent test to the resolved executable shown before confirmation. */
  expectedCommand?: string;
  /** Must check the current owner and authority synchronously. A POST is checked here twice. */
  authorize: (access: McpTransportAccess) => boolean;
  /** Marks the current tool execution as potentially sent, after the final policy gate. */
  onBusinessDispatch?: () => void;
  signal?: AbortSignal;
  /** False for independent test (initialize + list only). Default is native behavior. */
  openGetStream?: boolean;
}

export interface ManagedMcpTransport extends McpTransport {
  readonly actualCwd?: string;
  /** Removes known configured and resolved values from text, before registering or emitting it. */
  redactText(text: string): string;
}

export type McpTransportErrorCode = "configuration" | "denied" | "cancelled" | "closed" | "connection" | "outcome-unknown";

export class McpTransportError extends Error {
  constructor(readonly code: McpTransportErrorCode, message: string) {
    super(message);
    this.name = "McpTransportError";
  }
}

const control = /[\u0000-\u001f\u007f]/;
const variables = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const expression = /(?:^\s*!|`|\$[A-Za-z_0-9{([@$!*?#-]|%[A-Za-z_][A-Za-z_0-9]*%)/;
const transportHeader = /^(?:host|connection|content-length|transfer-encoding|proxy-.*|upgrade|te|trailer|keep-alive|mcp-session-id|mcp-protocol-version|last-event-id)$/i;
const windows = process.platform === "win32";
const path = windows ? win32 : posix;
const stdioCloseTimeoutMs = 2_000;
// SDK 1.0.2 allows another 500 ms for stdin EOF before its SIGTERM-to-SIGKILL deadline.
const stdioNativeCloseBudgetMs = stdioCloseTimeoutMs + 750;
const configError = (message: string) => new McpTransportError("configuration", message);
const connectionError = () => new McpTransportError("connection", "MCP transport connection failed");
const unknownOutcome = () => new McpTransportError("outcome-unknown", "MCP tool operation outcome is unknown; the request was not replayed");

function windowsPath(value: string, absolute: boolean) {
  const localDrive = /^[A-Za-z]:[\\/]/.test(value);
  if ((absolute && !localDrive) || (!localDrive && /^[\\/]/.test(value))) return false;
  const tail = localDrive ? value.slice(3) : value;
  return !control.test(tail) && !/[:*?"<>|]/.test(tail) && tail.split(/[\\/]/).every(part =>
    part === "." || part === ".." || (!/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/i.test(part)));
}

/** Drive-absolute local .exe only; no Windows shell/shim lookup or drive-relative fallback. */
export function isSafeWindowsMcpExecutable(value: string): boolean {
  return windowsPath(value, true) && /\.exe$/i.test(value);
}

/** Resolve a presentation/launch cwd without reading any credential or starting a process. */
export function resolveMcpStdioCwd(baseCwd: string, cwd?: string): string {
  try {
    if (!path.isAbsolute(baseCwd) || control.test(baseCwd) || (windows && !windowsPath(baseCwd, true))) throw new Error();
    if (!statSync(baseCwd).isDirectory()) throw new Error();
    if (cwd !== undefined && (!cwd.trim() || control.test(cwd) || (windows && !windowsPath(cwd, false)))) throw new Error();
    const actual = realpathSync.native(path.resolve(baseCwd, cwd ?? "."));
    if (!statSync(actual).isDirectory() || (windows && !windowsPath(actual, true))) throw new Error();
    return actual;
  } catch {
    throw configError("MCP working directory is not an available directory for this owner");
  }
}

function minimumEnvironment(): { search: string[]; env: Record<string, string> } {
  // Drop empty/relative PATH entries; they would make a bare command depend on a cwd.
  const search = (process.env.PATH ?? "").split(path.delimiter).filter(dir =>
    path.isAbsolute(dir) && !control.test(dir) && (!windows || windowsPath(dir, true)));
  const systemRoot = windows ? process.env.SystemRoot : undefined;
  if (windows && systemRoot && windowsPath(systemRoot, true)) {
    if (!search.length) search.push(win32.join(systemRoot, "System32"));
    return { search, env: { PATH: search.join(path.delimiter), SYSTEMROOT: systemRoot } };
  }
  if (!windows && !search.length) search.push("/usr/bin", "/bin");
  return { search, env: { PATH: search.join(path.delimiter) } };
}

function resolveCommand(command: string, cwd: string, search: string[]): string {
  if (!command.trim() || control.test(command)) throw configError("Invalid MCP executable");
  if (windows) {
    // cross-spawn first uses which's *host* PATHEXT. If the exact .exe could be
    // skipped, a same-name .exe.cmd could otherwise be picked and trigger cmd.exe.
    const extensions = (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").toLowerCase().split(";");
    if (!isSafeWindowsMcpExecutable(command) || !extensions.some(ext => ext === "" || ext === ".exe")) {
      throw configError("Use a local absolute .exe path for MCP on Windows; shell wrappers are not supported");
    }
  }
  const candidates = windows || command.includes("/")
    ? [path.resolve(cwd, command)] : search.map(dir => path.join(dir, command));
  for (const candidate of candidates) {
    try {
      const executable = realpathSync.native(candidate);
      if (!statSync(executable).isFile()) continue;
      accessSync(executable, constants.X_OK);
      if (windows && !isSafeWindowsMcpExecutable(executable)) break;
      const fd = openSync(executable, "r");
      try {
        // Avoid implicit shell fallback for plain text (POSIX) or shebang files
        // masquerading as a Windows .exe. A Unix shebang is the program's explicit interpreter.
        const prefix = Buffer.alloc(256);
        const bytes = readSync(fd, prefix, 0, prefix.length, 0);
        if (windows ? prefix.subarray(0, 2).equals(Buffer.from("MZ")) : unixExecutable(prefix.subarray(0, bytes), executable)) {
          return executable;
        }
      } finally {
        closeSync(fd);
      }
      break;
    } catch {
      // Do not include raw filesystem paths, arguments or system diagnostics.
    }
  }
  throw configError("MCP executable is unavailable or is not a supported executable file");
}

/** Resolve the executable for confirmation without resolving credentials or starting a process. */
export function resolveMcpStdioCommand(command: string, actualCwd: string): string {
  return resolveCommand(command, actualCwd, minimumEnvironment().search);
}

function isNativeUnixBinary(prefix: Buffer) {
  if (prefix.length < 32) return false;
  const magic = prefix.readUInt32BE();
  if (process.platform === "darwin") {
    return [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf, 0xbebafeca, 0xbfbafeca].includes(magic);
  }
  // In particular, do not treat Mach-O or other non-host magic as an ELF file.
  return magic === 0x7f454c46 && [1, 2].includes(prefix[4]!) && [1, 2].includes(prefix[5]!) && prefix[6] === 1 && prefix[15] === 0;
}

function unixExecutable(prefix: Buffer, filename: string): boolean {
  if (isNativeUnixBinary(prefix)) return true;
  const interpreter = /^#![\t ]*(\/[^\x00\r\n\t ]+)(?:[\t ][^\x00\r\n]*)?\n/.exec(prefix.toString("utf8"))?.[1];
  // A malformed interpreter can also produce ENOEXEC from the kernel.
  if (!interpreter) return false;
  const binary = realpathSync.native(interpreter);
  if (binary === filename || !statSync(binary).isFile()) return false;
  const fd = openSync(binary, "r");
  try {
    const header = Buffer.alloc(32);
    return readSync(fd, header, 0, header.length, 0) === header.length && isNativeUnixBinary(header);
  } finally { closeSync(fd); }
}

function resolveValues(fields: Readonly<Record<string, string>> | undefined, kind: "env" | "headers", secrets: Set<string>) {
  const entries: [string, string][] = [];
  const seen = new Set<string>();
  const remember = (value: string) => {
    const token = /^(?:Bearer|Basic)\s+(.+)$/i.exec(value.trim())?.[1]?.trim();
    for (const form of [value, value.trim(), token]) {
      if (!form?.trim()) continue;
      secrets.add(form);
      try { secrets.add(encodeURIComponent(form)); } catch { /* Not a valid URL scalar. */ }
    }
  };
  for (const [key, template] of Object.entries(fields ?? {})) {
    const normalized = kind === "headers" ? key.toLowerCase() : windows ? key.toUpperCase() : key;
    const validKey = kind === "env" ? /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
      : /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) && !transportHeader.test(key);
    if (!validKey || seen.has(normalized) || /^(?:__proto__|constructor|prototype)$/i.test(key) ||
        template.includes("\\${") || expression.test(template.replace(variables, "_"))) {
      throw configError("MCP credentials must use literal text or ${VAR} references");
    }
    seen.add(normalized);
    remember(template);
    const value = template.replace(variables, (_match, name: string) => {
      const resolved = process.env[name];
      if (!resolved?.trim()) throw configError(`MCP environment variable ${name} is missing or empty`);
      remember(resolved);
      return resolved;
    });
    if (kind === "headers" ? !/^[\x20-\xff]*$/.test(value) || control.test(value) : value.includes("\0")) {
      throw configError("MCP credential contains unsupported characters");
    }
    remember(value);
    entries.push([normalized, value]);
  }
  return Object.fromEntries(entries);
}

function approvedHttpUrl(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url?.hostname || !/^https?:\/\//i.test(value) || /[\\?#]/.test(value) || control.test(value) ||
      value !== value.trim() || url.username || url.password) {
    throw configError("Use an HTTP(S) MCP URL without credentials, query or fragment");
  }
  return url.href;
}

function processExists(pid: number) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
}

async function closeStdio(transport: StdioTransport, group: number) {
  // The SDK owns STDIO shutdown. 1.0.2 skips escalation if the leader has
  // already exited, or clears it when the leader's pipes close first.
  const timer = new AbortController();
  try {
    const nativeClosed = await Promise.race([
      transport.close().then(() => true),
      delay(stdioNativeCloseBudgetMs, false, { signal: timer.signal }),
    ]);
    const signalGroup = (signal: NodeJS.Signals) => {
      try { process.kill(-group, signal); return true; }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return false; throw error; }
    };
    const waitForGroup = async (ms: number) => {
      const end = performance.now() + ms;
      while (processExists(-group)) {
        if (performance.now() >= end) return false;
        await delay(25);
      }
      return true;
    };
    if (nativeClosed && (!signalGroup("SIGTERM") || await waitForGroup(500))) return;
    if (signalGroup("SIGKILL")) await waitForGroup(250);
  } finally { timer.abort(); }
}

/** A closeable public McpTransport delegate; the owner must track it from creation, including while connecting. */
export function createManagedMcpTransport(config: ManagedMcpTransportConfig, options: ManagedMcpTransportOptions): ManagedMcpTransport {
  const { baseCwd, expectedCwd, expectedCommand, authorize, onBusinessDispatch, signal, openGetStream } = options;
  let closing: Promise<void> | undefined;
  let closeStarted = false;
  let expired = false;
  const check = (access: McpTransportAccess) => {
    if (signal?.aborted) throw new McpTransportError("cancelled", "MCP connection cancelled");
    if (closeStarted || expired) throw new McpTransportError("closed", "MCP connection closed");
    let allowed = false;
    try { allowed = authorize(access) === true; } catch { /* Do not expose policy diagnostics. */ }
    if (!allowed) throw new McpTransportError("denied", "MCP access denied by current authorization");
    if (signal?.aborted || closeStarted) throw new McpTransportError("cancelled", "MCP connection cancelled");
  };
  check({ phase: "start" }); // Do not resolve secrets if this owner can no longer connect.

  const secrets = new Set<string>();
  const http = "url" in config;
  const actualCwd = http ? undefined : resolveMcpStdioCwd(baseCwd, config.cwd);
  if (expectedCwd !== undefined && expectedCwd !== actualCwd) throw configError("MCP working directory changed since confirmation");
  const fields = http ? resolveValues(config.headers, "headers", secrets) : resolveValues(config.env, "env", secrets);
  const escapedSecrets = [...secrets].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const secretPattern = escapedSecrets.length ? new RegExp(escapedSecrets.join("|"), "g") : undefined;
  const redactText = (text: string) => secretPattern ? text.replace(secretPattern, "[redacted]") : text;
  const containsSecret = (text: string) => {
    if (redactText(text) !== text) return true;
    try { const decoded = decodeURIComponent(text); return redactText(decoded) !== decoded; } catch { return false; }
  };
  const assertPublic = (...values: (string | undefined)[]) => {
    if (values.some(value => value !== undefined && containsSecret(value))) {
      throw configError("MCP connection target contains a configured credential");
    }
  };
  // Associate the native fetch with its parsed send without re-parsing the SDK's body.
  const dispatchContext = http ? new AsyncLocalStorage<{ message: JsonRpcMessage; dispatched: boolean }>() : undefined;
  let native: StdioTransport | StreamableHttpTransport | undefined;
  let createStdio: (() => StdioTransport) | undefined;
  let stdioGroup: number | undefined;
  let watchStdioLeader: NodeJS.Timeout | undefined;
  if (http) {
    const approvedUrl = approvedHttpUrl(config.url);
    assertPublic(config.url, approvedUrl);
    native = new StreamableHttpTransport({
      url: approvedUrl, headers: fields, openGetStream,
      // No authProvider, redirects, or protocol-level retries of POST. In Node
      // fetch a streaming (unsourced) body also prevents internal 421 re-POSTs.
      fetch: async (input, init) => {
        if (!(input instanceof URL) || input.href !== approvedUrl) throw new McpTransportError("denied", "MCP target changed");
        const method = init?.method;
        const context = dispatchContext!.getStore();
        const message = context?.message;
        let request: RequestInit & { duplex?: "half" } = { ...init, redirect: "error" };
        if (method === "POST" && message && typeof init?.body === "string") {
          const bytes = Buffer.from(init.body);
          const headers = new Headers(init.headers);
          // Preserve native JSON POST framing while leaving fetch no replayable body source.
          headers.set("Content-Length", String(bytes.length));
          request = { ...request, headers, duplex: "half",
            body: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }),
          };
          check({ phase: "dispatch", method, message });
          context.dispatched = true;
          if (isJsonRpcRequest(message) && message.method === "tools/call") onBusinessDispatch?.();
        } else if (method === "GET") {
          // For a native response stream resume, also pass the originating tool call.
          check({ phase: "dispatch", method, ...(message && isJsonRpcRequest(message) && message.method === "tools/call" && { message }) });
        } else if (method !== "DELETE" || !closeStarted || !new Headers(init?.headers).has("mcp-session-id")) {
          throw new McpTransportError("denied", "MCP transport request denied");
        }
        // Native DELETE on close is the sole exception to the live grant: same
        // pinned endpoint and existing session only, with its native timeout.
        const response = await fetch(approvedUrl, request);
        if (response.ok) return response;
        // The SDK may consume and truncate raw error bodies. Keep only status
        // so classification survives, without retaining body/challenge headers.
        void response.body?.cancel().catch(() => {});
        return new Response(null, { status: response.status });
      },
    });
  } else {
    const args = [...(config.args ?? [])];
    const configuredCwd = config.cwd;
    const configuredCommand = config.command;
    assertPublic(configuredCommand, configuredCwd, actualCwd, ...args);
    if (args.some(arg => arg.includes("\0"))) throw configError("Invalid MCP executable argument");
    createStdio = () => {
      if (resolveMcpStdioCwd(baseCwd, configuredCwd) !== actualCwd) throw configError("MCP working directory changed before start");
      const { search, env } = minimumEnvironment();
      const command = resolveCommand(configuredCommand, actualCwd!, search);
      if (expectedCommand !== undefined && expectedCommand !== command) throw configError("MCP executable changed since confirmation");
      assertPublic(command);
      return new StdioTransport({ command, args, cwd: actualCwd, env: { ...env, ...fields }, inheritEnv: false,
        maxStderrBytes: 1, closeTimeoutMs: stdioCloseTimeoutMs });
    };
  }

  const messageListeners = new Set<Parameters<McpTransport["onMessage"]>[0]>();
  const errorListeners = new Set<Parameters<McpTransport["onError"]>[0]>();
  const closeListeners = new Set<Parameters<McpTransport["onClose"]>[0]>();
  let didClose = false;
  const notifyClosed = () => {
    if (didClose) return;
    didClose = true;
    signal?.removeEventListener("abort", onAbort);
    for (const listener of closeListeners) listener();
  };
  const close = () => {
    closeStarted = true;
    signal?.removeEventListener("abort", onAbort);
    clearInterval(watchStdioLeader);
    return closing ??= Promise.resolve().then(async () => {
      try {
        if (stdioGroup !== undefined && native instanceof StdioTransport) await closeStdio(native, stdioGroup);
        else await native?.close();
      } catch { throw connectionError(); } finally { notifyClosed(); }
    });
  };
  const onAbort = () => { void close().catch(() => {}); };
  const observe = (transport: McpTransport) => {
    transport.onMessage(message => {
      if (closeStarted || expired || didClose || signal?.aborted) return;
      // Never let RPC error data or diagnostics derived from a response body
      // get logged by McpClient/Pi. The owner's early filter handles successes,
      // progress, and which tools/resources can enter SDK registration.
      if (isJsonRpcResponse(message) && "error" in message) {
        message = { jsonrpc: message.jsonrpc, id: message.id, error: { code: message.error.code, message: "MCP server rejected the request or closed its response stream" } };
      }
      for (const listener of messageListeners) listener(message);
    });
    transport.onError(() => {
      if (!closeStarted && !didClose) for (const listener of errorListeners) listener(connectionError());
    });
    transport.onClose(() => {
      if (stdioGroup !== undefined) void close().catch(() => {});
      notifyClosed();
    });
  };
  if (native) observe(native);
  signal?.addEventListener("abort", onAbort, { once: true });
  return {
    actualCwd, redactText, close,
    onClose: listener => { closeListeners.add(listener); return () => { closeListeners.delete(listener); }; },
    onError: listener => { errorListeners.add(listener); return () => { errorListeners.delete(listener); }; },
    onMessage: listener => { messageListeners.add(listener); return () => { messageListeners.delete(listener); }; },
    setProtocolVersion: version => { if (native instanceof StreamableHttpTransport) native.setProtocolVersion(version); },
    async start() {
      if (!native && createStdio) {
        check({ phase: "start" });
        native = createStdio(); observe(native);
      }
      check({ phase: "start" }); // No await between this gate and native spawn.
      try {
        const started = native!.start();
        if (!windows && native instanceof StdioTransport && stdioGroup === undefined && native.pid !== undefined) {
          // Native start sets public pid synchronously and clears it before
          // onClose. A same-group child can keep stdout open after leader exit.
          const pid = stdioGroup = native.pid;
          watchStdioLeader = setInterval(() => {
            if (!processExists(pid)) void close().catch(() => {});
          }, 100).unref();
        }
        await started;
      } catch { throw connectionError(); }
    },
    async send(message) {
      check({ phase: "send", message });
      if (!native || didClose) throw new McpTransportError("closed", "MCP connection closed");
      const transport = native;
      const business = isJsonRpcRequest(message) && message.method === "tools/call";
      const context = { message, dispatched: false };
      try {
        if (dispatchContext) await dispatchContext.run(context, () => transport.send(message));
        else {
          if (business) onBusinessDispatch?.();
          await transport.send(message);
        }
      } catch (error) {
        if (error instanceof McpSessionExpiredError) {
          expired = true;
          // Close after propagating the business error; native onClose would
          // otherwise race the pending request and obscure the outcome.
          setImmediate(() => { void close().catch(() => {}); });
          if (!business) throw new McpSessionExpiredError();
        }
        if (business && (!http || context.dispatched)) throw unknownOutcome();
        if (error instanceof McpTransportError) throw error;
        if (error instanceof McpAuthRequiredError) throw new McpHttpError(401, "MCP server rejected authentication");
        if (error instanceof McpHttpError) throw new McpHttpError(error.status, `MCP HTTP request failed (status ${error.status})`);
        if (http && error instanceof TypeError) throw new TypeError("MCP HTTP request failed"); // Native connection retry only.
        throw connectionError();
      }
    },
  };
}
