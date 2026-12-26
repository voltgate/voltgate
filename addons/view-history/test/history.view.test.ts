import type { ConsumerList, EnergyReport, HistorySeries, SessionList } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

// uPlot braucht ein Canvas, das happy-dom nicht hat: Diagramm als leeres Element
vi.hoisted(() => customElements.define("voltgate-chart", class extends HTMLElement {}));
import "../src/views/history.js";
import type { HistoryPage } from "../src/views/history.js";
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

function report(period: string, date: string): EnergyReport {
  return {
    ...{ period, date, from: FROM, to: FROM + 86_400_000, timezone: "Europe/Berlin" },
    currency: null,
    buckets: [{ start: FROM, label: "00", ...totals }],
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
  return vi.fn((path: string) => {
    if (path === "/api/v1/assets") return Promise.resolve({ assets: house.assets });
    if (path === "/api/v1/house") return Promise.resolve({ rooms: house.rooms });
    if (path.startsWith("/api/v1/history/energy")) {
      const period = /period=(\w+)/.exec(path)?.[1] ?? "day";
      const date = /date=([\d-]+)/.exec(path)?.[1] ?? "2026-06-02";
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

async function clickSeries(el: HistoryPage, id: string) {
  (dayOf(el)?.querySelector(`voltgate-chip[data-series="${id}"]`) as HTMLElement).click();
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

  it("blendet Reihen per Chip ein und filtert Sitzungen", async () => {
    const { el, api } = await mount();
    const day = inner(el, "view-history-day")?.shadowRoot;
    (day?.querySelector('voltgate-chip[data-series="grid"]') as HTMLElement).click();
    await settle(el);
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
