// Ausblick der Strategie `forecast`: die geplanten Netzlade-Viertelstunden als `battery-mode: charge`
// und die Kurzinfo nach Lage (Netzladen, kein Netzladen samt Grund, fehlende Eingaben), dazu der
// geplante Ladestand mit den Kennzahlen des Plans
import type { OutlookSlot, OutlookStorage, Reason, StrategyOutlook } from "@voltgate/sdk/worker";
import type { PlanQuarter } from "./forecast-plan.js";
import { STATS_MS } from "./forecast-plan.js";
import { dayText } from "./forecast-time.js";
import type { Prepared, Ready } from "./forecast.js";

const NS = "strategy-battery.forecast.outlook";

export function forecastOutlook(
  prepared: Prepared,
  now: number,
  timezone: string,
): StrategyOutlook {
  if (!prepared.ok)
    return { slots: [], note: { ...prepared.missing, key: `${NS}.${prepared.missing.key}` } };
  return {
    slots: chargeSlots(prepared),
    note: laterNote(prepared, now, timezone) ?? noteOf(prepared),
    storage: storageOutlook(prepared),
  };
}

/** Ladestand zu Beginn jeder Viertelstunde und am Ende des Plans; `null` ohne Viertelstunde */
export function storageOutlook({ plan, input }: Ready): OutlookStorage | null {
  const { quarters, energy, limits, stats } = plan;
  const last = quarters.at(-1);
  if (!last) return null;
  const times = [...quarters.map((quarter) => quarter.start), last.end];
  return {
    soc: times.map((ts, i) => ({ ts, value: percentOf(energy[i], limits.capacity) })),
    reserveSoc: percentOf(limits.reserve, limits.capacity),
    chargePowerW: Math.round(input.chargePowerW),
    gridWh: Math.round(stats.gridWh),
    demandWh: Math.round(stats.demandWh),
    pvWh: Math.round(stats.pvWh),
    targetSoc: stats.targetSoc === null ? null : tenth(stats.targetSoc),
    holdMs: stats.holdMs,
    nextChargeAt: quarters.find((quarter) => quarter.chargeWh > 0)?.start ?? null,
  };
}

/** Anteil an der Kapazität in Prozent (0–100) */
const percentOf = (wh: number, capacity: number) =>
  tenth(Math.min(100, Math.max(0, (wh / capacity) * 100)));

const tenth = (value: number) => Math.round(value * 10) / 10;

/** Netzladen als `charge`, eingeplantes Halten als `hold` */
function chargeSlots(prepared: Ready): OutlookSlot[] {
  return prepared.plan.quarters.filter(isPlanned).map(({ start, end, chargeWh }) => {
    const value = chargeWh > 0 ? ("charge" as const) : ("hold" as const);
    return { start, end, kind: "battery-mode", value };
  });
}

const isPlanned = (quarter: PlanQuarter) => quarter.chargeWh > 0 || quarter.hold;

/**
 * „Netzladen ab morgen 15:00“ bzw. „Hält ab morgen 15:00“, wenn der Plan erst nach den 24 h der
 * Vorschau beginnt; sonst `null`
 */
function laterNote({ plan }: Ready, now: number, timezone: string): Reason | null {
  const first = plan.quarters.find(isPlanned);
  if (!first || first.start < now + STATS_MS) return null;
  const { day, time } = dayText(first.start, now, timezone);
  return { key: `${NS}.${first.hold ? "hold" : "charge"}${day}`, params: { time } };
}

/**
 * „Netzladen 6,2 kWh bis 64 % · Bedarf 11,4 kWh · PV 8,1 kWh · 4,6 kW gelernt“, mit Halten „· hält
 * 2:30 h“; ohne beides der Grund
 */
function noteOf(prepared: Ready): Reason {
  const { stats } = prepared.plan;
  const demand = kwh(stats.demandWh);
  if (stats.reason === "covered") return { key: `${NS}.covered`, params: { demand } };
  if (stats.reason) return { key: `${NS}.${stats.reason}` };
  const hold: Record<string, string> = stats.holdMs > 0 ? { hold: duration(stats.holdMs) } : {};
  if (stats.storedWh <= 0) return { key: `${NS}.holdOnly`, params: { demand, ...hold } };
  const soc = Math.round(stats.targetSoc ?? 0);
  const params = { energy: kwh(stats.gridWh), soc, demand, pv: kwh(stats.pvWh), ...hold };
  const key = `${NS}.charge${prepared.learned === null ? "" : "Learned"}${stats.holdMs > 0 ? "Hold" : ""}`;
  if (prepared.learned === null) return { key, params };
  return { key, params: { ...params, power: kwh(prepared.learned) } };
}

/** `2:30` aus ms */
function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Wh bzw. W → kWh bzw. kW mit einer Nachkommastelle */
export function kwh(value: number): number {
  return Math.round(value / 100) / 10;
}
