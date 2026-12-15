// Settings eines Addons: Eingaben prüfen, Secrets versiegeln, für API maskieren, für den Worker öffnen
import {
  checkSettingValues,
  errorMessage,
  isRecord,
  resolveSettings,
} from "@voltgate/sdk/internal";
import type { SettingsSchema, SettingValue, SettingValues } from "@voltgate/sdk/schema";
import { SecretBox } from "../secrets/secret-box.js";
import { AddonError } from "./errors.js";

/** Wert in API-Antworten: Secrets nur als `{set}` */
export type MaskedValue = SettingValue | { set: boolean };

const EMPTY_SCHEMA: SettingsSchema = { fields: [] };

export function schemaOf(settings: SettingsSchema | undefined): SettingsSchema {
  return settings ?? EMPTY_SCHEMA;
}

/** Aufgelöste Werte (mit Defaults) für die API; Secrets maskiert */
export function maskSettings(
  schema: SettingsSchema,
  stored: SettingValues,
): Record<string, MaskedValue> {
  const resolved = resolveSettings(schema, stored);
  const masked: Record<string, MaskedValue> = { ...resolved };
  for (const field of schema.fields) {
    if (field.type === "secret") masked[field.key] = { set: SecretBox.isSealed(stored[field.key]) };
  }
  return masked;
}

/** Aufgelöste Werte mit offenen Secrets (nur für den Worker) */
export function revealSettings(
  schema: SettingsSchema,
  stored: SettingValues,
  box: SecretBox,
): SettingValues {
  return resolveSettings(schema, openSecrets(schema, stored, box));
}

/**
 * Prüft eine Teilmenge neuer Werte und liefert die zu speichernden Werte. Bei Secrets bedeutet
 * `{"set": true}` „unverändert“, `null` oder `""` löscht, ein Text ersetzt den Wert.
 */
export function applySettingsInput(
  schema: SettingsSchema,
  input: unknown,
  stored: SettingValues,
  box: SecretBox,
): SettingValues {
  if (!isRecord(input)) throw new AddonError("settings-invalid", "Settings must be an object");
  const check = checkSettingValues(
    schema,
    withoutUnchanged(schema, input),
    openSecrets(schema, stored, box),
  );
  if (Object.keys(check.errors).length > 0) {
    const keys = Object.keys(check.errors).join(", ");
    throw new AddonError("settings-invalid", `Invalid settings: ${keys}`, { fields: check.errors });
  }
  return sealSecrets(schema, check.values, box);
}

function withoutUnchanged(
  schema: SettingsSchema,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const result = { ...input };
  for (const field of schema.fields) {
    const value = result[field.key];
    if (field.type === "secret" && isRecord(value) && value.set === true) delete result[field.key];
  }
  return result;
}

function openSecrets(schema: SettingsSchema, stored: SettingValues, box: SecretBox): SettingValues {
  const result = { ...stored };
  for (const field of schema.fields) {
    const value = result[field.key];
    if (field.type !== "secret" || !SecretBox.isSealed(value)) continue;
    try {
      result[field.key] = box.open(value);
    } catch (err) {
      throw new Error(`Secret ${field.key} not readable: ${errorMessage(err)}`, { cause: err });
    }
  }
  return result;
}

function sealSecrets(schema: SettingsSchema, values: SettingValues, box: SecretBox): SettingValues {
  const result = { ...values };
  for (const field of schema.fields) {
    const value = result[field.key];
    if (field.type === "secret" && typeof value === "string") result[field.key] = box.seal(value);
  }
  return result;
}
