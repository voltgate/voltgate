// Geräte-Instanzen in voltgate.db (Tabelle `devices`); Config mit versiegelten Secrets
import type { SettingValues } from "@voltgate/sdk/schema";
import { isRecord } from "@voltgate/sdk/internal";
import { transaction, type Database } from "../db/database.js";
import { deviceNotFound } from "./errors.js";

export interface DeviceRecord {
  id: string;
  addon: string;
  type: string;
  name: string;
  config: SettingValues;
  enabled: boolean;
  created: number;
  /** Beim Test erkannte Capabilities; `null` = unbekannt (es gelten die des Typs) */
  provides: string[] | null;
  /** Modell aus dem Test; `null` = unbekannt */
  model: string | null;
  /** Feste Kennung des Geräts; `null` = noch keine */
  identity: string | null;
  /** Kennung aus einem Verbindungstest (sonst vorläufig aus der ersten Meldung) */
  identityConfirmed: boolean;
}

interface Row {
  id: string;
  addon: string;
  type: string;
  name: string;
  config: string;
  enabled: number;
  created: number;
  provides: string | null;
  model: string | null;
  identity: string | null;
  identity_confirmed: number;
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
        `INSERT INTO devices
           (id, addon, type, name, config, enabled, created, provides, model, identity,
            identity_confirmed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ...[device.id, device.addon, device.type, device.name],
        ...rowValues(device),
        ...identityValues(device),
      );
  }

  update(device: DeviceRecord): void {
    this.db
      .prepare(
        `UPDATE devices SET name = ?, config = ?, enabled = ?, provides = ?, model = ?,
           identity = ?, identity_confirmed = ? WHERE id = ?`,
      )
      .run(
        ...[device.name, JSON.stringify(device.config), device.enabled ? 1 : 0],
        ...[providesText(device.provides), device.model],
        ...identityValues(device),
        device.id,
      );
  }

  /** Kennung allein setzen (Meldung des Geräts) */
  setIdentity(id: string, identity: string | null, confirmed: boolean): void {
    this.db
      .prepare("UPDATE devices SET identity = ?, identity_confirmed = ? WHERE id = ?")
      .run(identity, confirmed ? 1 : 0, id);
  }

  /** Typ, Config und erkannte Capabilities mehrerer Verbindungen in einer Transaktion ändern */
  retypeAll(changes: readonly DeviceRecord[]): void {
    const statement = this.db.prepare(
      "UPDATE devices SET type = ?, config = ?, provides = ? WHERE id = ?",
    );
    transaction(this.db, () => {
      for (const device of changes)
        statement.run(
          ...[device.type, JSON.stringify(device.config)],
          ...[providesText(device.provides), device.id],
        );
    });
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM devices WHERE id = ?").run(id);
  }

  /** Alle Verbindungen (Backup-Import; ihre Geräte müssen vorher weg sein) */
  deleteAll(): void {
    this.db.prepare("DELETE FROM devices").run();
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

function rowValues(device: DeviceRecord): [string, number, number, string | null, string | null] {
  const config = JSON.stringify(device.config);
  const fields = [device.enabled ? 1 : 0, device.created] as const;
  return [config, ...fields, providesText(device.provides), device.model];
}

function identityValues(device: DeviceRecord): [string | null, number] {
  return [device.identity, device.identity !== null && device.identityConfirmed ? 1 : 0];
}

export function providesText(provides: readonly string[] | null): string | null {
  return provides === null ? null : JSON.stringify(provides);
}

/** Gespeicherte Liste; ungültiges JSON gilt als unbekannt */
export function parseProvides(text: string | null): string[] | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return null;
    return value.every((item) => typeof item === "string") ? value : null;
  } catch {
    // Von Hand geänderte Datenbank: wie ohne Erkennung behandeln
    return null;
  }
}

function fromRow(row: Row): DeviceRecord {
  const config: unknown = JSON.parse(row.config);
  return {
    ...{ id: row.id, addon: row.addon, type: row.type, name: row.name },
    config: isRecord(config) ? (config as SettingValues) : {},
    enabled: row.enabled === 1,
    created: row.created,
    provides: parseProvides(row.provides),
    model: row.model,
    identity: row.identity,
    identityConfirmed: row.identity !== null && row.identity_confirmed === 1,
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
