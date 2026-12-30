import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartSelection } from "../src/range-pointer.js";
import type { ChartRangeDetail, VoltgateChart } from "../src/voltgate-chart.js";
import type { Readout, VoltgateReadout } from "../src/voltgate-readout.js";

type Hook = (plot: FakePlot) => void;

/** uPlot ohne Canvas: Zeichenfläche 1000 × 200 px ab (70, 10), ein Wert je 10 px, y = 200 − Wert */
class FakePlot {
  static instances: FakePlot[] = [];
  static pxRatio = 1;
  static rangeNum = (min: number, max: number) => [min, max];
  static tzDate = (date: Date) => date;
  bbox = { left: 0, top: 0, width: 0, height: 0 };
  width: number;
  height: number;
  destroyed = false;
  constructor(
    readonly options: {
      hooks?: Record<string, Hook[]>;
      axes?: { grid?: { stroke?: string } }[];
      width: number;
      height: number;
    },
    readonly data: [number[], ...(number | null)[][]],
  ) {
    ({ width: this.width, height: this.height } = options);
    FakePlot.instances.push(this);
    this.commit(["setSize", "ready"]);
  }
  /** Wie das Original: Maße und Hooks erst in einem Microtask */
  private commit(hooks: string[]) {
    queueMicrotask(() => {
      this.bbox = { left: 70, top: 10, width: 1000, height: 200 };
      for (const hook of hooks) this.options.hooks?.[hook]?.forEach((fn) => fn(this));
    });
  }
  setSize(size: { width: number; height: number }) {
    Object.assign(this, size);
    this.commit(["setSize"]);
  }
  posToIdx(left: number) {
    return Math.round(left / 10);
  }
  valToPos(value: number, scale: string) {
    return scale === "x" ? this.data[0].indexOf(value) * 10 : 200 - value;
  }
  destroy() {
    this.destroyed = true;
  }
}

vi.mock("uplot", () => ({ default: FakePlot }));
await import("../src/voltgate-chart.js");

const MINUTE = 60_000;
const minutes = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => (from + i) * MINUTE);
const describeIndex = (selection: ChartSelection): Readout => ({
  title: selection.kind === "point" ? `#${selection.index}` : `#${selection.from}–${selection.to}`,
  rows: [{ label: "PV", value: "1 W" }],
});
const seriesOf = (count: number) => [
  { label: "PV", color: "pv", values: Array.from({ length: count }, (_, i) => i) },
  { label: "SoC", color: "battery", axis: "percent" as const, values: Array(count).fill(null) },
];

async function mount(props: Partial<VoltgateChart> = {}) {
  const el = document.createElement("voltgate-chart") as VoltgateChart;
  Object.assign(el, { timestamps: minutes(100), series: seriesOf(100), unit: "W" }, props);
  document.body.append(el);
  await settle(el);
  return el;
}

/** Zeichnen, Hooks von uPlot und das Rendern danach abwarten */
async function settle(el: VoltgateChart) {
  await el.updateComplete;
  await Promise.resolve();
  await el.updateComplete;
}

