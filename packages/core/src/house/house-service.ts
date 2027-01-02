// Haus: Etagen, Räume, Stromkreise, Netzgrenzen und Vergütung ändern; jede Änderung meldet `onChanged`
// (der Anlagenbaum wird neu abgeleitet)
import { HttpError, type Listeners } from "@voltgate/sdk/internal";
import type {
  Circuit,
  CircuitBody,
  FeedInRate,
  Floor,
  FloorsBody,
  GridLimits,
  HouseInfo,
  Room,
  RoomBody,
} from "@voltgate/sdk/schema";
import type { AssetRepo } from "../assets/asset-repo.js";
import { nextNodeSort, uniqueNodeId } from "../assets/node-ids.js";
import { transaction, type Database } from "../db/database.js";
import { uniqueSlug } from "../devices/device-store.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import { checkedFeedIn } from "./feed-in.js";
import { HouseRepo } from "./house-repo.js";

export interface HouseServiceOptions {
  db: Database;
  assets: AssetRepo;
  logger: CoreLogger;
}

/** Kennung einer Etage aus ihrer Ebene */
export function floorId(level: number): string {
  if (level < 0) return "kg";
  if (level === 0) return "eg";
  return level === 1 ? "og" : `og${level}`;
}

/** Ebenen bei `count` Etagen; mit Keller ist die unterste −1 */
export function floorLevels(body: FloorsBody): number[] {
  const first = body.basement ? -1 : 0;
  return Array.from({ length: body.count }, (_, index) => first + index);
}

export class HouseService {
  readonly repo: HouseRepo;
  private readonly listeners: Listeners;

  constructor(private readonly opts: HouseServiceOptions) {
    this.repo = new HouseRepo(opts.db);
    this.listeners = listenersOf(opts.logger, "house");
  }

  onChanged(listener: () => void): () => void {
    return this.listeners.add(listener);
  }

  info(): HouseInfo {
    const { repo } = this;
    return {
      floors: repo.floors(),
      rooms: repo.rooms(),
      circuits: repo.circuits(),
      grid: repo.grid(),
      feedIn: repo.feedIn(),
    };
  }

  /** Etagen auf `count` bringen; entfernt werden nur leere */
  setFloors(body: FloorsBody): Floor[] {
    if (body.basement && body.count < 2)
      throw new HttpError(422, "floors-invalid", "A basement needs at least one more floor", {
        count: body.count,
      });
    const levels = floorLevels(body);
    const floors = this.repo.floors();
    const removed = floors.filter((floor) => !levels.includes(floor.level));
    const used = removed.find((floor) => this.repo.rooms().some((room) => room.floor === floor.id));
    if (used)
      throw new HttpError(409, "floor-not-empty", `Floor ${used.id} has rooms`, { id: used.id });
    transaction(this.opts.db, () => {
      for (const floor of removed) this.repo.deleteFloor(floor.id);
      for (const level of levels.filter((l) => !floors.some((floor) => floor.level === l)))
        this.repo.insertFloor({ id: floorId(level), level, name: null });
    });
    this.changed("floors changed", { count: body.count, basement: body.basement });
    return this.repo.floors();
  }

  renameFloor(id: string, name: string | null): Floor {
    this.floor(id);
    this.repo.renameFloor(id, name);
    this.changed("floor renamed", { floor: id });
    return this.floor(id);
  }

  createRoom(body: RoomBody): Room {
    this.assertRoom(body, null);
    const taken = (id: string) => this.repo.rooms().some((room) => room.id === id);
    const sort = Math.max(-1, ...this.repo.rooms().map((room) => room.sort)) + 1;
    const room = { ...body, id: uniqueSlug(body.name, taken, "room"), sort };
    this.repo.insertRoom(room);
    this.changed("room created", { room: room.id });
    return room;
  }

  updateRoom(id: string, body: RoomBody): Room {
    const room = { ...this.room(id), ...body };
    this.assertRoom(body, id);
    this.repo.updateRoom(room);
    this.changed("room changed", { room: id });
    return room;
  }

  deleteRoom(id: string): void {
    this.room(id);
    if (this.opts.assets.list().some((asset) => asset.room === id))
      throw new HttpError(409, "room-not-empty", `Room ${id} has devices`, { id });
    this.repo.deleteRoom(id);
    this.changed("room deleted", { room: id });
  }

