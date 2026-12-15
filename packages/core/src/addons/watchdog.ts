// Watchdog der Addons: Heartbeat (ping/pong) und Backoff für Neustarts
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { realFloor } from "@voltgate/sdk/internal";

export interface WatchdogTiming {
  /** Abstand der Pings */
  heartbeatMs: number;
  /** Ausbleibende Antworten bis zum Beenden */
  maxMissed: number;
  /** Zeit bis `ready` nach dem Start */
  startTimeoutMs: number;
  backoffInitialMs: number;
  backoffMaxMs: number;
  /** Stabile Laufzeit, nach der der Backoff zurückgesetzt wird */
  stableMs: number;
}

export const DEFAULT_TIMING: WatchdogTiming = {
  heartbeatMs: 5_000,
  maxMissed: 3,
  startTimeoutMs: 30_000,
  backoffInitialMs: 1_000,
  backoffMaxMs: 5 * 60_000,
  stableMs: 10 * 60_000,
};

/** Im Zeitraffer: Heartbeat mindestens 500 ms und Start mindestens 10 s echte Zeit */
export function realTiming(clock: Clock, timing: WatchdogTiming): WatchdogTiming {
  return {
    ...timing,
    heartbeatMs: realFloor(clock, timing.heartbeatMs, 500),
    startTimeoutMs: realFloor(clock, timing.startTimeoutMs, 10_000),
  };
}

/** Sendet alle `heartbeatMs` ein `ping`; nach `maxMissed` fehlenden `pong` → `onUnresponsive` */
export class Heartbeat {
  private missed = 0;
  private seq = 0;
  private timer: TimerHandle | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly timing: Pick<WatchdogTiming, "heartbeatMs" | "maxMissed">,
    private readonly ping: (seq: number) => void,
    private readonly onUnresponsive: (missed: number) => void,
  ) {}

  start(): void {
    this.timer ??= this.clock.setInterval(() => this.tick(), this.timing.heartbeatMs);
  }

  pong(): void {
    this.missed = 0;
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  private tick(): void {
    if (this.missed >= this.timing.maxMissed) {
      this.stop();
      this.onUnresponsive(this.missed);
      return;
    }
    this.missed++;
    this.ping(++this.seq);
  }
}

/** Wartezeiten 1 s, 2 s, 4 s … bis `max` */
export class Backoff {
  private attempts = 0;

  constructor(
    private readonly initialMs: number,
    private readonly maxMs: number,
  ) {}

  next(): number {
    const delay = Math.min(this.initialMs * 2 ** this.attempts, this.maxMs);
    this.attempts++;
    return delay;
  }

  reset(): void {
    this.attempts = 0;
  }
}
