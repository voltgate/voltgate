import type { HttpError } from "@voltgate/sdk/internal";
import { describe, expect, it } from "vitest";
import {
  type AssetCheck,
  type AssetFields,
  checkAsset,
  storedSettings,
} from "../../src/assets/asset-check.js";

const CHECK: AssetCheck = {
  provides: ["switch@1", "meter.power@1"],
  others: [],
  hasGrid: false,
  rooms: new Set(["keller"]),
  circuits: new Set(["uv"]),
  consumers: new Set(["wallbox"]),
};

/** `null`, wenn das Gerät gültig ist, sonst Status, Code und Details */
function problem(fields: AssetFields, check: Partial<AssetCheck> = {}) {
  try {
    checkAsset(fields, { ...CHECK, ...check });
    return null;
  } catch (err) {
    const { status, code, details } = err as HttpError;
    return { status, code, details };
  }
}

describe("checkAsset: Typ der Verbindung unbekannt", () => {
  const unknown = { provides: undefined };

  it("erlaubt nur die bisherige Funktion", () => {
    const previous = { ...unknown, previous: "consumer" as const };
    expect(problem({ function: "consumer", room: "keller" }, previous)).toBeNull();
    expect(problem({ function: "measurement" }, previous)).toMatchObject({
      status: 422,
      code: "function-invalid",
    });
    expect(problem({ function: "consumer" }, unknown)).toMatchObject({ code: "function-invalid" });
  });

  it("prüft Raum und Stromkreis trotzdem", () => {
    const previous = { ...unknown, previous: "consumer" as const };
    expect(problem({ function: "consumer", room: "weg" }, previous)).toEqual({
      ...{ status: 404, code: "room-not-found", details: { id: "weg" } },
    });
    expect(problem({ function: "consumer", circuit: "weg" }, previous)).toEqual({
      ...{ status: 404, code: "circuit-not-found", details: { id: "weg" } },
    });
  });
});

describe("checkAsset: Funktion", () => {
  it("meldet unpassende, belegte und doppelte Funktionen", () => {
    expect(problem({ function: "consumer" })).toBeNull();
    expect(problem({ function: "storage" })).toEqual({
      ...{ status: 422, code: "function-invalid" },
      details: { function: "storage", provides: ["switch@1", "meter.power@1"] },
    });
    expect(problem({ function: "consumer" }, { others: [{ function: "consumer" }] })).toMatchObject(
      { status: 409, code: "capability-in-use" },
    );
    const grid = { provides: ["meter.power@1"], hasGrid: true };
    expect(problem({ function: "grid" }, grid)).toMatchObject({ status: 409, code: "grid-exists" });
  });
});

describe("checkAsset: Settings", () => {
  const storage = { provides: ["battery@1", "meter.power@1"] };

  it("lehnt Settings an einem Gerät ab, das kein Speicher ist", () => {
    expect(problem({ function: "consumer", settings: {} })).toBeNull();
    expect(problem({ function: "consumer", settings: { capacity: 10 } })).toEqual({
      ...{ status: 422, code: "settings-invalid" },
      details: { fields: { settings: { code: "invalid" } } },
    });
  });

  it("prüft Werte und Verbraucher eines Speichers je Feld", () => {
    const check = (settings: Record<string, unknown>) =>
      problem({ function: "storage", settings }, storage);
    expect(check({ capacity: 10, holdWhile: ["wallbox"] })).toBeNull();
    const failed = check({ capacity: 0, holdWhile: ["weg"] });
    expect(failed).toMatchObject({ status: 422, code: "settings-invalid" });
    expect(Object.keys(failed?.details?.fields as object).sort()).toEqual([
      "capacity",
      "holdWhile",
    ]);
  });
});

describe("storedSettings", () => {
  it("behält beim Speicher nur gültige Werte, sonst nichts", () => {
    expect(storedSettings("storage", { capacity: 10, unknown: 1 })).toEqual({ capacity: 10 });
    expect(storedSettings("storage")).toEqual({});
    expect(storedSettings("consumer", { capacity: 10 })).toEqual({});
  });
});
