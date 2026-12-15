// Gerätetyp `sim-forecast` (`forecast.pv@1`): Prognose aus dem Szenario (Wetter und Nennleistung der
// simulierten PV, oder `kwp` aus der Config), verfälscht um `error` Prozent. Stundenslots für heute
// und morgen in der Zeitzone; alle 15 min (Core-Uhr) neu gemeldet, mit `remainingToday`.
import {
  addDays,
  dayOf,
  endOfDay,
  polledDevice,
  slotEnergy,
  startOfDay,
  type DeviceType,
  type SettingValues,
} from "@voltgate/sdk/worker";
import { expectedPvShare, type Weather } from "./profiles.js";
import type { Simulation } from "./simulation.js";

const HOUR_MS = 3_600_000;
const SAMPLES = 6;
const REFRESH_MS = 15 * 60_000;

export interface ForecastInput {
  kwp: number;
  weather: Weather;
  /** Abweichung in Prozent (−50 = halb so viel, 20 = 20 % mehr) */
  error: number;
  timezone: string;
}

export interface PowerSlot {
  start: number;
  end: number;
  power: number;
}

/** Stundenslots von heute 00:00 bis übermorgen 00:00 mit dem Mittel aus 6 Stichproben je Stunde */
export function forecastSlots(now: number, input: ForecastInput): PowerSlot[] {
  const today = dayOf(now, input.timezone);
  const end = startOfDay(addDays(today, 2), input.timezone);
  const factor = input.kwp * 1000 * (1 + input.error / 100);
  const slots: PowerSlot[] = [];
  for (let start = startOfDay(today, input.timezone); start < end; start += HOUR_MS) {
    let share = 0;
    for (let i = 0; i < SAMPLES; i++) {
      share += expectedPvShare(start + ((i + 0.5) * HOUR_MS) / SAMPLES, input.weather);
    }
    slots.push({ start, end: start + HOUR_MS, power: Math.round((share / SAMPLES) * factor) });
  }
  return slots;
}

/** Rest des Tages [Wh] ab `now` */
export function remainingToday(slots: PowerSlot[], now: number, timezone: string): number {
  const values = slots.map(({ start, end, power }) => ({ start, end, value: power }));
  return Math.round(slotEnergy(values, now, endOfDay(now, timezone)));
}

function inputOf(config: SettingValues, simulation: Simulation): ForecastInput {
  const kwp =
    typeof config.kwp === "number" && config.kwp > 0 ? config.kwp : simulation.plant.pvKwp;
  return {
    kwp,
    weather: simulation.plant.weather,
    error: typeof config.error === "number" ? config.error : 0,
    timezone: typeof config.timezone === "string" ? config.timezone : "Europe/Berlin",
  };
}

export function simForecast(current: () => Simulation): DeviceType {
  return {
    create: (ctx, config) => {
      const publish = async () => {
        const now = ctx.clock.now();
        const input = inputOf(config, current());
        const slots = forecastSlots(now, input);
        const remaining = remainingToday(slots, now, input.timezone);
        ctx.publish("forecast.pv@1", { slots, remainingToday: remaining });
      };
      return polledDevice(ctx, REFRESH_MS, publish);
    },
  };
}
