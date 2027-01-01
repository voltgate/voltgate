// Ausblick eines Speichers für die Tests des Popups: Abend bis Abend mit Netzladen in der Nacht
import type {
  AssetOutlook,
  BatteryMode,
  OutlookSlot,
  OutlookStorage,
  OutlookStrategy,
} from "@voltgate/sdk/schema";
import { loadViewMessages } from "@voltgate/sdk/testing";
import type { TextEnv } from "../src/outlook-model.js";
import type { StoragePlan } from "../src/outlook-storage-model.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
export const H = 3_600_000;
/** 22.12.2026, 18:00 in Berlin */
export const NOW = Date.UTC(2026, 11, 22, 17);

/** Texte anderer Addons und des Core, die im Popup vorkommen */
export const FOREIGN: Record<string, string> = {
  "strategy-battery.forecast.name": "Netzladen nach Prognose",
  "strategy-battery.strategy.name": "Netzladen nach Preis",
  "forecast.note": "Netzladen lohnt sich nicht",
  "price.note": "Netzladen unter {limit} ct/kWh bis {soc} %",
  "core.reason.gridStale": "Kein aktueller Netzwert",
  "core.reason.batteryHoldWhile": "Speicher halten: {consumer} läuft",
  "core.reason.reserveCharge": "Lädt auf die Reserve nach",
  "core.reason.chargePaused": "Netzladen pausiert: Hausanschluss ausgelastet",
};

export function envOf(locale = "de", timezone = "Europe/Berlin"): TextEnv {
  const messages = {
    ...(loadViewMessages(ADDON, "view-overview", locale) as Record<string, string>),
    ...FOREIGN,
  };
  const t = (key: string, params: Record<string, string | number> = {}) =>
    (messages[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
  return { t, locale, timezone };
}

/** Slot mit Speichermodus, in Stunden ab jetzt */
export const mode = (start: number, end: number, value: BatteryMode): OutlookSlot => ({
  ...{ start: NOW + start * H, end: NOW + end * H, kind: "battery-mode", value },
});

/** Punkte `[Stunden ab jetzt, Prozent]` */
export const curve = (...points: [number, number][]) =>
  points.map(([hour, value]) => ({ ts: NOW + hour * H, value }));

export const NIGHT = [
  mode(9, 9.25, "charge"),
  mode(10, 10.25, "charge"),
  mode(11.75, 12, "charge"),
];

export const STORAGE: OutlookStorage = {
  soc: curve([0, 85], [9, 20], [9.25, 28], [10, 25], [10.25, 34], [11.75, 30], [12, 43]).concat(
    curve([17, 14], [21, 30], [24, 24]),
  ),
  ...{ reserveSoc: 10, chargePowerW: 4000, gridWh: 2200, demandWh: 12_400, pvWh: 5200 },
  ...{ targetSoc: 43, holdMs: 0, nextChargeAt: NOW + 9 * H },
};

/** Ohne Netzladen: der Speicher fällt bis auf 34 % */
export const IDLE: OutlookStorage = {
  ...STORAGE,
  ...{ soc: curve([0, 85], [16, 34], [24, 50]), gridWh: 0, targetSoc: null, nextChargeAt: null },
};

/** Ohne Netzladen bis zur Reserve um 04:00 */
export const EMPTY: OutlookStorage = { ...IDLE, soc: curve([0, 60], [10, 10], [24, 10]) };

export const forecast = (
  storage: OutlookStorage | null = STORAGE,
  slots: OutlookSlot[] = NIGHT,
): OutlookStrategy => ({
  ...{ key: "strategy-battery/forecast", addon: "strategy-battery", id: "forecast" },
  ...{ name: "strategy-battery.forecast.name", state: "ok", slots },
  ...{ note: { key: "forecast.note" }, storage },
});

/** „Netzladen nach Preis“: ohne Kurve */
export const price = (slots: OutlookSlot[] = [mode(8, 11, "charge")]): OutlookStrategy => ({
  ...{ key: "strategy-battery/battery", addon: "strategy-battery", id: "battery" },
  ...{ name: "strategy-battery.strategy.name", state: "ok", slots },
  ...{ note: { key: "price.note", params: { limit: 18, soc: 60 } }, storage: null },
});

export function outlookOf(
  strategies: OutlookStrategy[] = [forecast()],
  extra: Partial<AssetOutlook> = {},
): AssetOutlook {
  const hours = Array.from({ length: 24 }, (_, i) => ({
    start: NOW + i * H,
    end: NOW + (i + 1) * H,
  }));
  const sunny = (hour: number) => (hour >= 16 && hour < 21 ? 1000 : 0);
  return {
    ...{ asset: "speicher", function: "storage", from: NOW, to: NOW + 24 * H },
    ...{ switching: "allowed", mode: null, manual: null, reason: null, threshold: null },
    battery: { mode: "normal", reason: { key: "core.reason.normal" } },
    strategies,
    prices: { slots: hours.map((slot) => ({ ...slot, value: 17 })) },
    pv: { slots: hours.map((slot, i) => ({ ...slot, value: sunny(i) })) },
    ...extra,
  };
}

/** Plan samt Ausblick für einen geplanten Ladestand */
export function planFor(storage: OutlookStorage, slots: OutlookSlot[] = []) {
  const strategy = forecast(storage, slots);
  const plan: StoragePlan = { strategy, storage };
  return { plan, outlook: outlookOf([strategy]) };
}