  createCircuit(body: CircuitBody): Circuit {
    this.assertCircuit(body, null);
    const nodes = { assets: this.opts.assets, house: this.repo };
    const circuit = { ...body, id: uniqueNodeId(nodes, body.name), sort: nextNodeSort(nodes) };
    this.repo.insertCircuit(circuit);
    this.changed("circuit created", { circuit: circuit.id });
    return circuit;
  }

  updateCircuit(id: string, body: CircuitBody): Circuit {
    const circuit = { ...this.circuit(id), ...body };
    this.assertCircuit(body, id);
    this.repo.updateCircuit(circuit);
    this.changed("circuit changed", { circuit: id });
    return circuit;
  }

  deleteCircuit(id: string): void {
    this.circuit(id);
    const children = this.repo.circuits().some((circuit) => circuit.parent === id);
    if (children || this.opts.assets.list().some((asset) => asset.circuit === id))
      throw new HttpError(409, "circuit-not-empty", `Circuit ${id} is not empty`, { id });
    this.repo.deleteCircuit(id);
    this.changed("circuit deleted", { circuit: id });
  }

  setGrid(limits: GridLimits): GridLimits {
    this.repo.setGrid(limits);
    this.changed("grid limits changed", { ...limits });
    return this.repo.grid();
  }

  /** Vergütung für Einspeisung ersetzen; Regelung und Anlagenbaum kennen sie nicht */
  setFeedIn(rates: readonly FeedInRate[]): FeedInRate[] {
    this.repo.setFeedIn(checkedFeedIn(rates));
    this.changed("feed-in rates changed", { rates: rates.length });
    return this.repo.feedIn();
  }

  floor(id: string): Floor {
    const floor = this.repo.floors().find((each) => each.id === id);
    if (!floor) throw new HttpError(404, "floor-not-found", `Floor ${id} not found`, { id });
    return floor;
  }

  room(id: string): Room {
    const room = this.repo.rooms().find((each) => each.id === id);
    if (!room) throw new HttpError(404, "room-not-found", `Room ${id} not found`, { id });
    return room;
  }

  circuit(id: string): Circuit {
    const circuit = this.repo.circuits().find((each) => each.id === id);
    if (!circuit) throw new HttpError(404, "circuit-not-found", `Circuit ${id} not found`, { id });
    return circuit;
  }

  /** Name eindeutig, Etage vorhanden */
  private assertRoom(body: RoomBody, self: string | null): void {
    if (body.floor !== null) this.floor(body.floor);
    const name = body.name.trim().toLowerCase();
    const clash = this.repo.rooms().find((r) => r.id !== self && r.name.toLowerCase() === name);
    if (clash)
      throw new HttpError(409, "room-exists", `Room ${body.name} exists`, { id: clash.id });
  }

  /** Elternkreis vorhanden und ohne Zyklus, Zähler ist ein freier Messpunkt */
  private assertCircuit(body: CircuitBody, self: string | null): void {
    if (body.parent !== null) this.assertParent(body.parent, self);
    if (body.meter !== null) this.assertMeter(body.meter, self);
  }

  private assertParent(parent: string, self: string | null): void {
    const circuits = new Map(this.repo.circuits().map((c) => [c.id, c]));
    if (!circuits.has(parent)) this.circuit(parent);
    let current: string | null = parent;
    for (let depth = 0; current !== null && depth <= circuits.size; depth++) {
      if (current === self)
        throw new HttpError(422, "circuit-cycle", `Circuit ${self} cannot hang below itself`, {
          id: self,
          parent,
        });
      current = circuits.get(current)?.parent ?? null;
    }
  }

  private assertMeter(meter: string, self: string | null): void {
    const asset = this.opts.assets.find(meter);
    const taken = this.repo.circuits().some((c) => c.meter === meter && c.id !== self);
    if (asset?.function === "measurement" && !taken) return;
    throw new HttpError(422, "meter-invalid", `${meter} cannot be the meter of a circuit`, {
      meter,
    });
  }

  private changed(msg: string, fields: Record<string, string | number | boolean>): void {
    this.opts.logger.info(msg, fields);
    this.listeners.notify();
  }
}
