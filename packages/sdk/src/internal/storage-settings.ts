// Eigenschaften eines Speichers aus seinen Settings (`StorageSettings`) mit den Fallbacks auf das Gerät
// und die Defaults. Einzige Stelle für Regelung, Strategien (`storageOf`) und Shell (→ ADR-006).
import {
  CHARGE_POWER_DEFAULT,
  DEFAULT_STORAGE_PHASES,
  PRIORITY_UNTIL_SOC_DEFAULT,
  RESERVE_SOC_DEFAULT,
} from "../schema/control-settings.js";

/** Herkunft eines Werts: Feld am Speicher, Meldung des Geräts oder Default */
export type StorageSource = "field" | "device" | "default";

/** Werte von `battery@1`, nur mit Qualität `good` (sonst `null`) */
export interface StorageReadings {
  /** Nutzbare Kapazität [Wh] */
  capacity?: number | null;
  /** Entladegrenze [%] */
  reserveSoc?: number | null;
  /** Phasen des Netzanschlusses (1 oder 3) */
  phases?: number | null;
}

export interface ResolvedStorage {
  /** „Halten, solange läuft“: IDs der Verbraucher */
  holdWhile: string[];
  /** Nutzbare Kapazität [Wh]; `null`, wenn weder Feld noch Gerät sie nennen */
  capacityWh: number | null;
  capacitySource: StorageSource;
  reserveSoc: number;
  reserveSource: StorageSource;
  /** Reserve aus dem Netz halten */
  keepReserve: boolean;
  /** Ladeleistung aus dem Netz [W] */
  chargePower: number;
  /** Vorrang bis Ladestand [%] */
  priorityUntilSoc: number;
  /** Phasen des Netzanschlusses */
  phases: 1 | 3;
  phasesSource: StorageSource;
}

interface Sourced<T> {
  value: T;
  source: StorageSource;
}

export function resolveStorageSettings(
  settings: Readonly<Record<string, unknown>>,
  readings: StorageReadings = {},
): ResolvedStorage {
  const capacity = capacityOf(settings.capacity, readings.capacity);
  const reserve = sourced(settings.reserveSoc, readings.reserveSoc, RESERVE_SOC_DEFAULT);
  const phases = phasesOf(settings.phases, readings.phases);
  return {
    holdWhile: Array.isArray(settings.holdWhile) ? settings.holdWhile.map(String) : [],
    capacityWh: capacity.value,
    capacitySource: capacity.source,
    reserveSoc: reserve.value,
    reserveSource: reserve.source,
    keepReserve: settings.keepReserve === true,
    chargePower: finite(settings.chargePower) ?? CHARGE_POWER_DEFAULT,
    priorityUntilSoc: finite(settings.priorityUntilSoc) ?? PRIORITY_UNTIL_SOC_DEFAULT,
    phases: phases.value,
    phasesSource: phases.source,
  };
}

/** Feld (Text, wie jede Auswahl) vor Gerät vor 1; andere Werte als 1 und 3 zählen nicht */
function phasesOf(field: unknown, reported: unknown): Sourced<1 | 3> {
  if (field === "1" || field === "3") return { value: field === "3" ? 3 : 1, source: "field" };
  if (reported === 1 || reported === 3) return { value: reported, source: "device" };
  return { value: DEFAULT_STORAGE_PHASES, source: "default" };
}

/** Feld in kWh, sonst die gemeldete Kapazität in Wh, solange sie über 0 liegt */
function capacityOf(field: unknown, reported: unknown): Sourced<number | null> {
  const kwh = finite(field);
  const device = finite(reported);
  return sourced(
    kwh === null ? null : kwh * 1000,
    device !== null && device > 0 ? device : null,
    null,
  );
}

function sourced<T>(field: unknown, device: unknown, fallback: T): Sourced<number | T> {
  const own = finite(field);
  if (own !== null) return { value: own, source: "field" };
  const reported = finite(device);
  if (reported !== null) return { value: reported, source: "device" };
  return { value: fallback, source: "default" };
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
