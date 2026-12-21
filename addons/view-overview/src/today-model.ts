// Stundenverlauf der Karte „Heute“ (rein, ohne DOM): Verbrauch je Stunde aus den Stunden des
// Tagesberichts, gestapelt nach Quelle. Netz = Netzbezug, Batterie = Entladung, PV = der Rest des
// Verbrauchs (die Erzeugung selbst kann höher sein, der Überschuss geht ins Netz oder die Batterie).
import type { EnergyBucket } from "@voltgate/sdk/schema";

export type Source = "pv" | "battery" | "grid";

/** Reihenfolge von unten nach oben */
export const SOURCES: readonly Source[] = ["pv", "battery", "grid"];

/** Säule eines Teils in Anteilen der Diagrammfläche (0–1), y von oben */
export interface StackPart {
  source: Source;
  x: number;
  width: number;
  y: number;
  height: number;
}

/** Verbrauch einer Stunde nach Quelle [Wh] */
export function sourcesOf(bucket: EnergyBucket): Record<Source, number> {
  const grid = Math.max(0, Math.min(bucket.gridImport, bucket.consumption));
  const battery = Math.max(0, Math.min(bucket.batteryDischarge, bucket.consumption - grid));
  return { pv: Math.max(0, bucket.consumption - grid - battery), battery, grid };
}

/** Gestapelte Säulen je Stunde, Höhe relativ zur Stunde mit dem größten Verbrauch */
export function stackedParts(buckets: readonly EnergyBucket[]): StackPart[] {
  const peak = Math.max(0, ...buckets.map((bucket) => bucket.consumption));
  if (peak <= 0) return [];
  const width = 1 / buckets.length;
  return buckets.flatMap((bucket, index) => {
    const sources = sourcesOf(bucket);
    let top = 1;
    return SOURCES.filter((source) => sources[source] > 0).map((source) => {
      const height = sources[source] / peak;
      top -= height;
      return { source, x: index * width, width, y: top, height };
    });
  });
}
