// Plan der Strategie `forecast` im Log bei `debug`: `forecast plan` je Viertelstunde und bei jedem
// Wechsel der Bereiche mit Laden oder Halten, `forecast input` je Viertelstunde mit allen Reihen.
// Zusammen mit dem Plan lässt sich daraus jede Rechnung nachstellen (→ ADR-038).
import {
  changeLog,
  QUARTER_MS,
  type ChangeLog,
  type LogFields,
  type Logger,
} from "@voltgate/sdk/worker";
import type { ForecastPlan, PlanQuarter } from "./forecast-plan.js";
import type { Prepared, Ready } from "./forecast.js";

/** So viele Bereiche nennt eine Zeile höchstens */
const MAX_RANGES = 12;

/** Zusammenhängende Viertelstunden mit derselben Vorgabe; Beginn auf die Viertelstunde abgerundet */
interface Range {
  start: number;
  end: number;
  wh: number;
  /** Kosten [ct·Wh], für den mittleren Preis */
  cost: number;
}

export class PlanLog {
  private readonly logs = new WeakMap<Logger, ChangeLog>();

  /** Plan bzw. fehlende Eingabe beim Wechsel, Eingaben einmal je Viertelstunde */
  write(node: string, prepared: Prepared, now: number, logger: Logger): void {
    const log = this.logFor(logger);
    const key = (name: string) => ({ key: `${name}:${node}` });
    const head = { storage: node, now: new Date(now).toISOString() };
    if (!prepared.ok) {
      const reason = prepared.missing.key;
      log.debug("forecast plan", { ...head, reason }, { ...key("plan"), state: reason });
      return;
    }
    const charge = rangesOf(prepared.plan, (q) => q.chargeWh);
    const hold = rangesOf(prepared.plan, (q) => (q.hold ? q.demandWh - q.pvWh : 0));
    const quarter = floorQuarter(now);
    const bounds = [charge, hold].map((list) => list.map(({ start, end }) => [start, end]));
    const state = [quarter, prepared.plan.stats.reason, bounds];
    const plan = () => ({ ...head, ...planFields(prepared, charge, hold) });
    log.debug("forecast plan", plan, { ...key("plan"), state });
    const input = () => ({ ...head, ...inputFields(prepared) });
    log.debug("forecast input", input, { ...key("input"), state: quarter });
  }

  /** Ziel erreicht, der Plan lädt weiter: neues Ziel */
  retarget(node: string, ready: Ready, fromWh: number, toWh: number, logger: Logger): void {
    const percent = (wh: number) => round((wh / ready.capacityWh) * 100, 1);
    const fields = { soc: percent(ready.energyWh), from: percent(fromWh), to: percent(toWh) };
    logger.debug("forecast charge target", { storage: node, ...fields });
  }

  private logFor(logger: Logger): ChangeLog {
    const log = this.logs.get(logger) ?? changeLog(logger);
    this.logs.set(logger, log);
    return log;
  }
}

function planFields(ready: Ready, charge: Range[], hold: Range[]): LogFields {
  const { input, plan } = ready;
  const { demandWh, pvWh, storedWh, gridWh, reason } = plan.stats;
  return {
    ...{ soc: round(input.soc, 1), capacityWh: Math.round(ready.capacityWh) },
    ...{ reserveSoc: input.reserveSoc, maxSoc: input.maxSoc },
    ...{ chargePowerW: Math.round(input.chargePowerW), learned: ready.learned !== null },
    ...{ demandWh: Math.round(demandWh), pvWh: Math.round(pvWh) },
    ...{ storedWh: Math.round(storedWh), gridWh: Math.round(gridWh) },
    ...(charge.length > 0 ? { charge: rangesText(charge) } : {}),
    ...(hold.length > 0 ? { hold: rangesText(hold) } : {}),
    ...(reason === null ? {} : { reason }),
  };
}

/** Reihen je Viertelstunde ab `now`; die erste ist angeschnitten */
function inputFields({ input, plan }: Ready): LogFields {
  const series = (of: (quarter: PlanQuarter) => string | number) => plan.quarters.map(of).join(",");
  return {
    saveForLater: input.saveForLater === true,
    price: series((q) => (q.price === null ? "-" : round(q.price, 4))),
    pvWh: series((q) => Math.round(q.pvWh)),
    demandWh: series((q) => Math.round(q.demandWh)),
  };
}

/** Bereiche der Viertelstunden, für die `whOf` mehr als 0 liefert */
function rangesOf(plan: ForecastPlan, whOf: (quarter: PlanQuarter) => number): Range[] {
  const ranges: Range[] = [];
  for (const quarter of plan.quarters) {
    const wh = whOf(quarter);
    if (wh <= 0) continue;
    const last = ranges.at(-1);
    const range = { start: floorQuarter(quarter.start), end: quarter.end, wh, cost: 0 };
    range.cost = wh * (quarter.price ?? 0);
    if (last?.end !== range.start) ranges.push(range);
    else Object.assign(last, { end: range.end, wh: last.wh + wh, cost: last.cost + range.cost });
  }
  return ranges;
}

/** `<Beginn>/<Minuten>min/<Wh>Wh/<mittlerer Preis>ct`, mehrere mit Komma */
function rangesText(ranges: readonly Range[]): string {
  const texts = ranges.slice(0, MAX_RANGES).map(({ start, end, wh, cost }) => {
    const begin = `${new Date(start).toISOString().slice(0, 16)}Z`;
    const minutes = Math.round((end - start) / 60_000);
    return `${begin}/${minutes}min/${Math.round(wh)}Wh/${round(cost / wh, 2)}ct`;
  });
  return [...texts, ...(ranges.length > MAX_RANGES ? ["…"] : [])].join(",");
}

const floorQuarter = (ts: number) => Math.floor(ts / QUARTER_MS) * QUARTER_MS;

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}
