// Historie: nimmt nach jedem Regelzyklus die Anlagenwerte auf (RAM 24 h, Aggregation, Sitzungen),
// schreibt sie über den Writer nach history.db und beantwortet die Abfragen der API
import type { Clock } from "@voltgate/sdk";
import type {
  ConsumerSession,
  ConsumerStatus,
  EnergyQuery,
  EnergyReport,
  FeedInRate,
  HistoryLive,
  HistoryLiveQuery,
  HistorySeries,
  SessionList,
  SessionQuery,
  SeriesQuery,
  HistoryImport,
  HistoryImportResult,
} from "@voltgate/sdk/schema";
import { randomUUID } from "node:crypto";
import type { ControlService } from "../control/service.js";
import type { Database } from "../db/database.js";
import type { DeviceManager } from "../devices/device-manager.js";
import type { CoreLogger } from "../logger.js";
import type { SystemSettingsService } from "../settings/system-settings.js";
import type { SiteService } from "../site/service.js";
import { Aggregator } from "./aggregate.js";
import { seriesCsv, sessionsCsv } from "./csv.js";
import { energyReport } from "./energy.js";
import { HistoryRepo } from "./history-repo.js";
import { importHistory } from "./import.js";
import { RingBuffer } from "./ring-buffer.js";
import { GRID_KEY, gridShareOf, sampleOf, tariffAt } from "./sample.js";
import { seriesOf, PendingSource } from "./series.js";
import {
  sessionFigures,
  SessionTracker,
  type SessionListener,
  type SessionInput,
  type SessionRecord,
} from "./sessions.js";
import { dayOf } from "./time.js";
import { HistoryWriter } from "./writer.js";

export interface HistoryServiceOptions {
  db: Database;
  site: SiteService;
  control: ControlService;
  devices: DeviceManager;
  system: SystemSettingsService;
  /** Vergütung für Einspeisung am Netzanschluss, für den Erlös im Bericht */
  feedIn: () => FeedInRate[];
  clock: Clock;
  logger: CoreLogger;
  /** Beginn und Ende von Sitzungen (für Ereignisse) */
  onSession?: SessionListener;
}

/** Zustand eines Verbrauchers für Sitzungen: Wallbox angesteckt, Schaltgerät eingeschaltet */
const PLUGGED = new Set(["connected", "charging", "complete"]);

export class HistoryService {
  readonly repo: HistoryRepo;
  private readonly ring = new RingBuffer();
  private readonly aggregator: Aggregator;
  private readonly sessions: SessionTracker;
  private readonly writer: HistoryWriter;
  private readonly source: PendingSource;
  private unsubscribe: (() => void)[] = [];

  constructor(private readonly opts: HistoryServiceOptions) {
    this.repo = new HistoryRepo(opts.db);
    this.sessions = new SessionTracker(() => randomUUID(), opts.onSession);
    const timezone = () => opts.system.timezone();
    // Nach einem Neustart zählen Tag, Viertelstunde und Minute mit den gespeicherten Werten weiter
    this.aggregator = new Aggregator(timezone, this.repo);
    this.source = new PendingSource(this.repo, this.aggregator);
    this.writer = new HistoryWriter({
      ...{ db: opts.db, repo: this.repo, aggregator: this.aggregator, sessions: this.sessions },
      ...{ clock: opts.clock, logger: opts.logger, timezone },
      interval: () => opts.system.get().historyFlushInterval,
      retentionDays: () => opts.system.get().retention1m,
    });
  }

  /** RPC `history.import` eines Addons (die Berechtigung prüft `AddonAccessService`) */
  import(addon: string, batch: HistoryImport): HistoryImportResult {
    const consumers = new Map(this.opts.control.consumers().consumers.map((c) => [c.id, c]));
    const site = { consumers, timezone: this.opts.system.timezone() };
    // Auch gerade beendete Sitzungen und der laufende Tag zählen als aufgezeichnet
    this.writer.flush();
    const { result, overlapping, completed } = importHistory(this.repo, addon, batch, site);
    this.aggregator.continueDays(completed);
    if (overlapping > 0)
      this.opts.logger.debug("history import sessions skipped", { addon, overlapping });
    if (completed.length > 0)
      this.opts.logger.debug("history import days completed", { addon, days: completed.length });
    this.opts.logger.debug("history imported", { addon, ...result.written });
    return result;
  }

