// Lesansicht der Karte „Regelung“ eines Speichers, rein: Zeilen aus `STORAGE_SETTINGS_SCHEMA` mit den
// gespeicherten Settings; „Halten, solange läuft“ als Namen der Verbraucher. Fehlt Kapazität bzw.
// Reserve am Speicher, zeigt die Zeile den Wert des Geräts mit „(vom Gerät)“, sonst den Default.
import {
  CHARGE_POWER_DEFAULT,
  PRIORITY_UNTIL_SOC_DEFAULT,
  RESERVE_SOC_DEFAULT,
} from "@voltgate/sdk/schema";
import type { Translate } from "../../i18n.js";

export interface StorageRow {
  key: string;
  label: string;
  value: string;
}

export interface StorageView {
  settings: Record<string, unknown>;
  /** Name je Knoten-ID (unbekannte IDs erscheinen als ID) */
  names: ReadonlyMap<string, string>;
  /** Gemeldete Werte `battery@1/capacity` [Wh] und `battery@1/reserveSoc` [%] */
  readings: Readonly<Record<string, unknown>>;
  t: Translate;
  locale: string;
}

/** Zeilen der Lesansicht in der Reihenfolge des Formulars */
export function storageRows(view: StorageView): StorageRow[] {
  const values: Record<string, string> = {
    priorityUntilSoc: percent(numberOr(view.settings.priorityUntilSoc, PRIORITY_UNTIL_SOC_DEFAULT)),
    holdWhile: holdText(view.settings.holdWhile, view.names),
    capacity: capacityText(view),
    reserveSoc: reserveText(view),
    chargePower: `${numberText(numberOr(view.settings.chargePower, CHARGE_POWER_DEFAULT), view.locale)} W`,
  };
  return Object.entries(values).map(([key, value]) => ({
    ...{ key, label: view.t(`core.control.field.${key}`), value },
  }));
}

/** Feld in kWh, sonst die gemeldete Kapazität (Wh) mit „(vom Gerät)“, sonst „–“ */
function capacityText(view: StorageView): string {
  const field = numberOr(view.settings.capacity, null);
  if (field !== null) return `${numberText(field, view.locale)} kWh`;
  const reported = numberOr(view.readings["battery@1/capacity"], null);
  if (reported === null || reported <= 0) return "–";
  return fromDevice(`${numberText(reported / 1000, view.locale)} kWh`, view.t);
}

/** Feld, sonst die gemeldete Reserve mit „(vom Gerät)“, sonst 10 % */
function reserveText(view: StorageView): string {
  const field = numberOr(view.settings.reserveSoc, null);
  if (field !== null) return percent(field);
  const reported = numberOr(view.readings["battery@1/reserveSoc"], null);
  return reported === null ? percent(RESERVE_SOC_DEFAULT) : fromDevice(percent(reported), view.t);
}

const fromDevice = (value: string, t: Translate) =>
  t("shell.devices.control.fromDevice", { value });

const percent = (value: number) => `${value} %`;

function numberText(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false }).format(
    value,
  );
}

function numberOr<T extends number | null>(value: unknown, fallback: T): number | T {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Namen mit Komma, ohne Liste „–“ */
function holdText(list: unknown, names: ReadonlyMap<string, string>): string {
  if (!Array.isArray(list) || list.length === 0) return "–";
  return list.map((id) => names.get(String(id)) ?? String(id)).join(", ");
}
