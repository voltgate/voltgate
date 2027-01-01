// Settings der Regelung als Settings-Schema ohne TypeBox: Core (Prüfung, Defaults) und UI (`voltgate-form`)
// nutzen dieselbe Quelle. Dauern in Sekunden, Leistungen in W.
import type { SettingField, SettingsSchema } from "./settings-schema.js";

const label = (key: string) => `core.control.field.${key}`;

function watts(key: string, extra: Partial<Extract<SettingField, { type: "number" }>> = {}) {
  return { type: "number", key, label: label(key), unit: "W", min: 0, step: 1, ...extra } as const;
}

function select(
  key: string,
  values: readonly string[],
  group?: string,
  fallback?: string,
): Extract<SettingField, { type: "select" }> {
  const options = values.map((value) => ({ value, label: `core.control.option.${key}.${value}` }));
  const field = { type: "select", key, label: label(key), options } as const;
  return {
    ...field,
    ...(group === undefined ? {} : { group }),
    help: label(`${key}Help`),
    ...(fallback === undefined ? {} : { default: fallback }),
  };
}

function seconds(key: string, fallback: number, max: number, group: string, help?: string) {
  return {
    type: "duration",
    key,
    label: label(key),
    default: fallback,
    min: 0,
    max,
    group,
    ...(help === undefined ? {} : { help }),
  } as const;
}

/** Zustand eines Smart-Verbrauchers, wenn der Netzwert zu lange fehlt */
export const SAFE_STATES = ["off", "on", "hold"] as const;
export type SafeState = (typeof SAFE_STATES)[number];
/** Umgang mit einer Handschaltung am Gerät */
export const MANUAL_POLICIES = ["expire", "keep", "ignore"] as const;
export type ManualPolicy = (typeof MANUAL_POLICIES)[number];
/** Phasen der Wallbox: automatisch nach Überschuss oder fest */
export const PHASE_SWITCH = ["auto", "1", "3"] as const;
export type PhaseSwitch = (typeof PHASE_SWITCH)[number];
/** Uhrzeit `HH:MM` */
export const TIME_OF_DAY_PATTERN = "^([01][0-9]|2[0-3]):[0-5][0-9]$";

/**
 * Regelparameter eines Verbrauchers. Defaults: Sonnenanteil 100 %, Einschalten nach 60 s,
 * zusätzlicher Netzbezug 0 W, Ausschalten nach 180 s, keine Mindestlauf- und Sperrzeit,
 * sicherer Zustand „aus“, Handschaltung bis 00:00 (Wallbox: behalten), Phasen automatisch mit
 * 5 min Verzögerung. `nominalPower` fehlt, bis sie eingetragen oder im Betrieb gelernt ist;
 * `onManual` fehlt, bis es gesetzt ist (Default je Art, siehe `defaultManualPolicy`).
 */
export const CONSUMER_SETTINGS_SCHEMA: SettingsSchema = {
  groups: [
    { id: "surplus", label: "core.control.group.surplus" },
    { id: "timing", label: "core.control.group.timing" },
    { id: "safety", label: "core.control.group.safety" },
    { id: "phases", label: "core.control.group.phases" },
  ],
  fields: [
    watts("nominalPower", {
      min: 1,
      max: 50_000,
      group: "surplus",
      help: label("nominalPowerHelp"),
    }),
    {
      ...{ type: "number", key: "sunShare", label: label("sunShare"), unit: "%" },
      ...{ default: 100, min: 1, max: 100, step: 1, group: "surplus", help: label("sunShareHelp") },
    },
    watts("gridTolerance", {
      default: 0,
      max: 50_000,
      group: "surplus",
      help: label("gridToleranceHelp"),
    }),
    seconds("onDelay", 60, 3600, "timing"),
    seconds("offDelay", 180, 3600, "timing"),
    // Die Regelung hält mindestens 60 s ein, auch bei 0 (`MIN_SWITCH_INTERVAL_MS`, → ADR-015)
    seconds("minRuntime", 0, 86_400, "timing", label("minRuntimeHelp")),
    seconds("minOffTime", 0, 86_400, "timing", label("minOffTimeHelp")),
    select("safeState", SAFE_STATES, "safety", "off"),
    select("onManual", MANUAL_POLICIES, "safety"),
    {
      ...{ type: "string", key: "expireAt", label: label("expireAt"), default: "00:00" },
      ...{ pattern: TIME_OF_DAY_PATTERN, group: "safety", help: label("expireAtHelp") },
      visibleIf: { field: "onManual", in: ["expire"] },
    },
    select("phaseSwitch", PHASE_SWITCH, "phases", "auto"),
    seconds("phaseSwitchDelay", 300, 3600, "phases", label("phaseSwitchDelayHelp")),
    watts("minPower", { max: 50_000, advanced: true, help: label("minPowerHelp") }),
    watts("maxPower", { min: 1, max: 50_000, advanced: true, help: label("maxPowerHelp") }),
  ],
};

