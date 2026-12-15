import type { DatapointEntry } from "@voltgate/sdk/schema";
import { CORE_CAPABILITIES } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  datapointDef,
  DatapointCache,
  mainEntry,
  valueText,
} from "../src/pages/settings/device-view.js";

function entry(
  capability: string,
  key: string,
  value: unknown,
  extra: Partial<DatapointEntry> = {},
): DatapointEntry {
  return {
    device: "d",
    capability,
    key,
    value,
    ts: 0,
    quality: "good",
    ...extra,
  };
}

describe("Anzeige von Datenpunkten", () => {
  it("wählt die Leistung vor dem Schaltzustand als Hauptwert", () => {
    const on = entry("switch@1", "on", true);
    const power = entry("meter.power@1", "power", 40, { unit: "W" });
    expect(mainEntry([on, power])).toBe(power);
    expect(mainEntry([on])).toBe(on);
    expect(mainEntry([])).toBeUndefined();
  });

  it("zeigt Wahrheitswerte, Aufzählungen und Zeitfenster als Text", () => {
    const defs = [...CORE_CAPABILITIES];
    const status = entry("charger@1", "status", "charging");
    const slots = entry("tariff.prices@1", "slots", [{ start: 0, end: 1, price: 30 }]);
    expect(valueText(entry("switch@1", "on", false))).toBe("Off");
    // Ohne Core-Texte bleibt der Rohwert der Aufzählung stehen
    expect(valueText(status, datapointDef(defs, status))).toBe("charging");
    expect(valueText(slots, datapointDef(defs, slots))).toBe("1 time slots");
  });

  it("meldet, wenn sich die Qualität eines Datenpunkts ändert", () => {
    const cache = new DatapointCache();
    expect(cache.apply([entry("battery@1", "soc", 50)])).toBe(false);
    expect(cache.apply([entry("battery@1", "soc", 51)])).toBe(false);
    expect(cache.apply([entry("battery@1", "soc", 51, { quality: "stale" })])).toBe(true);
    expect(cache.forDevice("d")).toHaveLength(1);
    expect(cache.forDevice("x")).toEqual([]);
  });
});
