// Config der Strategie `forecast` mit Defaults und Grenzen (wie im Manifest) und die Reihen des
// Verbrauchsprofils (`home.power` plus die Verbraucher, die nicht in „Halten, solange läuft“ des
// Speichers stehen). Kapazität, Reserve und Ladeleistung sind Eigenschaften des Speichers
// (`storageOf`), der Wirkungsgrad ist fest (`GRID_EFFICIENCY` in forecast-plan.ts).
import { storageOf, type SettingValues, type StrategyImage } from "@voltgate/sdk/worker";

export interface ForecastConfig {
  /** Netzladen höchstens bis [%] */
  maxSoc: number;
  /** Tage des Verbrauchsprofils (7–30) */
  historyDays: number;
  /** In günstigen Viertelstunden halten, wenn die Energie später teurere Stunden deckt */
  saveForLater: boolean;
}

export const FORECAST_DEFAULTS = { maxSoc: 90, historyDays: 28 } as const;

export function forecastConfigOf(values: SettingValues): ForecastConfig {
  return {
    maxSoc: numberIn(values.maxSoc, 10, 100, FORECAST_DEFAULTS.maxSoc),
    historyDays: Math.round(numberIn(values.historyDays, 7, 30, FORECAST_DEFAULTS.historyDays)),
    saveForLater: values.saveForLater !== false,
  };
}

/**
 * `home.power` und `consumer:<id>.power` aller Verbraucher des Abbilds außer denen aus „Halten,
 * solange läuft“ des Speichers (laden aus dem Netz bzw. laufen nur bei Überschuss), sortiert
 */
export function profileKeys(image: StrategyImage, node: string): string[] {
  const exclude = storageOf(image, node).holdWhile;
  const consumers = image.nodes
    .filter((each) => each.type === "consumer" && !exclude.includes(each.id))
    .map((each) => `consumer:${each.id}.power`)
    .sort();
  return ["home.power", ...consumers];
}

function numberIn(
  value: SettingValues[string] | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
