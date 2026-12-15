// Config eines Ladeplans (Ziel `consumer`): Energie, Uhrzeit, Wochentage (keiner = einmalig), Leistung
import { parseTimeOfDay, type SettingValues } from "@voltgate/sdk/worker";

/** Schlüssel der Wochentage in der Config, 0 = Montag (wie `weekday` im SDK) */
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export interface PlanConfig {
  energyWh: number;
  /** Minuten nach Mitternacht, ungültig `null` */
  deadline: number | null;
  /** Je Wochentag (Montag zuerst); alle `false` = einmalig */
  days: boolean[];
  /** Ladeleistung [W]; ohne Angabe Höchstleistung der Wallbox bzw. gemessene Leistung */
  power: number | null;
}

export function configOf(values: SettingValues): PlanConfig {
  const energy = typeof values.energyKwh === "number" ? values.energyKwh : 0;
  return {
    energyWh: Math.max(0, energy * 1000),
    deadline: typeof values.deadline === "string" ? parseTimeOfDay(values.deadline) : null,
    days: WEEKDAYS.map((day) => values[day] === true),
    power: typeof values.power === "number" && values.power > 0 ? values.power : null,
  };
}

export function isRepeating(config: PlanConfig): boolean {
  return config.days.some(Boolean);
}

/** Kennung eines einmaligen Plans: ändert sich die Config, beginnt ein neuer Plan */
export function onceKey(config: PlanConfig): string {
  return `${config.energyWh}@${config.deadline ?? "-"}`;
}
