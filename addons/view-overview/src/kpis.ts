// Kennzahlen der Übersicht (rein, ohne DOM): PV, Verbrauch, Batterie und Netz aus `site.live`, dazu
// Prognose und Preis aus den Datenpunkten und die Vergütung aus dem Haus. „Jetzt“ ist `live.ts`, nie die Uhr des Browsers.
// Summen und ihre Qualität liefert das SDK (`liveTotal`), dieselbe Regel wie im Verlauf.
// Vorzeichen laut docs/capabilities.md: Netz + = Bezug, Erzeuger + = Erzeugung, Speicher + = Entladen.
import type { FeedInRate, LiveNode, SiteLive } from "@voltgate/sdk/schema";
import {
  dayOf,
  endOfDay,
  feedInPriceAt,
  liveConsumption,
  liveSoc,
  liveTotal,
  slotAt,
  slotEnergy,
  startOfDay,
  type LiveTotal,
  type ValueSlot,
} from "@voltgate/sdk/view";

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
  /** Der Wert ist veraltet: Mindestens ein Teil der Summe hat keinen guten Wert */
  stale: boolean;
}

/** Formatierte Werte für die Zusätze (Leistung W, Energie Wh, Preis ct/kWh) */
export interface KpiFormat {
  power(watts: number): string;
  energy(wh: number): string;
  price(ct: number): string;
  /** Vergütung für Einspeisung in ct/kWh, genauer als `price` */
  feedIn(ct: number): string;
}

export interface KpiInput {
  live: SiteLive;
  /** PV-Prognose je Gerät (`value` in W) */
  forecasts: readonly (readonly ValueSlot[])[];
  /** Preise des Tarifs für den Bezug (`value` in ct/kWh), ohne Tarif `null` */
  prices: readonly ValueSlot[] | null;
  /** Vergütung für Einspeisung am Netzanschluss, leer = nicht eingetragen */
  feedIn: readonly FeedInRate[];
  timezone: string;
}

/** Unter 1 W gilt eine Leistung als null (Ruhe, keine Richtung) */
export const IDLE_POWER = 1;

const NOTE = "view-overview.kpi.note";

/** Veraltet oder im Fehler; ohne Summe („–“) kein Hinweis */
export const isStale = (total: LiveTotal | null) => total !== null && total.quality !== "good";

export function hasNodes(live: SiteLive, type: LiveNode["type"]): boolean {
  return live.nodes.some((node) => node.type === type);
}

/** Messpunkt bzw. Stromkreis mit Zähler (Messwert vorhanden): gemessene Ebene */
export function isMetered(node: LiveNode): boolean {
  if (node.type === "measurement") return true;
  return node.type === "circuit" && node.quality !== null;
}

/**
 * Verbraucher mit gutem Wert ohne Verbraucher oder Messung über sich (Stromkreise ohne Zähler zählen
 * nicht als Ebene); die übrigen stecken im Haus
 */
export function topConsumers(live: SiteLive): LiveNode[] {
  const byId = new Map(live.nodes.map((node) => [node.id, node]));
  const nested = (node: LiveNode): boolean => {
    const parent = node.parent === null ? undefined : byId.get(node.parent);
    if (!parent) return false;
    return parent.type === "consumer" || isMetered(parent) || nested(parent);
  };
  return live.nodes.filter(
    (node) => node.type === "consumer" && node.quality === "good" && !nested(node),
  );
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

/** Wert und Hinweis einer Summe */
function reading(total: LiveTotal | null): Pick<Kpi, "value" | "stale"> {
  return { value: total?.value ?? null, stale: isStale(total) };
}

function pvKpi(input: KpiInput, format: KpiFormat): Kpi {
  const today = forecastToday(input);
  const note =
    today === null ? null : { key: `${NOTE}.forecast`, params: { energy: format.energy(today) } };
  return { id: "pv", unit: "W", note, ...reading(liveTotal(input.live.nodes, "producer")) };
}

/** Erwartete PV-Erzeugung des ganzen heutigen Tages in der Zeitzone der Anlage, ohne Prognose `null` */
export function forecastToday({ live, forecasts, timezone }: KpiInput): number | null {
  if (forecasts.every((slots) => slots.length === 0)) return null;
  const from = startOfDay(dayOf(live.ts, timezone), timezone);
  const to = endOfDay(live.ts, timezone);
  return forecasts.reduce((sum, slots) => sum + slotEnergy(slots, from, to), 0);
}

function consumptionKpi(live: SiteLive, format: KpiFormat): Kpi {
  const total = reading(liveConsumption(live.nodes));
  const note = consumptionNote(live, total.value, format);
  return { id: "consumption", unit: "W", note, ...total };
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

function batteryKpi(live: SiteLive, format: KpiFormat): Kpi {
  const power = liveTotal(live.nodes, "storage")?.value ?? null;
  return {
    id: "battery",
    unit: "%",
    note: batteryNote(power, format),
    ...reading(liveSoc(live.nodes)),
  };
}

function batteryNote(power: number | null, format: KpiFormat): KpiNote | null {
  if (power === null) return null;
  if (Math.abs(power) < IDLE_POWER) return { key: `${NOTE}.idle`, params: {} };
  const key = power > 0 ? `${NOTE}.discharging` : `${NOTE}.charging`;
  return { key, params: { power: format.power(Math.abs(power)) } };
}

/** Netz als Betrag; Zusatz Einspeisung mit der Vergütung bzw. Bezug mit dem Preis des Tarifs */
function gridKpi(input: KpiInput, format: KpiFormat): Kpi {
  const { value: grid, stale } = reading(liveTotal(input.live.nodes, "grid"));
  if (grid === null) return { id: "grid", value: null, unit: "W", note: null, stale };
  const note = grid < 0 ? exportNote(input, format) : importNote(input, format);
  return { id: "grid", value: Math.abs(grid), unit: "W", note, stale };
}

/** Der Netzbetreiber zahlt die Vergütung, der Preis des Stromtarifs gilt hier nie */
function exportNote({ feedIn, live, timezone }: KpiInput, format: KpiFormat): KpiNote {
  const price = feedInPriceAt(feedIn, dayOf(live.ts, timezone));
  if (price === null) return { key: `${NOTE}.export`, params: {} };
  return { key: `${NOTE}.exportPrice`, params: { price: format.feedIn(price) } };
}

function importNote({ prices, live }: KpiInput, format: KpiFormat): KpiNote {
  const price = slotAt(prices ?? [], live.ts)?.value;
  if (price === undefined) return { key: `${NOTE}.import`, params: {} };
  return { key: `${NOTE}.importPrice`, params: { price: format.price(price) } };
}
