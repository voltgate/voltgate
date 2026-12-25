import { afterEach, describe, expect, it } from "vitest";
import "../src/index.js";
import TOKENS from "../tokens/tokens.json";
import { runs, type OutlookBar, type VoltgateOutlookChart } from "../src/voltgate-outlook-chart.js";

const QUARTER = 900_000;
const FROM = Date.UTC(2026, 0, 10, 0, 0);

/** 96 Viertelstunden ab 00:00 (UTC als Ortszeit); `extra` ändert einzelne Balken */
function bars(extra: (bar: OutlookBar, index: number) => Partial<OutlookBar> = () => ({})) {
  return Array.from({ length: 96 }, (_, index): OutlookBar => {
    const start = FROM + index * QUARTER;
    const hour = String(Math.floor(index / 4)).padStart(2, "0");
    const time = `${hour}:${String((index % 4) * 15).padStart(2, "0")}`;
    const bar = { start, time, owner: null, price: null, pv: null, saved: false };
    return { ...bar, ...extra(bar, index) };
  });
}

async function mount(props: Partial<VoltgateOutlookChart>): Promise<VoltgateOutlookChart> {
  const element = document.createElement("voltgate-outlook-chart") as VoltgateOutlookChart;
  Object.assign(element, { labels: ["Ladeplan", "Strompreis"] }, props);
  document.body.append(element);
  await element.updateComplete;
  return element;
}

const rects = (element: Element) => [
  ...element.shadowRoot!.querySelectorAll<SVGRectElement>("rect.bar"),
];
const svgOf = (element: Element) => element.shadowRoot!.querySelector("svg")!;

afterEach(() => document.body.replaceChildren());

