// Rohwerte → 1-Minuten-Werte (avg, min, max) → 15-Minuten-Werte (avg, Energie per Trapezregel) →
// Tagesenergie (Bezug, Abgabe, Kosten). Segmente zwischen zwei Werten werden an den Grenzen der
// Intervalle und am Nulldurchgang geteilt; Lücken über `MAX_GAP_MS` zählen nicht. Nach einem
// Neustart zählen die ersten Intervalle eines Schlüssels mit den gespeicherten Zeilen weiter
// (`StoredRows`), sonst ersetzte der Writer Tag, Viertelstunde und Minute durch den Rest.
import { dayOf, endOfDay } from "./time.js";

export const MINUTE_MS = 60_000;
export const QUARTER_MS = 15 * MINUTE_MS;
/** Längere Lücken zwischen zwei Werten werden nicht interpoliert */
export const MAX_GAP_MS = 5 * MINUTE_MS;
/** W·ms → Wh */
const WH = 3_600_000;

export interface MinuteRow {
  ts: number;
  key: string;
  avg: number;
  min: number;
  max: number;
}

export interface QuarterRow {
  ts: number;
  key: string;
  avg: number;
  /** Netto-Energie in Wh */
  energy: number;
}

export interface DayRow {
  day: string;
  key: string;
  importWh: number;
  exportWh: number;
  /** Kosten des Bezugs in der Währung des Tarifs; `null` ohne Preis */
  cost: number | null;
}

export interface AggregateRows {
  minutes: MinuteRow[];
  quarters: QuarterRow[];
  days: DayRow[];
}

/** Gespeicherte Zeilen eines Schlüssels (history.db), um nach einem Neustart weiterzuzählen */
export interface StoredRows {
  minuteAt(key: string, ts: number): MinuteRow | undefined;
  quarterAt(key: string, ts: number): QuarterRow | undefined;
  dayAt(key: string, day: string): DayRow | undefined;
}

interface Bucket {
  start: number;
  /** ∫ Leistung dt in W·ms */
  integral: number;
  /** Abgedeckte Zeit in ms */
  covered: number;
  min: number;
  max: number;
}

interface DayBucket extends DayRow {
  end: number;
}

interface Point {
  ts: number;
  value: number;
  /** Preis in ct/kWh ab diesem Wert (nur für den Netzbezug) */
  price: number | null;
}

/** Teilstück eines Segments: Zeiten und Werte an den Enden */
interface Piece {
  t0: number;
  t1: number;
  v0: number;
  v1: number;
}

export function emptyRows(): AggregateRows {
  return { minutes: [], quarters: [], days: [] };
}

function newBucket(start: number, value: number): Bucket {
  return { start, integral: 0, covered: 0, min: value, max: value };
}

function avgOf(bucket: Bucket): number {
  return bucket.covered > 0 ? bucket.integral / bucket.covered : bucket.min;
}

/** Ein Schlüssel: offene Intervalle und der letzte Wert */
class KeyAggregator {
  private last: Point | null = null;
  private minute: Bucket | null = null;
  private quarter: Bucket | null = null;
  private day: DayBucket | null = null;

  constructor(
    private readonly key: string,
    private readonly done: AggregateRows,
    private readonly stored: StoredRows | undefined,
  ) {}

  add(point: Point, timezone: string): void {
    const last = this.last;
    if (last && point.ts <= last.ts) return;
    this.last = point;
    if (last && point.ts - last.ts <= MAX_GAP_MS) this.segment(last, point, timezone);
    this.enter(point.ts, point.value, timezone);
  }

  /** Offene Intervalle als Zeilen (für Abfragen und das Herunterfahren) */
  open(): AggregateRows {
    const rows = emptyRows();
    if (this.minute) rows.minutes.push(this.minuteRow(this.minute));
    if (this.quarter) rows.quarters.push(this.quarterRow(this.quarter));
    if (this.day) rows.days.push(dayRow(this.day));
    return rows;
  }

  /** Der gespeicherte Wert des offenen Tags ist gestiegen (Import): damit weiterzählen */
  continueDay({ day, importWh, exportWh, cost }: DayRow): void {
    if (this.day?.day === day) Object.assign(this.day, { importWh, exportWh, cost });
  }

  /** Integriert das Segment stückweise bis zur nächsten Minutengrenze (Viertelstunden, Tage) */
  private segment(from: Point, to: Point, timezone: string): void {
    const at = (t: number) =>
      from.value + ((to.value - from.value) * (t - from.ts)) / (to.ts - from.ts);
    for (let t0 = from.ts; t0 < to.ts;) {
      const v0 = at(t0);
      this.enter(t0, v0, timezone);
      const t1 = Math.min(to.ts, nextMinute(t0), this.day?.end ?? to.ts);
      const v1 = at(t1);
      for (const piece of splitAtZero({ t0, t1, v0, v1 })) this.integrate(piece, from.price);
      this.extend(v1);
      t0 = t1;
    }
  }

  private integrate(piece: Piece, price: number | null): void {
    const area = ((piece.v0 + piece.v1) / 2) * (piece.t1 - piece.t0);
    for (const bucket of [this.minute, this.quarter]) {
      if (!bucket) continue;
      bucket.integral += area;
      bucket.covered += piece.t1 - piece.t0;
    }
    if (this.day) addEnergy(this.day, area / WH, price);
  }

