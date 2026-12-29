// Strategie „Zeitfenster“: schaltet einen Verbraucher täglich zwischen `from` und `to` (Ortszeit) ein.
// Das Fenster darf über Mitternacht gehen (22:00–06:00).
import {
  addDays,
  atLocalTime,
  dayOf,
  parseTimeOfDay,
  timeOfDay,
  type Directive,
  type Strategy,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";

/** Namensraum der Texte (Addon-ID) */
const NS = "__ID__";

export interface TimeWindow {
  start: number;
  end: number;
}

/** Fenster, in dem `now` liegt (heute oder seit gestern), sonst null */
export function activeWindow(now: number, timezone: string, from: string, to: string) {
  const fromMinutes = parseTimeOfDay(from);
  const toMinutes = parseTimeOfDay(to);
  if (fromMinutes === null || toMinutes === null || fromMinutes === toMinutes) return null;
  const today = dayOf(now, timezone);
  for (const day of [addDays(today, -1), today]) {
    const start = atLocalTime(day, fromMinutes, timezone);
    const endDay = toMinutes > fromMinutes ? day : addDays(day, 1);
    const end = atLocalTime(endDay, toMinutes, timezone);
    if (now >= start && now < end) return { start, end } satisfies TimeWindow;
  }
  return null;
}

function directiveFor(target: StrategyTargetInput, now: number, timezone: string): Directive[] {
  const { from, to } = target.config;
  const window = activeWindow(now, timezone, String(from), String(to));
  if (!window) return [];
  const until = timeOfDay(window.end, timezone);
  const reason = { key: `${NS}.reason.window`, params: { until } };
  return [{ target: target.node, kind: "force-on", until: window.end, reason }];
}

/** Läuft in jedem Regelzyklus für die aktiven Ziele; eine Vorgabe gilt nur für diesen Zyklus */
export const timeWindow: Strategy = {
  evaluate: (image, targets, now) =>
    targets.flatMap((target) => directiveFor(target, now, image.timezone)),
};
