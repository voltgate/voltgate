// Werte von Settings prüfen, bereinigen und auflösen (Core, Formular, Harness); TypeBox nur als Typ
import type {
  SettingField,
  SettingsSchema,
  SettingValue,
  SettingValues,
} from "../schema/settings-schema.js";
import { isRecord } from "./errors.js";

export type SettingErrorCode =
  | "unknown"
  | "required"
  | "type"
  | "min"
  | "max"
  | "step"
  | "length"
  | "pattern"
  | "option"
  | "host"
  | "items";

/** Fehler eines Felds; die UI zeigt `core.settings.error.<code>` mit `params` */
export interface FieldError {
  code: SettingErrorCode;
  params?: Record<string, string | number>;
}

export interface SettingsCheck {
  /** Nur ausdrücklich gesetzte, gültige Werte (ohne Defaults) */
  values: SettingValues;
  /** Fehler pro Feldschlüssel; leer heißt gültig */
  errors: Record<string, FieldError>;
}

const HOST_NAME =
  /^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const HOST_IPV6 = /^\[?[0-9a-fA-F]*:[0-9a-fA-F:.]*\]?$/;
const MAX_TEXT = 10_000;

/** Prüft `input` (Teilmenge erlaubt) über den bisher gespeicherten Werten `stored` */
export function checkSettingValues(
  schema: SettingsSchema,
  input: unknown,
  stored: SettingValues = {},
): SettingsCheck {
  if (!isRecord(input)) return { values: {}, errors: { "": { code: "type" } } };
  const errors: Record<string, FieldError> = {};
  for (const key of Object.keys(input)) {
    if (!fieldOf(schema, key)) errors[key] = { code: "unknown" };
  }
  const merged = { ...keepValidSettings(schema, stored), ...pickKnown(schema, input) };
  const resolved = { ...defaultsOf(schema), ...merged };
  const values: SettingValues = {};
  for (const field of schema.fields) {
    const error = checkField(field, merged[field.key], isFieldVisible(schema, field, resolved));
    if (error) errors[field.key] = error;
    else if (!isEmpty(merged[field.key])) values[field.key] = merged[field.key] ?? null;
  }
  return { values, errors };
}

/** Gültige gespeicherte Werte, fehlende mit `default` (das sieht der Worker) */
export function resolveSettings(schema: SettingsSchema, stored: unknown): SettingValues {
  return { ...defaultsOf(schema), ...keepValidSettings(schema, stored) };
}

/** Nur bekannte Schlüssel mit gültigem Wert; `stored` darf beliebig sein */
export function keepValidSettings(schema: SettingsSchema, stored: unknown): SettingValues {
  if (!isRecord(stored)) return {};
  const values: SettingValues = {};
  for (const field of schema.fields) {
    const value = (stored[field.key] ?? null) as SettingValue;
    if (!isEmpty(value) && valueError(field, value) === null) values[field.key] = value;
  }
  return values;
}

/** Sichtbarkeit nach `visibleIf`; ein Feld hinter einem unsichtbaren Feld ist auch unsichtbar */
export function isFieldVisible(
  schema: SettingsSchema,
  field: SettingField,
  values: SettingValues,
): boolean {
  const condition = field.visibleIf;
  if (!condition) return true;
  const parent = fieldOf(schema, condition.field);
  if (!parent || !isFieldVisible(schema, parent, values)) return false;
  const value = values[condition.field];
  if (condition.equals !== undefined) return value === condition.equals;
  if (condition.in) return condition.in.some((candidate) => candidate === value);
  return !isEmpty(value) && value !== false;
}

export function fieldOf(schema: SettingsSchema, key: string): SettingField | undefined {
  return schema.fields.find((field) => field.key === key);
}

export function isEmpty(value: SettingValue | undefined): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Werte aus `default` der Felder */
export function defaultsOf(schema: SettingsSchema): SettingValues {
  const values: SettingValues = {};
  for (const field of schema.fields) {
    if ("default" in field && field.default !== undefined) values[field.key] = field.default;
  }
  return values;
}

function pickKnown(schema: SettingsSchema, input: Record<string, unknown>): SettingValues {
  const values: SettingValues = {};
  for (const field of schema.fields) {
    if (Object.hasOwn(input, field.key)) values[field.key] = input[field.key] as SettingValue;
  }
  return values;
}

