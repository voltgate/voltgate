// Takt der Simulation: Schritt des Anlagenmodells, danach melden alle Geräte ihre Werte
import type { Clock, TimerHandle } from "@voltgate/sdk/worker";
import { Plant, type Member } from "./model.js";
import type { Weather } from "./profiles.js";

/** Fehlermodus eines Geräts: `stale` meldet nichts, `timeout` nur den Fehler */
export type Fault = "none" | "stale" | "timeout";
export const FAULTS: readonly Fault[] = ["none", "stale", "timeout"];

export class Simulation {
  readonly plant = new Plant();
  /** Fehlermodus zur Laufzeit (Szenario-Schritt über die Route), vor dem der Config */
  readonly faults = new Map<string, Fault>();
  private readonly publishers = new Map<string, () => void>();
  private timer: TimerHandle | null = null;
  private last: number;

  constructor(private readonly clock: Clock) {
    this.last = clock.now();
  }

  /** Wetter und Takt (Sekunden Core-Zeit, also mit Zeitraffer) */
  configure(weather: Weather, intervalS: number): void {
    this.plant.weather = weather;
    this.timer?.cancel();
    this.timer = this.clock.setInterval(() => this.tick(), intervalS * 1000);
  }

  attach(member: Member, publish: () => void): void {
    this.plant.add(member);
    this.publishers.set(member.id, publish);
    this.refresh();
  }

  detach(id: string): void {
    this.plant.remove(id);
    this.publishers.delete(id);
  }

  /** Leistungen sofort neu berechnen (ohne Energie), z. B. nach einem Befehl */
  refresh(): void {
    this.plant.step(this.clock.now(), 0);
    this.publishAll();
  }

  tick(): void {
    const now = this.clock.now();
    this.plant.step(now, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.publishAll();
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  private publishAll(): void {
    for (const publish of this.publishers.values()) publish();
  }
}