  /** Öffnet bei Bedarf neue Intervalle für `ts` und nimmt den Wert in min/max auf */
  private enter(ts: number, value: number, timezone: string): void {
    const minuteStart = ts - (ts % MINUTE_MS);
    if (this.minute?.start !== minuteStart) {
      if (this.minute) this.done.minutes.push(this.minuteRow(this.minute));
      const first = !this.minute;
      this.minute = first ? this.resumeMinute(minuteStart, value) : newBucket(minuteStart, value);
    }
    const quarterStart = ts - (ts % QUARTER_MS);
    if (this.quarter?.start !== quarterStart) {
      if (this.quarter) this.done.quarters.push(this.quarterRow(this.quarter));
      const first = !this.quarter;
      this.quarter = first
        ? this.resumeQuarter(quarterStart, value)
        : newBucket(quarterStart, value);
    }
    if (!this.day || ts >= this.day.end) this.openDay(ts, timezone);
    this.extend(value);
  }

  /** Erste Minute nach dem Start: Minimum und Maximum der gespeicherten Zeile übernehmen */
  private resumeMinute(start: number, value: number): Bucket {
    const bucket = newBucket(start, value);
    const row = this.stored?.minuteAt(this.key, start);
    if (!row) return bucket;
    // Die abgedeckte Zeit ist nicht gespeichert: der Mittelwert gilt ab hier für den Rest
    return { ...bucket, min: Math.min(row.min, value), max: Math.max(row.max, value) };
  }

  /** Erste Viertelstunde nach dem Start: Energie und (aus dem Mittelwert) abgedeckte Zeit */
  private resumeQuarter(start: number, value: number): Bucket {
    const bucket = newBucket(start, value);
    const row = this.stored?.quarterAt(this.key, start);
    if (!row) return bucket;
    const integral = row.energy * WH;
    const covered = row.avg === 0 ? 0 : Math.min(QUARTER_MS, Math.max(0, integral / row.avg));
    return { ...bucket, integral, covered };
  }

  private extend(value: number): void {
    if (!this.minute) return;
    this.minute.min = Math.min(this.minute.min, value);
    this.minute.max = Math.max(this.minute.max, value);
  }

  /** Neuer Tag; der erste nach dem Start zählt mit Bezug, Abgabe und Kosten des gespeicherten weiter */
  private openDay(ts: number, timezone: string): void {
    const previous = this.day;
    if (previous) this.done.days.push(dayRow(previous));
    const end = endOfDay(ts, timezone);
    const day = dayOf(ts, timezone);
    const stored = previous ? undefined : this.stored?.dayAt(this.key, day);
    const { importWh = 0, exportWh = 0, cost = null } = stored ?? {};
    this.day = { day, key: this.key, importWh, exportWh, cost, end };
  }

  private minuteRow(bucket: Bucket): MinuteRow {
    const { start: ts, min, max } = bucket;
    return { ts, key: this.key, avg: avgOf(bucket), min, max };
  }

  private quarterRow(bucket: Bucket): QuarterRow {
    return { ts: bucket.start, key: this.key, avg: avgOf(bucket), energy: bucket.integral / WH };
  }
}

/** Positive Energie ist Bezug (mit Kosten), negative Abgabe */
function addEnergy(day: DayBucket, wh: number, price: number | null): void {
  if (wh >= 0) day.importWh += wh;
  else day.exportWh -= wh;
  if (price !== null && wh > 0) day.cost = (day.cost ?? 0) + (wh / 1000) * (price / 100);
}

function dayRow(bucket: DayBucket): DayRow {
  const { day, key, importWh, exportWh, cost } = bucket;
  return { day, key, importWh, exportWh, cost };
}

function nextMinute(ts: number): number {
  return ts - (ts % MINUTE_MS) + MINUTE_MS;
}

/** Teilt ein Stück am Nulldurchgang, damit Bezug und Abgabe getrennt zählen */
function splitAtZero(piece: Piece): Piece[] {
  const { t0, t1, v0, v1 } = piece;
  if (v0 * v1 >= 0) return [piece];
  const tz = t0 + ((t1 - t0) * v0) / (v0 - v1);
  return [
    { t0, t1: tz, v0, v1: 0 },
    { t0: tz, t1, v0: 0, v1 },
  ];
}

/** Aggregation aller Schlüssel; abgeschlossene Zeilen sammeln sich bis `drain` */
export class Aggregator {
  private readonly keys = new Map<string, KeyAggregator>();
  private readonly done = emptyRows();

  /** `stored`: gespeicherte Zeilen, an die die ersten Intervalle jedes Schlüssels anschließen */
  constructor(
    private readonly timezone: () => string,
    private readonly stored?: StoredRows,
  ) {}

  /** Neuer Rohwert; `price` (ct/kWh) nur für den Netzbezug */
  add(key: string, ts: number, value: number, price: number | null = null): void {
    let aggregator = this.keys.get(key);
    if (!aggregator) {
      aggregator = new KeyAggregator(key, this.done, this.stored);
      this.keys.set(key, aggregator);
    }
    aggregator.add({ ts, value, price }, this.timezone());
  }

  /** Offene Tage mit neuen gespeicherten Werten fortsetzen; vorher muss alles geschrieben sein */
  continueDays(rows: readonly DayRow[]): void {
    for (const row of rows) this.keys.get(row.key)?.continueDay(row);
  }

  /** Abgeschlossene Zeilen seit dem letzten Aufruf */
  drain(): AggregateRows {
    const { minutes, quarters, days } = this.done;
    return { minutes: minutes.splice(0), quarters: quarters.splice(0), days: days.splice(0) };
  }

  /** Abgeschlossene, noch nicht geholte und offene Zeilen */
  pending(): AggregateRows {
    return mergeRows(this.done, ...[...this.keys.values()].map((aggregator) => aggregator.open()));
  }
}

export function mergeRows(...parts: AggregateRows[]): AggregateRows {
  return {
    minutes: parts.flatMap((part) => part.minutes),
    quarters: parts.flatMap((part) => part.quarters),
    days: parts.flatMap((part) => part.days),
  };
}
