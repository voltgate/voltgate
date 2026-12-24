// Ausblick einer Strategie (`strategy.outlook`) prüfen und für Popup und Vorschau aufbereiten:
// Schema, Namensraum des Hinweises, Slots auf die nächsten 24 h geschnitten, gleichartige
// zusammengelegt und nach Beginn sortiert; Preise und PV-Prognose ebenso geschnitten.
// Rein; Aufruf und Fehlergrenze in `StrategyService.outlook`.
import { formatIssues, schemaIssues } from "@voltgate/sdk/internal";
import { StrategyOutlook, type ImageSlot, type OutlookSlot } from "@voltgate/sdk/schema";

/** Höchstzahl der Slots einer Zeitreihe im Ausblick (`OutlookSeries`) */
const SERIES_MAX = 200;

/** Zeitraum des Ausblicks ab jetzt */
export const OUTLOOK_SPAN_MS = 24 * 3_600_000;

/** Höchstens ein Warn-Log je Strategie in diesem Abstand */
export const OUTLOOK_LOG_INTERVAL_MS = 60_000;

/** Geprüfter Ausblick oder das Problem als Text fürs Log */
export function checkOutlook(
  raw: unknown,
  addon: string,
): { ok: true; outlook: StrategyOutlook } | { ok: false; problem: string } {
  const issues = schemaIssues(StrategyOutlook, raw);
  if (issues.length > 0) return { ok: false, problem: `invalid outlook: ${formatIssues(issues)}` };
  const outlook = raw as StrategyOutlook;
  if (outlook.note && !outlook.note.key.startsWith(`${addon}.`))
    return { ok: false, problem: `note must start with "${addon}."` };
  return { ok: true, outlook };
}

/**
 * Slots im Zeitraum `[from, to)`, an den Rändern geschnitten, nach Beginn sortiert; gleichartige
 * (Art und Wert), die sich überlappen oder aneinanderstoßen, werden zu einem zusammengelegt
 */
export function clipSlots(slots: readonly OutlookSlot[], from: number, to: number): OutlookSlot[] {
  const clipped = slots
    .filter((slot) => slot.end > from && slot.start < to && slot.end > slot.start)
    .map((slot) => ({ ...slot, start: Math.max(slot.start, from), end: Math.min(slot.end, to) }))
    .sort((a, b) => a.start - b.start || slotKind(a).localeCompare(slotKind(b)));
  const merged: OutlookSlot[] = [];
  for (const slot of clipped) {
    const last = merged.findLast((each) => slotKind(each) === slotKind(slot));
    if (last && last.end >= slot.start) last.end = Math.max(last.end, slot.end);
    else merged.push(slot);
  }
  return merged.sort((a, b) => a.start - b.start);
}

/** Art und Wert als Schlüssel fürs Zusammenlegen */
function slotKind(slot: OutlookSlot): string {
  return `${slot.kind}:${slot.value ?? ""}`;
}

/** Slots einer Zeitreihe (Preise, PV) im Zeitraum `[from, to)`, an den Rändern geschnitten */
export function clipSeries(slots: readonly ImageSlot[], from: number, to: number): ImageSlot[] {
  return slots
    .filter((slot) => slot.end > from && slot.start < to && slot.end > slot.start)
    .map((slot) => ({ ...slot, start: Math.max(slot.start, from), end: Math.min(slot.end, to) }))
    .sort((a, b) => a.start - b.start)
    .slice(0, SERIES_MAX);
}
