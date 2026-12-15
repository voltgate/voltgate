// CSV der Sitzungen (RFC 4180, Komma, Punkt als Dezimaltrenner, Zeiten in der Zeitzone des Systems)
import type { ConsumerSession } from "@voltgate/sdk/schema";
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
  return `${lines.join("\r\n")}\r\n`;
}
