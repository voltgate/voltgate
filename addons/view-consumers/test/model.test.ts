import type { AppliedDirective, ConsumerStatus } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  directiveText,
  manualText,
  modeOptions,
  reasonText,
  rowsOf,
  settingsSchema,
  splitConsumers,
  switchOnThreshold,
} from "../src/model.js";

const status = (id: string, extra: Partial<ConsumerStatus> = {}): ConsumerStatus => ({
  id,
  name: id,
  kind: "switch",
  device: id,
  priority: 1,
  mode: "smart",
  on: false,
  power: 0,
  quality: "good",
  current: null,
  learnedPower: null,
  sessionEnergy: 0,
  reason: null,
  reachable: true,
  manual: null,
  circuits: [],
  directive: null,
  ...extra,
});

describe("view-consumers model", () => {
  it("trennt geregelte (nach Priorität) und gemessene (nach Name) Verbraucher", () => {
    const list = [
      status("zwei", { priority: 2 }),
      status("zaehler", { kind: "meter", priority: 3 }),
      status("eins", { priority: 1 }),
      status("auto", { kind: "meter", priority: 4 }),
    ];
    const { controlled, measured } = splitConsumers(list, "de");
    expect(controlled.map((c) => c.id)).toEqual(["eins", "zwei"]);
    expect(measured.map((c) => c.id)).toEqual(["auto", "zaehler"]);
  });

  it("zeigt Strom bei der Wallbox und Energie erst nach dem Einschalten", () => {
    expect(rowsOf(status("a")).map((r) => r.key)).toEqual(["power"]);
    const wallbox = status("w", { kind: "charger", current: 8, sessionEnergy: 1200 });
    expect(rowsOf(wallbox)).toEqual([
      { key: "power", value: 0, unit: "W" },
      { key: "current", value: 8, unit: "A" },
      { key: "session", value: 1200, unit: "Wh" },
    ]);
  });

  it("übersetzt Begründung und Modi", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;
    const reason = { key: "core.reason.onDelay", params: { seconds: 30 } };
    expect(reasonText(status("a", { reason }), t)).toBe('core.reason.onDelay:{"seconds":30}');
    expect(reasonText(status("a"), t)).toBe("–");
    expect(modeOptions(t).map((o) => o.label)).toEqual([
      "core.control.mode.off",
      "core.control.mode.smart",
      "core.control.mode.on",
    ]);
  });

  it("wählt Felder je Art und rechnet die Einschaltschwelle", () => {
    const keys = (kind: ConsumerStatus["kind"]) => settingsSchema(kind).fields.map((f) => f.key);
    expect(keys("switch")).toContain("nominalPower");
    expect(keys("switch")).not.toContain("maxPower");
    expect(keys("charger")).not.toContain("nominalPower");
    expect(keys("switch")).not.toContain("phaseSwitch");
    expect(keys("charger")).toContain("phaseSwitch");
    const onManual = (kind: ConsumerStatus["kind"]) =>
      settingsSchema(kind).fields.find((f) => f.key === "onManual");
    expect(onManual("charger")).toMatchObject({ default: "keep" });
    expect(onManual("switch")).toMatchObject({ default: "expire" });
    expect(switchOnThreshold({ nominalPower: 1800, sunShare: 80 }, null)).toBe(1440);
    expect(switchOnThreshold({ sunShare: 50 }, 1000)).toBe(500);
    expect(switchOnThreshold({}, null)).toBeNull();
  });

  it("beschreibt die Handschaltung mit Ablauf bzw. ohne Ende", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;
    const until = new Date(2026, 5, 22, 0, 0).getTime();
    const expiring = status("a", { manual: { mode: "on", since: 0, until } });
    expect(manualText(expiring, t, "de")).toBe(
      'view-consumers.manualUntil:{"state":"view-consumers.on","mode":"core.control.mode.smart","time":"00:00"}',
    );
    const kept = status("a", { manual: { mode: "off", since: 0, until: null } });
    expect(manualText(kept, t, "de")).toBe(
      'view-consumers.manualKeep:{"state":"view-consumers.off"}',
    );
    expect(manualText(status("a"), t, "de")).toBeNull();
  });

  it("nennt die wirksame Vorgabe mit Strategie und Ablauf", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;
    const until = new Date(2026, 5, 22, 13, 15).getTime();
    const directive: AppliedDirective = {
      ...{ target: "a", kind: "force-on", until, reason: { key: "x.reason" } },
      ...{ addon: "strategy-tariff", strategy: "tariff", name: "strategy-tariff.strategy.name" },
    };
    expect(directiveText(status("a", { directive }), t, "de")).toBe(
      'view-consumers.directive:{"strategy":"strategy-tariff.strategy.name","time":"13:15"}',
    );
    expect(directiveText(status("a"), t, "de")).toBeNull();
  });
});
