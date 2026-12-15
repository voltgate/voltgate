// Messreihen für die API: gespeicherte Zeilen plus die noch nicht geschriebenen aus dem RAM
import { HttpError } from "@voltgate/sdk/internal";
import type { HistorySeries, Resolution, SeriesPoint, SeriesQuery } from "@voltgate/sdk/schema";
import type { Aggregator, DayRow, MinuteRow, QuarterRow } from "./aggregate.js";
import type { EnergySource } from "./energy.js";
import type { HistoryRepo } from "./history-repo.js";
import { dayOf, startOfDay } from "./time.js";

const DAY_MS = 24 * 3_600_000;
/** Größter Zeitraum einer Abfrage pro Auflösung */
const MAX_RANGE_MS: Record<Resolution, number> = {
  "1m": 8 * DAY_MS,
  "15m": 367 * DAY_MS,
  "1d": 20 * 366 * DAY_MS,
};

/** Zeilen aus history.db, ersetzt bzw. ergänzt durch die Zeilen im RAM (gleicher Schlüssel und Zeit) */
export class PendingSource implements EnergySource {
  constructor(
    private readonly repo: HistoryRepo,
    private readonly aggregator: Aggregator,
  ) {}

  minutes(keys: readonly string[], from: number, to: number): MinuteRow[] {
    const pending = this.aggregator.pending().minutes.filter((r) => inRange(r, keys, from, to));
    return merge(this.repo.minutes(keys, from, to), pending, (r) => `${r.key}|${r.ts}`);
  }

  quarters(from: number, to: number, keys?: readonly string[]): QuarterRow[] {
    const pending = this.aggregator.pending().quarters.filter((r) => inRange(r, keys, from, to));
    return merge(this.repo.quarters(from, to, keys), pending, (r) => `${r.key}|${r.ts}`);
  }

  days(fromDay: string, toDay: string, keys?: readonly string[]): DayRow[] {
    const pending = this.aggregator
      .pending()
      .days.filter((r) => r.day >= fromDay && r.day <= toDay && (!keys || keys.includes(r.key)));
    return merge(this.repo.days(fromDay, toDay, keys), pending, (r) => `${r.key}|${r.day}`);
  }
}

function inRange(
  row: { key: string; ts: number },
  keys: readonly string[] | undefined,
  from: number,
  to: number,
) {
  return row.ts >= from && row.ts < to && (!keys || keys.includes(row.key));
}

function merge<T>(stored: readonly T[], pending: readonly T[], id: (row: T) => string): T[] {
  const rows = new Map(stored.map((row) => [id(row), row]));
  for (const row of pending) rows.set(id(row), row);
  return [...rows.values()];
}

export function seriesOf(
  query: SeriesQuery,
  keys: readonly string[],
  source: PendingSource,
  timezone: string,
): HistorySeries {
  const { from, to, resolution } = query;
  if (to <= from || to - from > MAX_RANGE_MS[resolution]) {
    throw new HttpError(400, "range-invalid", `Range invalid for ${resolution}`, {
      maxMs: MAX_RANGE_MS[resolution],
    });
  }
  const points = pointsOf(resolution, { keys, from, to, timezone }, source);
  const series = keys.map((key) => ({
    key,
    points: (points.get(key) ?? []).sort((a, b) => a.ts - b.ts),
  }));
  return { resolution, series };
}

type Keyed = SeriesPoint & { key: string };

interface Range {
  keys: readonly string[];
  from: number;
  to: number;
  timezone: string;
}

const ROWS: Record<Resolution, (source: PendingSource, range: Range) => Keyed[]> = {
  "1m": (source, { keys, from, to }) =>
    source.minutes(keys, from, to).map((r) => ({ ...r, energy: null })),
  "15m": (source, { keys, from, to }) =>
    source.quarters(from, to, keys).map((r) => ({ ...r, min: null, max: null })),
  "1d": (source, { keys, from, to, timezone }) =>
    dayPoints(source.days(dayOf(from, timezone), dayOf(to - 1, timezone), keys), timezone),
};

function pointsOf(
  resolution: Resolution,
  range: Range,
  source: PendingSource,
): Map<string, SeriesPoint[]> {
  const rows = ROWS[resolution](source, range);
  const byKey = new Map<string, SeriesPoint[]>();
  for (const { key, ...point } of rows) {
    const list = byKey.get(key) ?? [];
    list.push(point);
    byKey.set(key, list);
  }
  return byKey;
}

function dayPoints(rows: readonly DayRow[], timezone: string): Keyed[] {
  return rows.map((row) => ({
    ...{ key: row.key, ts: startOfDay(row.day, timezone) },
    ...{ avg: null, min: null, max: null, energy: row.importWh - row.exportWh },
  }));
}
