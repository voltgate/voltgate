// Überschrittene Grenzen der Stromkreise nur beim Wechsel melden (→ ADR-038): `started` sind neue
// Verletzungen, `ended` solche aus dem letzten Aufruf, die nicht mehr bestehen (Schlüssel aus
// Verbraucher und Knoten der Grenze)
import type { LimitViolation } from "./allocator.js";

export interface LimitChanges {
  started: LimitViolation[];
  ended: LimitViolation[];
}

export class LimitWatch {
  private active = new Map<string, LimitViolation>();

  update(violations: readonly LimitViolation[]): LimitChanges {
    const next = new Map(violations.map((violation) => [keyOf(violation), violation]));
    const started = [...next].filter(([key]) => !this.active.has(key)).map(([, v]) => v);
    const ended = [...this.active].filter(([key]) => !next.has(key)).map(([, v]) => v);
    this.active = next;
    return { started, ended };
  }
}

const keyOf = (violation: LimitViolation) => `${violation.consumer}\u0000${violation.node}`;
