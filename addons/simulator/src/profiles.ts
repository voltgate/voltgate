// PV-Profile über den Tag (Ortszeit); Wolken sind deterministisch, damit Tests reproduzierbar sind

export type Weather = "sunny" | "cloudy" | "mixed";

/** Anteil der Nennleistung, den die Anlage bei klarem Himmel erreicht */
const SYSTEM_FACTOR = 0.85;
const SUNRISE_H = 6;
const DAYLIGHT_H = 14;
/** Wolkenblöcke von 10 min */
const CLOUD_BLOCK_MS = 10 * 60_000;

/** Anteil 0…1 der Nennleistung zur Zeit `now` */
export function pvShare(now: number, weather: Weather): number {
  const clear = clearSky(hourOfDay(now)) * SYSTEM_FACTOR;
  if (weather === "sunny") return clear;
  if (weather === "cloudy") return clear * (0.2 + 0.1 * noise(now));
  return clear * (0.35 + 0.65 * noise(now));
}

/** Mittlerer Anteil des Wetters (Erwartungswert von `pvShare`, für die simulierte Prognose) */
const WEATHER_MEAN: Record<Weather, number> = { sunny: 1, cloudy: 0.25, mixed: 0.675 };

/** Erwarteter Anteil 0…1 der Nennleistung zur Zeit `now` */
export function expectedPvShare(now: number, weather: Weather): number {
  return clearSky(hourOfDay(now)) * SYSTEM_FACTOR * WEATHER_MEAN[weather];
}

/** Sinusbogen von Sonnenaufgang (6 Uhr) bis Sonnenuntergang (20 Uhr), Spitze um 13 Uhr */
function clearSky(hour: number): number {
  const position = (hour - SUNRISE_H) / DAYLIGHT_H;
  if (position <= 0 || position >= 1) return 0;
  return Math.sin(Math.PI * position) ** 1.5;
}

function hourOfDay(now: number): number {
  const date = new Date(now);
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/** Pseudozufall 0…1 pro Wolkenblock (gleicher Block → gleicher Wert) */
function noise(now: number): number {
  const block = Math.floor(now / CLOUD_BLOCK_MS);
  const x = Math.sin(block * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** Leichte Schwankung der Grundlast (±15 %) im Stundentakt */
export function loadFactor(now: number): number {
  return 1 + 0.15 * Math.sin((2 * Math.PI * hourOfDay(now)) / 24 + 1);
}
