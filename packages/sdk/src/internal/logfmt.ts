// logfmt-Zeilen für Core-Logger und Test-Logger (genau eine Implementierung)
import type { LogFields } from "../logger.js";

/** `ts` (optional) zuerst, dann `level`, `msg` und die Felder in Reihenfolge */
export function formatLine(
  level: string,
  msg: string,
  fields: LogFields = {},
  ts?: number,
): string {
  const parts = ts === undefined ? [] : [`ts=${new Date(ts).toISOString()}`];
  parts.push(`level=${level}`, `msg=${escapeValue(msg)}`);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) parts.push(`${key}=${escapeValue(String(value))}`);
  }
  return parts.join(" ");
}

/** Werte mit Leerzeichen, Anführungszeichen oder `=` werden in Anführungszeichen gesetzt */
export function escapeValue(value: string): string {
  if (value !== "" && !/[\s"=\\]/.test(value)) return value;
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}
