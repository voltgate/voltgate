import type {
  ConsumerList,
  EnergyReport,
  HistorySeries,
  Period,
  SessionList,
} from "@voltgate/sdk/schema";
import { startOfDay, type ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import type { ChartRange, ChartSelection, Readout } from "@voltgate/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

// uPlot braucht ein Canvas, das happy-dom nicht hat: Diagramm als leeres Element
vi.hoisted(() => customElements.define("voltgate-chart", class extends HTMLElement {}));
import "../src/views/history.js";
import type { HistoryPage } from "../src/views/history.js";
import { periodStart, shiftDate } from "../src/model.js";
import { SERIES_KEY } from "../src/series-choice.js";

const FROM = Date.UTC(2026, 5, 1, 22);
const totals = {
  ...{ gridImport: 1000, gridExport: 2000, pv: 6000, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 5000, consumers: { wallbox: 3000, truhe: 500 }, cost: null },
};

/** Geräte und Räume: Wallbox in der Garage, Truhe im Keller */
const HOUSE = {
  assets: [
    { id: "wallbox", name: "Wallbox", room: "garage" },
    { id: "truhe", name: "Truhe", room: "keller" },
  ],
  rooms: [
    { id: "keller", name: "Keller" },
    { id: "garage", name: "Garage" },
  ],
};

const TODAY = "2026-06-02";
const TIMEZONE = "Europe/Berlin";
const EMPTY = {
  ...{ gridImport: 0, gridExport: 0, pv: 0, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 0, consumers: {}, cost: null },
};

/** Beschriftung der Abschnitte wie im Core: Stunden, Tage bzw. Monate des Zeitraums */
function labelsOf(period: Period, first: string, end: string): string[] {
  const pad = (value: number) => String(value).padStart(2, "0");
  if (period === "day") return Array.from({ length: 24 }, (_, i) => pad(i));
  if (period === "year")
    return Array.from({ length: 12 }, (_, i) => `${first.slice(0, 4)}-${pad(i + 1)}`);
  const days: string[] = [];
  for (let day = first; day < end; day = shiftDate(day, "day", 1)) days.push(day);
  return days;
}

/** Bericht wie vom Core: jeder Abschnitt bis heute mit `totals`, danach leer */
function report(period: Period, date: string): EnergyReport {
  const first = periodStart(date, period);
  const end = periodStart(shiftDate(date, period, 1), period);
  const from = startOfDay(first, TIMEZONE);
  const buckets = labelsOf(period, first, end).map((label, hour) => {
    const day = period === "year" ? `${label}-01` : label;
    const start = period === "day" ? from + hour * 3_600_000 : startOfDay(day, TIMEZONE);
    return { start, label, ...(period === "day" || day <= TODAY ? totals : EMPTY) };
  });
  return {
    ...{ period, date, from, to: startOfDay(end, TIMEZONE), timezone: TIMEZONE },
    currency: null,
    buckets,
    totals,
    autarky: 0.8,
    selfConsumption: 0.667,
  };
}

const SERIES: HistorySeries = {
  resolution: "1m",
  series: [{ key: "pv.power", points: [{ ts: FROM, avg: 100, min: 90, max: 110, energy: null }] }],
};

const SESSIONS: SessionList = {
  currency: null,
  sessions: [
    {
      ...{
        id: "s1",
        consumer: "wallbox",
        name: "Wallbox",
        kind: "charger",
        start: FROM,
        end: null,
      },
      ...{ duration: 3600, energy: 7000, solarShare: 0.9, cost: null, avgPrice: null },
    },
  ],
};

const CONSUMERS = {
  dryRun: false,
  consumers: [
    { id: "wallbox", name: "Wallbox", kind: "charger" },
    { id: "meter", name: "Zähler", kind: "meter" },
  ],
} as unknown as ConsumerList;

function context(api: ReturnType<typeof vi.fn>): ViewContext {
  return {
    addon: { id: "view-history", settings: {} },
    subscribe: (_topic, _filter, callback) => {
      callback(CONSUMERS);
      return () => undefined;
    },
    api,
    navigate: vi.fn(),
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key} ${JSON.stringify(params)}` : key,
    locale: () => "de",
    theme: () => "light",
    timezone: () => "Europe/Berlin",
    houseName: () => null,
    onEnvChange: () => () => undefined,
    session: () => ({ authenticated: false, scope: "read", user: null, switchable: [] }),
    canSwitch: () => false,
    canSetTarget: () => false,
  } as ViewContext;
}

function fakeApi(house = HOUSE) {
  return vi.fn((path: string): Promise<unknown> => {
    if (path === "/api/v1/assets") return Promise.resolve({ assets: house.assets });
    if (path === "/api/v1/house") return Promise.resolve({ rooms: house.rooms });
    if (path.startsWith("/api/v1/history/energy")) {
      const period = (/period=(\w+)/.exec(path)?.[1] ?? "day") as Period;
      const date = /date=([\d-]+)/.exec(path)?.[1] ?? TODAY;
      return Promise.resolve(report(period, date));
    }
    if (path.startsWith("/api/v1/history/series")) return Promise.resolve(SERIES);
    return Promise.resolve(SESSIONS);
  });
}

async function settle(el: HistoryPage) {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

async function mount(api = fakeApi()) {
  const el = document.createElement("view-history-page") as HistoryPage;
  el.ctx = context(api);
  document.body.append(el);
  await settle(el);
  return { el, api };
}

const inner = (el: HistoryPage, selector: string) => el.shadowRoot?.querySelector(selector);

const dayOf = (el: HistoryPage) => inner(el, "view-history-day")?.shadowRoot;
const selectedSeries = (el: HistoryPage) =>
  [...(dayOf(el)?.querySelectorAll("voltgate-chip[selected]") ?? [])].map((chip) =>
    chip.getAttribute("data-series"),
  );

const menuOf = (el: HistoryPage) =>
  dayOf(el)?.querySelector("voltgate-more-menu")?.shadowRoot ?? null;
const moreButton = (el: HistoryPage) => menuOf(el)?.querySelector<HTMLElement>(".more") ?? null;
/** Einträge des offenen Menüs als „Id Energie“ */
const menuEntries = (el: HistoryPage) =>
  [...(menuOf(el)?.querySelectorAll(".entry") ?? [])].map((entry) =>
    [entry.getAttribute("data-value"), entry.querySelector(".detail")?.textContent]
      .filter(Boolean)
      .join(" "),
  );

async function toggleMenu(el: HistoryPage) {
  moreButton(el)?.click();
  await settle(el);
}

/** Reihe über ihre Pill aus- bzw. über das Menü einblenden */
async function clickSeries(el: HistoryPage, id: string) {
  const pill = dayOf(el)?.querySelector<HTMLElement>(`voltgate-chip[data-series="${id}"]`);
  if (!pill && !menuOf(el)?.querySelector(".menu")) await toggleMenu(el);
  const target = pill ?? menuOf(el)?.querySelector<HTMLElement>(`.entry[data-value="${id}"]`);
  target!.click();
  await settle(el);
}

async function showScope(el: HistoryPage, value: string) {
  const scope = inner(el, '[data-testid="scope"]');
  scope?.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value } }));
  await settle(el);
}

// Die Auswahl der Reihen liegt im Browser und darf nicht in den nächsten Test reichen
beforeEach(() => localStorage.clear());

describe("Seite Historie", () => {
  it("zeigt Tagesdiagramm mit Standardreihen, Energie und Sitzungen", async () => {
    const { el, api } = await mount();
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=day");
    const day = inner(el, "view-history-day")?.shadowRoot;
    expect(day?.querySelector("voltgate-chart")).toBeTruthy();
    const selected = [...(day?.querySelectorAll("voltgate-chip[selected]") ?? [])];
    expect(selected.map((c) => c.getAttribute("data-series"))).toEqual([
      "pv",
      "consumption",
      "soc",
    ]);
    expect(api).toHaveBeenCalledWith(
      `/api/v1/history/series?key=${encodeURIComponent("pv.power,grid.power,battery.power,battery.soc")}&from=${FROM}&to=${FROM + 86_400_000}&resolution=1m`,
    );
    const energy = inner(el, "view-history-energy")?.shadowRoot;
    const tiles = [...(energy?.querySelectorAll(".tiles > div") ?? [])];
    expect(tiles.map((tile) => tile.getAttribute("data-testid"))).toEqual(
      ["pv", "consumption", "gridImport", "gridExport", "autarky", "cost"].map((k) => `total-${k}`),
    );
    const autarky = energy?.querySelector('[data-testid="total-autarky"] dd')?.textContent ?? "";
    expect(autarky.replace(/\s/gu, " ")).toBe("80 %");
    expect(energy?.querySelector('[data-testid="energy-bars"]')).toBeNull();
    const sessions = inner(el, "view-history-sessions")?.shadowRoot;
    expect(sessions?.querySelectorAll("tbody tr")).toHaveLength(1);
    const heads = [...(sessions?.querySelectorAll("th") ?? [])].map((th) => th.textContent?.trim());
    expect(heads).not.toContain("view-history.sessions.price");
    expect(heads).toHaveLength(6);
    const csv = sessions?.querySelector('[data-testid="sessions-csv"]');
    expect(csv?.getAttribute("href")).toBe(
      `/api/v1/history/sessions.csv?from=${FROM}&to=${FROM + 86_400_000}`,
    );
    el.remove();
  });

  /** Kennzahlen der Energie als `[id, Wert]`; `extra` ergänzt Bericht und Summen */
  async function tilesWith(extra: Partial<EnergyReport>, earnings?: number | null) {
    const api = fakeApi();
    const respond = api.getMockImplementation()!;
    api.mockImplementation(async (path: string) => {
      const answer = await respond(path);
      if (!path.startsWith("/api/v1/history/energy")) return answer;
      return { ...(answer as EnergyReport), totals: { ...totals, earnings }, ...extra };
    });
    const { el } = await mount(api);
    const energy = inner(el, "view-history-energy")?.shadowRoot;
    const tiles = [...(energy?.querySelectorAll(".tiles > div") ?? [])].map((tile) => [
      tile.getAttribute("data-testid")?.replace("total-", ""),
      tile.querySelector("dd")?.textContent?.replace(/\s/gu, " "),
    ]);
    const layout = energy?.querySelector(".tiles")?.classList.contains("with-earnings");
    el.remove();
    return { tiles, layout };
  }

  it("Erlös als siebte Kennzahl nur mit Vergütung, auch bei 0", async () => {
    const shown = await tilesWith({ currency: "EUR" }, 1.4);
    expect(shown.tiles).toHaveLength(7);
    expect(shown.tiles[6]).toEqual(["earnings", "1,40 €"]);
    expect(shown.layout).toBe(true);
    expect((await tilesWith({ currency: "EUR" }, 0)).tiles[6]).toEqual(["earnings", "0,00 €"]);
    for (const earnings of [null, undefined]) {
      const hidden = await tilesWith({ currency: "EUR" }, earnings);
      expect(hidden.tiles).toHaveLength(6);
      expect(hidden.layout).toBe(false);
    }
  });

  it("Erlös ohne Tarif in Euro, Kosten wie bisher ohne Währung", async () => {
    const report = { totals: { ...totals, cost: 1.25, earnings: 1.4 }, currency: null };
    const { tiles } = await tilesWith(report);
    expect(tiles.slice(5)).toEqual([
      ["cost", "1,25"],
      ["earnings", "1,40 €"],
    ]);
  });

  it("Karte am Zeiger: Inhalt aus der geladenen Antwort, Uhrzeit des Hauses", async () => {
    const { el, api } = await mount();
    const chart = dayOf(el)?.querySelector("voltgate-chart") as unknown as {
      describe: (selection: ChartSelection) => Readout;
      timezone: string;
      label: string;
      step: number;
    };
    expect(chart).toMatchObject({ timezone: "Europe/Berlin", step: 5 });
    expect(chart.label).toBe("view-history.readout.chart");
    const describePoint = chart.describe;
    const labels = () => describePoint({ kind: "point", index: 0 }).rows.map((row) => row.label);
    expect(describePoint({ kind: "point", index: 0 }).title).toContain("00:00");
    expect(labels()).toHaveLength(3);

    // Bis die Werte der Geräte da sind, bleibt die Karte beim Haus wie die Kurve
    let answer: (value: HistorySeries) => void = () => undefined;
    const pending = new Promise<HistorySeries>((resolve) => (answer = resolve));
    api.mockImplementationOnce(() => pending);
    await showScope(el, "devices");
    expect(labels()).toHaveLength(3);
    const points = [{ ts: FROM, avg: 50, min: 50, max: 50, energy: null }];
    answer({ resolution: "1m", series: [{ key: "consumer:wallbox.power", points }] });
    await settle(el);
    expect(labels()).toEqual(["Wallbox", "Zähler"]);
    // Neu rendern gibt dem Diagramm dieselbe Funktion
    expect(chart.describe).toBe(describePoint);
    el.remove();
  });

  it("lädt beim Haus Netz, PV und Batterie auch ohne ihre Chips", async () => {
    const { el, api } = await mount();
    await clickSeries(el, "pv");
    await clickSeries(el, "consumption");
    expect(selectedSeries(el)).toEqual(["soc"]);
    const keys = encodeURIComponent("battery.soc,grid.power,pv.power,battery.power");
    expect(api).toHaveBeenLastCalledWith(expect.stringContaining(`key=${keys}&`));
    const calls = api.mock.calls.length;
    await clickSeries(el, "soc");
    expect(api.mock.calls).toHaveLength(calls);
    expect(dayOf(el)?.querySelector("voltgate-chart")).toBeNull();
    el.remove();
  });

  it("Zeitraum bleibt bei Chips und Haus/Geräte, verfällt beim Blättern", async () => {
    const { el } = await mount();
    const chart = () =>
      dayOf(el)?.querySelector("voltgate-chart") as Element & {
        range: ChartRange | null;
      };
    const range = { from: FROM + 60_000, to: FROM + 600_000 };
    expect(chart().range).toBeNull();
    chart().dispatchEvent(new CustomEvent("voltgate-range", { detail: { range } }));
    await settle(el);
    expect(chart().range).toEqual(range);
    // Ohne sichtbare Reihe verschwindet das Diagramm, der Zeitraum nicht
    for (const id of ["pv", "consumption", "soc"]) await clickSeries(el, id);
    expect(chart()).toBeNull();
    await clickSeries(el, "pv");
    expect(chart().range).toEqual(range);
    await showScope(el, "devices");
    expect(chart().range).toEqual(range);
    await showScope(el, "house");
    expect(chart().range).toEqual(range);
    (inner(el, '[data-testid="previous"]') as HTMLElement).click();
    await settle(el);
    expect(chart().range).toBeNull();
    el.remove();
  });

  it("CSV des ganzen Tages nur bei „Tag“, Balken nur bei Woche, Monat und Jahr", async () => {
    const { el } = await mount();
    const dayCsv = inner(el, '[data-testid="day-csv"]');
    expect(dayCsv?.getAttribute("slot")).toBe("actions");
    expect(dayCsv?.getAttribute("href")).toContain("/api/v1/history/series.csv?");
    expect(dayCsv?.getAttribute("href")).toContain(encodeURIComponent("consumer:wallbox.power"));
    inner(el, "voltgate-mode-switch.periods")?.dispatchEvent(
      new CustomEvent("voltgate-change", { detail: { value: "week" } }),
    );
    await settle(el);
    expect(inner(el, '[data-testid="day-csv"]')).toBeNull();
    const energy = inner(el, "view-history-energy")?.shadowRoot;
    expect(energy?.querySelector('[data-testid="energy-bars"]')).toBeTruthy();
    el.remove();
  });

  /** Balken auf 700 px Breite; happy-dom kennt kein Layout */
  async function mountBars(period: Period) {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 700, 160),
    );
    const page = await mount();
    const select = async (value: Period) => {
      const detail = { value };
      inner(page.el, "voltgate-mode-switch.periods")?.dispatchEvent(
        new CustomEvent("voltgate-change", { detail }),
      );
      await settle(page.el);
    };
    await select(period);
    const root = () =>
      inner(page.el, "view-history-energy")?.shadowRoot?.querySelector("view-history-bars")
        ?.shadowRoot;
    const send = async (type: string, x = 0) => {
      const init = { clientX: x, pointerId: 1, isPrimary: true, pointerType: "mouse" };
      root()?.querySelector(".surface")?.dispatchEvent(new PointerEvent(type, init));
      await settle(page.el);
    };
    const card = () =>
      (root()?.querySelector("voltgate-readout") as (Element & { readout: Readout | null }) | null)
        ?.readout ?? null;
    return { ...page, select, root, send, card };
  }

  it("Woche: Karte am Balken, Zeitraum, Zukunft nicht wählbar", async () => {
    // Heute ist Dienstag, der 2. Juni: Montag und Dienstag sind wählbar
    const { el, root, send, card } = await mountBars("week");
    const surface = root()?.querySelector(".surface");
    expect(root()?.querySelectorAll('[role="listitem"]')).toHaveLength(7);
    expect(root()?.querySelector("[title]")).toBeNull();
    expect(surface?.getAttribute("aria-label")).toBe("view-history.readout.barsDay");
    expect(surface?.getAttribute("aria-valuemax")).toBe("1");
    await send("pointermove", 50);
    expect(card()?.title).toBe("Mo., 1. Juni");
    expect(surface?.getAttribute("aria-valuetext")).toContain("Mo., 1. Juni, ");
    expect(root()?.querySelector(".bar-band")?.className).toContain("point");
    await send("pointermove", 150);
    expect(card()?.title).toBe("Di., 2. Juni");
    await send("pointermove", 650);
    expect(card()?.title).toBe("Di., 2. Juni");
    // Ziehen bis in die Zukunft endet heute
    await send("pointerdown", 50);
    await send("pointermove", 650);
    await send("pointerup", 650);
    expect(card()?.title).toBe("1.–2. Juni 2026");
    expect(root()?.querySelector(".bar-band")?.className).toContain("range");
    el.remove();
    vi.restoreAllMocks();
  });

  it("Zeitraum über drei Tage, fällt beim Blättern und beim Wechsel weg", async () => {
    const { el, select, send, card } = await mountBars("week");
    const drag = async (from: number, to: number) => {
      await send("pointerdown", from);
      await send("pointermove", to);
      await send("pointerup", to);
    };
    await drag(50, 150);
    (inner(el, '[data-testid="previous"]') as HTMLElement).click();
    await settle(el);
    expect(card()).toBeNull();
    // Vorwoche: alle sieben Tage, der letzte auch einzeln
    await drag(150, 350);
    expect(card()?.title).toBe("26.–28. Mai 2026");
    expect(card()?.rows[0]?.value).toBe("18,0 kWh");
    await drag(550, 690);
    expect(card()?.title).toBe("30.–31. Mai 2026");
    await send("pointerdown", 690);
    await send("pointerup", 690);
    expect(card()?.title).toBe("So., 31. Mai");
    await drag(150, 350);
    await select("year");
    expect(card()).toBeNull();
    await send("pointermove", 10);
    expect(card()?.title).toBe("Januar 2026");
    el.remove();
    vi.restoreAllMocks();
  });

  it("Monat: nur jeder fünfte Tag trägt auch schmal eine Beschriftung", async () => {
    const { el, root } = await mountBars("month");
    const major = [...(root()?.querySelectorAll(".bucket-label:not(.minor)") ?? [])];
    const numbers = major.map((label) => Number.parseInt(label.textContent ?? "", 10));
    expect(numbers).toEqual([1, 5, 10, 15, 20, 25, 30]);
    el.remove();
    vi.restoreAllMocks();
  });

  it("blendet Reihen über das Menü ein und filtert Sitzungen", async () => {
    const { el, api } = await mount();
    const day = inner(el, "view-history-day")?.shadowRoot;
    expect(day?.querySelector('voltgate-chip[data-series="grid"]')).toBeNull();
    await clickSeries(el, "grid");
    const keys = encodeURIComponent("pv.power,grid.power,battery.power,battery.soc");
    expect(api).toHaveBeenLastCalledWith(expect.stringContaining(`key=${keys}&`));
    expect(day?.querySelector('voltgate-chip[data-series="grid"]')?.hasAttribute("selected")).toBe(
      true,
    );
    const sessions = inner(el, "view-history-sessions")?.shadowRoot;
    const filters = [...(sessions?.querySelectorAll("voltgate-chip") ?? [])];
    expect(filters.map((c) => c.getAttribute("data-filter"))).toEqual(["", "wallbox"]);
    (filters[1] as HTMLElement).click();
    await settle(el);
    expect(api).toHaveBeenCalledWith(
      `/api/v1/history/sessions?consumer=wallbox&from=${FROM}&to=${FROM + 86_400_000}`,
    );
    el.remove();
  });

  it("Pills nur für eingeblendete Reihen in fester Reihenfolge, Titel ohne Kartenkopf", async () => {
    const { el } = await mount();
    const pills = () =>
      [...dayOf(el)!.querySelectorAll("voltgate-chip")].map((c) => c.getAttribute("data-series"));
    expect(dayOf(el)?.querySelector(".day-head > h2")?.textContent).toBe("view-history.day.title");
    expect(pills()).toEqual(["pv", "consumption", "soc"]);
    await clickSeries(el, "pv");
    expect(pills()).toEqual(["consumption", "soc"]);
    await clickSeries(el, "grid");
    await clickSeries(el, "pv");
    expect(pills()).toEqual(["pv", "consumption", "soc", "grid"]);
    el.remove();
  });

  it("Menü: absteigend nach Energie, bleibt beim Einblenden offen, Esc und Klick daneben schließen", async () => {
    const { el } = await mount();
    const button = () => moreButton(el);
    expect(button()?.textContent).toContain('"count":2');
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
    for (const id of ["pv", "consumption", "soc"]) await clickSeries(el, id);
    expect(dayOf(el)?.querySelector('[data-testid="no-data"]')?.textContent).toBe(
      "view-history.day.allHidden",
    );
    await toggleMenu(el);
    expect(button()?.getAttribute("aria-expanded")).toBe("true");
    // Ladestand hat keine Energie und steht am Ende
    expect(menuEntries(el)).toEqual([
      ...["pv 6,0 kWh", "consumption 5,0 kWh", "grid 1,0 kWh", "battery 0 Wh", "soc"],
    ]);
    await clickSeries(el, "consumption");
    expect(menuEntries(el)).toHaveLength(4);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await settle(el);
    expect(menuOf(el)?.querySelector(".menu")).toBeNull();
    expect(menuOf(el)?.activeElement).toBe(button());
    await toggleMenu(el);
    button()?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    await settle(el);
    expect(menuOf(el)?.querySelector(".menu")).toBeTruthy();
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await settle(el);
    expect(menuOf(el)?.querySelector(".menu")).toBeNull();
    el.remove();
  });

  it("Fokus geht beim Aus- und Einblenden nicht verloren", async () => {
    const { el } = await mount();
    await showScope(el, "devices");
    expect(moreButton(el)).toBeNull();
    const pills = () => [...dayOf(el)!.querySelectorAll<HTMLElement>("voltgate-chip")];
    pills()[1].focus();
    pills()[1].click();
    await settle(el);
    expect(menuOf(el)?.activeElement).toBe(moreButton(el));
    await clickSeries(el, "consumer:wallbox");
    await toggleMenu(el);
    expect(menuEntries(el)).toEqual(["consumer:wallbox 3,0 kWh", "consumer:meter"]);
    await clickSeries(el, "consumer:meter");
    expect(menuOf(el)?.activeElement?.getAttribute("data-value")).toBe("consumer:wallbox");
    // Nach dem letzten Eintrag verschwinden Menü und Knopf
    await clickSeries(el, "consumer:wallbox");
    expect(moreButton(el)).toBeNull();
    el.remove();
  });

  it("merkt sich die Reihen von Haus und Geräten im Browser", async () => {
    const first = await mount();
    await clickSeries(first.el, "soc");
    await clickSeries(first.el, "grid");
    await showScope(first.el, "devices");
    await clickSeries(first.el, "consumer:wallbox");
    await showScope(first.el, "house");
    expect(selectedSeries(first.el)).toEqual(["pv", "consumption", "grid"]);
    first.el.remove();

    const again = await mount();
    expect(selectedSeries(again.el)).toEqual(["pv", "consumption", "grid"]);
    await showScope(again.el, "devices");
    expect(selectedSeries(again.el)).toEqual(["consumer:meter"]);
    again.el.remove();
  });

  it.each(["{kaputt", "null", '{"pv":"nein"}'])(
    "zeigt bei unlesbarer Auswahl %s den Standard",
    async (stored) => {
      localStorage.setItem(SERIES_KEY, stored);
      const { el } = await mount();
      expect(selectedSeries(el)).toEqual(["pv", "consumption", "soc"]);
      el.remove();
    },
  );

  it("Verbrauch nach Raum: Räume absteigend und „Übrige“, ohne Räume keine Karte", async () => {
    const { el, api } = await mount();
    expect(api).toHaveBeenCalledWith("/api/v1/assets");
    expect(api).toHaveBeenCalledWith("/api/v1/house");
    const rooms = inner(el, "view-history-breakdown")?.shadowRoot;
    expect(rooms?.querySelector("voltgate-card")?.getAttribute("heading")).toBe(
      "view-history.rooms.title",
    );
    const list = rooms?.querySelector("voltgate-bar-list") as
      (HTMLElement & { items: { label: string; value: number }[] }) | null;
    expect(list?.items).toEqual([
      { label: "Garage", value: 3, unit: "kWh" },
      { label: "Keller", value: 0.5, unit: "kWh" },
      { label: "view-history.rooms.rest", value: 1.5, unit: "kWh" },
    ]);
    el.remove();

    // Neben den Sitzungen in einer Zeile
    expect(inner(el, ".pair > view-history-breakdown + view-history-sessions")).toBeTruthy();
    expect(inner(el, "view-history-breakdown")?.hasAttribute("hidden")).toBe(false);
    el.remove();

    // Ohne Räume verborgen, damit die Sitzungen die ganze Breite bekommen
    const empty = await mount(fakeApi({ assets: [], rooms: [] }));
    const breakdown = inner(empty.el, "view-history-breakdown");
    expect(breakdown?.shadowRoot?.querySelector("voltgate-card")).toBeNull();
    expect(breakdown?.hasAttribute("hidden")).toBe(true);
    empty.el.remove();
  });

  it("Ansicht Geräte: Reihen je Verbraucher und Verbrauch nach Gerät", async () => {
    const { el, api } = await mount();
    const scope = inner(el, '[data-testid="scope"]') as HTMLElement & { value: string };
    expect(scope.value).toBe("house");
    scope.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value: "devices" } }));
    await settle(el);
    const day = inner(el, "view-history-day")?.shadowRoot;
    const chips = [...(day?.querySelectorAll("voltgate-chip") ?? [])];
    expect(chips.map((c) => c.getAttribute("data-series"))).toEqual([
      "consumer:wallbox",
      "consumer:meter",
    ]);
    expect(chips.every((c) => c.hasAttribute("selected"))).toBe(true);
    expect(chips.map((c) => c.getAttribute("color"))).toEqual(["consumer", "home"]);
    expect(api).toHaveBeenLastCalledWith(
      expect.stringContaining(
        `key=${encodeURIComponent("consumer:wallbox.power,consumer:meter.power")}&`,
      ),
    );
    const devices = inner(el, "view-history-breakdown")?.shadowRoot;
    const card = devices?.querySelector("voltgate-card");
    expect(card?.getAttribute("heading")).toBe("view-history.devices.title");
    expect(card?.getAttribute("data-testid")).toBe("devices");
    const list = devices?.querySelector("voltgate-bar-list") as
      (HTMLElement & { items: { label: string; value: number }[] }) | null;
    expect(list?.items).toEqual([
      { label: "Wallbox", value: 3, unit: "kWh" },
      { label: "Truhe", value: 0.5, unit: "kWh" },
      { label: "view-history.devices.rest", value: 1.5, unit: "kWh" },
    ]);

    // Zurück zum Haus: wieder PV, Verbrauch und Batterie %
    scope.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value: "house" } }));
    await settle(el);
    const selected = [...(day?.querySelectorAll("voltgate-chip[selected]") ?? [])];
    expect(selected.map((c) => c.getAttribute("data-series"))).toEqual([
      "pv",
      "consumption",
      "soc",
    ]);
    el.remove();
  });

  it("lädt die Reihen nicht bei jedem Live-Wert neu", async () => {
    const { el, api } = await mount();
    const calls = api.mock.calls.filter(([path]) => String(path).includes("/history/series"));
    el.requestUpdate();
    await settle(el);
    expect(
      api.mock.calls.filter(([path]) => String(path).includes("/history/series")),
    ).toHaveLength(calls.length);
    el.remove();
  });

  it("blättert nicht in die Zukunft", async () => {
    const { el, api } = await mount();
    const next = () => inner(el, '[data-testid="next"]') as HTMLButtonElement;
    // Heute (laut Core 2026-06-02): kein Weiter
    expect(next().disabled).toBe(true);
    next().click();
    await settle(el);
    expect(api).not.toHaveBeenCalledWith(expect.stringContaining("date=2026-06-03"));
    (inner(el, '[data-testid="previous"]') as HTMLElement).click();
    await settle(el);
    expect(next().disabled).toBe(false);
    next().click();
    await settle(el);
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=day&date=2026-06-02");
    expect(next().disabled).toBe(true);
    // Vormonat: weiter bis zum laufenden Monat, nicht darüber hinaus
    const modes = inner(el, "voltgate-mode-switch.periods");
    modes?.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value: "month" } }));
    await settle(el);
    expect(next().disabled).toBe(true);
    (inner(el, '[data-testid="previous"]') as HTMLElement).click();
    await settle(el);
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=month&date=2026-05-01");
    expect(next().disabled).toBe(false);
    el.remove();
  });

  it("blättert zum Vortag und wechselt auf den Monat", async () => {
    const { el, api } = await mount();
    (inner(el, '[data-testid="previous"]') as HTMLElement).click();
    await settle(el);
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=day&date=2026-06-01");
    const modes = inner(el, "voltgate-mode-switch.periods");
    modes?.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value: "month" } }));
    await settle(el);
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=month&date=2026-06-01");
    expect(inner(el, "view-history-day")).toBeNull();
    el.remove();
  });
});
