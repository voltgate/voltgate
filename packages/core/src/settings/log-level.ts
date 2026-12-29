// Log-Level zur Laufzeit (→ ADR-038): „Info“ oder „Debug“ für 24 h, 7 Tage bzw. dauerhaft, gespeichert
// unter `diagnostics.logLevel` (nicht `system.`, damit es nicht über ein Backup auf eine andere Anlage
// wandert). `logLevel` aus config.json bzw. `--log-level` ist die Untergrenze: Steht dort `debug`,
// bleibt es wirksam (`forced`), eine Auswahl wird gespeichert und wirkt erst ohne die Untergrenze.
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { HttpError, type Listeners } from "@voltgate/sdk/internal";
import type { LogLevelBody, LogLevelStatus } from "@voltgate/sdk/schema";
import type { SettingsRepo } from "../db/settings-repo.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger, CoreLogLevel } from "../logger.js";

export const LOG_LEVEL_KEY = "diagnostics.logLevel";

const HOUR_MS = 3_600_000;
const DURATION_MS: Record<"24h" | "7d", number> = { "24h": 24 * HOUR_MS, "7d": 7 * 24 * HOUR_MS };

/** Gespeicherte Auswahl; `until` = Ende von debug, `null` bei info bzw. „dauerhaft“ */
export interface StoredLogLevel {
  level: CoreLogLevel;
  until: number | null;
  duration?: LogLevelBody["duration"];
}

const INFO: StoredLogLevel = { level: "info", until: null };

export interface LogLevelOptions {
  settings: SettingsRepo;
  clock: Clock;
  logger: CoreLogger;
  /** Untergrenze aus config.json bzw. `--log-level` */
  floor: CoreLogLevel;
  /** Das Journal lässt sich herunterladen */
  journal: boolean;
}

export class LogLevelService {
  private readonly listeners: Listeners<CoreLogLevel>;
  private current: CoreLogLevel;
  private timer: TimerHandle | null = null;

  constructor(private readonly opts: LogLevelOptions) {
    this.current = this.level();
    this.listeners = listenersOf(opts.logger, "log level");
  }

  /** Wirksamer Level; ein abgelaufenes debug gilt schon vor `start` als info */
  level(): CoreLogLevel {
    return this.opts.floor === "debug" || this.storedDebug() ? "debug" : "info";
  }

  status(): LogLevelStatus {
    const forced = this.opts.floor === "debug";
    const chosen = !forced && this.storedDebug() ? this.stored() : INFO;
    const duration = chosen.level === "debug" ? (chosen.duration ?? null) : null;
    return {
      level: this.level(),
      until: chosen.until,
      duration,
      forced,
      journal: this.opts.journal,
    };
  }

  /** Speichert (auch bei `forced`) und wendet an; debug ohne Dauer: 422 `log-duration-required` */
  set(body: LogLevelBody, by?: string): LogLevelStatus {
    if (body.level === "debug" && body.duration === undefined)
      throw new HttpError(422, "log-duration-required", "debug needs a duration");
    const until = body.level === "debug" ? untilOf(body.duration, this.opts.clock.now()) : null;
    const duration = body.level === "debug" ? body.duration : undefined;
    const stored: StoredLogLevel = { level: body.level, until, duration };
    this.opts.settings.set(LOG_LEVEL_KEY, stored);
    this.opts.logger.info("log level changed", { level: body.level, until: iso(until), by });
    this.schedule();
    this.apply();
    return this.status();
  }

  /** Listener nur bei einer Änderung des wirksamen Levels */
  onChange(listener: (level: CoreLogLevel) => void): () => void {
    return this.listeners.add(listener);
  }

  /** Abgelaufenen Wert zurücksetzen (mit Logzeile), Ablauf planen */
  start(): void {
    this.expire();
    this.schedule();
    this.apply();
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  private stored(): StoredLogLevel {
    return this.opts.settings.get<StoredLogLevel>(LOG_LEVEL_KEY, INFO);
  }

  /** Gespeichertes debug, dessen Ende noch nicht erreicht ist */
  private storedDebug(): boolean {
    const { level, until } = this.stored();
    return level === "debug" && (until === null || until > this.opts.clock.now());
  }

  /** debug mit erreichtem Ende → info, mit Logzeile */
  private expire(): void {
    const { level } = this.stored();
    if (level !== "debug" || this.storedDebug()) return;
    this.opts.settings.set(LOG_LEVEL_KEY, INFO);
    this.opts.logger.info("log level expired", { level: "info" });
  }

  private schedule(): void {
    this.stop();
    const { level, until } = this.stored();
    if (level !== "debug" || until === null) return;
    const ms = Math.max(0, until - this.opts.clock.now());
    this.timer = this.opts.clock.setTimeout(() => this.onExpiry(), ms);
  }

  private onExpiry(): void {
    this.timer = null;
    this.expire();
    this.apply();
  }

  private apply(): void {
    const level = this.level();
    if (level === this.current) return;
    this.current = level;
    this.listeners.notify(level);
  }
}

function untilOf(duration: LogLevelBody["duration"], now: number): number | null {
  return duration === "24h" || duration === "7d" ? now + DURATION_MS[duration] : null;
}

const iso = (ts: number | null) => (ts === null ? undefined : new Date(ts).toISOString());
