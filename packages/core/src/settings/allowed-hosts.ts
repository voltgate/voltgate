// Eigene Domains, unter denen der Core antwortet (→ ADR-020): aus den Einstellungen
// (`security.allowedHosts`, gilt sofort) und aus `allowedHosts` in config.json
import { HostName } from "@voltgate/sdk/schema";
import { Value } from "typebox/value";
import type { SettingsRepo } from "../db/settings-repo.js";

const HOSTS_KEY = "security.allowedHosts";

export class AllowedHosts {
  /** `fromConfig` in Kleinbuchstaben */
  constructor(
    private readonly settings: SettingsRepo,
    readonly fromConfig: readonly string[],
  ) {}

  /** Bei jedem Aufruf gelesen, damit auch der Import eines Backups sofort gilt */
  list(): string[] {
    const stored = this.settings.get<unknown>(HOSTS_KEY, []);
    return Array.isArray(stored) ? stored.filter((name) => Value.Check(HostName, name)) : [];
  }

  save(names: readonly string[]): void {
    this.settings.set(HOSTS_KEY, [...new Set(names.map((name) => name.toLowerCase()))]);
  }

  /** `hostname` in Kleinbuchstaben; nur genau dieser Name, keine Subdomains */
  has(hostname: string): boolean {
    return this.fromConfig.includes(hostname) || this.list().includes(hostname);
  }
}
