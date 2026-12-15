// Gerätetyp `sim-tariff`: Strompreise aus einem Tagesprofil (24 Stundenpreise), als Viertelstunden für
// heute und morgen in der Zeitzone des Tarifs; alle 15 min (Core-Uhr) neu gemeldet
import {
  addDays,
  dayOf,
  polledDevice,
  startOfDay,
  timeOfDay,
  type DeviceType,
  type SettingValues,
} from "@voltgate/sdk/worker";

const QUARTER_MS = 15 * 60_000;

/** ct/kWh je Stunde: nachts mittel, mittags günstig, abends teuer */
export const DEFAULT_PRICES = [
  ...[24, 23, 22, 21, 21, 22, 26, 30, 31, 28, 24, 20],
  ...[18, 18, 20, 23, 27, 32, 35, 33, 30, 28, 26, 25],
];

export interface PriceSlot {
  start: number;
  end: number;
  price: number;
}

/** Viertelstunden von heute 00:00 bis übermorgen 00:00 (Ortszeit; 92 bzw. 100 am Tag der Umstellung) */
export function tariffSlots(now: number, prices: readonly number[], timezone: string): PriceSlot[] {
  const today = dayOf(now, timezone);
  const end = startOfDay(addDays(today, 2), timezone);
  const slots: PriceSlot[] = [];
  for (let start = startOfDay(today, timezone); start < end; start += QUARTER_MS) {
    const price = prices[Number(timeOfDay(start, timezone).slice(0, 2))] ?? prices.at(-1) ?? 0;
    slots.push({ start, end: start + QUARTER_MS, price });
  }
  return slots;
}

function pricesOf(config: SettingValues): number[] {
  const list = Array.isArray(config.prices)
    ? config.prices.filter((p) => typeof p === "number")
    : [];
  return list.length > 0 ? list : DEFAULT_PRICES;
}

export const simTariff: DeviceType = {
  create: (ctx, config) => {
    const timezone = typeof config.timezone === "string" ? config.timezone : "Europe/Berlin";
    const publish = async () => {
      const slots = tariffSlots(ctx.clock.now(), pricesOf(config), timezone);
      ctx.publish("tariff.prices@1", { slots, currency: "EUR" });
    };
    return polledDevice(ctx, QUARTER_MS, publish);
  },
};
