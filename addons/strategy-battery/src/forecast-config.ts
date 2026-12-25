// Config der Strategie `forecast` mit Defaults und Grenzen (wie im Manifest), Kapazität des Speichers
// und die Reihen des Verbrauchsprofils (`home.power` plus nicht ausgenommene Verbraucher)
import { valueOf, type SettingValues, type StrategyImage } from "@voltgate/sdk/worker";

export interface ForecastConfig {
  /** Netzladen höchstens bis [%] */
  maxSoc: number;
  /** Verbraucher, die nicht in die Prognose gehen (und solange sie laufen, hält der Speicher) */
  exclude: string[];
  /** Untergrenze der Rechnung [%] */
  reserveSoc: number;
  /** Ladeleistung aus dem Netz [W], Startwert bis zum gelernten Wert */
  chargePower: number;
  /** Kapazität aus dem Feld [Wh]; `null` = vom Gerät */
  capacityWh: number | null;
  /** Wirkungsgrad Netz → Speicher (0,5–1) */
  efficiency: number;
  /** Tage des Verbrauchsprofils (7–30) */
  historyDays: number;
  /** In günstigen Viertelstunden halten, wenn die Energie später teurere Stunden deckt */
  saveForLater: boolean;
}

export const FORECAST_DEFAULTS = {
  maxSoc: 90,
  reserveSoc: 10,
  chargePower: 3000,
  efficiency: 85,
  historyDays: 28,
} as const;

export function forecastConfigOf(values: SettingValues): ForecastConfig {
  const capacity = numberIn(values.capacity, 0.5, 500, null);
  return {
    maxSoc: numberIn(values.maxSoc, 10, 100, FORECAST_DEFAULTS.maxSoc),
    exclude: Array.isArray(values.exclude) ? values.exclude.map(String) : [],
    reserveSoc: numberIn(values.reserveSoc, 0, 90, FORECAST_DEFAULTS.reserveSoc),
    chargePower: numberIn(values.chargePower, 100, 50_000, FORECAST_DEFAULTS.chargePower),
    capacityWh: capacity === null ? null : capacity * 1000,
    efficiency: numberIn(values.efficiency, 50, 100, FORECAST_DEFAULTS.efficiency) / 100,
    historyDays: Math.round(numberIn(values.historyDays, 7, 30, FORECAST_DEFAULTS.historyDays)),
    saveForLater: values.saveForLater !== false,
  };
}

/** Kapazität [Wh]: Feld vor `battery@1.capacity` des Geräts; ohne beides `null` */
export function capacityOf(image: StrategyImage, node: string, config: ForecastConfig) {
  const capacity = config.capacityWh ?? valueOf(image, node, "battery@1", "capacity");
  return capacity !== null && capacity > 0 ? capacity : null;
}

/** `home.power` und `consumer:<id>.power` aller Verbraucher des Abbilds außer `exclude`, sortiert */
export function profileKeys(image: StrategyImage, exclude: readonly string[]): string[] {
  const consumers = image.nodes
    .filter((node) => node.type === "consumer" && !exclude.includes(node.id))
    .map((node) => `consumer:${node.id}.power`)
    .sort();
  return ["home.power", ...consumers];
}

function numberIn<T extends number | null>(
  value: SettingValues[string] | undefined,
  min: number,
  max: number,
  fallback: T,
): number | T {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
