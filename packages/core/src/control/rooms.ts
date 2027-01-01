// Spielraum der Grenzen während einer Verteilung (→ ADR-015). Lädt ein Speicher aus dem Netz, gibt es ihn
// zweimal: Verbraucher, die an sind, prüft der Allocator gegen die Last ohne das Netzladen, alles Neue
// gegen die wirkliche Last. Jede Zuteilung belegt beide. Damit Neues einem laufenden Verbraucher mit
// niedrigerer Priorität den Platz nicht wegnimmt, ist dessen Last in der wirklichen vorgemerkt.
import { capOf, negate, occupy, type Cap, type Headrooms, type Load } from "./circuits.js";

export class Rooms {
  private readonly real: Headrooms;
  private readonly without: Headrooms | null;

  constructor(headrooms: Headrooms, withoutCharge?: Headrooms) {
    this.real = new Map(headrooms);
    this.without = withoutCharge ? new Map(withoutCharge) : null;
  }

  /** Last eines laufenden Verbrauchers vormerken, bis er an der Reihe ist */
  reserve(path: readonly string[], load: Load): void {
    if (this.without) occupy(path, this.real, load);
  }

  release(path: readonly string[], load: Load): void {
    this.reserve(path, negate(load));
  }

  occupy(path: readonly string[], load: Load): void {
    occupy(path, this.real, load);
    if (this.without) occupy(path, this.without, load);
  }

  /** Kleinster Spielraum mit der wirklichen Last */
  cap(path: readonly string[]): Cap {
    return capOf(path, this.real);
  }

  /** Kleinster Spielraum ohne das Netzladen; `null`, wenn kein Speicher aus dem Netz lädt */
  capWithoutCharge(path: readonly string[]): Cap | null {
    return this.without && capOf(path, this.without);
  }

  /** Verbleibender Spielraum mit der wirklichen Last */
  left(): Headrooms {
    return this.real;
  }
}
