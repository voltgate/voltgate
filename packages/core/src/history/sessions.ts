// Sitzungen pro Verbraucher: Schaltgerät vom Einschalten bis zum Ausschalten, Wallbox vom Anstecken
// bis zum Abstecken. Energie per Trapezregel; der Sonnenanteil ist der Teil, der nicht aus dem Netz
// kam (Anteil des Netzbezugs an allen Quellen zu Beginn jedes Segments).
import { MAX_GAP_MS } from "./aggregate.js";

/** W·ms → Wh */
const WH = 3_600_000;

export interface SessionInput {
  consumer: string;
  name: string;
  kind: string;
  /** Eingeschaltet bzw. angesteckt */
  active: boolean;
  /** Leistung in W; `null` ohne gültigen Wert */
  power: number | null;
}

/** Lage der Anlage im Zyklus */
export interface SessionContext {
  ts: number;
  /** Anteil des Netzbezugs an allen Quellen (0–1); `null` ohne Netzwert */
  gridShare: number | null;
  /** Preis in ct/kWh; `null` ohne Tarif */
  price: number | null;
}

export interface SessionRecord {
  id: string;
  consumer: string;
  name: string;
  kind: string;
  start: number;
  end: number | null;
  /** Wh */
  energy: number;
  /** Wh, die nicht aus dem Netz kamen */
  solar: number;
  /** Währung des Tarifs; `null` ohne Preis */
  cost: number | null;
  /** Letzte Aktualisierung (schließt eine offene Sitzung nach einem Neustart) */
  updated: number;
}

interface OpenSession {
  record: SessionRecord;
  last: { ts: number; power: number | null; gridShare: number | null; price: number | null };
}

/** Beginn bzw. Ende einer Sitzung (Ereignisse `session.started`, `session.ended`) */
export type SessionListener = (kind: "started" | "ended", record: SessionRecord) => void;

export class SessionTracker {
  private readonly open = new Map<string, OpenSession>();
  private closed: SessionRecord[] = [];

  constructor(
    private readonly newId: () => string,
    private readonly onChange: SessionListener = () => undefined,
  ) {}

  /** Ein Zyklus: Sitzungen öffnen, fortschreiben und schließen */
  update(inputs: readonly SessionInput[], context: SessionContext): void {
    const seen = new Set<string>();
    for (const input of inputs) {
      seen.add(input.consumer);
      this.updateOne(input, context);
    }
    for (const id of [...this.open.keys()]) if (!seen.has(id)) this.close(id, context.ts);
  }

  /** Geschlossene seit dem letzten Aufruf und alle offenen (zum Schreiben) */
  drain(): SessionRecord[] {
    const closed = this.closed;
    this.closed = [];
    return [...closed, ...this.current()];
  }

  /** Laufende Sitzungen */
  current(): SessionRecord[] {
    return [...this.open.values()].map((session) => ({ ...session.record }));
  }

  /** Fortschreiben, dann öffnen bzw. schließen */
  private updateOne(input: SessionInput, context: SessionContext): void {
    const session = this.open.get(input.consumer);
    if (session) this.advance(session, input.power, context);
    if (input.active && !session) this.start(input, context);
    if (!input.active && session) this.close(input.consumer, context.ts);
  }

  private start(input: SessionInput, context: SessionContext): void {
    const { consumer, name, kind, power } = input;
    const { ts, gridShare, price } = context;
    const record: SessionRecord = {
      ...{ id: this.newId(), consumer, name, kind, start: ts, end: null },
      ...{ energy: 0, solar: 0, cost: null, updated: ts },
    };
    this.open.set(consumer, { record, last: { ts, power, gridShare, price } });
    this.onChange("started", { ...record });
  }

  /** Energie seit dem letzten Zyklus; Lücken über `MAX_GAP_MS` oder ohne Leistung zählen nicht */
  private advance(session: OpenSession, power: number | null, context: SessionContext): void {
    const { last, record } = session;
    const dt = context.ts - last.ts;
    if (power !== null && last.power !== null && dt > 0 && dt <= MAX_GAP_MS) {
      const wh = Math.max(0, ((last.power + power) / 2) * dt) / WH;
      const fromGrid = wh * (last.gridShare ?? 1);
      record.energy += wh;
      record.solar += wh - fromGrid;
      if (last.price !== null)
        record.cost = (record.cost ?? 0) + (fromGrid / 1000) * (last.price / 100);
    }
    record.updated = context.ts;
    session.last = { ts: context.ts, power, gridShare: context.gridShare, price: context.price };
  }

  private close(consumer: string, ts: number): void {
    const session = this.open.get(consumer);
    if (!session) return;
    this.open.delete(consumer);
    const record = { ...session.record, end: ts, updated: ts };
    this.closed.push(record);
    this.onChange("ended", { ...record });
  }
}

/** Kennzahlen einer Sitzung für API und CSV */
export function sessionFigures(record: SessionRecord, now: number) {
  const end = record.end ?? now;
  return {
    duration: Math.max(0, Math.round((end - record.start) / 1000)),
    solarShare: record.energy > 0 ? record.solar / record.energy : null,
    avgPrice:
      record.cost !== null && record.energy > 0
        ? (record.cost / (record.energy / 1000)) * 100
        : null,
  };
}
