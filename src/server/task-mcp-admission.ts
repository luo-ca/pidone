import type { McpRoleScope } from "../shared/mcp-grants.js";
import type { ExecutionRole } from "../shared/execution-presets.js";

export function intersectMcpScope(bound: McpRoleScope, current: McpRoleScope): McpRoleScope {
  const byServer = new Map(current.map(scope => [scope.serverId, scope]));
  return bound.flatMap(scope => {
    const limit = byServer.get(scope.serverId);
    if (limit?.connectionVersion !== scope.connectionVersion) return [];
    const names = new Set(limit.toolNames);
    const toolNames = scope.toolNames.filter(name => names.has(name));
    return toolNames.length ? [{ ...scope, toolNames }] : [];
  });
}

/** One transient bound per lead slot, bound answer, or admitted Worker batch.
 * Commit-time invalidation also reaches work that has not created its Actor.
 * No history is used to mint permissions after restart.
 */
export class TaskMcpAdmission {
  private released = false;
  private readonly listeners = new Set<() => void>();
  constructor(readonly role: ExecutionRole, private bound: McpRoleScope,
    private readonly latest: () => McpRoleScope, private readonly forget: () => void) {}

  get ceiling() { return this.bound; }

  current(): McpRoleScope {
    if (this.released || !this.bound.length) return [];
    // The authoritative task row, not notification delivery, controls all I/O.
    try { return intersectMcpScope(this.bound, this.latest()); }
    catch { return []; }
  }

  release() {
    if (this.released) return;
    this.released = true;
    this.forget();
    this.withdraw([]);
    this.listeners.clear();
  }

  /** Only subtract; granting the same tool back never changes this admission. */
  withdraw(current: McpRoleScope) {
    const next = intersectMcpScope(this.bound, current);
    if (next.length === this.bound.length && next.every((scope, i) => scope.toolNames.length === this.bound[i]?.toolNames.length)) return;
    this.bound = next;
    for (const notify of this.listeners) {
      // A disposed SDK registry must not prevent other Actors from withdrawing.
      try { notify(); } catch { /* send checks already see the narrowed bound */ }
    }
  }

  subscribe(notify: () => void) {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  }
}
