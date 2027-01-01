// Lesansicht der Karte „Regelung“ eines Speichers, rein: Zeilen aus `STORAGE_SETTINGS_SCHEMA`, Werte
// wie in Regelung und Strategien über `resolveStorageSettings`; „Halten, solange läuft“ als Namen der
// Verbraucher, Werte des Geräts mit „(vom Gerät)“, Schalter als „An“ bzw. „Aus“.
import {
  resolveStorageSettings,
  type ResolvedStorage,
  type StorageReadings,
  type StorageSource,
} from "@voltgate/sdk/internal";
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
  /** Gemeldete Kapazität [Wh], Reserve [%] und Phasen mit Qualität `good` */
  readings: StorageReadings;
  t: Translate;
  locale: string;
}

/** Zeilen der Lesansicht in der Reihenfolge des Formulars */
export function storageRows(view: StorageView): StorageRow[] {
  const storage = resolveStorageSettings(view.settings, view.readings);
  const values: Record<string, string> = {
    priorityUntilSoc: percent(storage.priorityUntilSoc),
    holdWhile: holdText(storage.holdWhile, view.names),
    capacity: capacityText(storage, view),
    reserveSoc: sourceText(percent(storage.reserveSoc), storage.reserveSource, view.t),
    keepReserve: view.t(storage.keepReserve ? "shell.devices.on" : "shell.devices.off"),
    chargePower: `${numberText(storage.chargePower, view.locale)} W`,
    phases: sourceText(String(storage.phases), storage.phasesSource, view.t),
  };
  return Object.entries(values).map(([key, value]) => ({
    ...{ key, label: view.t(`core.control.field.${key}`), value },
  }));
}

/** Kapazität in kWh, ohne Angabe „–“ */
function capacityText(storage: ResolvedStorage, view: StorageView): string {
  if (storage.capacityWh === null) return "–";
  const kwh = `${numberText(storage.capacityWh / 1000, view.locale)} kWh`;
  return sourceText(kwh, storage.capacitySource, view.t);
}

/** Gemeldete Werte mit „(vom Gerät)“ */
const sourceText = (value: string, source: StorageSource, t: Translate) =>
  source === "device" ? t("shell.devices.control.fromDevice", { value }) : value;

const percent = (value: number) => `${value} %`;

function numberText(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false }).format(
    value,
  );
}

/** Namen mit Komma, ohne Liste „–“ */
function holdText(list: readonly string[], names: ReadonlyMap<string, string>): string {
  if (list.length === 0) return "–";
  return list.map((id) => names.get(id) ?? id).join(", ");
}
