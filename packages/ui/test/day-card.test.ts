import { html, render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { cardDays, dayAxis, dayLegend, daysSwitch, setUiTexts, statStrip } from "../src/index.js";
import type { VoltgateModeSwitch } from "../src/voltgate-mode-switch.js";
import type { VoltgateCard } from "../src/voltgate-card.js";

afterEach(() => {
  document.body.replaceChildren();
  setUiTexts({ today: "Today", tomorrow: "Tomorrow" });
});

function mount(template: unknown): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  render(template, host);
  return host;
}

describe("statStrip", () => {
  it("eine Spalte je Wert, der erste groß und getönt, mit data-testid", () => {
    const host = mount(
      statStrip([
        { label: "Jetzt", value: "41,7 ct", lead: true, tone: "primary", testId: "now" },
        { label: "Ø heute", value: "37,2 ct" },
      ]),
    );
    const strip = host.querySelector<HTMLElement>("dl.stat-strip")!;
    expect(strip.style.getPropertyValue("--stat-columns").trim()).toBe("2");
    const values = [...strip.querySelectorAll("dd")];
    expect(values.map((dd) => dd.textContent)).toEqual(["41,7 ct", "37,2 ct"]);
    expect(values[0]?.className).toBe("lead");
    expect(values[0]?.getAttribute("style")).toBe("color: var(--voltgate-color-primary)");
    expect(values[0]?.dataset.testid).toBe("now");
    expect(values[1]?.hasAttribute("class")).toBe(false);
    expect([...strip.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual([
      "Jetzt",
      "Ø heute",
    ]);
  });
});

describe("dayLegend", () => {
  it("Zeile mit dem Inhalt, für Screenreader verborgen", () => {
    const host = mount(dayLegend(html`<span>PV</span>`));
    const legend = host.querySelector(".day-legend")!;
    expect(legend.getAttribute("aria-hidden")).toBe("true");
    expect(legend.textContent).toBe("PV");
  });

  it("ohne Inhalt eine leere Zeile, damit die Zeichenflächen auf einer Höhe beginnen", () => {
    const legend = mount(dayLegend()).querySelector(".day-legend");
    expect(legend).not.toBeNull();
    expect(legend?.textContent).toBe("");
  });
});

describe("dayAxis", () => {
  const labels = (host: HTMLElement) =>
    [...host.querySelectorAll(".day-axis span")].map((span) => span.textContent);

  it("ein Tag: 0 bis 24 h im Abstand von sechs Stunden", () => {
    expect(labels(mount(dayAxis(1)))).toEqual(["0", "6", "12", "18", "24 h"]);
  });

  it("zwei Tage: Heute und Morgen hervorgehoben, Texte aus setUiTexts", () => {
    setUiTexts({ today: "Heute", tomorrow: "Morgen" });
    const host = mount(dayAxis(2));
    expect(labels(host)).toEqual(["Heute", "12", "Morgen", "12", "24 h"]);
    const days = [...host.querySelectorAll(".day-axis .day")].map((span) => span.textContent);
    expect(days).toEqual(["Heute", "Morgen"]);
    const spans = [...host.querySelectorAll<HTMLElement>(".day-axis span")];
    expect(spans.map((span) => span.style.left)).toEqual(["0%", "25%", "50%", "75%", "100%"]);
  });
});

describe("cardDays und daysSwitch", () => {
  it("nur {days: 2} sind zwei Tage", () => {
    expect(cardDays({ days: 2 })).toBe(2);
    expect(cardDays({ days: "2" })).toBe(1);
    expect(cardDays({})).toBe(1);
    expect(cardDays(undefined)).toBe(1);
  });

  it("meldet die Wahl, ohne dass voltgate-change die Karte verlässt", async () => {
    setUiTexts({ oneDay: "1 Tag", twoDays: "2 Tage", period: "Zeitraum" });
    const chosen: number[] = [];
    let leaked = 0;
    document.body.addEventListener("voltgate-change", () => (leaked += 1));
    const host = mount(daysSwitch(1, (days) => chosen.push(days)));
    const control = host.querySelector<VoltgateModeSwitch>("voltgate-mode-switch")!;
    await control.updateComplete;
    expect(control.slot).toBe("actions");
    expect(control.value).toBe("1");
    expect(control.label).toBe("Zeitraum");
    expect(control.options.map((option) => option.label)).toEqual(["1 Tag", "2 Tage"]);
    const buttons = [...control.shadowRoot!.querySelectorAll("button")];
    buttons[1]?.click();
    expect(chosen).toEqual([2]);
    expect(leaked).toBe(0);
  });
});

describe("voltgate-card fill", () => {
  it("spiegelt fill als Attribut", async () => {
    const host = mount(html`<voltgate-card heading="Heute" fill></voltgate-card>`);
    const card = host.querySelector<VoltgateCard>("voltgate-card")!;
    await card.updateComplete;
    expect(card.fill).toBe(true);
    card.fill = false;
    await card.updateComplete;
    expect(card.hasAttribute("fill")).toBe(false);
  });
});
