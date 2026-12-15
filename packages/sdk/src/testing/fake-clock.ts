// Steuerbare Uhr für Tests: Zeit läuft nur über `advance`, Timer feuern in zeitlicher Reihenfolge
import type { Clock, TimerHandle } from "../clock.js";

interface Timer {
  id: number;
  due: number;
  interval?: number;
  fn: () => void;
}

export class FakeClock implements Clock {
  readonly timeScale = 1;
  private current: number;
  private timers: Timer[] = [];
  private nextId = 1;

  /** `start`: Startzeit in ms seit Epoche (Standard 2026-01-01T00:00:00Z) */
  constructor(start = Date.UTC(2026, 0, 1)) {
    this.current = start;
  }

  now(): number {
    return this.current;
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    return this.schedule(fn, ms);
  }

  setInterval(fn: () => void, ms: number): TimerHandle {
    return this.schedule(fn, ms, Math.max(1, ms));
  }

  /** Anzahl offener Timer */
  get pending(): number {
    return this.timers.length;
  }

  /** Stellt die Uhr um `ms` vor und ruft alle fälligen Timer synchron auf */
  advance(ms: number): void {
    const target = this.current + ms;
    for (let timer = this.nextDue(target); timer; timer = this.nextDue(target)) {
      this.current = timer.due;
      this.fire(timer);
    }
    this.current = target;
  }

  /** Wie `advance`, wartet aber nach jedem Timer auf offene Promises (für async Abläufe) */
  async advanceAsync(ms: number): Promise<void> {
    const target = this.current + ms;
    await flushPromises();
    for (let timer = this.nextDue(target); timer; timer = this.nextDue(target)) {
      this.current = timer.due;
      this.fire(timer);
      await flushPromises();
    }
    this.current = target;
  }

  private schedule(fn: () => void, ms: number, interval?: number): TimerHandle {
    const timer: Timer = { id: this.nextId++, due: this.current + Math.max(0, ms), interval, fn };
    this.timers.push(timer);
    return { cancel: () => this.remove(timer) };
  }

  private nextDue(target: number): Timer | undefined {
    let next: Timer | undefined;
    for (const timer of this.timers) {
      if (timer.due > target) continue;
      if (!next || timer.due < next.due || (timer.due === next.due && timer.id < next.id)) {
        next = timer;
      }
    }
    return next;
  }

  private fire(timer: Timer): void {
    if (timer.interval === undefined) this.remove(timer);
    else timer.due += timer.interval;
    timer.fn();
  }

  private remove(timer: Timer): void {
    this.timers = this.timers.filter((t) => t !== timer);
  }
}

/** Lässt laufende Promise-Ketten abarbeiten */
export async function flushPromises(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}
