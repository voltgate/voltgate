// Kostenrechnung der Strategie `forecast`: trägt in jede Viertelstunde Netzladen, Halten oder nichts
// ein, sodass der Netzbezug bis zum Ende des Plans am wenigsten kostet. Rückwärts entsteht je
// Viertelstunde eine Tabelle der Restkosten über dem Ladestand (`LEVELS` Stufen, dazwischen linear),
// vorwärts wählt der Plan ab dem echten Ladestand die günstigste Vorgabe. So zählt auch, dass
// eingelagerte Energie ohne Halten zuerst in die nächsten, vielleicht weniger teuren Lücken fließt,
// und dass ein voller Speicher PV-Überschuss verliert. Jede geladene bzw. gehaltene kWh kostet
// zusätzlich `MIN_GAIN_CT`. Bei gleichen Kosten gewinnt nichts vor Halten vor (wenig) Laden, das
// Netzladen liegt also so spät wie möglich.
import {
  chargeShare,
  GRID_EFFICIENCY,
  MIN_GAIN_CT,
  MIN_STEP_WH,
  stepOf,
  type Limits,
  type PlanQuarter,
} from "./forecast-plan.js";

/** Stufen des Ladestands (0,5 % der Kapazität) */
const LEVELS = 200;
/** Stufen der Lademenge je Viertelstunde: in den Tabellen und für den Plan */
const TABLE_AMOUNTS = 8;
const PLAN_AMOUNTS = 32;
/** So viel [ct·Wh] muss eine Vorgabe mindestens sparen (gegen Rundungsreste) */
const EPSILON = 1;

/** Vorgabe einer Viertelstunde */
type Action = Pick<PlanQuarter, "chargeWh" | "hold">;

const NOTHING: Action = { chargeWh: 0, hold: false };
const HOLD: Action = { chargeWh: 0, hold: true };

/** Restkosten [ct·Wh] je Stufe des Ladestands ab einer Viertelstunde */
type CostTable = Float64Array;

/** Setzt `chargeWh` und `hold` der Viertelstunden */
export function optimize(list: PlanQuarter[], limits: Limits): void {
  if (!(limits.capacity > 0)) return;
  const offset = priceOffset(list);
  const tables = costTables(list, limits, offset);
  let energy = limits.start;
  list.forEach((quarter, i) => {
    const rest = tables[i + 1];
    Object.assign(
      quarter,
      bestAction({ quarter, limits, offset, rest }, energy, PLAN_AMOUNTS).action,
    );
    energy = stepOf(quarter, energy, limits).next;
  });
}

/** Hebt negative Preise auf 0: Sonst lohnte sich Netzladen auch ohne Bedarf */
function priceOffset(list: readonly PlanQuarter[]): number {
  return Math.max(0, ...list.map((quarter) => -(quarter.price ?? 0)));
}

/** Tabelle je Viertelstunde, rückwärts; die letzte gilt nach dem Plan (Restenergie zählt nichts) */
function costTables(list: readonly PlanQuarter[], limits: Limits, offset: number): CostTable[] {
  const tables: CostTable[] = [];
  tables[list.length] = new Float64Array(LEVELS + 1);
  for (let i = list.length - 1; i >= 0; i--) {
    const at = { quarter: list[i], limits, offset, rest: tables[i + 1] };
    tables[i] = Float64Array.from(
      { length: LEVELS + 1 },
      (_, level) => bestAction(at, (level / LEVELS) * limits.capacity, TABLE_AMOUNTS).cost,
    );
  }
  return tables;
}

interface Position {
  quarter: PlanQuarter;
  limits: Limits;
  offset: number;
  /** Restkosten nach der Viertelstunde */
  rest: CostTable;
}

/** Günstigste Vorgabe beim Ladestand `energy`; ohne Preis bleibt die Viertelstunde ohne Vorgabe */
function bestAction(at: Position, energy: number, amounts: number) {
  const { quarter, limits } = at;
  let best = { action: NOTHING, cost: costOf(at, energy, NOTHING) };
  const consider = (action: Action) => {
    const cost = costOf(at, energy, action);
    if (cost < best.cost - EPSILON) best = { action, cost };
  };
  if (quarter.price === null) return best;
  const surplus = quarter.pvWh - quarter.demandWh;
  if (limits.saveForLater && surplus < 0 && energy > limits.reserve) consider(HOLD);
  const most = Math.min(quarter.maxStoreWh, limits.max - energy - Math.max(0, surplus));
  if (most <= MIN_STEP_WH) return best;
  for (let n = 1; n <= amounts; n++) consider({ chargeWh: (most * n) / amounts, hold: false });
  return best;
}

/**
 * Kosten der Viertelstunde mit der Vorgabe und Restkosten danach. Solange der Speicher lädt oder
 * hält, kommt der Bedarf über der PV aus dem Netz.
 */
function costOf(at: Position, energy: number, action: Action): number {
  const { limits, offset, rest } = at;
  const quarter = { ...at.quarter, ...action };
  const price = quarter.price === null ? 0 : quarter.price + offset;
  const { next, gap } = stepOf(quarter, energy, limits);
  const blocked = action.hold ? 1 : chargeShare(quarter);
  const house = blocked * Math.max(0, quarter.demandWh - quarter.pvWh);
  const held = Math.min(house, Math.max(0, energy - limits.reserve));
  const grid = gap + house + action.chargeWh / GRID_EFFICIENCY;
  const after = valueAt(rest, (next / limits.capacity) * LEVELS);
  return grid * price + (held + action.chargeWh) * MIN_GAIN_CT + after;
}

/** Wert der Tabelle an der (gebrochenen) Stufe, linear dazwischen */
function valueAt(table: CostTable, level: number): number {
  const low = Math.min(LEVELS - 1, Math.max(0, Math.floor(level)));
  return table[low] + (table[low + 1] - table[low]) * (level - low);
}
