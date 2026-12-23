// Log-Level der Systemkarte: Auswahl „Info“, „Debug für 24 h“, „Debug für 7 Tage“, „Debug dauerhaft“,
// Body für `PUT /api/v1/system/log-level` und Hinweis („Debug bis …“ in der Zeitzone der Anlage)
import type { LogLevelBody, LogLevelStatus } from "@voltgate/sdk/schema";

export type LogLevelOption = "info" | "24h" | "7d" | "permanent";

export const LOG_LEVEL_OPTIONS: readonly LogLevelOption[] = ["info", "24h", "7d", "permanent"];

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Aktuelle Auswahl aus dem Status (bei `forced` ohne Bedeutung) */
export function selectedOption(status: LogLevelStatus): LogLevelOption {
  return status.level === "debug" && status.duration ? status.duration : "info";
}

export function bodyOf(option: LogLevelOption): LogLevelBody {
  return option === "info" ? { level: "info" } : { level: "debug", duration: option };
}

/** Beschriftung einer Option */
export function optionLabel(option: LogLevelOption, t: Translate): string {
  return t(`shell.system.logLevel.option.${option}`);
}

const DATE_TIME: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
};

/** Zeile unter „Log-Level“: „Debug bis 30.12.2026, 10:15“, sonst eine Erklärung je Zustand */
export function hintText(
  status: LogLevelStatus,
  timezone: string,
  t: Translate,
  locale = "de",
): string {
  if (status.forced) return t("shell.system.logLevel.hint.forced");
  if (status.level !== "debug") return t("shell.system.logLevel.hint.info");
  if (status.until === null) return t("shell.system.logLevel.hint.permanent");
  const format: Intl.DateTimeFormatOptions = { ...DATE_TIME, timeZone: timezone };
  const time = new Intl.DateTimeFormat(locale, format).format(status.until);
  return t("shell.system.logLevel.until", { time });
}
