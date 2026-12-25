// Prozessabbild für Strategien (`StrategyImage`): Knoten mit Werten (Speicher mit ihren Settings),
// Verbraucher, Tarif und PV-Prognose. Der Tarif kommt vom ersten Gerät mit der Capability ohne Qualität `error` (ein
// älterer Abruf mit `stale` bleibt für seine Slots richtig, → ADR-015 „im Zweifel nicht aus dem Netz
// laden“), die Prognose ist die Summe aller Geräte mit `forecast.pv@1` ohne `error` (z. B. mehrere
// Dachflächen).
import { sumSlots } from "@voltgate/sdk/internal";
import type {
  DatapointEntry,
  ImageConsumer,
  ImageNode,
  ImageReading,
  ImageSlot,
  SiteNode,
  StrategyImage,
} from "@voltgate/sdk/schema";
import type { ProcessImage } from "./process-image.js";

export interface StrategyImageInput {
  nodes: readonly SiteNode[];
  image: ProcessImage;
  consumers: ImageConsumer[];
  /** Datenpunkte einer anlagenweiten Capability (`tariff.prices@1`, `forecast.pv@1`) */
  siteWide: (capability: string) => DatapointEntry[];
  timezone: string;
  dryRun: boolean;
}

export function strategyImage(input: StrategyImageInput): StrategyImage {
  return {
    ts: input.image.ts,
    timezone: input.timezone,
    dryRun: input.dryRun,
    nodes: input.nodes.map((node) => imageNode(node, input.image)),
    consumers: input.consumers,
    tariff: tariffOf(input.siteWide("tariff.prices@1")),
    forecast: forecastOf(input.siteWide("forecast.pv@1")),
  };
}

function imageNode(node: SiteNode, image: ProcessImage): ImageNode {
  const readings: Record<string, ImageReading> = {};
  for (const [key, reading] of image.nodes.get(node.id) ?? []) {
    readings[key] = { value: reading.value, quality: reading.quality, ts: reading.ts };
  }
  const { id, type, name, parent } = node;
  const base = { id, type, name, parent, capability: node.capability ?? null, readings };
  // Speicher mit ihren Einstellungen (Liste „Halten, solange läuft“, Kapazität, Reserve, Ladeleistung)
  return type === "storage" ? { ...base, settings: { ...node.settings } } : base;
}

function tariffOf(entries: DatapointEntry[]): StrategyImage["tariff"] {
  const slots = slotsEntry(entries);
  if (!slots) return null;
  const currency = entries.find((e) => e.key === "currency" && e.device === slots.device)?.value;
  return {
    slots: slotsOf(slots.value, "price"),
    currency: typeof currency === "string" ? currency : null,
  };
}

function forecastOf(entries: DatapointEntry[]): StrategyImage["forecast"] {
  const series = entries.filter(
    (entry) => entry.key === "slots" && Array.isArray(entry.value) && entry.quality !== "error",
  );
  if (series.length === 0) return null;
  const devices = new Set(series.map((entry) => entry.device));
  const remaining = entries
    .filter((e) => e.key === "remainingToday" && devices.has(e.device))
    .map((e) => e.value)
    .filter((value): value is number => typeof value === "number");
  return {
    slots: sumSlots(series.map((entry) => slotsOf(entry.value, "power"))),
    remainingToday: remaining.length > 0 ? remaining.reduce((a, b) => a + b, 0) : null,
  };
}

/** Erstes Gerät mit Slots ohne Qualität `error` */
function slotsEntry(entries: DatapointEntry[]): DatapointEntry | undefined {
  return entries.find(
    (entry) => entry.key === "slots" && Array.isArray(entry.value) && entry.quality !== "error",
  );
}

/** `[{start, end, <key>}]` → `[{start, end, value}]`, aufsteigend; ungültige Einträge fallen weg */
function slotsOf(value: unknown, key: string): ImageSlot[] {
  const list = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
  return list
    .map((slot) => ({ start: slot?.start, end: slot?.end, value: slot?.[key] }))
    .filter(
      (slot): slot is ImageSlot =>
        typeof slot.start === "number" &&
        typeof slot.end === "number" &&
        typeof slot.value === "number" &&
        slot.end > slot.start,
    )
    .sort((a, b) => a.start - b.start);
}
