// Wetter für die Unterzeile der Übersicht (rein): erstes Gerät mit `weather@1` nach Id, nur mit
// Qualität `good` und einer Zahl als Temperatur; die Quelle als Link nur mit http(s)
import { WEATHER_CONDITIONS, type WeatherCondition } from "@voltgate/sdk/schema";
import type { Datapoints } from "./datapoints.js";

export interface Weather {
  condition: WeatherCondition | null;
  temperature: number;
  isDay: boolean;
  source: string | null;
  sourceUrl: string | null;
}

/** Datenpunkte des ersten Wetter-Geräts (nach Id) als `key → value`, nur Qualität `good` */
function firstDevice(datapoints: Datapoints | undefined): Map<string, unknown> | null {
  const entries = [...(datapoints?.values() ?? [])].filter((e) => e.capability === "weather@1");
  const device = entries.map((e) => e.device).sort()[0];
  if (device === undefined) return null;
  const good = entries.filter((e) => e.device === device && e.quality === "good");
  return new Map(good.map((e) => [e.key, e.value]));
}

const isCondition = (value: unknown): value is WeatherCondition =>
  (WEATHER_CONDITIONS as readonly unknown[]).includes(value);

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/** Nur `http:`/`https:`, damit kein `javascript:` als Link landet */
export function safeUrl(value: unknown): string | null {
  const url = text(value);
  return url !== null && /^https?:\/\//i.test(url) ? url : null;
}

export function weatherOf(datapoints: Datapoints | undefined): Weather | null {
  const values = firstDevice(datapoints);
  const temperature = values?.get("temperature");
  if (!values || typeof temperature !== "number" || !Number.isFinite(temperature)) return null;
  const condition = values.get("condition");
  return {
    condition: isCondition(condition) ? condition : null,
    temperature,
    isDay: values.get("isDay") !== false,
    source: text(values.get("source")),
    sourceUrl: safeUrl(values.get("sourceUrl")),
  };
}

/** Icon der Wetterlage: klar tags Sonne, nachts Mond; leicht bewölkt Sonne mit Wolke; sonst Wolke */
export function weatherIcon(weather: Weather): string | null {
  const { condition, isDay } = weather;
  if (condition === null) return null;
  if (condition === "clear") return isDay ? "sun" : "moon";
  if (condition === "mostly-clear" || condition === "partly-cloudy") return "cloudsun";
  return "cloud";
}

/** Schlüssel des Textes (`clear` tags „Sonnig“, nachts „Klar“) */
export function conditionKey(weather: Weather): string | null {
  const { condition, isDay } = weather;
  if (condition === null) return null;
  if (condition === "clear") return `view-overview.weather.clear.${isDay ? "day" : "night"}`;
  return `view-overview.weather.${condition}`;
}
