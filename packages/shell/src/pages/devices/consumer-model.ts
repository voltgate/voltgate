// Reine Hilfen für Verbraucher im Gerätedetail (früher in der Verbraucher-Seite): Modi, Begründung,
// Felder der Regelparameter je Art, Handschaltung, Vorgabe einer Strategie und Einschaltschwelle
import {
  CONSUMER_SETTINGS_SCHEMA,
  defaultManualPolicy,
  type ConsumerKind,
  type ConsumerMode,
  type ConsumerStatus,
  type SettingsSchema,
  type SettingValues,
} from "@voltgate/sdk/schema";
import type { ModeOption } from "@voltgate/ui";
import type { Translate } from "../../i18n.js";

const NS = "shell.devices.consumer";

export const MODES: readonly ConsumerMode[] = ["off", "smart", "on"];

/** Tönung je Modus wie in der Übersicht */
const TONES: Record<ConsumerMode, ModeOption["tone"]> = {
  off: "neutral",
  smart: "info",
  on: "success",
};

export function modeOptions(t: Translate): ModeOption[] {
  return MODES.map((mode) => ({
    value: mode,
    label: t(`core.control.mode.${mode}`),
    tone: TONES[mode],
  }));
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
 * Werte fürs Formular der Art: Der Core liefert alle Felder mit Defaults, das Formular kennt nur die
 * seiner Art und lehnt die übrigen ab; `onManual` ohne Wert bekommt den Default der Art
 */
export function formValues(kind: ConsumerKind, settings: SettingValues): SettingValues {
  const keys = new Set(settingsSchema(kind).fields.map((field) => field.key));
  const own = Object.entries(settings).filter(([key]) => keys.has(key));
  return { onManual: defaultManualPolicy(kind), ...Object.fromEntries(own) };
}

function clock(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(ms);
}

/**
 * Handschaltung: „An (Handschaltung) · zurück zu Smart um 00:00“ bzw. ohne Ende; `null` ohne
 * Handschaltung
 */
export function manualText(consumer: ConsumerStatus, t: Translate, locale: string): string | null {
  const { manual } = consumer;
  if (!manual) return null;
  const state = t(`${NS}.${manual.mode}`);
  if (manual.until === null) return t(`${NS}.manualKeep`, { state });
  const mode = t(`core.control.mode.${consumer.mode}`);
  return t(`${NS}.manualUntil`, { state, mode, time: clock(manual.until, locale) });
}

/** „Vorgabe: Strompreis · bis 13:15“; `null` ohne wirksame Vorgabe */
export function directiveText(
  consumer: ConsumerStatus,
  t: Translate,
  locale: string,
): string | null {
  const { directive } = consumer;
  if (!directive) return null;
  const time = clock(directive.until, locale);
  return t(`${NS}.directive`, { strategy: t(directive.name), time });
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
