// Nach dem Start schaltet die Regelung erst nach 2 vollständigen Zyklen mit gutem Netzwert und
// frühestens 10 s nach dem ersten Zyklus, damit gelernte Leistungen, Zustände und Datenpunkte nach
// einem Neustart erst eingelesen sind. Nach dem Ende des Schattenbetriebs beginnt sie neu (`reset`).
export const STARTUP_CYCLES = 2;
export const STARTUP_MIN_MS = 10_000;

export class StartupGate {
  private good = 0;
  /** Zeit des ersten Zyklus */
  private first: number | null = null;
  private released = false;

  /** Zählt einen Zyklus; `true`, sobald genug Zyklen mit gutem Netzwert und die Zeit vorbei sind */
  passed(gridGood: boolean, now: number): boolean {
    if (this.released) return true;
    this.first ??= now;
    this.released = this.good >= STARTUP_CYCLES && now - this.first >= STARTUP_MIN_MS;
    if (gridGood) this.good++;
    return this.released;
  }

  reset(): void {
    this.good = 0;
    this.first = null;
    this.released = false;
  }
}
