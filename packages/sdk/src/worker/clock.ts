// Uhr im Addon: folgt der Core-Uhr (`init`, `clock.sync`) inkl. Zeitraffer; einzige Stelle mit Timern
import type { Clock, TimerHandle } from "../clock.js";

/** Uhr der Laufzeit: folgt der Core-Uhr über `sync` */
export interface RuntimeClock extends Clock {
  sync(now: number, timeScale: number): void;
}

export class WorkerClock implements RuntimeClock {
  private coreBase = Date.now();
  private monoBase = performance.now();
  private scale = 1;

  get timeScale(): number {
    return this.scale;
  }

  /** Übernimmt Zeit und Zeitraffer des Cores */
  sync(now: number, timeScale: number): void {
    this.coreBase = now;
    this.monoBase = performance.now();
    this.scale = timeScale > 0 ? timeScale : 1;
  }

  now(): number {
    return this.coreBase + (performance.now() - this.monoBase) * this.scale;
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    const timer = setTimeout(fn, ms / this.scale);
    return { cancel: () => clearTimeout(timer) };
  }

  setInterval(fn: () => void, ms: number): TimerHandle {
    const timer = setInterval(fn, Math.max(1, ms / this.scale));
    return { cancel: () => clearInterval(timer) };
  }
}
