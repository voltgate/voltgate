// Lesehilfen für Strategien: Knoten, Werte und Slots aus dem Prozessabbild (`StrategyImage`)
import type {
  ImageConsumer,
  ImageNode,
  ImageReading,
  ImageSlot,
  StrategyImage,
} from "../schema/strategy.js";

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

/** Slot, der `ts` enthält */
export function slotAt(slots: readonly ImageSlot[], ts: number): ImageSlot | undefined {
  return slots.find((slot) => slot.start <= ts && ts < slot.end);
}

/** Mindestleistung einer Wallbox [W]: `minCurrent` × 230 V × Phasen (ohne `charger.phases@1` 1) */
export function chargerMinPower(image: StrategyImage, node: string): number | null {
  return chargerPower(image, node, "minCurrent");
}

/** Höchstleistung einer Wallbox [W]: `maxCurrent` × 230 V × Phasen (ohne `charger.phases@1` 1) */
export function chargerMaxPower(image: StrategyImage, node: string): number | null {
  return chargerPower(image, node, "maxCurrent");
}

function chargerPower(image: StrategyImage, node: string, key: string): number | null {
  const current = valueOf(image, node, "charger@1", key);
  if (current === null) return null;
  const phases = valueOf(image, node, "charger.phases@1", "phases") ?? 1;
  return Math.max(1, Math.round(current * 230 * phases));
}
