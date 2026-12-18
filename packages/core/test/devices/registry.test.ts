import type { DeviceTypeDef } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  checkProvides,
  effectiveProvides,
  providesViolation,
} from "../../src/devices/device-types.js";
import { parseProvides } from "../../src/devices/device-store.js";

const PLUG: DeviceTypeDef = {
  type: "plug",
  name: "x.type.plug",
  provides: ["switch@1", "meter.power@1"],
};

describe("effectiveProvides", () => {
  it("ohne Erkennung gelten die provides des Typs", () => {
    expect(effectiveProvides({ provides: null }, PLUG)).toEqual(["switch@1", "meter.power@1"]);
  });

  it("die erkannte Teilmenge gilt", () => {
    expect(effectiveProvides({ provides: ["meter.power@1"] }, PLUG)).toEqual(["meter.power@1"]);
  });

  it("nimmt ein Update eine Capability aus dem Typ, entfällt sie auch gespeichert", () => {
    const updated = { ...PLUG, provides: ["meter.power@1"] };
    expect(effectiveProvides({ provides: ["switch@1", "meter.power@1"] }, updated)).toEqual([
      "meter.power@1",
    ]);
  });
});

describe("checkProvides", () => {
  it("nimmt Teilmengen, lehnt fremde und leere Listen ab", () => {
    expect(providesViolation(PLUG, ["switch@1"])).toBeNull();
    expect(providesViolation(PLUG, ["battery@1"])).toBe("battery@1");
    expect(providesViolation(PLUG, [])).toBe("");
    expect(providesViolation({ ...PLUG, provides: [] }, [])).toBeNull();
    expect(() => checkProvides(PLUG, ["battery@1"])).toThrow(
      expect.objectContaining({ status: 422, code: "provides-invalid" }),
    );
  });
});

describe("parseProvides", () => {
  it("liest JSON-Listen, Ungültiges gilt als unbekannt", () => {
    expect(parseProvides(null)).toBeNull();
    expect(parseProvides('["switch@1"]')).toEqual(["switch@1"]);
    expect(parseProvides("kaputt")).toBeNull();
    expect(parseProvides('{"a":1}')).toBeNull();
    expect(parseProvides("[1]")).toBeNull();
  });
});
