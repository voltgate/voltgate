import type { DatapointEntry, LiveNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { levelOf, type LevelInput } from "../src/outlook-level-model.js";
import { envOf, H, NOW } from "./outlook-fixtures.js";

const env = envOf();
const node = (extra: Partial<LiveNode> = {}): LiveNode => ({
  ...{ id: "speicher", type: "storage", name: "Speicher", parent: "grid" },
  ...{ power: 317, soc: 84.6, quality: "good" },
  ...extra,
});
const soc = (ts: number, value = 61, device = "akku"): DatapointEntry => ({
  ...{ device, capability: "battery@1", key: "soc", value, ts, quality: "stale" },
});
const level = (extra: Partial<LevelInput> = {}) =>
  levelOf({ node: node(), device: "akku", datapoints: undefined, now: NOW, ...extra }, env);

describe("levelOf", () => {
  it("aktueller Ladestand mit Zustand", () => {
    expect(level()).toEqual({
      ...{ value: 84.6, text: "85 %", state: "entlädt mit 317 W", stale: false },
    });
    expect(level({ node: node({ power: null }) }).state).toBe("");
  });

  it("veraltet: Uhrzeit aus den Datenpunkten der eigenen Verbindung, am Vortag mit Datum", () => {
    const stale = node({ quality: "stale" });
    const other = soc(NOW - 3 * H, 20, "fremd");
    expect(level({ node: stale, datapoints: [other, soc(NOW - H)] })).toEqual({
      ...{ value: 84.6, text: "85 %", state: "zuletzt um 17:00", stale: true },
    });
    expect(level({ node: stale, datapoints: [soc(NOW - 20 * H)] }).state).toBe(
      "zuletzt am 21.12. um 22:00",
    );
    expect(level({ node: stale, datapoints: [other] }).state).toBe("veraltet");
  });

  it("ohne Live-Wert der letzte Datenpunkt, ohne jeden Wert „–“", () => {
    const missing = node({ quality: "error", soc: null });
    expect(level({ node: missing, datapoints: [soc(NOW - H)] })).toMatchObject({
      ...{ text: "61 %", stale: true },
    });
    expect(level({ node: missing })).toEqual({ value: null, text: "–", state: "", stale: true });
    expect(level({ node: undefined })).toMatchObject({ text: "–", stale: false });
  });
});
