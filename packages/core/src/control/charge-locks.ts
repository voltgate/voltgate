// Zustand zu „Netzladen und Grenzen“ je Speicher (→ ADR-015), nur im Speicher des Core. Die Rechnung
// steht in `charge-limit.ts`.
// - Sperre: Nach einer Überlastung bzw. für einen blockierten Verbraucher im Modus „An“ lädt der
//   Speicher `CHARGE_LIMIT_MS` lang nicht aus dem Netz.
// - Entlastung: Laufende Verbraucher zählen gegen die Last ohne das Netzladen, solange es läuft und
//   danach, bis die Zähler nach dem Abfall der Batterieleistung neu gemessen haben. Ab Beginn der Sperre
//   bzw. ab dem Ende höchstens `CHARGE_RELIEF_MS`: Wirkt `normal` am Gerät nicht, zählt danach wieder die
//   wirkliche Last, bis der Speicher einmal aufgehört hat zu laden.
// - Höchste gemessene Ladeleistung im Modus `charge`, für die Prüfung auf Platz vor dem Beginn.
import type { Reason, SiteNode } from "@voltgate/sdk/schema";
import { reason, type LimitViolation } from "./allocator.js";
import {
  CHARGE_LIMIT_MS,
  CHARGE_RELIEF_MS,
  CHARGING_MIN_W,
  chargingStorages,
  meteredPath,
  overloadedBy,
  reportedMode,
} from "./charge-limit.js";
import { producedPower, type StorageShift } from "./circuits.js";
import { goodNumberOf, readingOf, type ProcessImage } from "./process-image.js";

interface Relief {
  since: number;
  /** Mit einer Sperre begonnen; sonst mit dem gewöhnlichen Ende des Netzladens */
  limited: boolean;
  /** Messzeitpunkt, zu dem die Batterieleistung erstmals gesunken war */
  dropAt: number | null;
  /** Höchstdauer vorbei: Die wirkliche Last zählt, bis der Speicher aufhört zu laden */
  over: boolean;
}

/** Netzladen eines Speichers; `powerW` = letzte gemessene Ladeleistung, 0 nach dem Ende */
interface Track {
  peakW: number;
  powerW: number;
  relief: Relief | null;
}

/** Begonnene Sperre: Knoten der Grenze, bei einem blockierten Verbraucher auch dieser */
export interface ChargeLockStart {
  storage: string;
  node: string;
  consumer?: string;
}

export class ChargeLocks {
  private readonly tracks = new Map<string, Track>();
  private readonly locks = new Map<string, { node: string; at: number }>();

  /** Netzladen beobachten und überlastete Speicher sperren; nur mit gutem Netzwert nach der Startphase */
  update(nodes: readonly SiteNode[], image: ProcessImage): ChargeLockStart[] {
    const charging = chargingStorages(nodes, image);
    for (const [id, powerW] of charging) this.charging(id, powerW, image.ts);
    for (const node of nodes) if (!charging.has(node.id)) this.ended(node, nodes, image);
    const overloaded = overloadedBy(charging.keys(), nodes, image);
    return [...overloaded].flatMap(([storage, node]) => this.lock({ storage, node }, image.ts));
  }

  /** Sperrt ladende Speicher, deren Ende einem Verbraucher im Modus „An“ Platz verschafft (`yields`) */
  yieldTo(
    violations: readonly LimitViolation[],
    nodes: readonly SiteNode[],
    image: ProcessImage,
  ): ChargeLockStart[] {
    const charging = [...chargingStorages(nodes, image).keys()];
    return violations.flatMap(({ consumer, node, yields }) => {
      const onPath = (id: string) => meteredPath(nodes, id).some((each) => each.id === node);
      const storages = yields ? charging.filter(onPath) : [];
      return storages.flatMap((storage) => this.lock({ storage, node, consumer }, image.ts));
    });
  }

  /** Speicher, deren Netzladen für laufende Verbraucher nicht zählt */
  shifts(image: ProcessImage): Map<string, StorageShift> {
    const shifts = new Map<string, StorageShift>();
    for (const [id, track] of this.tracks) {
      if (track.powerW === 0 || track.relief?.over) continue;
      shifts.set(id, shiftOf(track, goodNumberOf(image, id, "battery@1", "power")));
    }
    return shifts;
  }

