// Ausblick der Strategie `plan` für Popup und Vorschau: die Netz-Viertelstunden des Plans aus der
// Config als `min-power` (Wallbox) bzw. `force-on` (Schalter) wie die Vorgaben, dazu als Kurzinfo
// Energie, Deadline und erwartete Aufteilung PV/Netz bzw. der Zustand des Plans, und die Deadline.
import {
  consumerOf,
  timeOfDay,
  type OutlookSlot,
  type Reason,
  type StrategyImage,
  type StrategyOutlook,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import type { PlanStatus } from "./strategy.js";

const NS = "strategy-plan.outlook";

export function planOutlook(
  target: StrategyTargetInput,
  image: StrategyImage,
  now: number,
  status: PlanStatus | null,
): StrategyOutlook | null {
  const consumer = consumerOf(image, target.node);
  if (!status || !consumer || consumer.kind === "meter") return null;
  const { deadline } = status;
  const state = stateNote(status);
  if (state || status.powerW === null) return { slots: [], note: state, deadline };
  const shape: Pick<OutlookSlot, "kind" | "value"> =
    consumer.kind === "switch"
      ? { kind: "force-on" }
      : { kind: "min-power", value: Math.round(status.powerW) };
  const slots = status.slots
    .filter((slot) => slot.end > now)
    .map(({ start, end }) => ({ start, end, ...shape }));
  return { slots, note: expectedNote(status), deadline };
}

/** Plan ohne Zeitplan: Deadline vorbei, Ziel erreicht, wartet bzw. Leistung unbekannt */
function stateNote(status: PlanStatus): Reason | null {
  if (status.closed) return { key: `${NS}.closed` };
  if (!status.active) return { key: `${NS}.waiting` };
  if (status.deliveredWh >= status.energyWh) return { key: `${NS}.done` };
  return status.powerW === null ? { key: `${NS}.noPower` } : null;
}

/** „20 kWh bis 07:00 · erwartet 12 kWh PV, 8 kWh Netz“ */
function expectedNote(status: PlanStatus): Reason {
  const deadline = timeOfDay(status.deadline, status.timezone);
  const energy = kwh(status.energyWh);
  const params = { energy, pv: kwh(status.pvWh), grid: kwh(status.gridWh), deadline };
  return { key: `${NS}.expected`, params };
}

function kwh(wh: number): number {
  return Math.round(wh / 100) / 10;
}
