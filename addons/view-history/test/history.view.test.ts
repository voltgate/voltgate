import type { ConsumerList, EnergyReport, HistorySeries, SessionList } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import { describe, expect, it, vi } from "vitest";

// uPlot braucht ein Canvas, das happy-dom nicht hat: Diagramm als leeres Element
vi.hoisted(() => customElements.define("voltgate-chart", class extends HTMLElement {}));
import "../src/views/history.js";
import type { HistoryPage } from "../src/views/history.js";

const FROM = Date.UTC(2026, 5, 1, 22);
const totals = {
  ...{ gridImport: 1000, gridExport: 2000, pv: 6000, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 5000, consumers: {}, cost: null },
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

const CONSUMERS = { dryRun: false, consumers: [] } as unknown as ConsumerList;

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
    onEnvChange: () => () => undefined,
  } as ViewContext;
}

function fakeApi() {
  return vi.fn((path: string) => {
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

describe("Seite Historie", () => {
  it("zeigt Tagesdiagramm, Energie und Sitzungen", async () => {
    const { el, api } = await mount();
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=day");
    const day = inner(el, "view-history-day");
    expect(day?.shadowRoot?.querySelector("voltgate-chart")).toBeTruthy();
    const energy = inner(el, "view-history-energy")?.shadowRoot;
    const autarky = energy?.querySelector('[data-testid="total-autarky"] dd')?.textContent ?? "";
    expect(autarky.replace(/\s/gu, " ")).toBe("80 %");
    const sessions = inner(el, "view-history-sessions")?.shadowRoot;
    expect(sessions?.querySelectorAll("tbody tr")).toHaveLength(1);
    const csv = sessions?.querySelector('[data-testid="sessions-csv"]');
    expect(csv?.getAttribute("href")).toBe(
      `/api/v1/history/sessions.csv?from=${FROM}&to=${FROM + 86_400_000}`,
    );
    el.remove();
  });

  it("blättert zum Vortag und wechselt auf den Monat", async () => {
    const { el, api } = await mount();
    (inner(el, '[data-testid="previous"]') as HTMLElement).click();
    await settle(el);
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=day&date=2026-06-01");
    const modes = inner(el, "voltgate-mode-switch");
    modes?.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value: "month" } }));
    await settle(el);
    expect(api).toHaveBeenCalledWith("/api/v1/history/energy?period=month&date=2026-06-01");
    expect(inner(el, "view-history-day")).toBeNull();
    el.remove();
  });
});
