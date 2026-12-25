// Reine Hilfen der Vorschau „Nächste 24 h“ und der Wirkungszeilen im Gerätedetail: Zeiträume,
// Dauer, Energie, Ø Preis und Kosten aus dem Ausblick (`AssetOutlook`). Überlappen sich Strategien,
// zählt je Zeitabschnitt die vorderste (Reihenfolge `control.strategyOrder`). Dazu der Fahrzeugstatus
// der Wallbox für die Statusleiste.
import type { AssetOutlook, ImageSlot, OutlookSlot, OutlookStrategy } from "@voltgate/sdk/schema";
import type { OutlookBar } from "@voltgate/ui";
import { timeOfDay } from "@voltgate/sdk/view";
import type { Translate } from "../../i18n.js";

const NS = "shell.devices.strategies.effect";
const HOUR_MS = 3_600_000;
const QUARTER_MS = 900_000;
/** Viertelstunden der Vorschau (24 h) */
export const QUARTERS = 96;

/** Kennzahlen eines Ausblicks bzw. einer Strategie darin */
export interface OutlookStats {
  /** Zusammengefasste Zeiträume, z. B. „03:00–04:45“ */
  ranges: string[];
  durationMs: number;
  /** Energie [Wh]; `null` ohne bekannte Leistung */
  energyWh: number | null;
  /** Ø Preis [ct/kWh]; `null` ohne Tarif */
  avgPrice: number | null;
  /** Kosten in der Währung des Tarifs; `null` ohne Tarif bzw. Leistung */
  cost: number | null;
  currency: string | null;
  /** „Lädt“ bzw. „Läuft“; `null` ohne Zeiten */
  verb: "charge" | "run" | null;
}

/** Slots, in denen das Gerät läuft bzw. lädt (nicht Aus, Halten oder Normal) */
export function isRunning(slot: OutlookSlot): boolean {
  if (slot.kind === "battery-mode") return slot.value === "charge";
  return slot.kind === "force-on" || slot.kind === "min-power";
}

/** Zusammenhängende Zeiträume in der Zeitzone, z. B. „22:00–00:30“ über Mitternacht */
export function rangesOf(
  slots: readonly { start: number; end: number }[],
  timezone: string,
): string[] {
  return merged(slots).map(
    (range) => `${timeOfDay(range.start, timezone)}–${timeOfDay(range.end, timezone)}`,
  );
}

/** Kennzahlen aller Strategien bzw. nur der mit `key` */
export function statsOf(outlook: AssetOutlook, timezone: string, key?: string): OutlookStats {
  const strategies = outlook.strategies.filter((each) => key === undefined || each.key === key);
  const pieces = piecesOf(strategies, outlook);
  const sum = totalsOf(pieces);
  const first = pieces[0]?.slot;
  return {
    ranges: rangesOf(pieces, timezone),
    ...sum,
    currency: outlook.prices?.currency ?? null,
    verb: first ? (first.kind === "force-on" ? "run" : "charge") : null,
  };
}

/** Wirkungszeile „Lädt 03:00–04:45 · 1:45 h · 7,2 kWh · Ø 18,4 ct“ */
export function effectText(stats: OutlookStats, t: Translate, locale: string): string {
  if (stats.verb === null) return t(`${NS}.none`);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const parts = [
    t(`${NS}.${stats.verb}`, { ranges: stats.ranges.join(", ") }),
    t(`${NS}.duration`, { duration: hoursText(stats.durationMs) }),
  ];
  if (stats.energyWh !== null)
    parts.push(t(`${NS}.energy`, { energy: number.format(stats.energyWh / 1000) }));
  if (stats.avgPrice !== null)
    parts.push(t(`${NS}.price`, { price: number.format(stats.avgPrice) }));
  return parts.join(" · ");
}

/**
 * Kennzahlen der Vorschau als `[Schlüssel unter devices.outlook, Text]`: Zeiträume, Dauer, Energie,
 * Ø Preis und Kosten; fehlende Werte „–“
 */
