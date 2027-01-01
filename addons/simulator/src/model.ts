// Gemeinsames Anlagenmodell aller Simulator-Geräte. Vorzeichen wie in docs/capabilities.md:
// Netz + = Bezug, PV ≥ 0, Batterie + = Entladung, Verbraucher ≥ 0. Netz = Verbrauch − PV − Batterie.
import { loadFactor, pvShare, type Weather } from "./profiles.js";

export const VOLTAGE = 230;
export const MIN_CURRENT = 6;

/** Zähler in Wh: Energie in Richtung positiver Leistung (`import`) und entgegen (`export`) */
export interface Energy {
  import: number;
  export: number;
}

interface Base {
  id: string;
  power: number;
  energy: Energy;
}

export interface PvMember extends Base {
  kind: "pv";
  kwp: number;
  /** `null` folgt dem Szenario der Settings */
  weather: Weather | null;
}

export interface HouseMember extends Base {
  kind: "house";
  baseLoad: number;
}

export interface SwitchMember extends Base {
  kind: "switch";
  on: boolean;
  rated: number;
  /** Schalten am Gerät (Route) erlaubt */
  manual: boolean;
}

export type ChargerStatus = "idle" | "connected" | "charging" | "complete" | "error";

export interface ChargerMember extends Base {
  kind: "charger";
  connected: boolean;
  enabled: boolean;
  current: number;
  maxCurrent: number;
  phases: 1 | 3;
  /** Restbedarf des Autos in Wh */
  remaining: number;
  status: ChargerStatus;
}

export type BatteryMode = "normal" | "hold" | "charge";

export interface BatteryMember extends Base {
  kind: "battery";
  capacity: number;
  maxPower: number;
  soc: number;
  /** Entladegrenze [%]: darunter entlädt der Speicher nicht */
  reserveSoc: number;
  /** Gemeldete Phasen des Anschlusses; ohne Auswahl meldet der Speicher keine */
  phases?: 1 | 3;
  mode: BatteryMode;
}

export interface GridMember extends Base {
  kind: "grid";
}

export type Member =
  PvMember | HouseMember | SwitchMember | ChargerMember | BatteryMember | GridMember;

/** Summen eines Schritts in W */
export interface Balance {
  grid: number;
  pv: number;
  battery: number;
  loads: number;
}

export function newEnergy(): Energy {
  return { import: 0, export: 0 };
}

export class Plant {
  private readonly members = new Map<string, Member>();
  weather: Weather = "sunny";
  balance: Balance = { grid: 0, pv: 0, battery: 0, loads: 0 };

  add<M extends Member>(member: M): M {
    this.members.set(member.id, member);
    return member;
  }

  remove(id: string): void {
    this.members.delete(id);
  }

  get(id: string): Member | undefined {
    return this.members.get(id);
  }

  get size(): number {
    return this.members.size;
  }

  /** Nennleistung aller PV-Anlagen [kWp] (für die simulierte Prognose) */
  get pvKwp(): number {
    let kwp = 0;
    for (const member of this.members.values()) if (member.kind === "pv") kwp += member.kwp;
    return kwp;
  }

  /** Ein Schritt von `dtS` Sekunden bis zur Zeit `now` */
  step(now: number, dtS: number): Balance {
    const pv = this.sum("pv", (m) => this.stepPv(m, now));
    const loads =
      this.sum("house", (m) => m.baseLoad * loadFactor(now)) +
      this.sum("switch", (m) => (m.on ? m.rated : 0)) +
      this.sum("charger", (m) => stepCharger(m, dtS));
    let residual = loads - pv;
    const battery = this.sum("battery", (m) => {
      const power = stepBattery(m, residual, dtS);
      residual -= power;
      return power;
    });
    this.sum("grid", () => residual);
    this.countEnergy(dtS);
    this.balance = { grid: residual, pv, battery, loads };
    return this.balance;
  }

  private stepPv(member: PvMember, now: number): number {
    return member.kwp * 1000 * pvShare(now, member.weather ?? this.weather);
  }

  /** Setzt `power` jedes Mitglieds der Art und liefert die Summe */
  private sum<K extends Member["kind"]>(
    kind: K,
    power: (member: Extract<Member, { kind: K }>) => number,
  ): number {
    let total = 0;
    for (const member of this.members.values()) {
      if (member.kind !== kind) continue;
      member.power = power(member as Extract<Member, { kind: K }>);
      total += member.power;
    }
    return total;
  }

  private countEnergy(dtS: number): void {
    for (const member of this.members.values()) {
      const wh = (member.power * dtS) / 3600;
      if (wh >= 0) member.energy.import += wh;
      else member.energy.export -= wh;
    }
  }
}

/** Lädt mit `current` × 230 V × Phasen, solange angesteckt, freigegeben und Bedarf da ist */
export function stepCharger(member: ChargerMember, dtS: number): number {
  member.status = chargerStatus(member);
  if (member.status !== "charging") return 0;
  const power = Math.max(member.current, MIN_CURRENT) * VOLTAGE * member.phases;
  const wh = Math.min((power * dtS) / 3600, member.remaining);
  member.remaining -= wh;
  return dtS > 0 ? (wh * 3600) / dtS : power;
}

function chargerStatus(member: ChargerMember): ChargerStatus {
  if (!member.connected) return "idle";
  if (member.remaining <= 0) return "complete";
  return member.enabled ? "charging" : "connected";
}

/**
 * `normal` gleicht den Rest aus (+ Entladung bei Bezug, − Ladung bei Überschuss), `hold` steht,
 * `charge` lädt mit voller Leistung. Grenzen: `maxPower` und die Energie bis 0 % bzw. 100 %.
 */
export function stepBattery(member: BatteryMember, residual: number, dtS: number): number {
  const wanted =
    member.mode === "hold" ? 0 : member.mode === "charge" ? -member.maxPower : residual;
  const limited = Math.max(-member.maxPower, Math.min(member.maxPower, wanted));
  const stored = (member.soc / 100) * member.capacity;
  const hours = dtS / 3600;
  if (hours <= 0) return limited;
  // Entladen höchstens bis zur Reserve; liegt der Ladestand darunter, gar nicht
  const reserve = (member.reserveSoc / 100) * member.capacity;
  const maxDischarge = Math.max(0, stored - reserve) / hours;
  const maxCharge = (member.capacity - stored) / hours;
  const power = Math.max(-maxCharge, Math.min(maxDischarge, limited));
  member.soc = ((stored - power * hours) / member.capacity) * 100;
  return power;
}
