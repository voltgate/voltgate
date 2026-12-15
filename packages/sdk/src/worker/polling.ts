// Abfrage eines Geräts im festen Takt: nie zwei Abfragen gleichzeitig, Erreichbarkeit melden
import { errorMessage } from "../internal/errors.js";
import type { TimerHandle } from "../clock.js";
import type { DeviceContext, DeviceHandle } from "../worker.js";

export interface Polling {
  /** Fragt sofort ab (z. B. nach einem Befehl); wartet auf eine laufende Abfrage */
  now(): Promise<void>;
  stop(): void;
}

/**
 * Ruft `poll` sofort und danach alle `intervalMs` (Uhr-Zeit) auf. Wirft `poll`, meldet das Gerät
 * `error` mit der Fehlermeldung und loggt den Wechsel einmal; der nächste Erfolg meldet `ok`.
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
  private failing = false;

  constructor(
    private readonly ctx: DeviceContext,
    intervalMs: number,
    private readonly poll: () => Promise<void>,
  ) {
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
    try {
      await this.poll();
      if (this.failing) this.ctx.logger.info("device reachable again");
      this.failing = false;
      this.ctx.status("ok");
    } catch (err) {
      const message = errorMessage(err);
      if (!this.failing) this.ctx.logger.warn("device poll failed", { error: message });
      this.failing = true;
      this.ctx.status("error", message.slice(0, 500));
    }
  }
}
