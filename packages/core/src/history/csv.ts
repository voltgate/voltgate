// CSV der Sitzungen und Messreihen (RFC 4180, Komma, Punkt als Dezimaltrenner, Zeiten in der
// Zeitzone des Systems)
import type { ConsumerSession, HistorySeries } from "@voltgate/sdk/schema";
import { localDateTime } from "./time.js";

const HEADER = [
  "consumer",
  "name",
  "start",
  "end",
  "duration_s",
  "energy_kwh",
  "solar_share_pct",
  "cost",
  "avg_price_ct_kwh",
  "currency",
];

/** Feld in Anführungszeichen, wenn nötig; führende Formelzeichen werden entschärft */
export function csvField(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const fixed = (value: number | null, digits: number) =>
  value === null ? null : Number(value.toFixed(digits));

function rowOf(session: ConsumerSession, timezone: string, currency: string | null): string {
  const fields = [
    ...[session.consumer, session.name, localDateTime(session.start, timezone)],
    session.end === null ? null : localDateTime(session.end, timezone),
    session.duration,
    fixed(session.energy / 1000, 3),
    fixed(session.solarShare === null ? null : session.solarShare * 100, 1),
    ...[fixed(session.cost, 4), fixed(session.avgPrice, 2), currency],
  ];
  return fields.map(csvField).join(",");
}

export function sessionsCsv(
  sessions: readonly ConsumerSession[],
  timezone: string,
  currency: string | null,
): string {
  const lines = [HEADER.join(","), ...sessions.map((s) => rowOf(s, timezone, currency))];
  return csvText(lines);
}

function csvText(lines: readonly string[]): string {
  return `${lines.join("\r\n")}\r\n`;
}

/** Messreihen als Tabelle: Spalte `time`, danach je Schlüssel der Mittelwert des Intervalls */
export function seriesCsv(result: HistorySeries, timezone: string): string {
  const byKey = result.series.map((s) => new Map(s.points.map((p) => [p.ts, p.avg])));
  const times = [...new Set(result.series.flatMap((s) => s.points.map((p) => p.ts)))].sort(
    (a, b) => a - b,
  );
  const header = ["time", ...result.series.map((s) => s.key)].map(csvField).join(",");
  const rows = times.map((ts) =>
    [localDateTime(ts, timezone), ...byKey.map((values) => fixed(values.get(ts) ?? null, 1))]
      .map(csvField)
      .join(","),
  );
  return csvText([header, ...rows]);
}
