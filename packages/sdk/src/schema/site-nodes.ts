// Anbindung der Knotenarten ohne TypeBox, damit Views sie ohne den Schema-Code bündeln können
import type { NodeType } from "./site.js";

/** Capabilities, über die ein Knoten an sein Gerät angebunden werden darf */
export const NODE_CAPABILITIES: Readonly<Record<NodeType, readonly string[]>> = {
  grid: ["meter.power@1"],
  producer: ["meter.power@1"],
  storage: ["battery@1"],
  consumer: ["switch@1", "charger@1", "meter.power@1"],
  measurement: ["meter.power@1"],
  circuit: ["meter.power@1"],
};

/**
 * Capabilities ohne Knoten: Sie gelten für die ganze Anlage, sobald ein aktives Gerät sie liefert
 * (z. B. der Tarif), und zählen so auch für `requires` von Views
 */
export const SITE_WIDE_CAPABILITIES: readonly string[] = [
  "tariff.prices@1",
  "forecast.pv@1",
  "weather@1",
];

/** Wetterlagen von `weather@1`, herstellerneutral; ein unbekannter Code lässt `condition` weg */
export const WEATHER_CONDITIONS = [
  "clear",
  "mostly-clear",
  "partly-cloudy",
  "overcast",
  "fog",
  "drizzle",
  "rain",
  "showers",
  "snow",
  "thunderstorm",
] as const;
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];
