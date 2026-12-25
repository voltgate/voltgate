// Läuft ein Verbraucher? Grundlage für „Halten, solange läuft“ am Speicher (→ ADR-039). Im Zweifel
// „läuft nicht“: Ein nicht erreichbarer Verbraucher hält keinen Speicher.
import type { ControlConsumer } from "./consumers.js";
import { isReachable } from "./cycle.js";
import { readingOf, type ProcessImage } from "./process-image.js";

/** Darüber zählt ein Verbraucher ohne Ladestatus als laufend */
export const RUNNING_POWER_W = 100;

/**
 * Wallbox: Status `charging` mit Qualität `good`; sonst gemessene Leistung (`good`) über
 * `RUNNING_POWER_W`, ohne Messwert der Schaltzustand der Regelung `on`. Gilt auch für Verbraucher
 * ohne „Schalten erlauben“ (Art `meter`).
 */
export function isRunning(
  consumer: ControlConsumer,
  image: ProcessImage,
  on: boolean | null,
): boolean {
  const { id } = consumer.node;
  const status = readingOf(image, id, "charger@1", "status");
  if (status !== undefined) return status.quality === "good" && status.value === "charging";
  const power = readingOf(image, id, "meter.power@1", "power");
  if (power !== undefined && power.quality !== "good") return false;
  if (typeof power?.value === "number") return power.value > RUNNING_POWER_W;
  return consumer.kind !== "meter" && isReachable(consumer, image) && on === true;
}