const find = <T extends HTMLElement>(el: VoltgateChart, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const readoutOf = (el: VoltgateChart) => find<VoltgateReadout>(el, "voltgate-readout");

async function send(el: VoltgateChart, type: string, clientX = 0, init: PointerEventInit = {}) {
  const base = { clientX, pointerId: 1, isPrimary: true, pointerType: "mouse", cancelable: true };
  find(el, ".surface")!.dispatchEvent(new PointerEvent(type, { ...base, ...init }));
  await settle(el);
}

async function press(el: VoltgateChart, key: string, init: KeyboardEventInit = {}) {
  find(el, ".surface")!.dispatchEvent(new KeyboardEvent("keydown", { key, ...init }));
  await settle(el);
}

beforeEach(() => {
  FakePlot.instances = [];
  // happy-dom kennt kein Layout: Bedienfläche ab x = 0, 1000 px breit
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1000, 200),
  );
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("voltgate-chart ohne describe", () => {
  it("keine Bedienfläche, Zeiger von uPlot wie bisher", async () => {
    const el = await mount();
    expect(find(el, ".surface")).toBeNull();
    expect(readoutOf(el)).toBeNull();
    expect(FakePlot.instances).toHaveLength(1);
    expect(FakePlot.instances[0].options).toMatchObject({
      cursor: { drag: { x: false, y: false } },
    });
    expect(FakePlot.instances[0].options).not.toHaveProperty("tzDate");
  });
});

describe("voltgate-chart mit describe", () => {
  it("Bedienfläche über der Zeichenfläche mit Namen und Bereich", async () => {
    const el = await mount({ describe: describeIndex, label: "Leistung" });
    const surface = find(el, ".surface")!;
    expect(surface.getAttribute("role")).toBe("slider");
    expect(surface.tabIndex).toBe(0);
    expect(surface.getAttribute("aria-label")).toBe("Leistung");
    expect(surface.getAttribute("aria-valuemax")).toBe("99");
    expect(surface.getAttribute("aria-valuetext")).toBe("–");
    expect(surface.style.left).toBe("70px");
    expect(surface.style.width).toBe("1000px");
    expect(FakePlot.instances[0].options).toMatchObject({ cursor: { show: false } });
  });

  it("Zeigen: Linie, Punkte nur mit Wert, Karte und aria-valuetext", async () => {
    const el = await mount({ describe: describeIndex });
    await send(el, "pointermove", 300);
    expect(find(el, ".line")!.style.left).toBe("300px");
    const dots = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".dot")];
    expect(dots.map((dot) => [dot.style.left, dot.style.top])).toEqual([["300px", "170px"]]);
    expect(readoutOf(el)).toMatchObject({ readout: { title: "#30" }, x: 300, width: 1000 });
    expect(find(el, ".surface")!.getAttribute("aria-valuenow")).toBe("30");
    expect(find(el, ".surface")!.getAttribute("aria-valuetext")).toBe("#30, PV 1 W");
    await send(el, "pointerleave");
    expect(find(el, ".line")).toBeNull();
    expect(readoutOf(el)!.readout).toBeNull();
  });

  it("Pfeiltasten springen um `step` Werte", async () => {
    const el = await mount({ describe: describeIndex, step: 5 });
    await press(el, "Home");
    await press(el, "ArrowRight");
    expect(readoutOf(el)!.readout?.title).toBe("#5");
  });

  it("zeichnet nur bei neuen Daten neu", async () => {
    const el = await mount({ describe: describeIndex });
    for (let i = 1; i <= 20; i++) await send(el, "pointermove", i * 10);
    el.label = "Anderer Name";
    el.describe = (selection) => describeIndex(selection);
    await settle(el);
    expect(FakePlot.instances).toHaveLength(1);
    el.series = seriesOf(100);
    await settle(el);
    expect(FakePlot.instances).toHaveLength(2);
    expect(FakePlot.instances[0].destroyed).toBe(true);
    el.describe = undefined;
    await settle(el);
    expect(FakePlot.instances).toHaveLength(3);
    expect(find(el, ".surface")).toBeNull();
  });

  it("zeichnet bei Hell/Dunkel mit den neuen Farben neu, der Zeitraum bleibt", async () => {
    const system = new EventTarget();
    vi.spyOn(window, "matchMedia").mockReturnValue(system as MediaQueryList);
    const el = await mount({
      describe: describeIndex,
      range: { from: 10 * MINUTE, to: 20 * MINUTE },
    });
    const ranges = vi.fn();
    el.addEventListener("voltgate-range", ranges);
    const gridColor = () => FakePlot.instances.at(-1)!.options.axes?.[0]?.grid?.stroke;
    el.style.setProperty("--voltgate-color-divider", "#111111");
    document.documentElement.dataset.theme = "dark";
    await vi.waitFor(() => expect(gridColor()).toBe("#111111"));
    el.style.setProperty("--voltgate-color-divider", "#222222");
    system.dispatchEvent(new Event("change"));
    await settle(el);
    expect(gridColor()).toBe("#222222");
    expect(FakePlot.instances.map((plot) => plot.destroyed)).toEqual([true, true, false]);
    expect(readoutOf(el)!.readout?.title).toBe("#10–20");
    expect(ranges).not.toHaveBeenCalled();
    // Ausgehängt hört es auf nichts mehr
    el.remove();
    system.dispatchEvent(new Event("change"));
    delete document.documentElement.dataset.theme;
    await settle(el);
    expect(FakePlot.instances).toHaveLength(3);
  });

  it("hält den Punkt bei neuer Zeitachse am Zeitpunkt, außerhalb entfällt er", async () => {
    const el = await mount({ describe: describeIndex });
    await send(el, "pointermove", 300);
    Object.assign(el, { timestamps: minutes(50, 20), series: seriesOf(50) });
    await settle(el);
    expect(readoutOf(el)!.readout?.title).toBe("#10");
    Object.assign(el, { timestamps: minutes(50, 1000), series: seriesOf(50) });
    await settle(el);
    expect(readoutOf(el)!.readout).toBeNull();
  });

  /** Von x1 nach x2 ziehen und loslassen */
  async function drag(el: VoltgateChart, x1: number, x2: number) {
    await send(el, "pointerdown", x1);
    await send(el, "pointermove", x2);
    await send(el, "pointerup", x2);
  }

  /** Gemeldete Zeiträume in Minuten */
  function rangesOf(el: VoltgateChart) {
    const ranges: ([number, number] | null)[] = [];
    el.addEventListener("voltgate-range", (event) => {
      const { range } = (event as CustomEvent<ChartRangeDetail>).detail;
      ranges.push(range && [range.from / MINUTE, range.to / MINUTE]);
    });
    return ranges;
  }

  it("Ziehen: Band und Karte statt Linie und Punkten, eine Meldung je Änderung", async () => {
    const el = await mount({ describe: describeIndex });
    const ranges = rangesOf(el);
    await drag(el, 200, 500);
    expect(find(el, ".band")!.style.cssText).toMatch(/left: 200px; width: 300px/);
    expect(find(el, ".line")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll(".dot")).toHaveLength(0);
    expect(readoutOf(el)).toMatchObject({ readout: { title: "#20–50" }, x: 500, start: 200 });
    expect(find(el, ".surface")!.getAttribute("aria-valuetext")).toBe("#20–50, PV 1 W");
    await send(el, "pointermove", 700);
    await send(el, "pointerleave");
    expect(ranges).toEqual([[20, 50]]);
    await press(el, "Escape");
    expect(ranges).toEqual([[20, 50], null]);
    expect(find(el, ".band")).toBeNull();
    expect(FakePlot.instances).toHaveLength(1);
  });

  it("hält den Zeitraum bei neuer Zeitachse und begrenzt ihn an ihrem Rand", async () => {
    const el = await mount({ describe: describeIndex });
    const ranges = rangesOf(el);
    await drag(el, 200, 500);
    const change = async (count: number, from: number) => {
      Object.assign(el, { timestamps: minutes(count, from), series: seriesOf(count) });
      await settle(el);
      return readoutOf(el)!.readout?.title;
    };
    expect(await change(90, 10)).toBe("#10–40");
    expect(await change(70, 30)).toBe("#0–20");
    // Nichts davon auf der Achse: kein Band, aber gemerkt
    expect(await change(20, 60)).toBeUndefined();
    expect(find(el, ".band")).toBeNull();
    expect(await change(100, 0)).toBe("#20–50");
    expect(ranges).toEqual([[20, 50]]);
  });

  it("Zeitraum von außen setzen und aufheben, ohne Meldung", async () => {
    const el = await mount({ describe: describeIndex, range: { from: MINUTE, to: 9 * MINUTE } });
    const ranges = rangesOf(el);
    expect(readoutOf(el)!.readout?.title).toBe("#1–9");
    el.range = null;
    await settle(el);
    expect(readoutOf(el)!.readout).toBeNull();
    expect(ranges).toEqual([]);
  });

  it("zeichnet nach dem Wiedereinhängen neu", async () => {
    const el = await mount({ describe: describeIndex });
    el.remove();
    expect(FakePlot.instances[0].destroyed).toBe(true);
    document.body.append(el);
    await settle(el);
    expect(FakePlot.instances).toHaveLength(2);
    await send(el, "pointermove", 300);
    expect(readoutOf(el)!.readout?.title).toBe("#30");
  });
});
