// Ausblick der Strategie `forecast`: die geplanten Netzlade-Viertelstunden als `battery-mode: charge`
// und die Kurzinfo nach Lage (Netzladen, kein Netzladen samt Grund, fehlende Eingaben)
import type { OutlookSlot, Reason, StrategyOutlook } from "@voltgate/sdk/worker";
import type { Prepared, Ready } from "./forecast.js";

const NS = "strategy-battery.forecast.outlook";

export function forecastOutlook(prepared: Prepared): StrategyOutlook {
  if (!prepared.ok)
    return { slots: [], note: { ...prepared.missing, key: `${NS}.${prepared.missing.key}` } };
  return { slots: chargeSlots(prepared), note: noteOf(prepared) };
}

/** Netzladen als `charge`, eingeplantes Halten als `hold` */
function chargeSlots(prepared: Ready): OutlookSlot[] {
  return prepared.plan.quarters
    .filter((quarter) => quarter.chargeWh > 0 || quarter.hold)
    .map(({ start, end, chargeWh }) => {
      const value = chargeWh > 0 ? ("charge" as const) : ("hold" as const);
      return { start, end, kind: "battery-mode", value };
    });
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
