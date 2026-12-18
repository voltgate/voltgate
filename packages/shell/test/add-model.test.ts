import type { DeviceTestResult, DeviceTypeInfo, DiscoveryEntry } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  back,
  blockOfError,
  choiceOf,
  connect,
  makerIcon,
  makersOf,
  nextAction,
  pick,
  type Draft,
} from "../src/pages/devices/add-model.js";

const translate = (key: string) => `«${key}»`;
const type = (addon: string, id: string, provides: string[] = []): DeviceTypeInfo => ({
  ...{ addon, type: id, name: `${addon}.type.${id}`, provides },
  ...{ config: { fields: [] }, addonEnabled: true },
});
const PLUG = type("shelly", "plug", ["switch@1", "meter.power@1"]);
const OK: DeviceTestResult = { ok: true, message: { key: "core.test.ok" } };
const FAILED: DeviceTestResult = { ok: false, message: { key: "core.test.failed" } };

const entry: DiscoveryEntry = {
  ...{ id: "e1", addon: "shelly", found: 1, type: "plug", name: "Shelly Plus Plug S" },
  ...{ host: "192.168.1.71", config: { host: "192.168.1.71" }, details: {} },
};

function draft(result = OK): Draft {
  const body = { addon: "shelly", type: "plug", name: "Truhe", config: { host: "10.0.0.2" } };
  return { body, provides: PLUG.provides, result, host: "192.168.1.71" };
}

describe("Schritte von „Gerät hinzufügen“", () => {
  it("Typ ohne Fund: Name des Typs, leere Werte", () => {
    expect(choiceOf(PLUG, translate)).toEqual({
      type: PLUG,
      name: "«shelly.type.plug»",
      values: {},
    });
  });

  it("übernimmt Name, Config und Adresse eines Fundes", () => {
    const choice = choiceOf(PLUG, translate, entry);
    expect(choice).toMatchObject({ name: "Shelly Plus Plug S", host: "192.168.1.71" });
    expect(choice.values).toEqual({ host: "192.168.1.71" });
    expect(pick(choice)).toEqual({ step: 1, choice });
  });

  it("Schritt 3 erst mit erfolgreichem Test", () => {
    const state = pick(choiceOf(PLUG, translate));
    expect(connect(state, draft(FAILED))).toBe(state);
    expect(connect(state, draft())).toMatchObject({ step: 2, draft: draft() });
    expect(connect({ step: 0 }, draft())).toEqual({ step: 0 });
  });

  it("„Weiter“ testet erst, mit erfolgreichem Test geht es weiter", () => {
    expect(nextAction(undefined)).toBe("test");
    expect(nextAction(FAILED)).toBe("test");
    expect(nextAction(OK)).toBe("next");
  });

  it("zurück aus Schritt 3 behält Name, Werte und Test der Verbindung", () => {
    const state = connect(pick(choiceOf(PLUG, translate, entry)), draft());
    const previous = back(state);
    expect(previous.step).toBe(1);
    expect(previous.choice).toMatchObject({
      ...{ name: "Truhe", values: { host: "10.0.0.2" }, result: OK },
      host: "192.168.1.71",
    });
    expect(back(previous)).toEqual({ step: 0 });
  });
});

describe("Hersteller", () => {
  it("gruppiert nach Addon, sortiert nach Name, mit Typnamen und Symbol", () => {
    const types = [
      PLUG,
      type("tibber", "price", ["tariff.prices@1"]),
      type("shelly", "em", ["meter.power@1"]),
      type("goe", "charger", ["charger@1", "meter.power@1"]),
    ];
    const names: Record<string, string> = { shelly: "Shelly", tibber: "Tibber", goe: "go-e" };
    const makers = makersOf(types, (addon) => names[addon] ?? addon, translate);
    expect(makers.map((maker) => maker.name)).toEqual(["go-e", "Shelly", "Tibber"]);
    expect(makers[1]).toMatchObject({
      addon: "shelly",
      summary: "«shelly.type.plug», «shelly.type.em»",
      icon: "plug",
    });
    expect(makers[1]?.types).toHaveLength(2);
    expect(makers.map((maker) => maker.icon)).toEqual(["car", "plug", "tag"]);
  });

  it("Symbol: Speicher vor Zähler", () => {
    expect(makerIcon([type("ess", "ess", ["meter.power@1", "battery@1"])])).toBe("battery");
    expect(makerIcon([type("em", "em", ["meter.power@1"])])).toBe("gauge");
    expect(makerIcon([])).toBe("tag");
  });
});

describe("Fehler je Block", () => {
  const blocks = [
    { fn: "producer", room: "dach", circuit: "" },
    { fn: "storage", room: "keller", circuit: "uv" },
  ];

  it("ordnet Funktion, Raum und Stromkreis dem Block zu", () => {
    expect(blockOfError(blocks, "capability-in-use", { function: "storage" })).toBe(1);
    expect(blockOfError(blocks, "grid-exists", { function: "grid" })).toBe(-1);
    expect(blockOfError(blocks, "room-not-found", { id: "dach" })).toBe(0);
    expect(blockOfError(blocks, "circuit-not-found", { id: "uv" })).toBe(1);
  });

  it("andere Fehler gehören unter alle Blöcke", () => {
    expect(blockOfError(blocks, "settings-invalid", { fields: {} })).toBe(-1);
  });
});
