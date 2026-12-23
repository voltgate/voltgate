// Stundenverlauf der Karte „Heute“ (rein, ohne DOM): Verbrauch je Stunde aus den Stunden des
// Tagesberichts, gestapelt nach Quelle. Netz = Netzbezug, Batterie = Entladung, PV = der Rest des
// Verbrauchs (die Erzeugung selbst kann höher sein, der Überschuss geht ins Netz oder die Batterie).
// Einzelne sehr große Stunden (etwa das Laden des Autos in der Nacht) drücken die übrigen nicht
// flach: Die Skala endet dann über der höchsten übrigen Stunde, und die Ausreißer werden gekappt.
import type { EnergyBucket } from "@voltgate/sdk/schema";

export type Source = "pv" | "battery" | "grid";

/** Reihenfolge von unten nach oben */
export const SOURCES: readonly Source[] = ["pv", "battery", "grid"];

/** Ausreißer: Stunde mit mehr als diesem Vielfachen des Medians aller Stunden mit Verbrauch */
const OUTLIER_FACTOR = 4;

/** Ende der Skala bei Ausreißern als Vielfaches der höchsten übrigen Stunde */
const CAP_HEADROOM = 1.5;

/** Säule eines Teils in Anteilen der Diagrammfläche (0–1), y von oben */
export interface StackPart {
  source: Source;
  x: number;
  width: number;
  y: number;
  height: number;
}

/** Spalte einer Stunde in Anteilen der Diagrammbreite */
export interface Column {
  x: number;
  width: number;
}

/** Teile aller Säulen und die Spalten der gekappten Stunden */
export interface StackedChart {
  parts: StackPart[];
  capped: Column[];
}

/** Verbrauch einer Stunde nach Quelle [Wh] */
export function sourcesOf(bucket: EnergyBucket): Record<Source, number> {
  const grid = Math.max(0, Math.min(bucket.gridImport, bucket.consumption));
  const battery = Math.max(0, Math.min(bucket.batteryDischarge, bucket.consumption - grid));
  return { pv: Math.max(0, bucket.consumption - grid - battery), battery, grid };
}

/**
 * Ende der Skala [Wh]: der größte Verbrauch; gibt es Ausreißer, das 1,5-Fache der höchsten
 * übrigen Stunde (höchstens der größte Verbrauch). `0` ohne Verbrauch.
 */
export function scaleTop(values: readonly number[]): number {
  const used = values.filter((value) => value > 0);
  const peak = Math.max(0, ...used);
  const limit = OUTLIER_FACTOR * median(used);
  const normal = used.filter((value) => value <= limit);
  if (normal.length === used.length || normal.length === 0) return peak;
  return Math.min(peak, CAP_HEADROOM * Math.max(...normal));
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Gestapelte Säulen je Stunde relativ zum Ende der Skala; gekappte reichen bis ganz oben */
export function stackedChart(buckets: readonly EnergyBucket[]): StackedChart {
  const top = scaleTop(buckets.map((bucket) => bucket.consumption));
  if (top <= 0) return { parts: [], capped: [] };
  const width = 1 / buckets.length;
  const columns = buckets.map((bucket, index) => column(bucket, { x: index * width, width }, top));
  return {
    parts: columns.flatMap((entry) => entry.parts),
    capped: columns.filter((entry) => entry.capped).map((entry) => entry.at),
  };
}

/** Säule einer Stunde; über der Skala auf die volle Höhe gekappt, die Anteile der Quellen bleiben */
function column(bucket: EnergyBucket, at: Column, top: number) {
  const sources = sourcesOf(bucket);
  const capped = bucket.consumption > top;
  const scale = capped ? bucket.consumption : top;
  let y = 1;
  const parts = SOURCES.filter((source) => sources[source] > 0).map((source): StackPart => {
    const height = sources[source] / scale;
    y -= height;
    return { source, ...at, y, height };
  });
  return { at, capped, parts };
}
