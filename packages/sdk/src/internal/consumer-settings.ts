// Regelparameter je Art eines Verbrauchers, gemeinsam für das Formular der Shell und die Prüfung im
// Core: Schaltgeräte ohne Wallbox-Felder, Wallboxen ohne Nennleistung und ohne sicheren Zustand „An“
import {
  CONSUMER_SETTINGS_SCHEMA,
  defaultManualPolicy,
  SAFE_STATES,
  type SafeState,
} from "../schema/control-settings.js";
import type { SettingField, SettingsSchema } from "../schema/settings-schema.js";
import type { ConsumerKind } from "../schema/control.js";

const CHARGER_ONLY = ["minPower", "maxPower", "phaseSwitch", "phaseSwitchDelay"];

/** Sichere Zustände der Art: Eine Wallbox lädt ohne Netzwert nicht neu los, also kein `on` */
export function safeStatesOf(kind: ConsumerKind): readonly SafeState[] {
  return kind === "charger" ? SAFE_STATES.filter((state) => state !== "on") : SAFE_STATES;
}

/** Felder, Optionen und Defaults der Art (`onManual`: Wallbox behalten, sonst bis zum Ablauf) */
export function consumerSettingsSchema(kind: ConsumerKind): SettingsSchema {
  const hidden = kind === "charger" ? ["nominalPower"] : CHARGER_ONLY;
  const fields = CONSUMER_SETTINGS_SCHEMA.fields
    .filter((field) => !hidden.includes(field.key))
    .map((field) => fieldFor(field, kind));
  const groups = CONSUMER_SETTINGS_SCHEMA.groups?.filter(
    (group) => kind === "charger" || group.id !== "phases",
  );
  return { ...CONSUMER_SETTINGS_SCHEMA, fields, ...(groups ? { groups } : {}) };
}

function fieldFor(field: SettingField, kind: ConsumerKind): SettingField {
  if (field.type !== "select") return field;
  if (field.key === "onManual") return { ...field, default: defaultManualPolicy(kind) };
  if (field.key !== "safeState") return field;
  const allowed: readonly string[] = safeStatesOf(kind);
  return { ...field, options: field.options.filter(({ value }) => allowed.includes(value)) };
}
