import { describe, expect, it } from "vitest";
import {
  allowedFunctions,
  assetCapability,
  capabilityLoss,
  hasSwitchOption,
  storedSwitchable,
  controlOwner,
  functionProblem,
  missingSuggested,
  openFunctions,
  reservedCapabilities,
  usedCapabilities,
  type AssetFn,
} from "../../src/internal/index.js";

const LG_ESS = ["meter.power@1", "battery@1", "battery.control@1"];
const SHELLY = ["switch@1", "meter.power@1"];
const PLAIN_SWITCH = ["switch@1"];
const GOE = ["charger@1", "charger.phases@1", "meter.power@1"];
const TARIFF = ["tariff.prices@1"];

describe("assetCapability", () => {
  it.each([
    ["grid", false, ["meter.power@1"], "meter.power@1"],
    ["producer", false, LG_ESS, "meter.power@1"],
    ["storage", true, LG_ESS, "battery@1"],
    ["storage", false, LG_ESS, "battery@1"],
    ["measurement", false, SHELLY, "meter.power@1"],
    ["consumer", true, SHELLY, "switch@1"],
    ["consumer", false, SHELLY, "meter.power@1"],
    ["consumer", true, PLAIN_SWITCH, "switch@1"],
    ["consumer", false, PLAIN_SWITCH, null],
    ["consumer", true, GOE, "charger@1"],
    ["consumer", false, GOE, "meter.power@1"],
    ["consumer", true, ["meter.power@1"], "meter.power@1"],
    ["service", false, TARIFF, null],
    ["producer", false, PLAIN_SWITCH, null],
  ] as const)("%s (Erlaubnis %s) an %j → %s", (fn, switchable, provides, expected) => {
    expect(assetCapability(fn, switchable, provides)).toBe(expected);
  });

  it("nimmt ohne bekannte Capabilities die übliche der Funktion", () => {
    expect(assetCapability("consumer", true, undefined)).toBe("switch@1");
    expect(assetCapability("consumer", false, undefined)).toBe("meter.power@1");
    expect(assetCapability("storage", true, undefined)).toBe("battery@1");
    expect(assetCapability("grid", false, undefined)).toBe("meter.power@1");
  });
});

describe("reservedCapabilities", () => {
  it("belegt Schalter und Zähler eines Verbrauchers unabhängig von der Erlaubnis", () => {
    expect(reservedCapabilities("consumer", SHELLY)).toEqual(["switch@1", "meter.power@1"]);
    expect(reservedCapabilities("consumer", GOE)).toEqual(["charger@1", "meter.power@1"]);
    expect(reservedCapabilities("consumer", PLAIN_SWITCH)).toEqual(["switch@1"]);
  });

  it("trennt PV und Speicher an einer LG-ESS-Verbindung", () => {
    expect(reservedCapabilities("producer", LG_ESS)).toEqual(["meter.power@1"]);
    expect(reservedCapabilities("storage", LG_ESS)).toEqual(["battery@1", "battery.control@1"]);
  });

  it("Dienste belegen nur ihren Platz", () => {
    expect(reservedCapabilities("service", TARIFF)).toEqual(["service"]);
  });
});

describe("controlOwner", () => {
  it.each([
    ["switch@1", "consumer"],
    ["charger@1", "consumer"],
    ["charger.phases@1", "consumer"],
    ["battery.control@1", "storage"],
    ["meter.power@1", null],
    ["tariff.prices@1", null],
  ])("%s → %s", (capability, owner) => {
    expect(controlOwner(capability)).toBe(owner);
  });
});

describe("allowedFunctions und functionProblem", () => {
  it("LG ESS: PV und Speicher, danach keine zweite PV", () => {
    expect([...allowedFunctions(LG_ESS, new Set(), false)].sort()).toEqual([
      "consumer",
      "grid",
      "measurement",
      "producer",
      "storage",
    ]);
    const used = usedCapabilities([{ function: "producer" }], LG_ESS);
    expect([...allowedFunctions(LG_ESS, used, false)]).toEqual(["storage"]);
    expect(functionProblem("measurement", LG_ESS, used, false)).toBe("capability-in-use");
  });

  it("Shelly: ein Verbraucher belegt auch den Zähler", () => {
    const used = usedCapabilities([{ function: "consumer" }], SHELLY);
    expect(functionProblem("measurement", SHELLY, used, false)).toBe("capability-in-use");
    expect(functionProblem("storage", SHELLY, new Set(), false)).toBe("function-invalid");
  });

  it("Netz nur einmal", () => {
    expect(functionProblem("grid", ["meter.power@1"], new Set(), true)).toBe("grid-exists");
  });

  it("Dienste nur für anlagenweite Capabilities und einmal je Verbindung", () => {
    expect([...allowedFunctions(TARIFF, new Set(), false)]).toEqual(["service"]);
    expect([...allowedFunctions([], new Set(), false)]).toEqual(["service"]);
    const used = usedCapabilities([{ function: "service" }], TARIFF);
    expect(functionProblem("service", TARIFF, used, false)).toBe("capability-in-use");
    expect(functionProblem("service", SHELLY, new Set(), false)).toBe("function-invalid");
  });
});

