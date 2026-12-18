import { describe, expect, it } from "vitest";
import { checkSettingValues, isFieldVisible, resolveSettings } from "../../src/internal/index.js";
import type { SettingsSchema } from "../../src/schema/index.js";

const label = "t.label";

const schema: SettingsSchema = {
  fields: [
    { type: "string", key: "name", label, required: true, maxLength: 5 },
    { type: "number", key: "power", label, unit: "W", min: 0, max: 1000, step: 10, default: 100 },
    { type: "boolean", key: "cloud", label, default: false },
    {
      type: "select",
      key: "mode",
      label,
      options: [
        { value: "a", label },
        { value: "b", label },
      ],
      default: "a",
    },
    {
      type: "secret",
      key: "token",
      label,
      required: true,
      visibleIf: { field: "cloud", equals: true },
    },
    { type: "host", key: "host", label, visibleIf: { field: "cloud", equals: false } },
    { type: "duration", key: "interval", label, min: 5, default: 30 },
    { type: "list", key: "hosts", label, item: "host", maxItems: 2 },
    { type: "deviceRef", key: "meter", label, capability: "meter.power@1" },
  ],
};

describe("checkSettingValues", () => {
  it("liefert nur gesetzte gültige Werte", () => {
    const result = checkSettingValues(schema, { name: "Plug", power: 200, host: "192.168.1.2" });
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({ name: "Plug", power: 200, host: "192.168.1.2" });
  });

  it.each([
    [{ name: "zu lang!" }, "name", "length"],
    [{ power: 1001 }, "power", "max"],
    [{ power: -1 }, "power", "min"],
    [{ power: 15 }, "power", "step"],
    [{ power: "x" }, "power", "type"],
    [{ cloud: "ja" }, "cloud", "type"],
    [{ mode: "c" }, "mode", "option"],
    [{ host: "http://x" }, "host", "host"],
    [{ interval: 1 }, "interval", "min"],
    [{ hosts: ["a", "b", "c"] }, "hosts", "items"],
    [{ hosts: ["ok", "nicht ok"] }, "hosts", "type"],
    [{ meter: 5 }, "meter", "type"],
    [{ extra: 1 }, "extra", "unknown"],
  ])("%j → %s: %s", (input, key, code) => {
    const result = checkSettingValues(schema, { name: "a", ...input });
    expect(result.errors[key]?.code).toBe(code);
  });

  it("Raster mit fünf Nachkommastellen ohne Rundungsfehler (Breite und Länge)", () => {
    const coords: SettingsSchema = {
      fields: [{ type: "number", key: "lon", label, min: -180, max: 180, step: 0.00001 }],
    };
    for (const lon of [-179.99999, 7.88294, 179.99999, 0.00001]) {
      expect(checkSettingValues(coords, { lon }).errors).toEqual({});
    }
    expect(checkSettingValues(coords, { lon: 7.882945 }).errors.lon?.code).toBe("step");
  });

  it("verlangt Pflichtfelder nur, wenn sichtbar", () => {
    expect(checkSettingValues(schema, {}).errors).toEqual({ name: { code: "required" } });
    const cloud = checkSettingValues(schema, { name: "a", cloud: true });
    expect(cloud.errors).toEqual({ token: { code: "required" } });
  });

  it("mischt mit gespeicherten Werten und verwirft ungültige", () => {
    const result = checkSettingValues(schema, { power: 300 }, { name: "a", mode: "zz" });
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({ name: "a", power: 300 });
  });
});

describe("resolveSettings", () => {
  it("ergänzt Defaults", () => {
    expect(resolveSettings(schema, { power: 20 })).toMatchObject({
      power: 20,
      cloud: false,
      mode: "a",
      interval: 30,
    });
  });
});

describe("isFieldVisible", () => {
  const [, , , , token, host] = schema.fields;
  it("folgt visibleIf", () => {
    expect(isFieldVisible(schema, token, { cloud: true })).toBe(true);
    expect(isFieldVisible(schema, host, { cloud: true })).toBe(false);
  });

  it("versteckt Felder hinter unsichtbaren Feldern", () => {
    const chained: SettingsSchema = {
      fields: [
        { type: "boolean", key: "a", label },
        { type: "boolean", key: "b", label, visibleIf: { field: "a", equals: true } },
        { type: "string", key: "c", label, visibleIf: { field: "b" } },
      ],
    };
    expect(isFieldVisible(chained, chained.fields[2], { a: false, b: true })).toBe(false);
    expect(isFieldVisible(chained, chained.fields[2], { a: true, b: true })).toBe(true);
  });
});
