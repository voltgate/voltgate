// Ziele der Strategien in `strategy_targets` und die globale Reihenfolge in `settings`
import type { SettingValues } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import type { SettingsRepo } from "../db/settings-repo.js";

const ORDER_KEY = "control.strategyOrder";

export interface StoredTarget {
  addon: string;
  strategy: string;
  node: string;
  enabled: boolean;
  config: SettingValues;
}

export class StrategyRepo {
  constructor(
    private readonly db: Database,
    private readonly settings: SettingsRepo,
  ) {}

  /** Alle Ziele (aktive und inaktive) */
  list(): StoredTarget[] {
    const rows = this.db
      .prepare("SELECT addon, strategy, node, enabled, config FROM strategy_targets")
      .all();
    return rows.map((row) => ({
      addon: String(row.addon),
      strategy: String(row.strategy),
      node: String(row.node),
      enabled: row.enabled === 1,
      config: JSON.parse(String(row.config)) as SettingValues,
    }));
  }

  get(addon: string, strategy: string, node: string): StoredTarget | undefined {
    return this.list().find((t) => t.addon === addon && t.strategy === strategy && t.node === node);
  }

  save(target: StoredTarget): void {
    const { addon, strategy, node, enabled, config } = target;
    this.db
      .prepare(
        `INSERT INTO strategy_targets (addon, strategy, node, enabled, config) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (addon, strategy, node) DO UPDATE SET enabled = excluded.enabled, config = excluded.config`,
      )
      .run(addon, strategy, node, enabled ? 1 : 0, JSON.stringify(config));
  }

  /** Alle Ziele (Backup-Import) */
  deleteAll(): void {
    this.db.prepare("DELETE FROM strategy_targets").run();
  }

  /** Ziele entfernter Knoten löschen */
  removeNodes(nodes: readonly string[]): void {
    const statement = this.db.prepare("DELETE FROM strategy_targets WHERE node = ?");
    for (const node of nodes) statement.run(node);
  }

  /** `<addon>/<strategy>` in Prioritätsreihenfolge */
  order(): string[] {
    return this.settings.get<string[]>(ORDER_KEY, []);
  }

  setOrder(order: readonly string[]): void {
    this.settings.set(ORDER_KEY, order);
  }
}
