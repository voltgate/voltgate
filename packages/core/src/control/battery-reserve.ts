// „Reserve aus dem Netz halten“ am Speicher (→ ADR-015), rein: Fällt der Ladestand `REFILL_GAP_SOC` unter
// die Reserve, lädt die Regelung aus dem Netz nach, bis die Reserve erreicht ist, höchstens bis zur
// Entladegrenze, die der Speicher meldet (darüber entlüde er sofort wieder ins Haus). Welche Speicher
// gerade nachladen, liegt nur im Speicher; nach einem Neustart gilt wieder die Startschwelle.
import { resolveStorageSettings } from "@voltgate/sdk/internal";
import type { SiteNode } from "@voltgate/sdk/schema";
import type { Hold } from "./battery-hold.js";
import { readingOf, type ProcessImage } from "./process-image.js";

/** So viele Prozentpunkte unter der Reserve beginnt das Nachladen */
export const REFILL_GAP_SOC = 2;

/** Laufendes Nachladen: Ladestand und Ziel [%] */
export interface Refill {
  soc: number;
  reserve: number;
}

/**
 * Pflegt `active` (Speicher, die gerade nachladen) und liefert ihr Nachladen: Start bei
 * Ziel − `REFILL_GAP_SOC`, Ende beim Ziel, ohne gültige Werte und während des Haltens
 */
export function trackRefills(
  active: Set<string>,
  nodes: readonly SiteNode[],
  image: ProcessImage,
  holds: ReadonlyMap<string, Hold>,
): Map<string, Refill> {
  const refills = new Map<string, Refill>();
  for (const node of nodes) {
    const levels = holding(holds.get(node.id)) ? null : levelsOf(node, image);
    if (levels && isRefilling(levels, active.has(node.id))) refills.set(node.id, levels);
  }
  for (const id of [...active]) if (!refills.has(id)) active.delete(id);
  for (const id of refills.keys()) active.add(id);
  return refills;
}

/** Laufendes Halten samt Nachlauf; abgelaufenes zählt nicht */
const holding = (hold: Hold | undefined) => hold !== undefined && !hold.expired;

/** Einmal begonnen, läuft das Nachladen bis zum Ziel */
function isRefilling({ soc, reserve }: Refill, running: boolean): boolean {
  return running ? soc < reserve : soc <= reserve - REFILL_GAP_SOC;
}

/** Ladestand und Ziel eines steuerbaren Speichers mit Option; `null` ohne gültige Werte */
function levelsOf(node: SiteNode, image: ProcessImage): Refill | null {
  if (node.type !== "storage") return null;
  if (!readingOf(image, node.id, "battery.control@1", "mode")) return null;
  const soc = goodNumber(image, node.id, "soc");
  const reported = goodNumber(image, node.id, "reserveSoc");
  if (soc === null || reported === null) return null;
  const storage = resolveStorageSettings(node.settings, { reserveSoc: reported });
  return storage.keepReserve ? { soc, reserve: Math.min(storage.reserveSoc, reported) } : null;
}

/** Zahl aus `battery@1`, nur mit Qualität `good` */
function goodNumber(image: ProcessImage, node: string, key: string): number | null {
  const reading = readingOf(image, node, "battery@1", key);
  if (reading?.quality !== "good" || typeof reading.value !== "number") return null;
  return Number.isFinite(reading.value) ? reading.value : null;
}
