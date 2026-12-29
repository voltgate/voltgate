import { describe, expect, it } from "vitest";
import { formatValue } from "../src/format.js";
import "../src/index.js";
import type { VoltgateValue } from "../src/voltgate-value.js";
// @ts-expect-error Build-Skript ohne Typen
import { buildTokensCss, collectTokens } from "../scripts/build-tokens.mjs";
import TOKENS from "../tokens/tokens.json";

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

  it("hat Zwischenstufen für dichte Listen", () => {
    const tokens = collectTokens(TOKENS) as [string, string, string | undefined][];
    const values = Object.fromEntries(tokens.map(([name, value]) => [name, value]));
    expect(values).toMatchObject({
      "space-0-5": "2px",
      "space-1-5": "6px",
      "space-2-5": "10px",
    });
  });

  // Paare hell → dunkel aus `DARK` in docs/storybooks/src/vorschlag_a_klar.py (Entwurf A „Klar“)
  const DESIGN: Record<string, [string, string]> = {
    "tint-primary": ["#e8f1fb", "#1b2c42"],
    divider: ["#edf0f3", "#252a31"],
    "neutral-subtle": ["#eef1f4", "#262c34"],
    "neutral-strong": ["#e5e9ee", "#2a3038"],
    "surface-sunken": ["#f7f9fa", "#20252c"],
    "success-subtle": ["#e3f3e7", "#183a22"],
    "warning-subtle": ["#fbf0d9", "#3a2f14"],
    "danger-subtle": ["#fbe4e5", "#42201f"],
    "consumer-subtle": ["#efe9fb", "#2e2545"],
    "focus-ring": ["#cfe2f7", "#23466f"],
    "info-bg": ["#eef5fc", "#172535"],
    "info-border": ["#b6d3f2", "#2a4a6e"],
    "warning-bg": ["#fdf6e6", "#2c2514"],
    "warning-border": ["#ecd39a", "#5c4a1e"],
    "note-bg": ["#f2f4f6", "#20252c"],
    "control-off": ["#c5ccd4", "#4a525c"],
    placeholder: ["#8a949e", "#6f7882"],
    "danger-border": ["#e9b8bb", "#6b2f2f"],
    "checkbox-border": ["#9aa4ae", "#6b747e"],
    "disabled-text": ["#a3acb5", "#59626c"],
    "step-track": ["#dfe4e9", "#2e343d"],
    "step-done": ["#9cc3ec", "#2f5e94"],
    knob: ["#fdfdfd", "#fdfdfd"],
    overlay: ["rgba(15, 18, 22, 0.45)", "rgba(15, 18, 22, 0.45)"],
  };

  it("gibt die Farben des Entwurfs hell und dunkel aus", () => {
    const css: string = buildTokensCss(TOKENS);
    const [light, dark] = css.split(':root[data-theme="dark"]');
    for (const [name, [lightValue, darkValue]] of Object.entries(DESIGN)) {
      expect(light).toContain(`--voltgate-color-${name}: ${lightValue};`);
      expect(dark).toContain(`--voltgate-color-${name}: ${darkValue};`);
    }
  });

  it("enthält Schriftstufen, Radien und Layoutmaße des Entwurfs", () => {
    const css: string = buildTokensCss(TOKENS);
    for (const line of [
      "--voltgate-font-size-title: 1.5rem;",
      "--voltgate-font-size-control: 0.84375rem;",
      "--voltgate-font-weight-heavy: 700;",
      "--voltgate-radius-control: 8px;",
      "--voltgate-radius-modal: 14px;",
      "--voltgate-layout-sidebar: 232px;",
      "--voltgate-layout-touch: 40px;",
    ])
      expect(css).toContain(line);
  });

  it("erzeugt helle und dunkle Variablen", () => {
    const css: string = buildTokensCss(json);
    expect(css).toContain("--voltgate-color-bg: #fff;");
    expect(css).toMatch(/prefers-color-scheme: dark[\s\S]*--voltgate-color-bg: #000;/);
    expect(css).toContain(':root[data-theme="dark"]');
  });
});
