// Schreibt die Historie SD-schonend: alle `historyFlushInterval` in einer Transaktion und beim
// Herunterfahren; einmal pro Tag löscht die Aufbewahrung alte 1-Minuten-Werte
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import { transaction, type Database } from "../db/database.js";
import type { CoreLogger } from "../logger.js";
import { mergeRows, type Aggregator } from "./aggregate.js";
import type { HistoryRepo } from "./history-repo.js";
import type { SessionTracker } from "./sessions.js";
import { dayOf } from "./time.js";

const DAY_MS = 24 * 3_600_000;

export interface WriterOptions {
  db: Database;
  repo: HistoryRepo;
  aggregator: Aggregator;
  sessions: SessionTracker;
  clock: Clock;
  logger: CoreLogger;
  /** Schreibintervall [s] */
  interval: () => number;
  /** Aufbewahrung der 1-Minuten-Werte [Tage] */
  retentionDays: () => number;
  timezone: () => string;
}

export class HistoryWriter {
  private timer: TimerHandle | null = null;
  private cleanedDay: string | null = null;

  constructor(private readonly opts: WriterOptions) {}

  /** Startet (bzw. nach einer Änderung des Intervalls neu) */
  start(): void {
    this.timer?.cancel();
    this.timer = this.opts.clock.setInterval(() => this.tick(), this.opts.interval() * 1000);
  }

  /** Beim Herunterfahren: Timer beenden und alles Offene schreiben */
  stop(): void {
    this.timer?.cancel();
    this.timer = null;
    this.flush();
  }

  /** Abgeschlossene und offene Intervalle sowie Sitzungen in einer Transaktion */
  flush(): number {
    const { aggregator, sessions, repo, db } = this.opts;
    const rows = mergeRows(aggregator.drain(), aggregator.pending());
    const records = sessions.drain();
    const written = transaction(db, () => repo.write(rows, records));
    this.opts.logger.debug("history flushed", { rows: written });
    return written;
  }

  private tick(): void {
    try {
      this.flush();
      this.cleanup();
    } catch (err) {
      // Der Timer ist die Grenze: Fehler loggen, im nächsten Intervall erneut versuchen
      this.opts.logger.error("history flush failed", { error: errorMessage(err) });
    }
  }

  /** Einmal pro Tag (in der Zeitzone des Systems) */
  private cleanup(): void {
    const now = this.opts.clock.now();
    const today = dayOf(now, this.opts.timezone());
    if (today === this.cleanedDay) return;
    this.cleanedDay = today;
    const deleted = this.opts.repo.deleteMinutesBefore(now - this.opts.retentionDays() * DAY_MS);
    if (deleted > 0) this.opts.logger.info("history retention", { deleted, table: "series_1m" });
  }
}
