import { describe, expect, it } from "vitest";
import {
  argsErrors,
  commandOf,
  datapointError,
  isConfirmed,
  publishErrors,
} from "../../src/internal/index.js";
import { CORE_CAPABILITIES } from "../../src/schema/index.js";

const capability = (id: string) => CORE_CAPABILITIES.find((c) => c.id === id)!;

describe("datapointError", () => {
  it.each([
    [{ key: "p", type: "number", label: "x", min: 0 }, -1, "must be >= 0"],
    [{ key: "p", type: "number", label: "x" }, Number.NaN, "must be a number"],
    [{ key: "p", type: "integer", label: "x" }, 1.5, "must be an integer"],
    [{ key: "p", type: "integer", label: "x", values: [1, 3] }, 2, "unknown value"],
    [{ key: "p", type: "boolean", label: "x" }, 1, "must be a boolean"],
    [{ key: "p", type: "enum", label: "x", values: ["a"] }, "b", "unknown value"],
    [{ key: "p", type: "list", label: "x" }, [1, "a"], "list items must be number"],
  ] as const)("lehnt %o mit %o ab", (def, value, message) => {
    expect(datapointError(def as never, value)).toBe(message);
  });

  it("prüft Zeitfenster mit eigenem Schlüssel", () => {
    const def = { key: "slots", type: "slots", label: "x", slotKey: "price" } as const;
    expect(datapointError(def, [{ start: 0, end: 10, price: 0.3 }])).toBeNull();
    expect(datapointError(def, [{ start: 10, end: 10, price: 0.3 }])).toContain("slot must be");
    expect(datapointError(def, [{ start: 0, end: 10, value: 0.3 }])).toContain("price");
  });
});

describe("weather@1", () => {
  it("kennt die Wetterlagen und lässt optionale Datenpunkte weg (wie der Harness)", () => {
    const weather = capability("weather@1");
    const full = {
      ...{ temperature: 17, condition: "clear", cloudCover: 10, isDay: true },
      ...{ source: "Open-Meteo", sourceUrl: "https://open-meteo.com/" },
    };
    expect(publishErrors(weather, full)).toEqual({});
    expect(publishErrors(weather, { temperature: -3, cloudCover: 100, isDay: false })).toEqual({});
    expect(publishErrors(weather, { condition: "hail", cloudCover: 101 })).toEqual({
      condition: "unknown value",
      cloudCover: "must be <= 100",
    });
    expect(weather.datapoints.filter((d) => d.optional).map((d) => d.key)).toEqual([
      "condition",
      "source",
      "sourceUrl",
    ]);
  });
});

describe("Meldungen und Befehle", () => {
  it("erlaubt Teilmeldungen, lehnt unbekannte Schlüssel ab", () => {
    const meter = capability("meter.power@1");
    expect(publishErrors(meter, { power: 1200 })).toEqual({});
    expect(publishErrors(meter, { power: "x", foo: 1 })).toEqual({
      power: "must be a number",
      foo: "unknown datapoint",
    });
  });

  it("verlangt alle Argumente und erkennt die Bestätigung", () => {
    const set = commandOf(capability("switch@1"), "set")!;
    expect(argsErrors(set, {})).toEqual({ on: "required" });
    expect(argsErrors(set, { on: true })).toEqual({});
    expect(isConfirmed(set, { on: true }, { on: false })).toBe(false);
    expect(isConfirmed(set, { on: true }, { on: true, power: 5 })).toBe(true);
    expect(commandOf(capability("switch@1"), "toggle")).toBeUndefined();
  });

  it("jede Bestätigung der Core-Capabilities verweist auf Datenpunkt und Argument", () => {
    for (const def of CORE_CAPABILITIES) {
      const keys = def.datapoints.map((d) => d.key);
      for (const command of def.commands ?? []) {
        for (const [datapoint, arg] of Object.entries(command.confirms ?? {})) {
          expect(keys).toContain(datapoint);
          expect(command.args.map((a) => a.key)).toContain(arg);
        }
      }
    }
  });
});
