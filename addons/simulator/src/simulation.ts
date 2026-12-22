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
  /**
   * Kennung je Gerätetyp, gesetzt über die Route `POST /identity/:id`: Im Simulator steht der Typ
   * für die Adresse, unter der „ein anderes Gerät“ antworten kann; ohne Eintrag die feste Kennung
   */
  readonly identities = new Map<string, string>();
  /** Gerätetyp je Gerät (für die Route) */
  readonly types = new Map<string, string>();
  private readonly publishers = new Map<string, () => void>();
  private timer: TimerHandle | null = null;
  private last: number;

  constructor(private readonly clock: Clock) {
    this.last = clock.now();
  }

  /** Kennung, die ein Gerät dieses Typs meldet, z. B. `SIM-CHARGER-0001` */
  identityOf(type: string): string {
    return this.identities.get(type) ?? `${type.toUpperCase()}-0001`;
  }

  /** Wetter und Takt (Sekunden Core-Zeit, also mit Zeitraffer) */
  configure(weather: Weather, intervalS: number): void {
    this.plant.weather = weather;
    this.timer?.cancel();
    this.timer = this.clock.setInterval(() => this.tick(), intervalS * 1000);
  }

  /** Mitglieder eines Geräts (eines, beim Speichersystem PV und Batterie) mit einem Melder */
  attach(members: readonly Member[], publish: () => void): void {
    for (const member of members) this.plant.add(member);
    this.publishers.set(members[0]?.id ?? "", publish);
    this.refresh();
  }

  detach(members: readonly Member[]): void {
    for (const member of members) this.plant.remove(member.id);
    this.publishers.delete(members[0]?.id ?? "");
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