describe("voltgate-outlook-chart", () => {
  it("96 Balken, Farbe der führenden Strategie, sonst neutral", async () => {
    const element = await mount({
      bars: bars((_, i) => ({ owner: i === 12 ? 0 : i === 13 ? 1 : i === 18 ? 5 : null })),
    });
    const all = rects(element);
    expect(all).toHaveLength(96);
    expect(all[12].getAttribute("style")).toContain("--voltgate-color-strategy-1");
    expect(all[13].getAttribute("style")).toContain("--voltgate-color-strategy-2");
    expect(all[18].getAttribute("style")).toContain("--voltgate-color-strategy-2");
    expect(all[0].getAttribute("class")).toContain("free");
  });

  it("muted: keine Farbe der Strategie, Balken grau über die Klasse", async () => {
    const element = await mount({ bars: bars(() => ({ owner: 0 })), muted: true });
    expect(element.hasAttribute("muted")).toBe(true);
    expect(rects(element).every((rect) => !rect.getAttribute("style"))).toBe(true);
  });

  it("Höhe nach Preis; ohne Tarif alle gleich hoch", async () => {
    const priced = await mount({ bars: bars((_, i) => ({ price: i < 48 ? 10 : 30 })) });
    const height = (rect: SVGRectElement) => Number(rect.getAttribute("height"));
    const [low, high] = [rects(priced)[0], rects(priced)[60]];
    expect(height(high)).toBeGreaterThan(height(low));
    document.body.replaceChildren();
    const plain = await mount({ bars: bars() });
    expect(new Set(rects(plain).map(height)).size).toBe(1);
  });

  it("gespeicherter Stand nur mit Werten, als zusammenhängende Linien", async () => {
    const none = await mount({ bars: bars() });
    expect(none.shadowRoot!.querySelectorAll("line.saved")).toHaveLength(0);
    document.body.replaceChildren();
    const element = await mount({
      bars: bars((_, i) => ({ saved: (i >= 4 && i < 8) || i === 20 })),
    });
    expect(element.shadowRoot!.querySelectorAll("line.saved")).toHaveLength(2);
    expect(runs([false, true, true, false, true])).toEqual([
      [1, 3],
      [4, 5],
    ]);
  });

  it("ohne Preis schraffiert: Balken ohne Strategie fehlen, Text erst ab 3 h", async () => {
    const element = await mount({
      bars: bars((_, i) => ({
        price: i < 48 ? 20 : i === 58 || i === 59 ? 25 : null,
        owner: i === 70 ? 0 : null,
      })),
    });
    const pending = [
      ...element.shadowRoot!.querySelectorAll<HTMLElement>('[data-testid="pending"]'),
    ];
    expect(pending.map((each) => each.style.left)).toEqual(["50%", `${(60 / 96) * 100}%`]);
    expect(pending.map((each) => each.textContent)).toEqual(["", "Prices not known yet"]);
    // 48 + 2 mit Preis und die Viertelstunde mit Strategie in der Schraffur
    expect(rects(element)).toHaveLength(51);
    document.body.replaceChildren();
    const plain = await mount({ bars: bars() });
    expect(plain.shadowRoot!.querySelectorAll('[data-testid="pending"]')).toHaveLength(0);
  });

  it("PV als Streifen ja/nein je Viertelstunde, gleich hoch", async () => {
    const element = await mount({
      bars: bars((_, i) => ({ pv: i > 40 && i < 60 ? 2000 + i * 100 : 0 })),
    });
    const pv = [...element.shadowRoot!.querySelectorAll('[data-testid="pv"]')];
    expect(pv).toHaveLength(19);
    expect(new Set(pv.map((rect) => rect.getAttribute("height")))).toEqual(new Set(["5"]));
    expect(pv[0].getAttribute("x")).toBe(String(41 * 10 + 1));
  });

  it("Achse alle 3 h, volle 6 h als `major`; Deadline", async () => {
    const element = await mount({
      bars: bars((_, i) => ({ pv: i > 40 && i < 60 ? 2000 : 0 })),
      deadline: FROM + 7 * 3_600_000,
    });
    const ticks = [...element.shadowRoot!.querySelectorAll(".tick")];
    expect(ticks.map((tick) => tick.textContent)).toEqual([
      ...["00", "03", "06", "09", "12", "15", "18", "21"],
    ]);
    expect(element.shadowRoot!.querySelectorAll(".tick.major")).toHaveLength(4);
    const deadline = element.shadowRoot!.querySelector('[data-testid="deadline"]')!;
    expect(deadline.getAttribute("x1")).toBe(String(28 * 10));
  });

  it("Tooltip mit PV-Leistung: unter 1 kW in W, sonst in kW", async () => {
    const element = await mount({
      bars: bars((_, i) => ({ price: 20, pv: i === 0 ? 850 : 1840 })),
    });
    svgOf(element).dispatchEvent(new Event("focus"));
    await element.updateComplete;
    const tip = () => element.shadowRoot!.querySelector('[role="tooltip"]')!.textContent;
    expect(tip()).toBe("00:00 · 20 ct/kWh · no strategy · PV forecast 850 W");
    svgOf(element).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    await element.updateComplete;
    expect(tip()).toBe("00:15 · 20 ct/kWh · no strategy · PV forecast 1,8 kW");
  });

  it("Tooltip per Tastatur: Uhrzeit, Preis und Strategie", async () => {
    const element = await mount({
      bars: bars((_, i) => ({ owner: i >= 12 ? 0 : null, price: i === 13 ? 18.44 : null })),
    });
    svgOf(element).dispatchEvent(new Event("focus"));
    await element.updateComplete;
    const tip = () => element.shadowRoot!.querySelector('[role="tooltip"]');
    expect(tip()!.textContent).toBe("03:00 · no price · Ladeplan");
    svgOf(element).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    await element.updateComplete;
    expect(tip()!.textContent).toBe("03:15 · 18,4 ct/kWh · Ladeplan");
    svgOf(element).dispatchEvent(new KeyboardEvent("keydown", { key: "End" }));
    await element.updateComplete;
    expect(tip()!.textContent).toBe("23:45 · no price · Ladeplan");
    svgOf(element).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await element.updateComplete;
    expect(tip()).toBeNull();
  });
});

describe("Tokens der Strategien", () => {
  /** Relative Leuchtdichte nach WCAG */
  function luminance(hex: string): number {
    const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, b] = channels.map((c) =>
      c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };
  type Token = { $value: string; $extensions: { "voltgate.dark": string } };
  const color = TOKENS.color as unknown as Record<string, Token>;

  it("strategy-1 … 4 heben sich in hell und dunkel mit ≥ 3:1 von der Fläche ab", () => {
    const surface = color.surface;
    for (const n of [1, 2, 3, 4]) {
      const token = color[`strategy-${n}`];
      expect(contrast(token.$value, surface.$value)).toBeGreaterThanOrEqual(3);
      const dark = token.$extensions["voltgate.dark"];
      expect(contrast(dark, surface.$extensions["voltgate.dark"])).toBeGreaterThanOrEqual(3);
      expect(color[`strategy-${n}-subtle`]).toBeDefined();
    }
  });
});