  /** Offene Sitzungen vom letzten Lauf schließen, Zyklen verfolgen, Writer starten */
  start(): void {
    const closed = this.repo.closeOpenSessions();
    if (closed > 0) this.opts.logger.info("history sessions closed after restart", { closed });
    this.unsubscribe = [
      this.opts.control.onCycle(() => this.sample()),
      this.opts.system.onChange(() => this.writer.start()),
    ];
    this.writer.start();
  }

  /** Beim Herunterfahren: alles Offene schreiben */
  stop(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    this.writer.stop();
  }

  /** Werte eines Zyklus aufnehmen (öffentlich für Tests) */
  sample(): void {
    const ts = this.opts.clock.now();
    const values = sampleOf(this.opts.site.live());
    const { price } = this.tariff(ts);
    for (const [key, value] of values) {
      this.ring.add(key, ts, value);
      this.aggregator.add(key, ts, value, key === GRID_KEY ? price : null);
    }
    this.sessions.update(this.sessionInputs(), { ts, gridShare: gridShareOf(values), price });
  }

  /** Alles Offene sofort schreiben (Tests, Snapshot) */
  flush(): number {
    return this.writer.flush();
  }

  live(query: HistoryLiveQuery): HistoryLive {
    return {
      series: keysOf(query.key).map((key) => ({ key, points: this.ring.since(key, query.since) })),
    };
  }

  series(query: SeriesQuery): HistorySeries {
    const keys = keysOf(query.key);
    return seriesOf(query, keys, this.source, this.opts.system.timezone());
  }

  energy(query: EnergyQuery): EnergyReport {
    const timezone = this.opts.system.timezone();
    const date = query.date ?? dayOf(this.opts.clock.now(), timezone);
    const { currency } = this.tariff(this.opts.clock.now());
    const request = { period: query.period, date, timezone, currency, feedIn: this.opts.feedIn() };
    return energyReport(request, this.source);
  }

  /** Gespeicherte und laufende Sitzungen, neueste zuerst */
  sessionList(query: SessionQuery): SessionList {
    const now = this.opts.clock.now();
    const stored = this.repo.sessions(query);
    const open = this.sessions.current().filter((record) => matches(record, query));
    const ids = new Set(open.map((record) => record.id));
    const all = [...open, ...stored.filter((record) => !ids.has(record.id))];
    const sessions = all.sort((a, b) => b.start - a.start).map((record) => toSession(record, now));
    return { currency: this.tariff(now).currency, sessions };
  }

  /** CSV der Messreihen mit Dateinamen nach dem Tag des Beginns */
  seriesCsv(query: SeriesQuery): { csv: string; day: string } {
    const timezone = this.opts.system.timezone();
    return { csv: seriesCsv(this.series(query), timezone), day: dayOf(query.from, timezone) };
  }

  sessionsCsv(query: SessionQuery): string {
    const list = this.sessionList(query);
    return sessionsCsv(list.sessions, this.opts.system.timezone(), list.currency);
  }

  private tariff(ts: number) {
    const entries = this.opts.devices.datapoints.entries({ capability: "tariff.prices@1" });
    return tariffAt(entries, ts);
  }

  /** Schaltgeräte und Wallboxen mit Zustand aus den Datenpunkten (auch im dry-run echt) */
  private sessionInputs(): SessionInput[] {
    return this.opts.control
      .consumers()
      .consumers.filter((consumer) => consumer.kind !== "meter" && consumer.device !== null)
      .map((consumer) => ({
        ...{ consumer: consumer.id, name: consumer.name, kind: consumer.kind },
        ...{ active: this.isActive(consumer), power: consumer.power },
      }));
  }

  private isActive(consumer: ConsumerStatus): boolean {
    const device = consumer.device ?? "";
    const datapoints = this.opts.devices.datapoints;
    if (consumer.kind === "charger") {
      const status = datapoints.values(device, "charger@1").status;
      return typeof status === "string" && PLUGGED.has(status);
    }
    return datapoints.values(device, "switch@1").on === true;
  }
}

function keysOf(list: string): string[] {
  return [
    ...new Set(
      list
        .split(",")
        .map((key) => key.trim())
        .filter((key) => key !== ""),
    ),
  ];
}

function matches(record: SessionRecord, query: SessionQuery): boolean {
  if (query.consumer !== undefined && record.consumer !== query.consumer) return false;
  if (query.from !== undefined && record.start < query.from) return false;
  return query.to === undefined || record.start < query.to;
}

function toSession(record: SessionRecord, now: number): ConsumerSession {
  const { id, consumer, name, kind, start, end, cost } = record;
  const energy = Math.round(record.energy * 10) / 10;
  return { id, consumer, name, kind, start, end, energy, cost, ...sessionFigures(record, now) };
}