export function statTexts(stats: OutlookStats, locale: string): [string, string][] {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const value = (n: number | null, text: (n: number) => string) => (n === null ? "–" : text(n));
  return [
    [`stats.${stats.verb ?? "planned"}`, stats.ranges.join(", ") || "–"],
    ["stats.duration", `${hoursText(stats.durationMs)} h`],
    ["stats.energy", value(stats.energyWh, (n) => `${number.format(n / 1000)} kWh`)],
    ["stats.price", value(stats.avgPrice, (n) => `${number.format(n)} ct`)],
    ["stats.cost", value(stats.cost, (n) => costText(n, stats.currency, locale))],
  ];
}

/** Dauer als „1:45“ (Stunden und Minuten) */
export function hoursText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Kosten mit Währung; ohne Währung als Zahl mit zwei Nachkommastellen */
export function costText(cost: number, currency: string | null, locale: string): string {
  const options: Intl.NumberFormatOptions = currency
    ? { style: "currency", currency }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return new Intl.NumberFormat(locale, options).format(cost);
}

/**
 * 96 Viertelstunden ab der laufenden: führende Strategie (Index in `keys`, der Reihenfolge der
 * Strategien des Geräts, damit die Farbe im Entwurf gleich bleibt), Preis, PV und ob im
 * gespeicherten Stand (`saved`) eine Strategie läuft
 */
export function quarterBars(
  outlook: AssetOutlook,
  saved: AssetOutlook | null,
  keys: readonly string[],
  timezone: string,
): OutlookBar[] {
  const first = Math.floor(outlook.from / QUARTER_MS) * QUARTER_MS;
  const ordered = keys.map((key) => outlook.strategies.find((each) => each.key === key));
  const owners = ordered.map((each) => each?.slots.filter(isRunning) ?? []);
  const savedSlots = (saved?.strategies ?? []).flatMap((each) => each.slots.filter(isRunning));
  return Array.from({ length: QUARTERS }, (_, index) => {
    const start = first + index * QUARTER_MS;
    const owner = owners.findIndex((slots) => overlaps(slots, start));
    return {
      ...{ start, time: timeOfDay(start, timezone), owner: owner < 0 ? null : owner },
      ...seriesAt(outlook, start),
      saved: overlaps(savedSlots, start),
    };
  });
}

/** Preis und PV der Viertelstunde ab `start`; der Core schneidet beide ab „jetzt“, die angebrochene
 * erste Viertelstunde liest deshalb ab `from` */
function seriesAt(outlook: AssetOutlook, start: number): Pick<OutlookBar, "price" | "pv"> {
  const at = Math.max(start, outlook.from);
  return {
    price: priceAt(outlook.prices?.slots ?? [], at),
    pv: priceAt(outlook.pv?.slots ?? [], at),
  };
}

/** Erste Deadline in der Reihenfolge der Strategien innerhalb der 24 h; sonst `null` */
export function deadlineOf(outlook: AssetOutlook): number | null {
  const inRange = (ts: number | null | undefined) =>
    typeof ts === "number" && ts >= outlook.from && ts <= outlook.to;
  return outlook.strategies.map((each) => each.deadline).find(inRange) ?? null;
}

/** Läuft einer der Slots in der Viertelstunde ab `start`? */
function overlaps(slots: readonly OutlookSlot[], start: number): boolean {
  const end = start + QUARTER_MS;
  return slots.some((slot) => slot.start < end && start < slot.end);
}

/** Zustände von `charger@1.status` mit eigenem Text */
const VEHICLE_STATES = new Set(["idle", "connected", "charging", "complete", "error"]);

/** Fahrzeugstatus der Wallbox, z. B. „Kein Fahrzeug angesteckt“; unbekannt bzw. ohne Wert `null` */
export function vehicleText(status: unknown, t: Translate): string | null {
  if (typeof status !== "string" || !VEHICLE_STATES.has(status)) return null;
  return t(`shell.devices.vehicle.${status}`);
}

/** Abschnitt, in dem eine Strategie führt, mit Leistung und Preis */
interface Piece {
  start: number;
  end: number;
  slot: OutlookSlot;
  power: number | null;
  price: number | null;
}

