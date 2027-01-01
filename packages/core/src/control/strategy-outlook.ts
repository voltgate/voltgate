// Ausblick einer Strategie (`strategy.outlook`) prüfen und für Popup und Vorschau aufbereiten:
// Schema, Namensraum des Hinweises, Slots auf die nächsten 24 h geschnitten, gleichartige
// zusammengelegt und nach Beginn sortiert; Preise, PV-Prognose und der geplante Ladestand eines
// Speichers ebenso geschnitten.
// Rein; Aufruf und Fehlergrenze in `StrategyService.outlook`.
import { formatIssues, schemaIssues } from "@voltgate/sdk/internal";
import {
  StrategyOutlook,
  type ImageSlot,
  type OutlookSlot,
  type OutlookSocPoint,
  type OutlookStorage,
  type StrategyTargetType,
} from "@voltgate/sdk/schema";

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

/** Beitrag einer Strategie, auf die nächsten 24 h geschnitten; den Ladestand gibt es nur für Speicher */
export function clipOutlook(outlook: StrategyOutlook, type: StrategyTargetType, now: number) {
  const to = now + OUTLOOK_SPAN_MS;
  const { note, deadline = null } = outlook;
  const storage = type === "storage" ? clipStorage(outlook.storage, now, to) : null;
  return { slots: clipSlots(outlook.slots, now, to), note, deadline, storage };
}

/**
 * Geplanter Ladestand im Zeitraum `[from, to]`: sortiert, an beiden Rändern linear interpoliert.
 * Weniger als zwei Punkte ergeben keine Kurve (`null`). `nextChargeAt` bleibt, auch wenn das Laden schon
 * läuft oder erst nach `to` beginnt
 */
export function clipStorage(
  storage: OutlookStorage | null | undefined,
  from: number,
  to: number,
): OutlookStorage | null {
  if (!storage) return null;
  const points = [...storage.soc].sort((a, b) => a.ts - b.ts);
  const soc = [
    ...edgePoint(points, from),
    ...points.filter(({ ts }) => ts > from && ts < to),
    ...edgePoint(points, to),
  ];
  return soc.length < 2 ? null : { ...storage, soc };
}

/** Punkt genau bei `ts`, zwischen den Nachbarn interpoliert; außerhalb der Kurve keiner */
function edgePoint(points: readonly OutlookSocPoint[], ts: number): OutlookSocPoint[] {
  const exact = points.find((point) => point.ts === ts);
  if (exact) return [exact];
  const before = points.findLast((point) => point.ts < ts);
  const after = points.find((point) => point.ts > ts);
  if (!before || !after) return [];
  const share = (ts - before.ts) / (after.ts - before.ts);
  const value = before.value + share * (after.value - before.value);
  return [{ ts, value: Math.round(value * 10) / 10 }];
}
