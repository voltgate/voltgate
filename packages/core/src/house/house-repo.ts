// Etagen, Räume und Stromkreise in voltgate.db, Grenzen des Netzanschlusses und Vergütung für
// Einspeisung in `settings`
import type { Circuit, FeedInRate, Floor, GridLimits, Room } from "@voltgate/sdk/schema";
import type { SQLInputValue } from "node:sqlite";
import type { Database } from "../db/database.js";
import { SettingsRepo } from "../db/settings-repo.js";

export const GRID_KEY = "house.grid";
/** Getrennt von `house.grid`: Die Netzgrenzen gehen als `settings` an den Wurzelknoten der Regelung */
export const FEED_IN_KEY = "house.feedIn";

type Row = Record<string, unknown>;

/** TEXT-Spalte: string oder NULL */
const text = (value: unknown) => (typeof value === "string" ? value : null);
const number = (value: unknown) => (value === null ? null : Number(value));

export class HouseRepo {
  private readonly settings: SettingsRepo;

  constructor(private readonly db: Database) {
    this.settings = new SettingsRepo(db);
  }

  floors(): Floor[] {
    const rows = this.db.prepare("SELECT * FROM floors ORDER BY level").all() as Row[];
    return rows.map((r) => ({ id: String(r.id), level: Number(r.level), name: text(r.name) }));
  }

  insertFloor(floor: Floor): void {
    this.db
      .prepare("INSERT INTO floors (id, level, name) VALUES (?, ?, ?)")
      .run(floor.id, floor.level, floor.name);
  }

  renameFloor(id: string, name: string | null): void {
    this.db.prepare("UPDATE floors SET name = ? WHERE id = ?").run(name, id);
  }

  deleteFloor(id: string): void {
    this.db.prepare("DELETE FROM floors WHERE id = ?").run(id);
  }

  rooms(): Room[] {
    const rows = this.db.prepare("SELECT * FROM rooms ORDER BY sort, name").all() as Row[];
    return rows.map((r) => ({
      ...{ id: String(r.id), name: String(r.name), floor: text(r.floor) },
      ...{ icon: String(r.icon), sort: Number(r.sort) },
    }));
  }

  insertRoom(room: Room): void {
    this.db
      .prepare("INSERT INTO rooms (id, name, floor, icon, sort) VALUES (?, ?, ?, ?, ?)")
      .run(room.id, room.name, room.floor, room.icon, room.sort);
  }

  updateRoom(room: Room): void {
    this.db
      .prepare("UPDATE rooms SET name = ?, floor = ?, icon = ?, sort = ? WHERE id = ?")
      .run(room.name, room.floor, room.icon, room.sort, room.id);
  }

  deleteRoom(id: string): void {
    this.db.prepare("DELETE FROM rooms WHERE id = ?").run(id);
  }

  circuits(): Circuit[] {
    const rows = this.db.prepare("SELECT * FROM circuits ORDER BY sort, name").all() as Row[];
    return rows.map(circuitOf);
  }

  insertCircuit(circuit: Circuit): void {
    this.db
      .prepare(
        `INSERT INTO circuits (id, name, parent, max_current, max_power, meter, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(circuit.id, ...circuitValues(circuit));
  }

  updateCircuit(circuit: Circuit): void {
    this.db
      .prepare(
        `UPDATE circuits SET name = ?, parent = ?, max_current = ?, max_power = ?, meter = ?,
         sort = ? WHERE id = ?`,
      )
      .run(...circuitValues(circuit), circuit.id);
  }

  deleteCircuit(id: string): void {
    this.db.prepare("DELETE FROM circuits WHERE id = ?").run(id);
  }

  /** Alle Zähler-Verweise lösen (vor dem Entfernen aller Geräte) */
  clearMeters(): void {
    this.db.prepare("UPDATE circuits SET meter = NULL").run();
  }

  /** Kreise, Räume, Etagen, Netzgrenzen und Vergütung löschen (Backup-Import; Geräte vorher) */
  deleteAll(): void {
    for (const table of ["circuits", "rooms", "floors"])
      this.db.prepare(`DELETE FROM ${table}`).run();
    this.setGrid({});
    this.setFeedIn([]);
  }

  /** Zähler-Verweise auf ein Gerät lösen (vor dem Entfernen des Geräts) */
  clearMeter(asset: string): void {
    this.db.prepare("UPDATE circuits SET meter = NULL WHERE meter = ?").run(asset);
  }

  grid(): GridLimits {
    return this.settings.get<GridLimits>(GRID_KEY, {});
  }

  setGrid(limits: GridLimits): void {
    if (Object.keys(limits).length === 0) this.settings.delete(GRID_KEY);
    else this.settings.set(GRID_KEY, limits);
  }

  feedIn(): FeedInRate[] {
    return this.settings.get<FeedInRate[]>(FEED_IN_KEY, []);
  }

  setFeedIn(rates: readonly FeedInRate[]): void {
    if (rates.length === 0) this.settings.delete(FEED_IN_KEY);
    else this.settings.set(FEED_IN_KEY, rates);
  }
}

function circuitOf(r: Row): Circuit {
  return {
    ...{ id: String(r.id), name: String(r.name), parent: text(r.parent) },
    ...{ maxCurrent: number(r.max_current), maxPower: number(r.max_power) },
    ...{ meter: text(r.meter), sort: Number(r.sort) },
  };
}

function circuitValues(c: Circuit): SQLInputValue[] {
  return [c.name, c.parent, c.maxCurrent, c.maxPower, c.meter, c.sort];
}