/** Zeitabschnitte zwischen allen Grenzen der Slots und Preise, je mit der führenden Strategie */
function piecesOf(strategies: readonly OutlookStrategy[], outlook: AssetOutlook): Piece[] {
  const running = strategies.map((each) => each.slots.filter(isRunning));
  const prices = outlook.prices?.slots ?? [];
  const bounds = [...new Set([...running.flat(), ...prices].flatMap((s) => [s.start, s.end]))];
  bounds.sort((a, b) => a - b);
  const pieces: Piece[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const [start, end] = [bounds[i], bounds[i + 1]];
    const slot = leaderAt(running, start);
    if (!slot) continue;
    const power = slot.kind === "min-power" && typeof slot.value === "number" ? slot.value : null;
    const price = priceAt(prices, start);
    pieces.push({ start, end, slot, power: power ?? outlook.power ?? null, price });
  }
  return pieces;
}

/** Slot der vordersten Strategie, die zur Zeit `at` läuft */
function leaderAt(running: readonly OutlookSlot[][], at: number): OutlookSlot | undefined {
  for (const slots of running) {
    const slot = slots.find((each) => each.start <= at && at < each.end);
    if (slot) return slot;
  }
  return undefined;
}

/** Wert des Slots zur Zeit `at` (Preis bzw. PV) */
function priceAt(prices: readonly ImageSlot[], at: number): number | null {
  return prices.find((slot) => slot.start <= at && at < slot.end)?.value ?? null;
}

/** Dauer, Energie, Ø Preis und Kosten der Abschnitte */
function totalsOf(
  pieces: readonly Piece[],
): Pick<OutlookStats, "durationMs" | "energyWh" | "avgPrice" | "cost"> {
  const durationMs = pieces.reduce((sum, piece) => sum + piece.end - piece.start, 0);
  const known = pieces.every((piece) => piece.power !== null);
  const energyWh = known && pieces.length > 0 ? sumOf(pieces, energyOf) : null;
  const priced = pieces.filter((piece) => piece.price !== null);
  const allPriced = pieces.length > 0 && priced.length === pieces.length;
  const cost = energyWh !== null && allPriced ? sumOf(pieces, costOf) : null;
  return { durationMs, energyWh, avgPrice: averagePrice(priced, known), cost };
}

/** Ø Preis nach Energie gewichtet, ohne bekannte Leistung nach Zeit */
function averagePrice(priced: readonly Piece[], byEnergy: boolean): number | null {
  const weight = (piece: Piece) => (byEnergy ? energyOf(piece) : piece.end - piece.start);
  const total = sumOf(priced, weight);
  if (priced.length === 0 || total <= 0) return null;
  return sumOf(priced, (piece) => weight(piece) * (piece.price ?? 0)) / total;
}

function energyOf(piece: Piece): number {
  return ((piece.power ?? 0) * (piece.end - piece.start)) / HOUR_MS;
}

/** Kosten in der Währung: Wh × ct/kWh / 100 000 */
function costOf(piece: Piece): number {
  return (energyOf(piece) * (piece.price ?? 0)) / 100_000;
}

function sumOf<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((sum, item) => sum + value(item), 0);
}

/** Überlappende bzw. aneinanderstoßende Zeiträume zusammengelegt, nach Beginn sortiert */
function merged(
  slots: readonly { start: number; end: number }[],
): { start: number; end: number }[] {
  const sorted = [...slots].sort((a, b) => a.start - b.start);
  const result: { start: number; end: number }[] = [];
  for (const { start, end } of sorted) {
    const last = result.at(-1);
    if (last && last.end >= start) last.end = Math.max(last.end, end);
    else result.push({ start, end });
  }
  return result;
}

/** Alter einer Messung: „vor 2 s“, „vor 3 min“, „vor 2 h“ */
export function ageText(ms: number, t: Translate): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return t("shell.devices.datapoints.age", { age: `${seconds} s` });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("shell.devices.datapoints.age", { age: `${minutes} min` });
  return t("shell.devices.datapoints.age", { age: `${Math.round(minutes / 60)} h` });
}
