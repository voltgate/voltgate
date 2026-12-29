// Datenpunkte aus dem WS-Thema `datapoints` zusammenführen: Nach dem Snapshot schickt der Core nur
// Änderungen. Rein, damit Shell und Views dieselbe Funktion nutzen (→ ADR-006).
import type { DatapointEntry } from "./schema/capabilities.js";

const keyOf = (entry: DatapointEntry) => `${entry.device}/${entry.capability}/${entry.key}`;

/**
 * Legt die Datenpunkte aus `payload` (`{datapoints: [...]}`) über die bisherigen; spätere Werte ersetzen
 * frühere desselben Geräts, derselben Capability und desselben Schlüssels. Passt als `reduce` von
 * `LiveController`. Ohne Datenpunkte in `payload` bleibt der alte Stand.
 */
export function mergeDatapoints(
  previous: readonly DatapointEntry[] | undefined,
  payload: unknown,
): DatapointEntry[] {
  const incoming = (payload as { datapoints?: DatapointEntry[] } | null | undefined)?.datapoints;
  const all = [...(previous ?? []), ...(incoming ?? [])];
  return [...new Map(all.map((entry) => [keyOf(entry), entry])).values()];
}
