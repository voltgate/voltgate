import { describe, expect, it } from "vitest";
import { formatValue } from "../src/format.js";
import "../src/index.js";
import type { VoltgateValue } from "../src/voltgate-value.js";
// @ts-expect-error Build-Skript ohne Typen
import { buildTokensCss, collectTokens } from "../scripts/build-tokens.mjs";

describe("formatValue", () => {
  it("formatiert nach Sprache und skaliert W ab 1000 auf kW", () => {
    expect(formatValue(5800, "W", "de")).toEqual({ number: "5,8", unit: "kW" });
    expect(formatValue(-500, "W", "de")).toEqual({ number: "-500", unit: "W" });
    expect(formatValue(12.4, "ct/kWh", "en", 1)).toEqual({ number: "12.4", unit: "ct/kWh" });
    expect(formatValue(null, "%")).toEqual({ number: "–", unit: "%" });
  });
});

describe("voltgate-value", () => {
  it("rendert Zahl und Einheit", async () => {
    const el = document.createElement("voltgate-value") as VoltgateValue;
    el.value = 1820;
    el.unit = "W";
    el.locale = "de";
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot?.textContent).toContain("1,8");
    expect(el.shadowRoot?.querySelector(".unit")?.textContent).toBe("kW");
  });
});

describe("Tokens", () => {
  const json = {
    color: { $type: "color", bg: { $value: "#fff", $extensions: { "voltgate.dark": "#000" } } },
    space: { 1: { $value: "4px" } },
  };

  it("sammelt verschachtelte Tokens mit dunklem Wert", () => {
    expect(collectTokens(json)).toEqual([
      ["color-bg", "#fff", "#000"],
      ["space-1", "4px", undefined],
    ]);
  });

  it("erzeugt helle und dunkle Variablen", () => {
    const css: string = buildTokensCss(json);
    expect(css).toContain("--voltgate-color-bg: #fff;");
    expect(css).toMatch(/prefers-color-scheme: dark[\s\S]*--voltgate-color-bg: #000;/);
    expect(css).toContain(':root[data-theme="dark"]');
  });
});
