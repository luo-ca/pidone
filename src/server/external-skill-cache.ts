import type { ExternalScan, ExternalSkillsDiscovery } from "./external-skills.js";

/** In-memory scan shared by consumers of one discovery scope. */
export class ExternalSkillCache {
  private scan?: ExternalScan;
  private pending?: Promise<ExternalScan>;

  constructor(readonly discovery: ExternalSkillsDiscovery) {}

  read(): Promise<ExternalScan> {
    return this.pending ?? (this.scan ? Promise.resolve(this.scan) : this.refresh());
  }

  refresh(): Promise<ExternalScan> {
    if (this.pending) return this.pending;
    const pending = this.discovery.refresh().then(scan => {
      this.scan = scan;
      return scan;
    }).finally(() => {
      if (this.pending === pending) this.pending = undefined;
    });
    this.pending = pending;
    return pending;
  }
}
