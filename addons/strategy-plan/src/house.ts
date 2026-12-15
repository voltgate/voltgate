// Mittlerer Hausverbrauch je Viertelstunde des Tages aus den letzten 7 Tagen (`home.power`, 15 min),
// einmal am Tag über `ctx.history.query` geladen; nach einem Fehler erneut nach einer Stunde
import {
  addDays,
  dayOf,
  parseTimeOfDay,
  startOfDay,
  timeOfDay,
  type AddonContext,
  type HistorySeries,
} from "@voltgate/sdk/worker";

const DAYS = 7;
const RETRY_MS = 3_600_000;

/** Minute der Viertelstunde des Tages (0, 15, …, 1425) in der Zeitzone */
function quarterOfDay(ts: number, timezone: string): number {
  const minutes = parseTimeOfDay(timeOfDay(ts, timezone)) ?? 0;
  return minutes - (minutes % 15);
}

/** Mittelwert je Viertelstunde des Tages über alle Punkte mit Wert */
export function profileOf(series: HistorySeries, timezone: string): Map<number, number> {
  const sums = new Map<number, { sum: number; count: number }>();
  for (const point of series.series[0]?.points ?? []) {
    if (point.avg === null) continue;
    const quarter = quarterOfDay(point.ts, timezone);
    const entry = sums.get(quarter) ?? { sum: 0, count: 0 };
    entry.sum += point.avg;
    entry.count += 1;
    sums.set(quarter, entry);
  }
  return new Map([...sums].map(([quarter, { sum, count }]) => [quarter, sum / count]));
}

export class HouseProfile {
  private profile = new Map<number, number>();
  private timezone = "UTC";
  private loadedDay: string | null = null;
  private retryAt = 0;

  /** Lädt das Profil, wenn ein neuer Tag begonnen hat; Fehler loggt das Addon und es bleibt beim alten */
  async refresh(ctx: AddonContext, now: number, timezone: string): Promise<void> {
    const today = dayOf(now, timezone);
    if (this.loadedDay === today || now < this.retryAt) return;
    try {
      const to = startOfDay(today, timezone);
      const from = startOfDay(addDays(today, -DAYS), timezone);
      const query = { key: "home.power", from, to, resolution: "15m" as const };
      this.profile = profileOf(await ctx.history.query(query), timezone);
      this.timezone = timezone;
      this.loadedDay = today;
    } catch (err) {
      this.retryAt = now + RETRY_MS;
      const error = err instanceof Error ? err.message : String(err);
      ctx.logger.warn("house profile not loaded", { error });
    }
  }

  /** Erwarteter Hausverbrauch [W] zur Zeit `ts`; ohne Historie 0 */
  powerAt(ts: number): number {
    return this.profile.get(quarterOfDay(ts, this.timezone)) ?? 0;
  }
}
