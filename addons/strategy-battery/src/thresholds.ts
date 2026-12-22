// Schwellen der Freigabe eines Verbrauchers nach Ladestand; ohne Worker-Import, damit Strategie und
// View dieselbe Regel nutzen

/** Mindestabstand [%] zwischen Ein- und Ausschalten, damit die Hysterese nie entfällt */
export const MIN_SOC_GAP = 5;

/** Wirksame Ausschaltschwelle: höchstens `on − MIN_SOC_GAP`, nicht unter 0 */
export function effectiveOff(on: number, off: number): number {
  return Math.max(0, Math.min(off, on - MIN_SOC_GAP));
}
