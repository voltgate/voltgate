// Rohwerte pro Schlüssel aus jedem Zyklus, die letzten 24 h im RAM (`GET /api/v1/history/live`)
import type { LivePoint } from "@voltgate/sdk/schema";

export const LIVE_SPAN_MS = 24 * 3_600_000;

interface Series {
  ts: number[];
  values: number[];
  /** Erster gültiger Index; alte Werte werden erst beim Verdichten entfernt */
  head: number;
}

export class RingBuffer {
  private readonly series = new Map<string, Series>();

  constructor(private readonly spanMs = LIVE_SPAN_MS) {}

  add(key: string, ts: number, value: number): void {
    let series = this.series.get(key);
    if (!series) {
      series = { ts: [], values: [], head: 0 };
      this.series.set(key, series);
    }
    series.ts.push(ts);
    series.values.push(value);
    this.prune(series, ts - this.spanMs);
  }

  /** Werte ab `since` (inklusive) */
  since(key: string, since = 0): LivePoint[] {
    const series = this.series.get(key);
    if (!series) return [];
    const points: LivePoint[] = [];
    for (let i = series.head; i < series.ts.length; i++) {
      const ts = series.ts[i] ?? 0;
      if (ts >= since) points.push({ ts, value: series.values[i] ?? 0 });
    }
    return points;
  }

  keys(): string[] {
    return [...this.series.keys()];
  }

  private prune(series: Series, before: number): void {
    while (series.head < series.ts.length && (series.ts[series.head] ?? 0) < before) series.head++;
    if (series.head < 1024 || series.head < series.ts.length / 2) return;
    series.ts.splice(0, series.head);
    series.values.splice(0, series.head);
    series.head = 0;
  }
}