/** Pflichtfeld nur, wenn sichtbar und ohne Default; sonst Typ und Grenzen des Werts */
function checkField(
  field: SettingField,
  value: SettingValue | undefined,
  visible: boolean,
): FieldError | null {
  if (isEmpty(value)) {
    const hasDefault = "default" in field && field.default !== undefined;
    return field.required && visible && !hasDefault ? { code: "required" } : null;
  }
  return valueError(field, value ?? null);
}

/** Fehler eines gesetzten Werts nach Feldtyp, `null` wenn gültig */
export function valueError(field: SettingField, value: SettingValue): FieldError | null {
  return CHECKS[field.type](field as never, value);
}

type Check<F> = (field: F, value: SettingValue) => FieldError | null;
type FieldOf<T extends SettingField["type"]> = Extract<SettingField, { type: T }>;

const CHECKS: { [T in SettingField["type"]]: Check<FieldOf<T>> } = {
  string: (field, value) =>
    typeof value === "string" ? stringError(field, value) : { code: "type" },
  number: (field, value) => numberError(field, value),
  boolean: (_field, value) => (typeof value === "boolean" ? null : { code: "type" }),
  select: (field, value) =>
    field.options.some((option) => option.value === value) ? null : { code: "option" },
  secret: (_field, value) => textError(value),
  host: (_field, value) => hostError(value),
  duration: (field, value) => numberError({ ...field, min: field.min ?? 0 }, value),
  list: (field, value) => listError(field, value),
  deviceRef: (_field, value) => textError(value),
  nodeRef: (field, value) => nodeRefError(field, value),
};

/** Eine Knoten-ID bzw. mit `multiple` eine Liste davon (höchstens 100) */
function nodeRefError(field: FieldOf<"nodeRef">, value: SettingValue): FieldError | null {
  if (!field.multiple) return textError(value);
  if (!Array.isArray(value)) return { code: "type" };
  if (value.length > 100) return { code: "items", params: { max: 100 } };
  return value.every((item) => typeof item === "string" && item.length <= 100)
    ? null
    : { code: "type" };
}

function textError(value: SettingValue): FieldError | null {
  if (typeof value !== "string") return { code: "type" };
  return value.length > MAX_TEXT ? { code: "length", params: { max: MAX_TEXT } } : null;
}

function stringError(field: FieldOf<"string">, value: string): FieldError | null {
  const max = field.maxLength ?? MAX_TEXT;
  const min = field.minLength ?? 0;
  if (value.length < min || value.length > max) return { code: "length", params: { min, max } };
  if (field.pattern && !new RegExp(field.pattern, "u").test(value)) return { code: "pattern" };
  return null;
}

function numberError(
  field: { min?: number; max?: number; step?: number },
  value: SettingValue,
): FieldError | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return { code: "type" };
  if (field.min !== undefined && value < field.min)
    return { code: "min", params: { min: field.min } };
  if (field.max !== undefined && value > field.max)
    return { code: "max", params: { max: field.max } };
  if (field.step !== undefined && !onStep(value - (field.min ?? 0), field.step)) {
    return { code: "step", params: { step: field.step } };
  }
  return null;
}

/**
 * Auf dem Raster von `step`. Die Toleranz wächst mit dem Verhältnis, weil Gleitkommafehler bei z. B.
 * 180 / 0.00001 über 1e-9 liegen; 1e-12 des Verhältnisses bleibt weit unter einem halben Schritt.
 */
function onStep(offset: number, step: number): boolean {
  const ratio = offset / step;
  return Math.abs(ratio - Math.round(ratio)) < Math.max(1e-9, Math.abs(ratio) * 1e-12);
}

export function hostError(value: SettingValue): FieldError | null {
  if (typeof value !== "string") return { code: "type" };
  return HOST_NAME.test(value) || HOST_IPV6.test(value) ? null : { code: "host" };
}

function listError(field: FieldOf<"list">, value: SettingValue): FieldError | null {
  if (!Array.isArray(value)) return { code: "type" };
  const max = field.maxItems ?? 100;
  if (value.length > max) return { code: "items", params: { max } };
  const index = value.findIndex((item) => itemError(field.item, item) !== null);
  return index >= 0 ? { code: "type", params: { index } } : null;
}

function itemError(item: FieldOf<"list">["item"], value: string | number): FieldError | null {
  if (item === "number")
    return typeof value === "number" && Number.isFinite(value) ? null : { code: "type" };
  if (item === "host") return hostError(value);
  return typeof value === "string" && value.length <= MAX_TEXT ? null : { code: "type" };
}