describe("openFunctions und missingSuggested", () => {
  const ESS: AssetFn[] = ["storage", "producer"];
  const own = (...fns: AssetFn[]) => fns.map((fn) => ({ function: fn }));

  it("ESS nur mit Speicher: Erzeuger fehlt", () => {
    expect(openFunctions(LG_ESS, own("storage"), true)).toContain("producer");
    expect(missingSuggested(ESS, LG_ESS, own("storage"), true)).toEqual(["producer"]);
  });

  it("ESS mit Speicher und Erzeuger ist vollständig", () => {
    expect(openFunctions(LG_ESS, own("storage", "producer"), false)).toEqual([]);
    expect(missingSuggested(ESS, LG_ESS, own("storage", "producer"), false)).toEqual([]);
  });

  it("ESS ohne Batterie: nur der Erzeuger, danach nichts frei", () => {
    const meter = ["meter.power@1"];
    expect(missingSuggested(ESS, meter, [], true)).toEqual(["producer"]);
    expect(openFunctions(meter, own("producer"), true)).toEqual([]);
  });

  it("go-e als Verbraucher und Shelly als Messpunkt sind vollständig", () => {
    expect(openFunctions(GOE, own("consumer"), false)).toEqual([]);
    expect(openFunctions(SHELLY, own("measurement"), false)).toEqual([]);
    expect(openFunctions(SHELLY, own("consumer"), false)).toEqual([]);
  });

  it("Netz nur, solange es keines gibt", () => {
    expect(missingSuggested(["grid"], ["meter.power@1"], [], true)).toEqual([]);
    expect(missingSuggested(["grid"], ["meter.power@1"], [], false)).toEqual(["grid"]);
  });

  it("neue Verbindung eines ESS: Speicher und Erzeuger in dieser Reihenfolge", () => {
    expect(missingSuggested(ESS, LG_ESS, [], false)).toEqual(["storage", "producer"]);
  });

  it("überspringt vergebene Funktionen und solche ohne freie Capability", () => {
    expect(missingSuggested(["producer", "measurement"], LG_ESS, [], false)).toEqual(["producer"]);
    expect(missingSuggested(ESS, LG_ESS, own("producer"), false)).toEqual(["storage"]);
  });

  it("nennt keine Dienste als offene Funktion", () => {
    expect(openFunctions(TARIFF, [], false)).toEqual([]);
  });
});

describe("hasSwitchOption und storedSwitchable", () => {
  it("„Schalten erlauben“ nur für Verbraucher mit Schalter oder Wallbox", () => {
    expect(hasSwitchOption("consumer", SHELLY)).toBe(true);
    expect(hasSwitchOption("consumer", GOE)).toBe(true);
    expect(hasSwitchOption("consumer", ["meter.power@1"])).toBe(false);
    expect(hasSwitchOption("storage", LG_ESS)).toBe(false);
    expect(hasSwitchOption("producer", LG_ESS)).toBe(false);
  });

  it("Speicher immer, Verbraucher nach Wunsch, wo es passt, sonst nie", () => {
    expect(storedSwitchable("storage", false, LG_ESS)).toBe(true);
    expect(storedSwitchable("storage", false, undefined)).toBe(true);
    expect(storedSwitchable("consumer", true, SHELLY)).toBe(true);
    expect(storedSwitchable("consumer", false, SHELLY)).toBe(false);
    expect(storedSwitchable("consumer", true, ["meter.power@1"])).toBe(false);
    expect(storedSwitchable("consumer", true, undefined)).toBe(true);
    expect(storedSwitchable("producer", true, LG_ESS)).toBe(false);
  });
});

describe("capabilityLoss", () => {
  const asset = (id: string, fn: AssetFn, switchable = false) => ({ id, function: fn, switchable });
  const METER = ["meter.power@1"];

  it("Verbraucher mit Erlaubnis verliert das Schalten: Erlaubnis entziehen", () => {
    expect(capabilityLoss([asset("trockner", "consumer", true)], SHELLY, METER)).toEqual({
      revoke: ["trockner"],
      invalid: [],
    });
  });

  it("Verbraucher ohne Erlaubnis bleibt unverändert", () => {
    expect(capabilityLoss([asset("trockner", "consumer")], SHELLY, METER)).toEqual({
      revoke: [],
      invalid: [],
    });
  });

  it("Wallbox ohne charger@1, aber mit Schalter: Erlaubnis entziehen", () => {
    const after = ["switch@1", "meter.power@1"];
    expect(capabilityLoss([asset("wallbox", "consumer", true)], GOE, after).revoke).toEqual([
      "wallbox",
    ]);
  });

  it("Speicher ohne battery@1 und Messpunkt ohne Messung passen nicht mehr", () => {
    const assets = [asset("pv", "producer"), asset("speicher", "storage", true)];
    expect(capabilityLoss(assets, LG_ESS, METER)).toEqual({ revoke: [], invalid: ["speicher"] });
    expect(capabilityLoss([asset("m", "measurement")], SHELLY, PLAIN_SWITCH)).toEqual({
      revoke: [],
      invalid: ["m"],
    });
  });

  it("Verbraucher ohne Schalten und Messen passt nicht mehr, Dienste nie", () => {
    const assets = [asset("lampe", "consumer", true), asset("tarif", "service")];
    expect(capabilityLoss(assets, SHELLY, ["battery@1"])).toEqual({
      revoke: [],
      invalid: ["lampe"],
    });
  });

  it("mehr Capabilities ändern nichts", () => {
    const assets = [asset("trockner", "consumer", true), asset("m", "consumer")];
    expect(capabilityLoss(assets, PLAIN_SWITCH, SHELLY)).toEqual({ revoke: [], invalid: [] });
  });
});
