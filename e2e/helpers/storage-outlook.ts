// Feste Antwort von `GET …/assets/speicher/outlook` für die Bilder und Prüfungen des Popups der
// Hausbatterie: Abend bis Abend mit Netzladen in der Nacht und Sonne am Mittag
import type {
  AssetOutlook,
  OutlookSlot,
  OutlookStorage,
  OutlookStrategy,
} from "@voltgate/sdk/schema";

const H = 3_600_000;
/** 01.01.2026, 17:35 in Berlin */
const NOW = Date.UTC(2026, 0, 1, 16, 35);
/** Volle Stunde ab Mitternacht des 02.01.2026 in Berlin */
const at = (hour: number) => Date.UTC(2026, 0, 1, 23) + hour * H;

const charge = (start: number, end: number): OutlookSlot => ({
  ...{ start: at(start), end: at(end), kind: "battery-mode", value: "charge" },
});

const STORAGE: OutlookStorage = {
  soc: [
    { ts: NOW, value: 85 },
    ...[
      ...[at(-4), 64, at(-2), 44, at(0), 34, at(3), 24, at(3.25), 33, at(5), 27, at(5.25), 36],
      ...[at(6.75), 32, at(7), 43, at(9.5), 15, at(11), 18, at(13.5), 37, at(15.5), 31],
    ].reduce<{ ts: number; value: number }[]>((points, value, i, all) => {
      if (i % 2 === 0) points.push({ ts: value, value: all[i + 1] ?? 0 });
      return points;
    }, []),
    { ts: NOW + 24 * H, value: 19 },
  ],
  ...{ reserveSoc: 10, chargePowerW: 4000, gridWh: 2200, demandWh: 12_400, pvWh: 5200 },
  ...{ targetSoc: 43, holdMs: 0, nextChargeAt: at(3) },
};

export const forecast = (
  storage: Partial<OutlookStorage> | null = {},
  slots: OutlookSlot[] = [charge(3, 3.25), charge(5, 5.25), charge(6.75, 7)],
): OutlookStrategy => ({
  ...{ key: "strategy-battery/forecast", addon: "strategy-battery", id: "forecast" },
  ...{ name: "strategy-battery.forecast.name", state: "ok", slots, note: null },
  storage: storage && { ...STORAGE, ...storage },
});

/** „Netzladen nach Preis“ plant Ladezeiten, liefert aber keine Kurve */
export const price = (): OutlookStrategy => ({
  ...{ key: "strategy-battery/battery", addon: "strategy-battery", id: "battery" },
  ...{ name: "strategy-battery.strategy.name", state: "ok", slots: [charge(2, 5)] },
  note: { key: "strategy-battery.outlook.charge", params: { limit: 18, goal: 60 } },
  storage: null,
});

/** Preise und Plan enden um Mitternacht */
export function shortOutlook(): AssetOutlook {
  const soc = STORAGE.soc.filter(({ ts }) => ts <= at(0));
  const storage = { soc, gridWh: 0, demandWh: 4100, pvWh: 0, targetSoc: null, nextChargeAt: null };
  const outlook = storageOutlook([
    { ...forecast(storage, []), note: { key: "strategy-battery.forecast.outlook.notWorth" } },
  ]);
  const prices = outlook.prices?.slots.filter((slot) => slot.end <= at(0)) ?? [];
  return { ...outlook, prices: { slots: prices } };
}

/** Ausblick des Speichers; `extra` ersetzt Felder */
export function storageOutlook(
  strategies: OutlookStrategy[] = [forecast()],
  extra: Partial<AssetOutlook> = {},
): AssetOutlook {
  const hours = Array.from({ length: 24 }, (_, i) => ({ start: at(i - 6), end: at(i - 5) }));
  return {
    ...{ asset: "speicher", function: "storage", from: NOW, to: NOW + 24 * H },
    ...{ switching: "allowed", mode: null, manual: null, reason: null },
    ...{ threshold: null, battery: null, strategies },
    prices: { slots: hours.map((slot, i) => ({ ...slot, value: i > 7 && i < 13 ? 17 : 29 })) },
    pv: { slots: hours.map((slot, i) => ({ ...slot, value: i > 15 && i < 21 ? 1000 : 0 })) },
    ...extra,
  };
}
