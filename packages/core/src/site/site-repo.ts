// Anlagenbaum in voltgate.db: eine Zeile mit Version (optimistisches Sperren) und Knoten als JSON
import type { Site, SiteNode } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";

export class SiteRepo {
  constructor(private readonly db: Database) {}

  /** Ohne gespeicherten Baum: Version 0, keine Knoten */
  get(): Site {
    const row = this.db.prepare("SELECT version, nodes FROM site WHERE id = 1").get();
    if (!row) return { version: 0, nodes: [] };
    return { version: Number(row.version), nodes: JSON.parse(String(row.nodes)) as SiteNode[] };
  }

  /** Speichert, wenn `expected` noch aktuell ist; liefert den neuen Stand oder `undefined` */
  save(expected: number, nodes: SiteNode[], now: number): Site | undefined {
    const version = expected + 1;
    const json = JSON.stringify(nodes);
    const result =
      expected === 0
        ? this.db
            .prepare("INSERT OR IGNORE INTO site (id, version, nodes, updated) VALUES (1, ?, ?, ?)")
            .run(version, json, now)
        : this.db
            .prepare(
              "UPDATE site SET version = ?, nodes = ?, updated = ? WHERE id = 1 AND version = ?",
            )
            .run(version, json, now, expected);
    return Number(result.changes) === 1 ? { version, nodes } : undefined;
  }
}
