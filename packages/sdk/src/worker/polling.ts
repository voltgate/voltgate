// Abfrage eines Geräts im festen Takt: nie zwei Abfragen gleichzeitig, Erreichbarkeit melden
import { errorMessage } from "../internal/errors.js";
import type { TimerHandle } from "../clock.js";
import type { Logger } from "../logger.js";
import type { DeviceContext, DeviceHandle } from "../worker.js";
import { failureLog, type FailureLog } from "./failure-log.js";
import { isDebugEnabled } from "./log-state.js";

export interface Polling {
  /** Fragt sofort ab (z. B. nach einem Befehl); wartet auf eine laufende Abfrage */
  now(): Promise<void>;
  stop(): void;
}

/**
 * Ruft `poll` sofort und danach alle `intervalMs` (Uhr-Zeit) auf. Wirft `poll`, meldet das Gerät
 * `error` mit der Fehlermeldung und loggt den Beginn als `warn` (Folgefehler mit anderer Meldung als
 * `debug`); der nächste Erfolg meldet `ok` und loggt das Ende mit der Zahl der Fehlschläge. Abfragen,
 * die länger als `intervalMs` dauern, stehen bei Beginn und Ende als `debug` im Log.
 */
export function startPolling(
  ctx: DeviceContext,
  intervalMs: number,
  poll: () => Promise<void>,
): Polling {
  return new Poller(ctx, intervalMs, poll);
}

/** Befehle und „Verbindung testen“ eines abgefragten Geräts; `refresh` fragt sofort ab */
export type PolledExtras = (refresh: () => Promise<void>) => Pick<DeviceHandle, "command" | "test">;

/**
 * Handle eines Geräts, das im festen Takt abgefragt wird: `start` beginnt mit `startPolling`,
 * `stop` beendet es. `extras` ergänzt Befehle (danach `refresh`, damit die Bestätigung schnell
 * kommt) und den Verbindungstest.
 */
export function polledDevice(
  ctx: DeviceContext,
  intervalMs: number,
  poll: () => Promise<void>,
  extras: PolledExtras = () => ({}),
): DeviceHandle {
  let polling: Polling | null = null;
  const refresh = async () => {
    await polling?.now();
  };
  return {
    start: () => void (polling = startPolling(ctx, intervalMs, poll)),
    stop: () => {
      polling?.stop();
      polling = null;
    },
    ...extras(refresh),
  };
}

class Poller implements Polling {
  private running: Promise<void> | null = null;
  private timer: TimerHandle | null;
  private readonly failures: FailureLog;
  private readonly slow: SlowWatch;

  constructor(
    private readonly ctx: DeviceContext,
    intervalMs: number,
    private readonly poll: () => Promise<void>,
  ) {
    this.failures = failureLog(ctx.logger, "device poll failed", "device reachable again");
    this.slow = new SlowWatch(ctx.logger, intervalMs);
    this.timer = ctx.clock.setInterval(() => void this.now(), intervalMs);
    void this.now();
  }

  now(): Promise<void> {
    this.running ??= this.attempt().finally(() => (this.running = null));
    return this.running;
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  /** Fehlergrenze jeder Abfrage */
  private async attempt(): Promise<void> {
    const started = this.ctx.clock.now();
    try {
      await this.poll();
      this.failures.recovered();
      this.ctx.status("ok");
    } catch (err) {
      const message = errorMessage(err);
      this.failures.failed(message);
      this.ctx.status("error", message.slice(0, 500));
    } finally {
      this.slow.observe(this.ctx.clock.now() - started);
    }
  }
}

/** Beginn und Ende langsamer Abfragen (länger als der Takt), beide als `debug` */
class SlowWatch {
  /** Zahl der langsamen Abfragen in Folge, seit `device poll slow` */
  private slow = 0;

  constructor(
    private readonly logger: Logger,
    private readonly intervalMs: number,
  ) {}

  observe(ms: number): void {
    if (ms <= this.intervalMs) {
      if (this.slow > 0) this.logger.debug("device poll on time", { slow: this.slow });
      this.slow = 0;
      return;
    }
    // Ohne debug nichts merken: nach dem Umschalten erscheint die nächste langsame Abfrage
    if (this.slow === 0 && !isDebugEnabled(this.logger)) return;
    this.slow += 1;
    if (this.slow === 1) this.logger.debug("device poll slow", { ms, intervalMs: this.intervalMs });
  }
}
