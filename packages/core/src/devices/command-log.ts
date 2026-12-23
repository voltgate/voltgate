// Felder eines Befehls fürs Log (→ ADR-038): Argumentnamen kommen frei aus der API, `formatLine`
// maskiert aber nur Werte. Darum werden nur geprüfte Namen zu eigenen Feldern; alle übrigen
// Argumente stehen zusammen als JSON im Wert `args` und können keine Zeile fälschen.
import type { LogFields } from "@voltgate/sdk";
import type { CommandBody } from "@voltgate/sdk/schema";

/** Ursprung eines Befehls: Regelung, API (mit Urheber) oder Beenden des Core */
export interface CommandOrigin {
  source: "control" | "api" | "shutdown";
  /** Anmeldename bzw. `token:<id>` (nur API) */
  by?: string;
}

/** Namen, die als eigenes Feld ins Log dürfen */
const ARG_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
/** Feste Felder der Logzeilen zu Befehlen; gleichnamige Argumente bekommen das Präfix `arg.` */
const RESERVED = new Set([
  ...["ts", "level", "msg", "device", "capability", "name", "source", "by", "consumer"],
  ...["storage", "ms", "code", "error", "dryRun", "args"],
]);
/** Höchstlänge eines Werts im Log */
export const MAX_ARG_LENGTH = 200;

/** `capability`, `name` und die Argumente als Felder */
export function commandFields(body: CommandBody): LogFields {
  const fields: LogFields = { capability: body.capability, name: body.name };
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body.args)) {
    if (!ARG_NAME.test(key)) rest[key] = value;
    else fields[RESERVED.has(key) ? `arg.${key}` : key] = argValue(value);
  }
  if (Object.keys(rest).length > 0) fields.args = clip(JSON.stringify(rest));
  return fields;
}

/** `source` und `by` (fehlt ohne Urheber) */
export function originFields(origin: CommandOrigin): LogFields {
  return { source: origin.source, by: origin.by };
}

/** Primitive Werte bleiben, alles andere wird JSON; Texte gekürzt */
function argValue(value: unknown): string | number | boolean | null {
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (typeof value === "string") return clip(value);
  // `undefined`, Funktionen und Symbole hat JSON nicht; aus der API kommen sie nie
  return clip(JSON.stringify(value) ?? typeof value);
}

function clip(text: string): string {
  return text.length > MAX_ARG_LENGTH ? text.slice(0, MAX_ARG_LENGTH) : text;
}
