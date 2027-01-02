// Verbrauchsprofil für Strategien: mittlere Leistung je Viertelstunde des Tages aus der Historie
// (15 min), wahlweise gewichtet (jüngere Tage zählen mehr), getrennt nach Werktag und Wochenende und
// als Summe mehrerer Reihen (z. B. `home.power` plus Verbraucher). `LoadProfile` lädt es höchstens
// einmal am Tag über `ctx.history.query`: wartend (`refresh`) oder im Hintergrund (`request`).
import type { HistorySeries, SeriesPoint } from "../schema/history.js";
import { addDays, dayOf, parseTimeOfDay, startOfDay, timeOfDay, weekday } from "../time.js";
import type { AddonContext } from "../worker.js";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MINUTES = 1440;
const RETRY_MS = HOUR_MS;
/** Höchstens 30 Tage: 31 Tage über den Herbst-Zeitwechsel lehnt der Core ab (> 31 × 24 h) */
export const LOAD_PROFILE_MAX_DAYS = 30;
/** Ein Tag zählt als „mit Werten“ ab so vielen Viertelstunden (ein halber Tag) */
const QUARTERS_FOR_DAY = 48;
/** Hat ein Tagestyp weniger Tage mit Werten, gilt das Profil aller Tage */
const MIN_DAYS_PER_TYPE = 2;
/** Längste Schlüsselliste einer Abfrage (`KeyList` in `schema/history.ts`) */
const MAX_KEY_LIST = 2000;
/**
 * Höchstens so viele Viertelstunden über alle Schlüssel einer Abfrage. Ein Punkt braucht als JSON
 * höchstens rund 110 Zeichen, die Antwort bleibt damit deutlich unter `RPC_MAX_MESSAGE_BYTES`; ein
 * Schlüssel über 30 Tage hat höchstens 2884.
 */
const MAX_POINTS = 6000;
const QUARTER_MS = 15 * MINUTE_MS;
const DEFAULT_KEYS: readonly string[] = ["home.power"];

export interface LoadProfileOptions {
  /** Tage vor heute (1–30); heute zählt nicht mit */
  days: number;
  /** Halbwertszeit des Gewichts in Tagen (Alter ab Beginn des heutigen Tages); ohne gleich gewichtet */
  halfLifeDays?: number;
  /** Werktag (Mo–Fr) und Wochenende (Sa–So) getrennt; Standard `false` */
  splitWeekend?: boolean;
  /**
   * Summierte Reihen (Standard `["home.power"]`). Eine Viertelstunde zählt nur mit Wert der ersten
   * Reihe; fehlende Werte der übrigen zählen 0.
   */
  keys?: readonly string[];
}

/** Ausgewertetes Profil */
export interface LoadProfileTable {
  /** Erwartete Leistung [W] in der Viertelstunde von `ts`; ohne Werte 0 */
  powerAt(ts: number): number;
  /** Tage mit mindestens 48 Viertelstunden mit Wert */
  readonly daysWithData: number;
}

type DayType = "all" | "weekday" | "weekend";
interface LocalTime {
  day: string;
  minute: number;
}
interface Cell {
  weight: number;
  sum: number;
}
type Means = Record<DayType, Map<number, number> | null>;

/** Profil aus Reihen der Historie (rein); `now` legt den heutigen Tag für die Gewichte fest */
export function buildLoadProfile(
  series: HistorySeries,
  timezone: string,
  now: number,
  options: LoadProfileOptions,
): LoadProfileTable {
  const clock = localClock(timezone);
  const sums = new ProfileSums(dayOf(now, timezone), options.halfLifeDays);
  for (const [ts, power] of quarterSums(series, keysOf(options))) sums.add(clock(ts), power);
  return new ProfileTable(clock, sums.means(options.splitWeekend === true), sums.daysWithData());
}

/**
 * Lädt und hält ein Profil. Neu geladen wird bei einem neuen Tag oder anderen Optionen bzw.
 * Zeitzone; nach einem Fehler (Log `warn`, der alte Stand bleibt) erst nach einer Stunde. Es läuft
 * höchstens eine Abfrage zur Zeit; `refresh` und `request` teilen sie.
 */
export class LoadProfile {
  private table: LoadProfileTable | null = null;
  private loaded: { key: string; day: string } | null = null;
  private pending: Promise<void> | null = null;
  private failure: { key: string; retryAt: number } | null = null;

  /** Eine Abfrage läuft */
  get loading(): boolean {
    return this.pending !== null;
  }

  /** Die letzte Abfrage ist fehlgeschlagen */
  get failed(): boolean {
    return this.failure !== null;
  }

  get daysWithData(): number {
    return this.table?.daysWithData ?? 0;
  }

  /** Ein Stand mit genau diesen Optionen und dieser Zeitzone ist da (auch vom Vortag) */
  ready(timezone: string, options: LoadProfileOptions): boolean {
    return this.table !== null && this.loaded?.key === optionsKey(timezone, options);
  }

