import type { DeviceTestResult, DeviceTypeInfo, DiscoveryEntry } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { missingSuggested } from "@voltgate/sdk/internal";
import {
  back,
  blockName,
  blockOfError,
  choiceOf,
  connect,
  detectedLine,
  detectedOf,
  draftOf,
  initialFunctions,
  isServiceConnection,
  makerIcon,
  makersOf,
  nextAction,
  nextFunction,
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
  it("Typ ohne Fund und ohne Defaults: Name des Typs, leere Werte", () => {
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

  it("belegt das Formular mit den Defaults des Typs vor, Werte eines Fundes gehen vor", () => {
    const fields = [
      { type: "string", key: "host", label: "x.host", default: "plug.local" },
      { type: "string", key: "topic", label: "x.topic", required: true },
      { type: "boolean", key: "ended", label: "x.ended", default: true },
      { type: "boolean", key: "started", label: "x.started", default: false },
    ] as const;
    const withDefaults = { ...PLUG, config: { fields: [...fields] } };
    const defaults = { host: "plug.local", ended: true, started: false };
    expect(choiceOf(withDefaults, translate).values).toEqual(defaults);
    expect(choiceOf(withDefaults, translate, entry).values).toEqual({
      ...defaults,
      host: "192.168.1.71",
    });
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

describe("draftOf", () => {
  const base = { addon: "shelly", type: "plug", name: "Truhe", config: { host: "10.0.0.2" } };

  it("übernimmt provides und model aus dem Test in Entwurf und Body", () => {
    const result = { ...OK, provides: ["switch@1"], model: "Shelly Plus Plug S" };
    expect(draftOf(base, PLUG, result, "10.0.0.2")).toEqual({
      body: { ...base, provides: ["switch@1"], model: "Shelly Plus Plug S" },
      provides: ["switch@1"],
      model: "Shelly Plus Plug S",
      result,
      host: "10.0.0.2",
    });
  });

  it("übernimmt die Kennung aus dem Test in den Body", () => {
    const result = { ...OK, identity: "SN-1234" };
    expect(draftOf(base, PLUG, result).body).toEqual({ ...base, identity: "SN-1234" });
  });

  it("fällt ohne Erkennung auf die provides des Typs zurück, der Body bleibt ohne", () => {
    const made = draftOf(base, PLUG, OK);
    expect(made.body).toEqual(base);
    expect(made.provides).toEqual(["switch@1", "meter.power@1"]);
    expect(made.model).toBeUndefined();
  });
});

describe("detectedLine", () => {
  const words = (key: string, params?: Record<string, string | number>) =>
    key === "shell.devices.detectedLine" ? `Erkannt: ${params?.list}` : key.split(".").at(-1)!;

  it("verbindet die Wörter nach der Sprache, fremde Capabilities entfallen", () => {
    expect(detectedLine(["meter.power@1", "switch@1"], words, "de")).toBe(
      "Erkannt: switch und meter",
    );
    expect(detectedLine(["acme.x@1", "battery@1"], words, "en")).toBe("Erkannt: battery");
    expect(detectedLine(["acme.x@1"], words, "de")).toBe("");
  });
});

describe("detectedOf", () => {
  it("nur nach erfolgreichem Test, nur was das Ergebnis nennt", () => {
    expect(detectedOf(undefined)).toEqual({});
    expect(detectedOf({ ...FAILED, provides: ["switch@1"] })).toEqual({});
    expect(detectedOf(OK)).toEqual({});
    expect(detectedOf({ ...OK, provides: ["meter.power@1"], model: "Pro 3EM" })).toEqual({
      provides: ["meter.power@1"],
      model: "Pro 3EM",
    });
    expect(detectedOf({ ...OK, identity: "SN-1234" })).toEqual({ identity: "SN-1234" });
    expect(detectedOf({ ...FAILED, identity: "SN-1234" })).toEqual({});
  });
});

describe("Startblöcke und Namen im Formular „Einordnen“", () => {
  const ESS = ["meter.power@1", "battery@1", "battery.control@1"];
  const names: Record<string, string> = {
    "shell.devices.fn.storage": "Speicher",
    "shell.devices.fn.producer": "Erzeuger",
    "shell.devices.fn.grid": "Netzanschluss",
    "shell.devices.fn.consumer": "Verbraucher",
  };
  const words = (key: string) => names[key] ?? key;
  /** Namen der Startblöcke wie im Formular */
  const start = (missing: ("storage" | "producer" | "grid")[], firstFree?: "consumer") => {
    const fns = initialFunctions(missing, firstFree);
    return fns.map((fn) => blockName("LG ESS", fn, fns.length === 1, words));
  };

  it("ESS neu: zwei Blöcke „Speicher“ und „Erzeuger“", () => {
    const missing = missingSuggested(["storage", "producer"], ESS, [], false);
    expect(initialFunctions(missing, "consumer")).toEqual(["storage", "producer"]);
    expect(start(["storage", "producer"])).toEqual(["LG ESS Speicher", "LG ESS Erzeuger"]);
  });

  it("ohne Vorschlag: ein Block mit der ersten freien Funktion und dem Verbindungsnamen", () => {
    expect(initialFunctions([], "consumer")).toEqual(["consumer"]);
    expect(initialFunctions([], undefined)).toEqual([""]);
    expect(start([], "consumer")).toEqual(["LG ESS"]);
  });

  it("Dienst-Verbindung (Prognose, Tarif, Wetter, Benachrichtigung): ein Block „Dienst“ mit dem Verbindungsnamen", () => {
    expect(isServiceConnection(["forecast.pv@1"])).toBe(true);
    expect(isServiceConnection(["tariff.prices@1", "weather@1"])).toBe(true);
    expect(isServiceConnection(["meter.power@1", "tariff.prices@1"])).toBe(false);
    expect(isServiceConnection([])).toBe(true);
    expect(initialFunctions([], undefined, true)).toEqual(["service"]);
    expect(blockName("Dachfläche Haus", "service", true, words)).toBe("Dachfläche Haus");
  });

  it("Vorschlag „Netz“ mit einem Block: Verbindungsname", () => {
    expect(start(["grid"])).toEqual(["LG ESS"]);
  });

  it("an einer Verbindung mit Geräten: „<Verbindung> <Funktion>“", () => {
    expect(blockName("LG ESS", "producer", false, words)).toBe("LG ESS Erzeuger");
    expect(blockName("LG ESS", "", false, words)).toBe("");
  });

  it("kürzt auf 80 Zeichen und behält die Funktion", () => {
    const long = "x".repeat(80);
    const name = blockName(long, "producer", false, words);
    expect(name).toHaveLength(80);
    expect(name.endsWith(" Erzeuger")).toBe(true);
    expect(blockName("y".repeat(90), "producer", true, words)).toHaveLength(80);
  });

  it("Link: nächste fehlende Funktion, sonst die erste freie", () => {
    expect(nextFunction(["producer"], ["consumer", "producer"])).toBe("producer");
    expect(nextFunction([], ["consumer", "producer"])).toBe("consumer");
    expect(nextFunction([], [])).toBeUndefined();
  });
});
