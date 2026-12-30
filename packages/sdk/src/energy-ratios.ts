// Autarkie und Eigenverbrauch aus Energiemengen. Rein, damit der Core (Bericht des Verlaufs) und Views
// (gewählter Zeitraum) dieselbe Regel nutzen (→ ADR-006).
import type { EnergyTotals } from "./schema/history.js";

export interface EnergyRatios {
  /** Anteil 0–1 des Verbrauchs ohne Netzbezug; `null` ohne Verbrauch */
  autarky: number | null;
  /** Anteil 0–1 der PV-Energie, der nicht eingespeist wurde; `null` ohne PV */
  selfConsumption: number | null;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Autarkie: Verbrauch ohne Netzbezug; Eigenverbrauch: nicht eingespeister Teil der PV (alles in Wh) */
export function energyRatios(
  totals: Pick<EnergyTotals, "consumption" | "gridImport" | "pv" | "gridExport">,
): EnergyRatios {
  const { consumption, gridImport, pv, gridExport } = totals;
  return {
    autarky: consumption > 0 ? clamp01(1 - gridImport / consumption) : null,
    selfConsumption: pv > 0 ? clamp01((pv - gridExport) / pv) : null,
  };
}
