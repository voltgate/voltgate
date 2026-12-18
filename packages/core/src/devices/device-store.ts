// Geräte-Instanzen in voltgate.db (Tabelle `devices`); Config mit versiegelten Secrets
import type { SettingValues } from "@voltgate/sdk/schema";
import { isRecord } from "@voltgate/sdk/internal";
import type { Database } from "../db/database.js";
import { deviceNotFound } from "./errors.js";

export interface DeviceRecord {
  id: string;
  addon: string;
  type: string;
  name: string;
  config: SettingValues;
  enabled: boolean;
  created: number;
}

interface Row {
  id: string;
  addon: string;
  type: string;
  name: string;
  config: string;
  enabled: number;
  created: number;
}

export class DeviceStore {
  constructor(private readonly db: Database) {}

  list(): DeviceRecord[] {
    const rows = this.db.prepare("SELECT * FROM devices ORDER BY name, id").all();
    return (rows as unknown as Row[]).map(fromRow);
  }

  byAddon(addon: string): DeviceRecord[] {
    return this.list().filter((device) => device.addon === addon);
  }

  find(id: string): DeviceRecord | undefined {
    const row = this.db.prepare("SELECT * FROM devices WHERE id = ?").get(id);
    return row ? fromRow(row as unknown as Row) : undefined;
  }

  get(id: string): DeviceRecord {
    const device = this.find(id);
    if (!device) throw deviceNotFound(id);
    return device;
  }

  insert(device: DeviceRecord): void {
    this.db
      .prepare(
        `INSERT INTO devices (id, addon, type, name, config, enabled, created)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...[device.id, device.addon, device.type, device.name], ...rowValues(device));
  }

  update(device: DeviceRecord): void {
    this.db
      .prepare("UPDATE devices SET name = ?, config = ?, enabled = ? WHERE id = ?")
      .run(device.name, JSON.stringify(device.config), device.enabled ? 1 : 0, device.id);
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM devices WHERE id = ?").run(id);
  }

  /** Freie Kennung aus dem Namen: `Wallbox Garage` → `wallbox-garage`, sonst `-2`, `-3` … */
  uniqueId(name: string): string {
    return uniqueSlug(name, (id) => this.find(id) !== undefined, "device");
  }
}

/** Freie Kennung aus dem Namen; `taken` meldet belegte Kennungen */
export function uniqueSlug(name: string, taken: (id: string) => boolean, fallback: string): string {
  const base = slug(name) || fallback;
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base.slice(0, 58)}-${n}`;
  return id;
}

function rowValues(device: DeviceRecord): [string, number, number] {
  return [JSON.stringify(device.config), device.enabled ? 1 : 0, device.created];
}

function fromRow(row: Row): DeviceRecord {
  const config: unknown = JSON.parse(row.config);
  return {
    ...{ id: row.id, addon: row.addon, type: row.type, name: row.name },
    config: isRecord(config) ? (config as SettingValues) : {},
    enabled: row.enabled === 1,
    created: row.created,
  };
}

function slug(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u00df/g, "ss")
    .toLowerCase();
  const cleaned = ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 60);
}
