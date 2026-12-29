// Lesehilfen für Strategien: Knoten, Werte und Slots aus dem Prozessabbild (`StrategyImage`)
import { resolveStorageSettings } from "../internal/storage-settings.js";
import { DEFAULT_CHARGER_PHASES, NOMINAL_VOLTAGE } from "../schema/control-settings.js";
import type { ImageConsumer, ImageNode, ImageReading, StrategyImage } from "../schema/strategy.js";

export function nodeOf(image: StrategyImage, id: string): ImageNode | undefined {
  return image.nodes.find((node) => node.id === id);
}

export function consumerOf(image: StrategyImage, id: string): ImageConsumer | undefined {
  return image.consumers.find((consumer) => consumer.id === id);
}

/** Wert `<capability>/<key>` eines Knotens, z. B. `readingOf(image, "speicher", "battery@1", "soc")` */
export function readingOf(
  image: StrategyImage,
  node: string,
  capability: string,
  key: string,
): ImageReading | undefined {
  return nodeOf(image, node)?.readings[`${capability}/${key}`];
}

/** Zahl eines Knotens mit Qualität `good`, sonst `null` */
export function valueOf(
  image: StrategyImage,
  node: string,
  capability: string,
  key: string,
): number | null {
  const reading = readingOf(image, node, capability, key);
  return reading?.quality === "good" && typeof reading.value === "number" ? reading.value : null;
}

/**
 * Mindestleistung einer Wallbox [W], mit der die Regelung rechnet (`ImageConsumer.charger`, inklusive
 * `minPower` des Verbrauchers). Ältere Cores ohne das Feld: `minCurrent` × 230 V × Phasen (ohne
 * `charger.phases@1` 3) aus Werten mit Qualität `good`. `null`, wenn die Wallbox nicht erreichbar ist.
 */
export function chargerMinPower(image: StrategyImage, node: string): number | null {
  return chargerPower(image, node, "minPower", "minCurrent");
}

/**
 * Höchstleistung einer Wallbox [W], mit der die Regelung rechnet (`ImageConsumer.charger`, begrenzt
 * durch `maxPower` des Verbrauchers). Ältere Cores ohne das Feld: `maxCurrent` × 230 V × Phasen (ohne
 * `charger.phases@1` 3) aus Werten mit Qualität `good`. `null`, wenn die Wallbox nicht erreichbar ist.
 */
export function chargerMaxPower(image: StrategyImage, node: string): number | null {
  return chargerPower(image, node, "maxPower", "maxCurrent");
}

function chargerPower(
  image: StrategyImage,
  node: string,
  field: "minPower" | "maxPower",
  key: string,
): number | null {
  const charger = consumerOf(image, node)?.charger;
  if (charger !== undefined) return charger === null ? null : charger[field];
  const current = valueOf(image, node, "charger@1", key);
  if (current === null) return null;
  const phases = valueOf(image, node, "charger.phases@1", "phases") ?? DEFAULT_CHARGER_PHASES;
  return Math.max(1, Math.round(current * NOMINAL_VOLTAGE * phases));
}

/** Eigenschaften eines Speichers mit den Fallbacks, wie Strategien sie brauchen */
export interface StorageParams {
  /** „Halten, solange läuft“: IDs der Verbraucher */
  holdWhile: string[];
  /** Nutzbare Kapazität [Wh]: Feld am Speicher, sonst `battery@1/capacity`; ohne beides `null` */
  capacityWh: number | null;
  /** Reserve [%]: Feld am Speicher, sonst `battery@1/reserveSoc`, sonst 10 */
  reserveSoc: number;
  /** Ladeleistung aus dem Netz [W]: Feld am Speicher, sonst 3000 */
  chargePower: number;
  /** Vorrang bis Ladestand [%]: Feld am Speicher, sonst 50 */
  priorityUntilSoc: number;
}

/**
 * Einstellungen eines Speichers aus `ImageNode.settings` mit den Fallbacks auf die Werte des Geräts
 * (Qualität `good`) und die Defaults. Ältere Cores ohne `settings`: nur Gerät und Defaults.
 */
export function storageOf(image: StrategyImage, node: string): StorageParams {
  const settings = nodeOf(image, node)?.settings ?? {};
  const { holdWhile, capacityWh, reserveSoc, chargePower, priorityUntilSoc } =
    resolveStorageSettings(settings, {
      capacity: valueOf(image, node, "battery@1", "capacity"),
      reserveSoc: valueOf(image, node, "battery@1", "reserveSoc"),
    });
  return { holdWhile, capacityWh, reserveSoc, chargePower, priorityUntilSoc };
}
