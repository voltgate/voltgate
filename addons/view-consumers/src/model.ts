// Kartenmodell ohne DOM (nach evcc-addon-consumers/src/model.ts): geregelt und nur gemessen,
// Zeilen pro Karte, Modi, Formular-Schema pro Art und die Einschaltschwelle
import {
  CONSUMER_SETTINGS_SCHEMA,
  defaultManualPolicy,
  type ConsumerKind,
  type ConsumerMode,
  type ConsumerStatus,
  type SettingsSchema,
  type SettingValues,
} from "@voltgate/sdk/schema";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export const MODES: readonly ConsumerMode[] = ["off", "smart", "on"];

export function modeOptions(t: Translate) {
  return MODES.map((mode) => ({ value: mode, label: t(`core.control.mode.${mode}`) }));
}

/** Geregelt (nach Priorität) und nur gemessen (nach Name) */
export function splitConsumers(consumers: readonly ConsumerStatus[], locale: string) {
  const controlled = consumers
    .filter((consumer) => consumer.kind !== "meter")
    .sort((a, b) => a.priority - b.priority);
  const measured = consumers
    .filter((consumer) => consumer.kind === "meter")
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  return { controlled, measured };
}

export interface Row {
  key: "power" | "current" | "session";
  value: number | null;
  unit: string;
}

/** Leistung immer, Ladestrom bei der Wallbox, Energie der Sitzung, sobald etwas geflossen ist */
export function rowsOf(consumer: ConsumerStatus): Row[] {
  const rows: Row[] = [{ key: "power", value: consumer.power, unit: "W" }];
  if (consumer.kind === "charger")
    rows.push({ key: "current", value: consumer.current, unit: "A" });
  if (consumer.sessionEnergy > 0)
    rows.push({ key: "session", value: consumer.sessionEnergy, unit: "Wh" });
  return rows;
}

/** Begründung der letzten Entscheidung oder „–“ */
export function reasonText(consumer: ConsumerStatus, t: Translate): string {
  return consumer.reason ? t(consumer.reason.key, consumer.reason.params) : "–";
}

const CHARGER_ONLY = ["minPower", "maxPower", "phaseSwitch", "phaseSwitchDelay"];

/**
 * Felder je Art: Schaltgeräte ohne Wallbox-Felder, Wallboxen ohne Nennleistung; `onManual` mit dem
 * Default der Art (Wallbox: behalten)
 */
export function settingsSchema(kind: ConsumerKind): SettingsSchema {
  const hidden = kind === "charger" ? ["nominalPower"] : CHARGER_ONLY;
  const fields = CONSUMER_SETTINGS_SCHEMA.fields
    .filter((field) => !hidden.includes(field.key))
    .map((field) =>
      field.type === "select" && field.key === "onManual"
        ? { ...field, default: defaultManualPolicy(kind) }
        : field,
    );
  const groups = CONSUMER_SETTINGS_SCHEMA.groups?.filter(
    (group) => kind === "charger" || group.id !== "phases",
  );
  return { ...CONSUMER_SETTINGS_SCHEMA, fields, ...(groups ? { groups } : {}) };
}

/**
 * Handschaltung: „An (Handschaltung) · zurück zu Smart um 00:00“ bzw. ohne Ende; `null` ohne
 * Handschaltung
 */
export function manualText(consumer: ConsumerStatus, t: Translate, locale: string): string | null {
  const { manual } = consumer;
  if (!manual) return null;
  const state = t(`view-consumers.${manual.mode}`);
  if (manual.until === null) return t("view-consumers.manualKeep", { state });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
    manual.until,
  );
  const mode = t(`core.control.mode.${consumer.mode}`);
  return t("view-consumers.manualUntil", { state, mode, time });
}

/** „Vorgabe: Strompreis · bis 13:15“; `null` ohne wirksame Vorgabe */
export function directiveText(
  consumer: ConsumerStatus,
  t: Translate,
  locale: string,
): string | null {
  const { directive } = consumer;
  if (!directive) return null;
  const format = { hour: "2-digit", minute: "2-digit" } as const;
  const time = new Intl.DateTimeFormat(locale, format).format(directive.until);
  return t("view-consumers.directive", { strategy: t(directive.name), time });
}

/** Einschalten ab `need × sunShare` (Nennleistung, sonst gelernt); `null` ohne bekannte Leistung */
export function switchOnThreshold(
  values: SettingValues,
  learnedPower: number | null,
): number | null {
  const nominal = typeof values.nominalPower === "number" ? values.nominalPower : learnedPower;
  const share = typeof values.sunShare === "number" ? values.sunShare : 100;
  return nominal === null ? null : Math.round((nominal * share) / 100);
}
