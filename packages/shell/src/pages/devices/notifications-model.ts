// Reine Hilfen der Karte „Benachrichtigungen“: Optionen, Hinweis zu „Nur einmal“, Erkennung von
// „Fertig“ und ihr Formular
import type {
  AssetNotifications,
  NotificationKind,
  NotificationMode,
  SettingField,
  SettingsSchema,
} from "@voltgate/sdk/schema";
import type { ModeOption } from "@voltgate/ui";
import type { Translate } from "../../i18n.js";

const NS = "shell.devices.notifications";

const MODES: readonly NotificationMode[] = ["off", "once", "always"];

export type RunDetection = NonNullable<AssetNotifications["run"]>;

export const modeText = (mode: NotificationMode, t: Translate): string => t(`${NS}.mode.${mode}`);

export function modeOptions(t: Translate): ModeOption[] {
  return MODES.map((value) => ({ value, label: modeText(value, t) }));
}

/** Welchen Lauf „Nur einmal“ meldet; `null` bei anderen Einstellungen und Meldungen ohne Lauf */
export function onceHint(
  kind: NotificationKind,
  mode: NotificationMode,
  running: boolean,
  t: Translate,
): string | null {
  if (mode !== "once" || (kind !== "started" && kind !== "finished")) return null;
  return t(kind === "finished" && running ? `${NS}.onceCurrent` : `${NS}.onceNext`);
}

/** „Fertig, wenn 5 min lang höchstens 10 W“ bzw. bei der Wallbox das Signal des Autos */
export function detectionText(run: RunDetection, t: Translate, locale: string): string {
  const { source, delay } = run;
  if (source === "charger") return t(`${NS}.detectCharger`, { delay });
  const threshold = new Intl.NumberFormat(locale).format(run.threshold);
  return t(`${NS}.detectPower`, { delay, threshold });
}

const minutesField: SettingField = {
  ...{ type: "number", key: "delay", label: `${NS}.delay`, help: `${NS}.delayHelp` },
  ...{ unit: "min", required: true, min: 1, max: 60, step: 1 },
};
const wattsField: SettingField = {
  ...{ type: "number", key: "threshold", label: `${NS}.threshold`, help: `${NS}.thresholdHelp` },
  ...{ unit: "W", required: true, min: 1, max: 5000, step: 1 },
};

/** Bei der Wallbox zählt nur die Wartezeit */
export function runSchema(source: RunDetection["source"]): SettingsSchema {
  return { fields: source === "charger" ? [minutesField] : [wattsField, minutesField] };
}