/** Default von `onManual`: Wallboxen behalten die Handschaltung, alle anderen bis `expireAt` */
export function defaultManualPolicy(kind: "switch" | "charger" | "meter"): ManualPolicy {
  return kind === "charger" ? "keep" : "expire";
}

/**
 * Globale Regelung: Takt 10 s, `dryRun` bei Neuinstallation an, Reserve 100 W, letzte
 * Entscheidung bis 60 s nach dem letzten guten Netzwert
 */
export const CONTROL_SETTINGS_SCHEMA: SettingsSchema = {
  fields: [
    {
      type: "duration",
      key: "cycleInterval",
      label: label("cycleInterval"),
      default: 10,
      min: 2,
      max: 300,
    },
    {
      type: "boolean",
      key: "dryRun",
      label: label("dryRun"),
      help: label("dryRunHelp"),
      default: true,
    },
    watts("reserve", { default: 100, max: 10_000, help: label("reserveHelp") }),
    {
      ...{ type: "duration", key: "holdAfterStale", label: label("holdAfterStale") },
      ...{ default: 60, min: 0, max: 3600, help: label("holdAfterStaleHelp") },
    },
  ],
};

/** Unterhalb dieses SoC hat die Batterie Vorrang (Settings des Speicher-Knotens) */
export const PRIORITY_UNTIL_SOC_DEFAULT = 50;

/** Reserve eines Speichers [%], wenn weder das Feld noch das Gerät (`battery@1/reserveSoc`) sie nennt */
export const RESERVE_SOC_DEFAULT = 10;
/** Ladeleistung aus dem Netz [W], bis eine Strategie sie gelernt hat */
export const CHARGE_POWER_DEFAULT = 3000;
/** Phasen eines Speichers ohne Feld und ohne `battery@1/phases`: vorsichtig auf einer (→ ADR-015) */
export const DEFAULT_STORAGE_PHASES = 1;
/** Auswahl im Feld „Phasen“ eines Speichers */
export const STORAGE_PHASES = ["1", "3"] as const;

/**
 * Settings eines Speichers (`StorageSettings`): Vorrang bis Ladestand und „Halten, solange läuft“
 * (→ ADR-039), unter „Erweitert“ Kapazität, Reserve, „Reserve aus dem Netz halten“ (→ ADR-015),
 * Ladeleistung aus dem Netz und Phasen (leer = Wert vom Gerät bzw. Default). Quelle für die Prüfung im
 * Core und das Formular der Karte „Regelung“.
 */
export const STORAGE_SETTINGS_SCHEMA: SettingsSchema = {
  fields: [
    {
      ...{ type: "number", key: "priorityUntilSoc", label: label("priorityUntilSoc"), unit: "%" },
      ...{ default: PRIORITY_UNTIL_SOC_DEFAULT, min: 0, max: 100, step: 1 },
      help: label("priorityUntilSocHelp"),
    },
    {
      ...{ type: "nodeRef", key: "holdWhile", label: label("holdWhile"), nodeType: "consumer" },
      ...{ multiple: true, help: label("holdWhileHelp") },
    },
    {
      ...{ type: "number", key: "capacity", label: label("capacity"), unit: "kWh" },
      ...{ min: 0.5, max: 500, step: 0.5, advanced: true, help: label("capacityHelp") },
    },
    {
      ...{ type: "number", key: "reserveSoc", label: label("reserveSoc"), unit: "%" },
      ...{ min: 0, max: 90, step: 1, advanced: true, help: label("reserveSocHelp") },
    },
    {
      ...{ type: "boolean", key: "keepReserve", label: label("keepReserve") },
      ...{ default: false, advanced: true, help: label("keepReserveHelp") },
    },
    {
      ...{ type: "number", key: "chargePower", label: label("chargePower"), unit: "W" },
      ...{ default: CHARGE_POWER_DEFAULT, min: 100, max: 50_000, step: 100, advanced: true },
      help: label("chargePowerHelp"),
    },
    { ...select("phases", STORAGE_PHASES), advanced: true },
  ],
};

/** Nennspannung für die Umrechnung von Strom in Leistung */
export const NOMINAL_VOLTAGE = 230;

/** Wallbox ohne `charger.phases@1`: Core und Strategien rechnen mit 3 Phasen */
export const DEFAULT_CHARGER_PHASES = 3;
