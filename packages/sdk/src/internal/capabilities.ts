// Werte von Datenpunkten und Argumente von Befehlen prüfen (Core, Simulator, Tests); ohne TypeBox
import type { CapabilityDef, CommandDef, DatapointDef } from "../schema/capabilities.js";
import { isRecord } from "./errors.js";

const MAX_TEXT = 1000;
const MAX_LIST = 100;
const MAX_SLOTS = 1000;

/** Fehler eines Werts oder `null`; der Text nennt die Regel (für Log und API-Details) */
export function datapointError(def: DatapointDef, value: unknown): string | null {
  return CHECKS[def.type](def, value);
}

const CHECKS: Record<DatapointDef["type"], (def: DatapointDef, value: unknown) => string | null> = {
  number: (def, value) => numberError(def, value, false),
  integer: (def, value) => numberError(def, value, true),
  boolean: (_def, value) => (typeof value === "boolean" ? null : "must be a boolean"),
  string: (_def, value) =>
    typeof value === "string" && value.length <= MAX_TEXT ? null : "must be a short text",
  enum: (def, value) => (def.values?.includes(value as string) ? null : "unknown value"),
  list: (def, value) => listError(def, value),
  slots: (def, value) => slotsError(def, value),
};

function numberError(def: DatapointDef, value: unknown, integer: boolean): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return "must be a number";
  if (integer && !Number.isInteger(value)) return "must be an integer";
  if (def.values && !def.values.includes(value)) return "unknown value";
  if (def.min !== undefined && value < def.min) return `must be >= ${def.min}`;
  if (def.max !== undefined && value > def.max) return `must be <= ${def.max}`;
  return null;
}

function listError(def: DatapointDef, value: unknown): string | null {
  if (!Array.isArray(value) || value.length > MAX_LIST) return `must be a list (max ${MAX_LIST})`;
  const item = { ...def, type: def.item ?? "number" } as DatapointDef;
  const bad = (value as unknown[]).some((entry) => datapointError(item, entry) !== null);
  return bad ? `list items must be ${item.type}` : null;
}

function slotsError(def: DatapointDef, value: unknown): string | null {
  if (!Array.isArray(value) || value.length > MAX_SLOTS) return `must be slots (max ${MAX_SLOTS})`;
  const key = def.slotKey ?? "value";
  const valid = (slot: unknown) =>
    isRecord(slot) &&
    typeof slot.start === "number" &&
    typeof slot.end === "number" &&
    slot.end > slot.start &&
    typeof slot[key] === "number";
  return value.every(valid) ? null : `slot must be {start, end > start, ${key}}`;
}

/** Fehler pro Schlüssel einer (Teil-)Meldung; unbekannte Schlüssel sind ein Fehler */
export function publishErrors(
  capability: CapabilityDef,
  values: Record<string, unknown>,
): Record<string, string> {
  return recordErrors(capability.datapoints, values, false);
}

/** Fehler pro Argument eines Befehls; alle Argumente sind Pflicht, außer `optional` */
export function argsErrors(
  command: CommandDef,
  args: Record<string, unknown>,
): Record<string, string> {
  return recordErrors(command.args, args, true);
}

function recordErrors(
  defs: DatapointDef[],
  values: Record<string, unknown>,
  complete: boolean,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const key of Object.keys(values)) {
    const def = defs.find((each) => each.key === key);
    const error = def ? datapointError(def, values[key]) : "unknown datapoint";
    if (error) errors[key] = error;
  }
  if (!complete) return errors;
  for (const def of defs) {
    if (!def.optional && !Object.hasOwn(values, def.key)) errors[def.key] = "required";
  }
  return errors;
}

/** Hat das Gerät den Zustand gemeldet, den der Befehl verlangt? Ohne `confirms` immer ja */
export function isConfirmed(
  command: CommandDef,
  args: Record<string, unknown>,
  values: Record<string, unknown>,
): boolean {
  return Object.entries(command.confirms ?? {}).every(
    ([datapoint, arg]) => values[datapoint] === args[arg],
  );
}

export function commandOf(capability: CapabilityDef, name: string): CommandDef | undefined {
  return capability.commands?.find((command) => command.name === name);
}
