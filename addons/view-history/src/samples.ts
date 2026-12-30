// Minutenwerte des Tages auf einer gemeinsamen Zeitachse (rein): Grundlage für Kurven und Karte
import type { HistorySeries } from "@voltgate/sdk/schema";

export type Values = readonly (number | null)[];

export interface DaySamples {
  /** Beginn der Minuten [ms], aufsteigend; alle Zeitpunkte, zu denen es irgendeinen Wert gibt */
  timestamps: number[];
  /** Mittelwerte je Schlüssel, so lang wie `timestamps`; `null` = kein Wert */
  values: ReadonlyMap<string, Values>;
}

export function daySamples(result: HistorySeries): DaySamples {
  const all = new Set(result.series.flatMap((s) => s.points.map((p) => p.ts)));
  const timestamps = [...all].sort((a, b) => a - b);
  const values = new Map(
    result.series.map((s) => {
      const byTime = new Map(s.points.map((p) => [p.ts, p.avg]));
      return [s.key, timestamps.map((ts) => byTime.get(ts) ?? null)];
    }),
  );
  return { timestamps, values };
}

/** Summe der Schlüssel; fehlt der erste (z. B. Netz beim Verbrauch), ist es eine Lücke */
export function sumAt(samples: DaySamples, keys: readonly string[], index: number): number | null {
  const [first, ...rest] = keys.map((key) => samples.values.get(key)?.[index] ?? null);
  if (first === null || first === undefined) return null;
  return rest.reduce<number>((total, value) => total + (value ?? 0), first);
}

/** Energie eines Zeitraums [Wh], getrennt nach Vorzeichen der Minuten (beide ≥ 0) */
export interface Energy {
  positive: number;
  negative: number;
}

/**
 * Energie der Minuten von `from` bis vor `to`: Mittelwert [W] / 60. Fehlende Minuten zählen nicht,
 * ohne jeden Wert `null`.
 */
export function energyBetween(values: Values, from: number, to: number): Energy | null {
  const known = values.slice(from, to).filter((value) => value !== null);
  if (known.length === 0) return null;
  const sum = (sign: 1 | -1) =>
    known.reduce((total, value) => total + Math.max(0, sign * value), 0) / 60;
  return { positive: sum(1), negative: sum(-1) };
}

/** Änderung vom ersten zum letzten bekannten Wert im Bereich, `null` ohne Wert */
export function socChange(values: Values, from: number, to: number): number | null {
  const known = values.slice(from, to).filter((value) => value !== null);
  const [first, last] = [known[0], known.at(-1)];
  return first === undefined || last === undefined ? null : last - first;
}

/** Summe der Schlüssel zu jeder Minute (siehe `sumAt`) */
export function sumOf(samples: DaySamples, keys: readonly string[]): (number | null)[] {
  return samples.timestamps.map((_ts, index) => sumAt(samples, keys, index));
}
