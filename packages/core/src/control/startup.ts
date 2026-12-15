// Nach dem Start schaltet die Regelung erst nach 2 vollständigen Zyklen mit gutem Netzwert, damit
// gelernte Leistungen, Zustände und Datenpunkte nach einem Neustart erst eingelesen sind
export const STARTUP_CYCLES = 2;

export class StartupGate {
  private good = 0;

  constructor(private readonly cycles = STARTUP_CYCLES) {}

  /** Zählt einen Zyklus; `true`, sobald genug Zyklen mit gutem Netzwert vorbei sind */
  passed(gridGood: boolean): boolean {
    if (this.good >= this.cycles) return true;
    if (gridGood) this.good++;
    return false;
  }
}
