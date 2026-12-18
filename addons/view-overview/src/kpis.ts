// Kennzahlen der Übersicht (rein, ohne DOM): PV, Verbrauch, Batterie und Netz aus `site.live`, dazu
// Prognose und Preis aus den Datenpunkten. „Jetzt“ ist `live.ts`, nie die Uhr des Browsers.
// Vorzeichen laut docs/capabilities.md: Netz + = Bezug, Erzeuger + = Erzeugung, Speicher + = Entladen.
import type { LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { endOfDay, slotEnergy, startOfDay, dayOf, type ValueSlot } from "@voltgate/sdk/view";

export type KpiId = "pv" | "consumption" | "battery" | "grid";

export interface KpiNote {
  key: string;
  params: Record<string, string | number>;
}

export interface Kpi {
  id: KpiId;
  value: number | null;
  unit: "W" | "%";
  note: KpiNote | null;
}

/** Formatierte Werte für die Zusätze (Leistung W, Energie Wh, Preis ct/kWh) */
export interface KpiFormat {
  power(watts: number): string;
  energy(wh: number): string;
  price(ct: number): string;
}

export interface KpiInput {
  live: SiteLive;
  /** PV-Prognose je Gerät (`value` in W) */
  forecasts: readonly (readonly ValueSlot[])[];
  /** Preise des Tarifs (`value` in ct/kWh), ohne Tarif `null` */
  prices: readonly ValueSlot[] | null;
  timezone: string;
}

/** Unter 1 W gilt eine Leistung als null (Ruhe, keine Richtung) */
export const IDLE_POWER = 1;

const NOTE = "view-overview.kpi.note";

export function sumOf(live: SiteLive, type: LiveNode["type"]): number | null {
  const nodes = live.nodes.filter((node) => node.type === type && node.power !== null);
  return nodes.length === 0 ? null : nodes.reduce((sum, node) => sum + (node.power ?? 0), 0);
}

export function hasNodes(live: SiteLive, type: LiveNode["type"]): boolean {
  return live.nodes.some((node) => node.type === type);
}

/** Verbrauch = Netz + PV + Batterie (Bilanz); verschachtelte Verbraucher zählen so nicht doppelt */
export function consumptionOf(live: SiteLive): number | null {
  const grid = sumOf(live, "grid");
  if (grid === null) return null;
  return grid + (sumOf(live, "producer") ?? 0) + (sumOf(live, "storage") ?? 0);
}

/** Messpunkt bzw. Stromkreis mit Zähler (Messwert vorhanden): gemessene Ebene */
export function isMetered(node: LiveNode): boolean {
  if (node.type === "measurement") return true;
  return node.type === "circuit" && node.quality !== null;
}

/** Verbraucher ohne Verbraucher oder Messung über sich (Stromkreise ohne Zähler zählen nicht als Ebene) */
export function topConsumers(live: SiteLive): LiveNode[] {
  const byId = new Map(live.nodes.map((node) => [node.id, node]));
  const nested = (node: LiveNode): boolean => {
    const parent = node.parent === null ? undefined : byId.get(node.parent);
    if (!parent) return false;
    return parent.type === "consumer" || isMetered(parent) || nested(parent);
  };
  return live.nodes.filter((node) => node.type === "consumer" && !nested(node));
}

/** Kacheln in fester Reihenfolge; PV und Batterie nur mit Knoten dieser Art */
export function kpisOf(input: KpiInput, format: KpiFormat): Kpi[] {
  const { live } = input;
  const kpis: Kpi[] = [];
  if (hasNodes(live, "producer")) kpis.push(pvKpi(input, format));
  kpis.push(consumptionKpi(live, format));
  if (hasNodes(live, "storage")) kpis.push(batteryKpi(live, format));
  kpis.push(gridKpi(input, format));
  return kpis;
}

function pvKpi(input: KpiInput, format: KpiFormat): Kpi {
  const today = forecastToday(input);
  const note =
    today === null ? null : { key: `${NOTE}.forecast`, params: { energy: format.energy(today) } };
  return { id: "pv", value: sumOf(input.live, "producer"), unit: "W", note };
}

/** Erwartete PV-Erzeugung des ganzen heutigen Tages in der Zeitzone der Anlage, ohne Prognose `null` */
export function forecastToday({ live, forecasts, timezone }: KpiInput): number | null {
  if (forecasts.every((slots) => slots.length === 0)) return null;
  const from = startOfDay(dayOf(live.ts, timezone), timezone);
  const to = endOfDay(live.ts, timezone);
  return forecasts.reduce((sum, slots) => sum + slotEnergy(slots, from, to), 0);
}

function consumptionKpi(live: SiteLive, format: KpiFormat): Kpi {
  const value = consumptionOf(live);
  return { id: "consumption", value, unit: "W", note: consumptionNote(live, value, format) };
}

/** „Haus 1,4 kW · Wallbox 3,7 kW“ mit dem größten Verbraucher der ersten Ebene */
function consumptionNote(live: SiteLive, total: number | null, format: KpiFormat) {
  const consumers = topConsumers(live).filter((node) => (node.power ?? 0) >= IDLE_POWER);
  const largest = consumers.sort((a, b) => (b.power ?? 0) - (a.power ?? 0))[0];
  if (total === null || !largest) return null;
  const others = consumers.reduce((sum, node) => sum + (node.power ?? 0), 0);
  const params = {
    home: format.power(Math.max(0, total - others)),
    name: largest.name,
    power: format.power(largest.power ?? 0),
  };
  return { key: `${NOTE}.consumption`, params };
}

/** Mittlerer Ladestand aller Speicher (die Kapazität steht nicht in `site.live`) */
export function meanSoc(live: SiteLive): number | null {
  const socs = live.nodes.flatMap((node) =>
    node.type === "storage" && typeof node.soc === "number" ? [node.soc] : [],
  );
  return socs.length === 0 ? null : socs.reduce((a, b) => a + b, 0) / socs.length;
}

function batteryKpi(live: SiteLive, format: KpiFormat): Kpi {
  const note = batteryNote(sumOf(live, "storage"), format);
  return { id: "battery", value: meanSoc(live), unit: "%", note };
}

function batteryNote(power: number | null, format: KpiFormat): KpiNote | null {
  if (power === null) return null;
  if (Math.abs(power) < IDLE_POWER) return { key: `${NOTE}.idle`, params: {} };
  const key = power > 0 ? `${NOTE}.discharging` : `${NOTE}.charging`;
  return { key, params: { power: format.power(Math.abs(power)) } };
}

/** Netz als Betrag; Zusatz Einspeisung bzw. Bezug, mit Tarif und Preis des aktuellen Slots */
function gridKpi(input: KpiInput, format: KpiFormat): Kpi {
  const grid = sumOf(input.live, "grid");
  const value = grid === null ? null : Math.abs(grid);
  if (grid === null) return { id: "grid", value, unit: "W", note: null };
  const direction = grid < 0 ? "export" : "import";
  const price = priceAt(input.prices, input.live.ts);
  const note: KpiNote =
    price === null
      ? { key: `${NOTE}.${direction}`, params: {} }
      : { key: `${NOTE}.${direction}Price`, params: { price: format.price(price) } };
  return { id: "grid", value, unit: "W", note };
}

/** Preis des Slots, in dem `ts` liegt */
export function priceAt(prices: readonly ValueSlot[] | null, ts: number): number | null {
  return prices?.find((slot) => slot.start <= ts && ts < slot.end)?.value ?? null;
}