  /** Erwartete Leistung [W] zur Zeit `ts`; ohne Stand 0 */
  powerAt(ts: number): number {
    return this.table?.powerAt(ts) ?? 0;
  }

  /** Lädt bei Bedarf und wartet darauf */
  async refresh(
    ctx: AddonContext,
    now: number,
    timezone: string,
    options: LoadProfileOptions,
  ): Promise<void> {
    await this.start({ ctx, now, timezone, options });
  }

  /** Startet das Laden bei Bedarf im Hintergrund und kehrt sofort zurück */
  request(ctx: AddonContext, now: number, timezone: string, options: LoadProfileOptions): void {
    // `start` fängt alle Fehler selbst (siehe `load`), das Promise wird nie abgelehnt
    void this.start({ ctx, now, timezone, options });
  }

  private start(at: LoadRequest): Promise<void> {
    if (this.pending) return this.pending;
    const key = optionsKey(at.timezone, at.options);
    const day = dayOf(at.now, at.timezone);
    if (this.loaded?.key === key && this.loaded.day === day) return Promise.resolve();
    if (this.failure?.key === key && at.now < this.failure.retryAt) return Promise.resolve();
    const pending = this.load(at, key, day).finally(() => {
      this.pending = null;
    });
    this.pending = pending;
    return pending;
  }

  private async load(at: LoadRequest, key: string, day: string): Promise<void> {
    const { ctx, now, timezone, options } = at;
    try {
      const series = await queryAll(ctx, rangeOf(day, timezone, options.days), keysOf(options));
      this.table = buildLoadProfile(series, timezone, now, options);
      this.loaded = { key, day };
      this.failure = null;
      ctx.logger.info("load profile loaded", {
        ...{ days: daysOf(options.days), daysWithData: this.table.daysWithData },
        ...{ keys: keysOf(options).length, weekend: options.splitWeekend === true },
      });
    } catch (err) {
      // Erwarteter Fehler (Core lehnt ab, Timeout): loggen, alten Stand behalten, später erneut
      this.failure = { key, retryAt: now + RETRY_MS };
      const error = err instanceof Error ? err.message : String(err);
      ctx.logger.warn("load profile not loaded", { error });
    }
  }
}

interface LoadRequest {
  ctx: AddonContext;
  now: number;
  timezone: string;
  options: LoadProfileOptions;
}

/** Schlüssel in Gruppen, deren kommagetrennte Liste höchstens `max` Zeichen lang ist */
export function keyGroups(keys: readonly string[], max = MAX_KEY_LIST): string[][] {
  const groups: string[][] = [];
  let group: string[] = [];
  for (const key of keys) {
    if (group.length > 0 && [...group, key].join(",").length > max) {
      groups.push(group);
      group = [];
    }
    group.push(key);
  }
  if (group.length > 0) groups.push(group);
  return groups;
}

/** Schlüssel je Abfrage: Länge der Liste und Größe der Antwort bleiben in ihren Grenzen */
function queryGroups(keys: readonly string[], { from, to }: { from: number; to: number }) {
  const size = Math.max(1, Math.floor(MAX_POINTS / Math.ceil((to - from) / QUARTER_MS)));
  const parts = Array.from({ length: Math.ceil(keys.length / size) }, (_, i) =>
    keys.slice(i * size, (i + 1) * size),
  );
  return parts.flatMap((part) => keyGroups(part));
}

/** Alle Schlüssel in Abfragen nacheinander, die Reihen zusammengefügt */
async function queryAll(
  ctx: AddonContext,
  range: { from: number; to: number },
  keys: readonly string[],
): Promise<HistorySeries> {
  const series: HistorySeries["series"] = [];
  for (const group of queryGroups(keys, range)) {
    const query = { key: group.join(","), ...range, resolution: "15m" as const };
    series.push(...(await ctx.history.query(query)).series);
  }
  return { resolution: "15m", series };
}

/** Ganze Tage vor heute: `startOfDay(heute − days)` bis `startOfDay(heute)` */
function rangeOf(today: string, timezone: string, days: number): { from: number; to: number } {
  return {
    from: startOfDay(addDays(today, -daysOf(days)), timezone),
    to: startOfDay(today, timezone),
  };
}

function daysOf(days: number): number {
  return Math.min(LOAD_PROFILE_MAX_DAYS, Math.max(1, Math.round(days)));
}

function keysOf(options: LoadProfileOptions): readonly string[] {
  return options.keys && options.keys.length > 0 ? options.keys : DEFAULT_KEYS;
}

function optionsKey(timezone: string, options: LoadProfileOptions): string {
  const { halfLifeDays = null, splitWeekend = false } = options;
  return JSON.stringify([
    timezone,
    daysOf(options.days),
    halfLifeDays,
    splitWeekend,
    keysOf(options),
  ]);
}

