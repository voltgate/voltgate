// Prüfung eines Geräts: Funktion passend zu den Capabilities der Verbindung und ihrer Belegung, höchstens
// ein Netz-Gerät, Raum und Stromkreis vorhanden, Settings nur für Speicher (`STORAGE_SETTINGS_SCHEMA`,
// „Halten, solange läuft“ nur mit Verbrauchern)
import {
  checkSettingValues,
  functionProblem,
  HttpError,
  usedCapabilities,
  type AssetFn,
} from "@voltgate/sdk/internal";
import { STORAGE_SETTINGS_SCHEMA, type SettingValues } from "@voltgate/sdk/schema";
import { nodeRefErrors } from "../control/node-refs.js";
import type { AssetRecord } from "./asset-repo.js";

export interface AssetCheck {
  /** Capabilities der Verbindung; `undefined`, wenn ihr Typ fehlt */
  provides: readonly string[] | undefined;
  /** Übrige Geräte derselben Verbindung */
  others: readonly Pick<AssetRecord, "function">[];
  /** Es gibt (außer diesem) schon ein Netz-Gerät */
  hasGrid: boolean;
  rooms: ReadonlySet<string>;
  circuits: ReadonlySet<string>;
  /** IDs der Verbraucher (Ziel von `holdWhile`) */
  consumers: ReadonlySet<string>;
  /** Bisherige Funktion beim Ändern */
  previous?: AssetFn;
}

export interface AssetFields {
  function: AssetFn;
  room?: string | null;
  circuit?: string | null;
  settings?: Record<string, unknown>;
}

const PROBLEMS = {
  "function-invalid": [422, "cannot be used as"],
  "capability-in-use": [409, "is already used for"],
  "grid-exists": [409, "would be a second grid for"],
} as const;

export function checkAsset(fields: AssetFields, check: AssetCheck): void {
  checkFunction(fields.function, check);
  if (fields.room && !check.rooms.has(fields.room))
    throw new HttpError(404, "room-not-found", `Room ${fields.room} not found`, {
      id: fields.room,
    });
  if (fields.circuit && !check.circuits.has(fields.circuit))
    throw new HttpError(404, "circuit-not-found", `Circuit ${fields.circuit} not found`, {
      id: fields.circuit,
    });
  checkSettings(fields.function, fields.settings ?? {}, check.consumers);
}

/** Zu speichernde Settings: beim Speicher nur gesetzte, gültige Werte; sonst keine */
export function storedSettings(fn: AssetFn, settings: Record<string, unknown> = {}): SettingValues {
  return fn === "storage" ? checkSettingValues(STORAGE_SETTINGS_SCHEMA, settings).values : {};
}

function checkFunction(fn: AssetFn, check: AssetCheck): void {
  if (check.provides === undefined) {
    if (fn === check.previous) return;
    throw new HttpError(422, "function-invalid", `Device type unknown, cannot be ${fn}`, { fn });
  }
  const used = usedCapabilities(check.others, check.provides);
  const problem = functionProblem(fn, check.provides, used, check.hasGrid);
  if (!problem) return;
  const [status, text] = PROBLEMS[problem];
  throw new HttpError(status, problem, `Connection ${text} ${fn}`, {
    function: fn,
    provides: [...check.provides],
  });
}

/** Speicher: Werte nach `STORAGE_SETTINGS_SCHEMA`, 422 mit Fehlern je Feld; alle anderen ohne Settings */
function checkSettings(
  fn: AssetFn,
  settings: Record<string, unknown>,
  consumers: ReadonlySet<string>,
): void {
  const errors =
    fn === "storage"
      ? storageErrors(settings, consumers)
      : Object.keys(settings).length === 0
        ? {}
        : { settings: { code: "invalid" } };
  const keys = Object.keys(errors);
  if (keys.length === 0) return;
  throw new HttpError(422, "settings-invalid", `Invalid settings for ${fn}: ${keys.join(", ")}`, {
    fields: errors,
  });
}

/** Fehler je Feld; `holdWhile` nur mit IDs von Verbrauchern */
function storageErrors(
  settings: Record<string, unknown>,
  consumers: ReadonlySet<string>,
): Record<string, unknown> {
  const check = checkSettingValues(STORAGE_SETTINGS_SCHEMA, settings);
  const nodes = [...consumers].map((id) => ({ id, type: "consumer" as const }));
  return { ...nodeRefErrors(STORAGE_SETTINGS_SCHEMA, check.values, nodes), ...check.errors };
}
