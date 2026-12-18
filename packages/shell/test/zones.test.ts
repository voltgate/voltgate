import { describe, expect, it } from "vitest";
import { zoneFor } from "../src/pages/house/house-model.js";
import { ZONES } from "../src/pages/house/zones.js";

const SUPPORTED = new Set(Intl.supportedValuesOf("timeZone"));

describe("zoneFor", () => {
  it.each([
    ["Freiburg", "de", 47.99, 7.84, "Europe/Berlin"],
    ["Konstanz", "de", 47.66, 9.18, "Europe/Berlin"],
    ["Amsterdam", "nl", 52.37, 4.9, "Europe/Amsterdam"],
    ["Kopenhagen", "dk", 55.68, 12.57, "Europe/Copenhagen"],
    ["Lissabon", "pt", 38.72, -9.14, "Europe/Lisbon"],
    ["Funchal", "pt", 32.65, -16.91, "Atlantic/Madeira"],
    ["New York", "us", 40.71, -74.0, "America/New_York"],
    ["Denver", "us", 39.74, -104.99, "America/Denver"],
    ["Los Angeles", "us", 34.05, -118.24, "America/Los_Angeles"],
  ])("%s → %s", (_, country, lat, lon, zone) => {
    expect(zoneFor(country, lat, lon, SUPPORTED)).toBe(zone);
  });

  it("unbekanntes Land, kein Land oder keine bekannte Zone → null", () => {
    expect(zoneFor("xx", 0, 0, SUPPORTED)).toBeNull();
    expect(zoneFor(null, 0, 0, SUPPORTED)).toBeNull();
    expect(zoneFor("de", 48, 8, new Set())).toBeNull();
  });

  it("nimmt den Namen, den der Browser führt", () => {
    const kyiv = zoneFor("ua", 50.45, 30.52, SUPPORTED);
    expect(kyiv === "Europe/Kyiv" || kyiv === "Europe/Kiev").toBe(true);
    expect(zoneFor("de", 48, 8, new Set(["Europe/Busingen"]))).toBe("Europe/Busingen");
  });

  it("Tabelle aus zone.tab: Länder klein, erste Zone die Hauptzone", () => {
    expect(ZONES.de?.[0]?.[2]).toBe("Europe/Berlin");
    expect(Object.keys(ZONES).every((code) => /^[a-z]{2}$/.test(code))).toBe(true);
  });
});