  /** Geltende Sperren mit Restzeit als Begründung */
  reasons(nodes: readonly SiteNode[], now: number): Map<string, Reason> {
    const reasons = new Map<string, Reason>();
    for (const [storage, { node, at }] of this.locks) {
      const seconds = Math.ceil((at + CHARGE_LIMIT_MS - now) / 1000);
      const circuit = nodes.find((each) => each.id === node)?.name ?? node;
      if (seconds > 0) reasons.set(storage, reason("batteryChargeLimited", { circuit, seconds }));
      else this.locks.delete(storage);
    }
    return reasons;
  }

  /** Höchste gemessene Ladeleistung im Modus `charge` [W] */
  peakOf(storage: string): number {
    return this.tracks.get(storage)?.peakW ?? 0;
  }

  /** Entfernte Speicher vergessen */
  forget(known: ReadonlySet<string>): void {
    for (const state of [this.tracks, this.locks])
      for (const id of [...state.keys()]) if (!known.has(id)) state.delete(id);
  }

  /**
   * Eine geltende Sperre beginnt nicht neu, eine laufende Entlastung auch nicht. Lädt der Speicher
   * während der Sperre wieder (z. B. aus der App des Herstellers), ist auch das höchstens
   * `CHARGE_RELIEF_MS` lang entlastet
   */
  private lock(start: ChargeLockStart, now: number): ChargeLockStart[] {
    const track = this.tracks.get(start.storage);
    if (track) track.relief ??= reliefFrom(now, true);
    const lock = this.locks.get(start.storage);
    if (lock && now - lock.at < CHARGE_LIMIT_MS) return [];
    this.locks.set(start.storage, { node: start.node, at: now });
    return [start];
  }

  /** Lädt wieder, nachdem es geendet hatte bzw. nach einem fehlenden Messwert: ohne alte Entlastung */
  private charging(id: string, powerW: number, now: number): void {
    const track = this.tracks.get(id);
    const relief = track?.relief ?? null;
    const resumed = relief !== null && (!relief.limited || relief.dropAt !== null);
    if (relief) relief.over ||= isOver(relief, now);
    const peakW = Math.max(track?.peakW ?? 0, powerW);
    this.tracks.set(id, { peakW, powerW, relief: resumed ? null : relief });
  }

  /** Nach dem Ende: Die Entlastung gilt, bis die Zähler nach dem Abfall neu gemessen haben */
  private ended(node: SiteNode, nodes: readonly SiteNode[], image: ProcessImage): void {
    const track = this.tracks.get(node.id);
    if (!track || track.powerW === 0) return;
    const relief = (track.relief ??= reliefFrom(image.ts, false));
    relief.dropAt ??= dropOf(node.id, nodes, image);
    relief.over ||= isOver(relief, image.ts);
    if (relief.dropAt === null) return;
    if (!relief.over && !measuredAfter(relief.dropAt, meteredPath(nodes, node.id), image)) return;
    track.powerW = 0;
    track.relief = null;
  }
}

const reliefFrom = (since: number, limited: boolean): Relief => ({
  ...{ since, limited },
  ...{ dropAt: null, over: false },
});

const isOver = (relief: Relief, now: number) => now - relief.since >= CHARGE_RELIEF_MS;

/**
 * Lädt der Speicher noch, fällt seine Ladeleistung weg. Ist sie schon gesunken, der Zähler aber noch
 * alt, fehlt dort nur der Unterschied zur letzten Ladeleistung.
 */
function shiftOf({ powerW, relief }: Track, power: number | null): StorageShift {
  const charge = power === null ? powerW : Math.max(0, -power);
  if (relief?.dropAt == null) return { delta: -charge, power: 0 };
  return { delta: -Math.max(0, powerW - charge), power: power ?? 0 };
}

/**
 * Messzeitpunkt, wenn der Speicher nicht mehr aus dem Netz lädt: kaum noch Ladeleistung, oder der Modus
 * ist nicht mehr `charge` und die PV deckt das Laden; sonst `null`
 */
function dropOf(id: string, nodes: readonly SiteNode[], image: ProcessImage): number | null {
  const reading = readingOf(image, id, "battery@1", "power");
  const power = goodNumberOf(image, id, "battery@1", "power");
  if (!reading || power === null) return null;
  const mode = reportedMode(image, id);
  const pv = mode === null || mode === "charge" ? 0 : (producedPower(nodes, image) ?? 0);
  return -power <= pv + CHARGING_MIN_W ? reading.ts : null;
}

/** Alle Zähler auf dem Pfad haben nach `ts` gemessen */
function measuredAfter(ts: number, path: readonly SiteNode[], image: ProcessImage): boolean {
  return path.every((node) => {
    const reading = readingOf(image, node.id, "meter.power@1", "power");
    return reading?.quality === "good" && reading.ts > ts;
  });
}