/** Summe der Reihen je Viertelstunde; nur mit Wert der ersten Reihe, fehlende übrige zählen 0 */
function quarterSums(series: HistorySeries, keys: readonly string[]): Map<number, number> {
  const [base, ...rest] = keys;
  const sums = new Map<number, number>();
  for (const point of pointsOf(series, base)) {
    if (point.avg !== null) sums.set(point.ts, point.avg);
  }
  for (const point of rest.flatMap((key) => pointsOf(series, key))) {
    const sum = sums.get(point.ts);
    if (sum !== undefined && point.avg !== null) sums.set(point.ts, sum + point.avg);
  }
  return sums;
}

function pointsOf(series: HistorySeries, key: string | undefined): SeriesPoint[] {
  return series.series.filter((entry) => entry.key === key).flatMap((entry) => entry.points);
}

/**
 * Tag und Ortsminute zu einem Zeitpunkt. `Intl` läuft nur einmal je UTC-Stunde (Cache); Minuten
 * innerhalb der Stunde und ein Tageswechsel darin (Zonen mit halber Stunde) werden gerechnet.
 * Zeitwechsel liegen auf vollen UTC-Stunden.
 */
function localClock(timezone: string): (ts: number) => LocalTime {
  const hours = new Map<number, LocalTime>();
  return (ts) => {
    const hour = Math.floor(ts / HOUR_MS) * HOUR_MS;
    let start = hours.get(hour);
    if (!start) {
      if (hours.size > 10_000) hours.clear();
      const minute = parseTimeOfDay(timeOfDay(hour, timezone)) ?? 0;
      start = { day: dayOf(hour, timezone), minute };
      hours.set(hour, start);
    }
    const minute = start.minute + Math.floor((ts - hour) / MINUTE_MS);
    if (minute < DAY_MINUTES) return { day: start.day, minute };
    return { day: addDays(start.day, 1), minute: minute - DAY_MINUTES };
  };
}

function dayTypeOf(day: string): "weekday" | "weekend" {
  return weekday(day) >= 5 ? "weekend" : "weekday";
}

function quarterOf(minute: number): number {
  return minute - (minute % 15);
}

/** Kalendertage zwischen zwei Tagen `YYYY-MM-DD` */
function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (24 * HOUR_MS);
}

/** Gewichtete Summen je Tagestyp und Viertelstunde des Tages */
class ProfileSums {
  private readonly cells: Record<DayType, Map<number, Cell>> = {
    ...{ all: new Map(), weekday: new Map(), weekend: new Map() },
  };
  /** Viertelstunden mit Wert je Tag */
  private readonly quarters = new Map<string, number>();

  constructor(
    private readonly today: string,
    private readonly halfLifeDays: number | undefined,
  ) {}

  add(time: LocalTime, power: number): void {
    const weight = this.weightOf(time.day);
    const quarter = quarterOf(time.minute);
    addTo(this.cells.all, quarter, weight, power);
    addTo(this.cells[dayTypeOf(time.day)], quarter, weight, power);
    this.quarters.set(time.day, (this.quarters.get(time.day) ?? 0) + 1);
  }

  daysWithData(): number {
    return this.fullDays().length;
  }

  /** Mittelwerte; ein Tagestyp mit weniger als 2 Tagen mit Werten fällt weg (dann gilt `all`) */
  means(split: boolean): Means {
    const days = this.fullDays();
    const typed = (type: "weekday" | "weekend") => {
      const count = days.filter((day) => dayTypeOf(day) === type).length;
      return split && count >= MIN_DAYS_PER_TYPE ? meansOf(this.cells[type]) : null;
    };
    return { all: meansOf(this.cells.all), weekday: typed("weekday"), weekend: typed("weekend") };
  }

  private fullDays(): string[] {
    return [...this.quarters].filter(([, n]) => n >= QUARTERS_FOR_DAY).map(([day]) => day);
  }

  private weightOf(day: string): number {
    if (!this.halfLifeDays || this.halfLifeDays <= 0) return 1;
    return 0.5 ** (daysBetween(day, this.today) / this.halfLifeDays);
  }
}

function addTo(cells: Map<number, Cell>, quarter: number, weight: number, power: number): void {
  const cell = cells.get(quarter) ?? { weight: 0, sum: 0 };
  cell.weight += weight;
  cell.sum += weight * power;
  cells.set(quarter, cell);
}

function meansOf(cells: Map<number, Cell>): Map<number, number> {
  return new Map([...cells].map(([quarter, cell]) => [quarter, cell.sum / cell.weight]));
}

class ProfileTable implements LoadProfileTable {
  constructor(
    private readonly clock: (ts: number) => LocalTime,
    private readonly means: Means,
    readonly daysWithData: number,
  ) {}

  powerAt(ts: number): number {
    const { day, minute } = this.clock(ts);
    const quarter = quarterOf(minute);
    return this.means[dayTypeOf(day)]?.get(quarter) ?? this.means.all?.get(quarter) ?? 0;
  }
}
