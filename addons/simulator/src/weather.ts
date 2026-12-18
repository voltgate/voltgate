// Gerätetyp `sim-weather` (`weather@1`): Wetterlage und Bewölkung aus dem Szenario, Temperatur als
// Tageskurve (6–17 °C, Höchstwert um 15 Uhr in der Zeitzone), Tag nach Sonnenauf- und -untergang am
// Standort (ohne Standort 6–20 Uhr); alle 15 min (Core-Uhr) neu gemeldet, Quelle „Simulator“.
import {
  dayOf,
  polledDevice,
  startOfDay,
  sunTimes,
  type DeviceType,
  type Location,
} from "@voltgate/sdk/worker";
import type { Weather } from "./profiles.js";
import type { Simulation } from "./simulation.js";

const HOUR_MS = 3_600_000;
const REFRESH_MS = 15 * 60_000;
const MIN_TEMPERATURE = 6;
const MAX_TEMPERATURE = 17;
const PEAK_HOUR = 15;

const CONDITIONS = { sunny: "clear", mixed: "partly-cloudy", cloudy: "overcast" } as const;
const CLOUD_COVER: Record<Weather, number> = { sunny: 5, mixed: 50, cloudy: 90 };

/** Stunden seit Mitternacht in der Zeitzone (mit Bruchteil) */
function hoursOfDay(now: number, timezone: string): number {
  return (now - startOfDay(dayOf(now, timezone), timezone)) / HOUR_MS;
}

/** Temperatur [°C] auf eine Stelle: Kosinus mit Höchstwert um 15 Uhr und Tiefstwert um 3 Uhr */
export function temperatureAt(now: number, timezone: string): number {
  const phase = ((hoursOfDay(now, timezone) - PEAK_HOUR) / 24) * 2 * Math.PI;
  const value = MIN_TEMPERATURE + ((MAX_TEMPERATURE - MIN_TEMPERATURE) * (1 + Math.cos(phase))) / 2;
  return Math.round(value * 10) / 10;
}

/** Tag zwischen Sonnenauf- und -untergang am Standort; ohne Standort oder am Pol 6–20 Uhr */
export function isDayAt(now: number, location: Location): boolean {
  const { lat, lon, timezone } = location;
  const sun =
    lat !== null && lon !== null ? sunTimes(dayOf(now, timezone), lat, lon, timezone) : null;
  if (sun) return now >= sun.sunrise && now < sun.sunset;
  const hours = hoursOfDay(now, timezone);
  return hours >= 6 && hours < 20;
}

/** Werte von `weather@1` zum Zeitpunkt `now` */
export function weatherValues(now: number, weather: Weather, location: Location) {
  return {
    temperature: temperatureAt(now, location.timezone),
    condition: CONDITIONS[weather],
    cloudCover: CLOUD_COVER[weather],
    isDay: isDayAt(now, location),
    source: "Simulator",
  };
}

export function simWeather(current: () => Simulation): DeviceType {
  return {
    create: (ctx) => {
      const publish = async () => {
        const location = await ctx.addon.location();
        const values = weatherValues(ctx.clock.now(), current().plant.weather, location);
        ctx.publish("weather@1", values);
      };
      return polledDevice(ctx, REFRESH_MS, publish);
    },
  };
}
