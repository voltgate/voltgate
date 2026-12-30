import type {
  Asset,
  ConsumerStatus,
  EnergyTotals,
  Floor,
  Room,
  StrategyInfo,
} from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  cardsOf,
  durationText,
  pillOf,
  strategiesFor,
  subtitleOf,
  todayOf,
} from "../src/pages/devices/device-model.js";

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const asset = (id: string, fn: Asset["function"], switchable = false): Asset => ({
  ...{ id, device: id, function: fn, name: id, icon: null, room: null, circuit: null },
  ...{ switchable, capability: null, settings: {}, sort: 0, created: 0 },
});
const consumer = (extra: Partial<ConsumerStatus> = {}): ConsumerStatus => ({
  ...{ id: "heizstab", name: "Heizstab", kind: "switch", device: "d", priority: 1 },
  ...{ mode: "smart", on: false, power: 0, quality: "good", current: null, learnedPower: null },
  ...{ sessionEnergy: 0, reason: null, reachable: true, manual: null, circuits: [] },
  ...{ directive: null, threshold: null },
  ...extra,
});
const totals: EnergyTotals = {
  ...{ gridImport: 4200, gridExport: 1300, pv: 18_000, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 9000, consumers: { heizstab: 2500 }, cost: null },
};

describe("pillOf", () => {
  const heizstab = asset("heizstab", "consumer", true);

  it("Smart wartet bzw. an, An, Aus", () => {
    expect(pillOf(heizstab, consumer(), null, t, "de")).toEqual({
      text: "shell.devices.pill.smartWaiting",
      variant: "info",
    });
    expect(pillOf(heizstab, consumer({ on: true }), null, t, "de")?.text).toBe(
      "shell.devices.pill.smartOn",
    );
    expect(pillOf(heizstab, consumer({ mode: "on" }), null, t, "de")).toEqual({
      text: "core.control.mode.on",
      variant: "success",
    });
    expect(pillOf(heizstab, consumer({ mode: "off" }), null, t, "de")?.variant).toBe("neutral");
  });

  it("Handschaltung mit Ablauf bzw. ohne Ende", () => {
    const until = new Date(2026, 5, 22, 13, 30).getTime();
    const manual = { mode: "on" as const, since: 0, until };
    expect(pillOf(heizstab, consumer({ manual }), null, t, "de")).toEqual({
      text: 'shell.devices.pill.manualUntil:{"time":"13:30"}',
      variant: "warning",
    });
    const keep = consumer({ manual: { ...manual, until: null } });
    expect(pillOf(heizstab, keep, null, t, "de")?.text).toBe("shell.devices.pill.manual");
  });

  it("ohne Erlaubnis „Nur Messen“, Speicher mit Strategie, andere ohne Pille", () => {
    const measured = asset("truhe", "consumer");
    expect(pillOf(measured, consumer({ kind: "meter" }), null, t, "de")?.text).toBe(
      "shell.devices.pill.measure",
    );
    expect(
      pillOf(asset("akku", "storage", true), undefined, "Netzladen nach Preis", t, "de"),
    ).toEqual({
      text: 'shell.devices.pill.strategy:{"name":"Netzladen nach Preis"}',
      variant: "success",
    });
    expect(pillOf(asset("akku", "storage", true), undefined, null, t, "de")?.text).toBe(
      "shell.devices.pill.normal",
    );
    expect(pillOf(asset("pv", "producer"), undefined, null, t, "de")).toBeNull();
  });
});

describe("todayOf", () => {
  it("Verbraucher aus consumers, sonst ohne Wert", () => {
    const heizstab = asset("heizstab", "consumer");
    expect(todayOf(heizstab, totals, [heizstab])).toEqual({ kind: "energy", wh: 2500 });
    expect(todayOf(asset("x", "consumer"), totals, [])).toBeNull();
  });

  it("einziger Erzeuger aus pv, bei mehreren nichts", () => {
    const pv = asset("pv", "producer");
    expect(todayOf(pv, totals, [pv])).toEqual({ kind: "energy", wh: 18_000 });
    expect(todayOf(pv, totals, [pv, asset("pv2", "producer")])).toBeNull();
  });

  it("Netz mit Bezug und Einspeisung, Speicher und Messpunkt ohne", () => {
    expect(todayOf(asset("netz", "grid"), totals, [])).toEqual({
      kind: "grid",
      import: 4200,
      export: 1300,
    });
    expect(todayOf(asset("akku", "storage"), totals, [])).toBeNull();
    expect(todayOf(asset("uv", "measurement"), totals, [])).toBeNull();
  });
});

describe("cardsOf", () => {
  it("Verbraucher und Speicher mit Strategien: oben Vorschau, links Strategien, rechts Im Haus, Regelung und Benachrichtigungen", () => {
    const right = ["asset", "control", "notifications"];
    const layout = { top: ["outlook"], left: ["strategies"], right };
    expect(cardsOf("consumer", true)).toEqual(layout);
    expect(cardsOf("storage", true)).toEqual(layout);
  });

  it("ohne passende Strategie bleibt links leer", () => {
    const right = ["asset", "control", "notifications"];
    expect(cardsOf("consumer", false)).toEqual({ top: [], left: [], right });
  });

  it("andere Funktionen nur mit „Im Haus“ und „Benachrichtigungen“", () => {
    for (const fn of ["grid", "producer", "measurement", "service"] as const)
      expect(cardsOf(fn, true)).toEqual({ top: [], left: [], right: ["asset", "notifications"] });
  });
});

describe("strategiesFor", () => {
  const strategy = (key: string, priority: number, targets: StrategyInfo["targets"]) =>
    ({ key, priority, targets }) as StrategyInfo;
  const list = [
    strategy("strategy-tariff/tariff", 2, ["consumer"]),
    strategy("strategy-battery/battery", 3, ["storage"]),
    strategy("strategy-battery/socSwitch", 4, ["consumer"]),
    strategy("strategy-plan/plan", 1, ["consumer"]),
  ];
  const keys = (fn: Asset["function"]) =>
    strategiesFor(asset("x", fn), list).map((each) => each.key);

  it("passende Strategien je Funktion in der Reihenfolge des Hauses", () => {
    expect(keys("consumer")).toEqual([
      "strategy-plan/plan",
      "strategy-tariff/tariff",
      "strategy-battery/socSwitch",
    ]);
    expect(keys("storage")).toEqual(["strategy-battery/battery"]);
    expect(keys("producer")).toEqual([]);
  });
});

describe("subtitleOf", () => {
  const floors: Floor[] = [{ id: "kg", level: -1, name: null }];
  const room = (floor: string | null): Room => ({
    ...{ id: "technik", name: "Technikraum", floor, icon: "bolt", sort: 0 },
  });

  it("Raum, Etage und Typ; draußen „Außen“; ohne Raum nur der Typ", () => {
    expect(subtitleOf(room("kg"), floors, "Shelly Pro 1PM", t)).toBe(
      'Technikraum · shell.house.floor.basementShort:{"n":-1} · Shelly Pro 1PM',
    );
    expect(subtitleOf(room(null), floors, "go-e", t)).toBe(
      "Technikraum · shell.house.outside · go-e",
    );
    expect(subtitleOf(undefined, floors, "Tibber", t)).toBe("Tibber");
  });
});

describe("durationText", () => {
  it("Sekunden, Minuten, Stunden", () => {
    expect(durationText(0)).toBe("0 s");
    expect(durationText(45)).toBe("45 s");
    expect(durationText(900)).toBe("15 min");
    expect(durationText(7200)).toBe("2 h");
    expect(durationText(5400)).toBe("1 h 30 min");
  });
});
