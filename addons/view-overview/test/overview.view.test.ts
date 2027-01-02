import type {
  Asset,
  DashboardLayout,
  ConsumerStatus,
  DatapointEntry,
  EnergyReport,
  SessionInfo,
  ShadowStatus,
  SiteLive,
} from "@voltgate/sdk/schema";
import { loadViewMessages, renderView, viewApiError } from "@voltgate/sdk/testing";
import "@voltgate/ui";
import { afterEach, describe, expect, it } from "vitest";
import "../src/views/overview.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
const messages = loadViewMessages(ADDON, "view-overview");
const GUIDE = "https://example.invalid/docs/migration-from-evcc.md";
const SHADOW: ShadowStatus = {
  ...{ dryRun: true, since: 0, endedAt: null },
  ...{ days: 9, decisions: 42, guide: GUIDE },
};
/** Sa, 18. April 2026, 12:40 in Berlin */
const NOW = Date.UTC(2026, 3, 18, 10, 40);
const LIVE: SiteLive = {
  ts: NOW,
  home: 0,
  nodes: [
    { id: "netz", type: "grid", name: "Netz", parent: null, power: -400, quality: "good" },
    { id: "pv", type: "producer", name: "PV", parent: "netz", power: 6700, quality: "good" },
    { id: "wb", type: "consumer", name: "Wallbox", parent: "netz", power: 3700, quality: "good" },
    { id: "haus", type: "consumer", name: "Haus", parent: "netz", power: 900, quality: "good" },
  ],
};
const WALLBOX = {
  id: "wb",
  name: "Wallbox",
  kind: "charger",
  priority: 1,
  mode: "smart",
  power: 3700,
  quality: "good",
  reason: { key: "core.reason.surplus", params: {} },
} as unknown as ConsumerStatus;
const METER = { ...WALLBOX, id: "haus", name: "Haus", kind: "meter" } as ConsumerStatus;
/** Beginn des 18. April 2026 in Berlin */
const DAY_START = Date.UTC(2026, 3, 17, 22);
const HOUR = 3_600_000;
const bucket = (hour: number, consumption: number, gridImport: number, batteryDischarge = 0) => ({
  ...{ start: DAY_START + hour * HOUR, label: String(hour).padStart(2, "0") },
  ...{ consumption, gridImport, batteryDischarge },
});
const REPORT = {
  autarky: 0.78,
  from: DAY_START,
  to: DAY_START + 24 * HOUR,
  totals: { pv: 12_300, consumption: 9100, gridImport: 2000, gridExport: 5200 },
  // 0 Uhr nur Netz, 11 Uhr PV, Batterie und Netz, 12 Uhr nur PV, übrige Stunden ohne Verbrauch
  buckets: Array.from({ length: 24 }, (_, hour) =>
    hour === 0
      ? bucket(0, 400, 400)
      : hour === 11
        ? bucket(11, 1000, 200, 100)
        : hour === 12
          ? bucket(12, 800, 0)
          : bucket(hour, 0, 0),
  ),
} as unknown as EnergyReport;

/** Netz, PV, Wallbox (Garage, „Schalten erlauben“) und Hauslast (nur messen) */
const asset = (id: string, name: string, fn: Asset["function"], extra: Partial<Asset> = {}) =>
  ({
    ...{ id, name, function: fn, device: id, icon: null, room: null, circuit: null },
    ...{ switchable: false, capability: null, settings: {} },
    ...extra,
  }) as Asset;
const ASSETS: Asset[] = [
  asset("netz", "Netz", "grid"),
  asset("pv", "PV", "producer"),
  asset("wb", "Wallbox", "consumer", { switchable: true, room: "garage" }),
  asset("haus", "Haus", "consumer"),
];
const EMPTY_LAYOUT: DashboardLayout = {
  ...{ kpis: [], main: [], cards: [], devices: [] },
  cardOptions: {},
};
const HOUSE = { rooms: [{ id: "garage", name: "Garage", floor: "eg", icon: "car" }] };
const USER = {
  ...{ id: 2, name: "Jonas Keller", login: "jonas", role: "user" as const },
  passwordChange: false,
};

function render(
  options: {
    dryRun?: boolean;
    session?: Partial<SessionInfo>;
    api?: object;
    houseName?: string;
    live?: SiteLive;
    favorites?: string[];
    datapoints?: DatapointEntry[];
    layout?: DashboardLayout;
    wallbox?: Partial<ConsumerStatus>;
  } = {},
) {
  const { dryRun = true } = options;
  return renderView(
    "view-overview-page",
    {},
    {
      addon: "view-overview",
      houseName: options.houseName ?? null,
      messages,
      ...(options.session && { session: options.session }),
      assets: ASSETS,
      api: {
        "/api/v1/control/shadow": SHADOW,
        "/api/v1/history/energy?period=day": REPORT,
        "PUT /api/v1/consumers/wb/mode": {},
        "/api/v1/assets": { assets: ASSETS },
        "/api/v1/favorites": { assets: options.favorites ?? [], owner: "session" },
        "/api/v1/house": HOUSE,
        "/api/v1/dashboard": options.layout ?? EMPTY_LAYOUT,
        "PUT /api/v1/dashboard": {},
        ...options.api,
      },
      live: {
        favorites: { user: null },
        site: { nodes: [] },
        "site.live": options.live ?? LIVE,
        control: { dryRun, pause: null },
        consumers: { dryRun, consumers: [{ ...WALLBOX, ...options.wallbox }, METER] },
        ...(options.datapoints && { datapoints: { datapoints: options.datapoints } }),
      },
    },
  );
}

/** Sucht auch in den Shadow Roots der Karten */
function deep<T extends Element>(root: ParentNode, selector: string): T | null {
  const found = root.querySelector<T>(selector);
  if (found) return found;
  for (const el of root.querySelectorAll("*")) {
    const inner = el.shadowRoot ? deep<T>(el.shadowRoot, selector) : null;
    if (inner) return inner;
  }
  return null;
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim();

afterEach(() => document.body.replaceChildren());

/** Datenpunkte eines Wetter-Geräts (`weather@1`) */
function weather(values: Record<string, unknown>, quality: DatapointEntry["quality"] = "good") {
  return Object.entries(values).map(([key, value]) => ({
    ...{ device: "wetter", capability: "weather@1", key, value, ts: NOW, quality },
  }));
}

const SUNNY = {
  ...{ temperature: 16.6, condition: "clear", cloudCover: 5, isDay: true },
  ...{ source: "Open-Meteo", sourceUrl: "https://open-meteo.com/" },
};

async function subtitleWith(datapoints: DatapointEntry[], session?: Partial<SessionInfo>) {
  const view = await render({ dryRun: false, houseName: "Haus", datapoints, session });
  const subtitle = await view.waitFor(() => view.query('[slot="subtitle"]'));
  await view.waitFor(() => (text(subtitle)?.includes("12:40") ? subtitle : null));
  return subtitle;
}

describe("Übersicht: Wetter in der Unterzeile", () => {
  it("zeigt Wetterlage, Temperatur und die Quelle als Info-Icon mit Link", async () => {
    const subtitle = await subtitleWith(weather(SUNNY));
    expect(text(subtitle)).toBe("Haus · Sa., 18. April · 12:40 · Sonnig, 17 °C");
    const link = subtitle.querySelector("a.source");
    expect(link?.getAttribute("href")).toBe("https://open-meteo.com/");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link?.getAttribute("aria-label")).toBe("Wetterdaten: Open-Meteo");
    expect(link?.getAttribute("title")).toBe("Wetterdaten: Open-Meteo");
    expect(link?.querySelector("voltgate-icon")?.getAttribute("name")).toBe("info");
    expect(subtitle.querySelector("voltgate-icon")?.getAttribute("name")).toBe("sun");
  });

  it("ohne sourceUrl nur Text, nachts „Klar“ mit Mond, kein javascript:-Link", async () => {
    const night = await subtitleWith(weather({ ...SUNNY, isDay: false, sourceUrl: undefined }));
    expect(text(night)).toContain("· Klar, 17 °C · Open-Meteo");
    expect(night.querySelector("a")).toBeNull();
    expect(night.querySelector("voltgate-icon")?.getAttribute("name")).toBe("moon");
    document.body.replaceChildren();
    const evil = await subtitleWith(weather({ ...SUNNY, sourceUrl: "javascript:alert(1)" }));
    expect(evil.querySelector("a")).toBeNull();
  });

  it("veraltet oder ohne Temperatur entfällt der Teil", async () => {
    const stale = await subtitleWith(weather(SUNNY, "stale"));
    expect(text(stale)).toBe("Haus · Sa., 18. April · 12:40");
    document.body.replaceChildren();
    const noTemperature = await subtitleWith(weather({ ...SUNNY, temperature: undefined }));
    expect(noTemperature.querySelector('[data-testid="weather"]')).toBeNull();
  });

  it("für User mobil zwischen Uhrzeit und Rolle", async () => {
    const datapoints = weather({ ...SUNNY, condition: "rain" });
    const session = { authenticated: true, scope: "read" as const, user: USER, switchable: [] };
    const view = await render({ session, houseName: "Haus", dryRun: false, datapoints });
    (view.el as HTMLElement & { narrow: boolean }).narrow = true;
    const subtitle = () => text(view.query('[slot="subtitle"]'));
    await view.waitFor(() => (subtitle()?.endsWith("Benutzer") ? 1 : null));
    expect(subtitle()).toBe("Haus · 12:40 · Regen, 17 °C · Benutzer");
    expect(view.query('[slot="subtitle"] a.source')).not.toBeNull();
    expect(view.query('[slot="subtitle"] voltgate-icon')?.getAttribute("name")).toBe("cloud");
  });
});

describe("Übersicht", () => {
  it("Schattenbetrieb: Pille und Unterzeile mit den Tagen, ohne Link zur Checkliste", async () => {
    const view = await render();
    const shadow = await view.waitFor(() => view.query('[data-testid="shadow"]'));
    expect(text(shadow)).toBe("· Schattenbetrieb seit 9 Tagen");
    expect(shadow.querySelector("a")).toBeNull();
    expect(text(view.query('[slot="subtitle"]'))).toMatch(/^Sa\., 18\. April · 12:40/);
    expect(text(view.query('[data-testid="control-status"]'))).toBe("Schattenbetrieb");
  });

  it("Unterzeile beginnt mit dem Hausnamen, falls gesetzt", async () => {
    const view = await render({ dryRun: false, houseName: "Haus Lindenweg" });
    const subtitle = await view.waitFor(() => view.query('[slot="subtitle"]'));
    await view.waitFor(() => (text(subtitle)?.includes("12:40") ? subtitle : null));
    expect(text(subtitle)).toBe("Haus Lindenweg · Sa., 18. April · 12:40");
    const without = await render({ dryRun: false });
    await without.waitFor(() =>
      text(without.query('[slot="subtitle"]'))?.includes("12:40") ? true : null,
    );
    expect(text(without.query('[slot="subtitle"]'))).toMatch(/^Sa\., 18\. April · 12:40$/);
  });

  it("ohne Schattenbetrieb: Pille „Regelung aktiv“, kein Hinweis", async () => {
    const view = await render({
      dryRun: false,
      api: { "/api/v1/control/shadow": { dryRun: false } },
    });
    await view.update();
    expect(text(view.query('[data-testid="control-status"]'))).toBe("Regelung aktiv");
    expect(view.query('[data-testid="shadow"]')).toBeNull();
  });

  it("zeigt Kacheln für PV, Verbrauch und Netz", async () => {
    const view = await render();
    const kpis = [...view.root.querySelectorAll<HTMLElement>("voltgate-kpi")];
    expect(kpis.map((kpi) => kpi.dataset.kpi)).toEqual(["pv", "consumption", "grid"]);
    expect(kpis.map((kpi) => kpi.getAttribute("value"))).toEqual(["6,7 kW", "6,3 kW", "400 W"]);
    expect(kpis[1]?.getAttribute("note")).toBe("Haus 1,7 kW · Wallbox 3,7 kW");
    expect(kpis[2]?.getAttribute("note")).toBe("Einspeisung");
  });

  it("PV ohne neue Werte: Hinweis „veraltet“ an PV und Verbrauch", async () => {
    const nodes = LIVE.nodes.map((node) =>
      node.id === "pv" ? { ...node, quality: "error" as const } : node,
    );
    const view = await render({ live: { ...LIVE, nodes } });
    const kpis = [...view.root.querySelectorAll("voltgate-kpi")];
    expect(kpis.map((kpi) => kpi.getAttribute("warning"))).toEqual(["veraltet", "veraltet", ""]);
    expect(kpis[0]?.getAttribute("value")).toBe("6,7 kW");
  });

  it("meldet die Pause der Regelung im Banner", async () => {
    const view = await render();
    view.ctx.publish("control", {
      dryRun: true,
      pause: { key: "core.reason.gridStale", params: { device: "Zähler", age: "2 min" } },
    });
    await view.update();
    expect(view.query('[data-testid="pause-banner"]')).not.toBeNull();
  });

  it("Aktiv: Moduswechsel ruft die API; passt alles, steht der Zähler als Zeile", async () => {
    const view = await render();
    const modeSwitch = await view.waitFor(() =>
      deep<HTMLElement>(view.root, "voltgate-mode-buttons"),
    );
    deep<HTMLButtonElement>(modeSwitch.shadowRoot!, "button[data-value=on]")!.click();
    await view.waitFor(() => view.ctx.calls.some((call) => call.init?.method === "PUT"));
    const put = view.ctx.calls.find((call) => call.init?.method === "PUT");
    expect(put).toEqual({
      path: "/api/v1/consumers/wb/mode",
      init: { method: "PUT", body: { mode: "on" } },
    });
    expect(rowsOf(deep(view.root, '[data-testid="active"]'))).toEqual(["wb", "haus"]);
    expect(deep(view.root, '[data-testid="others"]')).toBeNull();
  });

  it("Aktiv: Knöpfe ⏻ und ☀ wie bei evcc, der gefüllte schaltet aus", async () => {
    const view = await render();
    const buttons = await view.waitFor(() => deep<HTMLElement>(view.root, "voltgate-mode-buttons"));
    const button = (mode: string) =>
      deep<HTMLButtonElement>(buttons.shadowRoot!, `button[data-value=${mode}]`)!;
    expect(button("on").getAttribute("aria-label")).toBe("core.control.mode.on");
    expect(button("on").getAttribute("aria-pressed")).toBe("false");
    expect(button("smart").getAttribute("aria-pressed")).toBe("true");
    button("smart").click();
    await view.waitFor(() => view.ctx.calls.some((call) => call.init?.method === "PUT"));
    const put = view.ctx.calls.find((call) => call.init?.method === "PUT");
    expect(put?.init).toEqual({ method: "PUT", body: { mode: "off" } });
  });

  it("Aktiv: am Gerät eingeschaltet ist ⏻ gefüllt und schaltet aus", async () => {
    const manual = { mode: "on" as const, since: 0, until: null };
    const view = await render({ wallbox: { mode: "off", manual } });
    const buttons = await view.waitFor(() => deep<HTMLElement>(view.root, "voltgate-mode-buttons"));
    const on = deep<HTMLButtonElement>(buttons.shadowRoot!, "button[data-value=on]")!;
    expect(on.getAttribute("aria-pressed")).toBe("true");
    on.click();
    await view.waitFor(() => view.ctx.calls.some((call) => call.init?.method === "PUT"));
    const put = view.ctx.calls.find((call) => call.init?.method === "PUT");
    expect(put?.init).toEqual({ method: "PUT", body: { mode: "off" } });
  });

  it("„Alle Geräte“ führt zur Geräteliste", async () => {
    const view = await render();
    const active = await view.waitFor(() => deep<HTMLElement>(view.root, '[data-testid="active"]'));
    const all = [...active.querySelectorAll("voltgate-button")].find(
      (button) => text(button) === "Alle Geräte",
    ) as HTMLElement;
    all.click();
    expect(view.ctx.navigated).toEqual(["/devices"]);
  });

  it("ohne Netzanschluss: Hinweis und „Gerät hinzufügen“ öffnet den Dialog", async () => {
    const view = await render({ live: { ...LIVE, nodes: [] } });
    const add = await view.waitFor(() =>
      deep<HTMLElement>(view.root, '[data-testid="add-device"]'),
    );
    expect(text(add)).toBe("Gerät hinzufügen");
    add.click();
    expect(view.ctx.navigated).toEqual(["/devices/new"]);
  });

  it("passt nicht alles hinein, stehen die übrigen laufenden Verbraucher in „Außerdem an“", async () => {
    const view = await renderMany({ favorites: ["pv", "wb"] });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 4 ? found : null;
    });
    // Fünf Plätze: zwei Favoriten, die zwei größten laufenden, ein Platz für „Außerdem an“
    expect(rowsOf(card)).toEqual(["pv", "wb", "haus", "trockner"]);
    expect(text(card?.querySelector('[data-testid="others"]') ?? null)).toBe(
      "Außerdem an: Spüler 400 W · Pumpe 300 W · Lampe 200 W",
    );
    expect(card?.querySelector('[data-testid="all-favorites"]')).toBeNull();
  });

  it("Aktiv ohne Anmeldung: Modus als Text mit Schloss", async () => {
    const view = await render({
      session: { authenticated: false, scope: null, user: null, switchable: [] },
    });
    const locked = await view.waitFor(() => deep(view.root, '[data-testid="locked"]'));
    expect(text(locked)).toBe("core.control.mode.smart");
    expect(deep(view.root, "voltgate-mode-buttons")).toBeNull();
  });

  it("Heute: Autarkie und Tageswerte aus der Energie-Antwort", async () => {
    const view = await render();
    const autarky = await view.waitFor(() => deep(view.root, '[data-testid="autarky"]'));
    expect(text(autarky)).toBe("78 %");
    expect(text(deep(view.root, '[data-testid="today-pv"]'))).toBe("12,3 kWh");
    expect(text(deep(view.root, '[data-testid="today-gridExport"]'))).toBe("5,2 kWh");
    expect(text(deep(view.root, '[data-testid="today-meta"]'))).toBe(
      "Verbrauch 9,1 kWh · bis 12:40",
    );
  });

  it("Heute: Verbrauch je Stunde gestapelt nach PV, Batterie und Netz, Linie für jetzt", async () => {
    const view = await render();
    const today = await view.waitFor(() => deep(view.root, "view-overview-today")?.shadowRoot);
    const bars = await view.waitFor(() => {
      const found = [...(today?.querySelectorAll("rect") ?? [])];
      return found.length > 0 ? found : null;
    });
    expect(bars?.map((bar) => bar.getAttribute("class"))).toEqual([
      ...["grid"],
      ...["pv", "battery", "grid"],
      ...["pv"],
    ]);
    // 11 Uhr ist die Stunde mit dem meisten Verbrauch und füllt die Zeichenfläche unter der Legende
    const heights = bars?.map((bar) => Number(bar.getAttribute("height")));
    expect((heights?.[1] ?? 0) + (heights?.[2] ?? 0) + (heights?.[3] ?? 0)).toBeCloseTo(64, 0);
    expect(bars?.[3]?.getAttribute("y")).toBe("0");
    expect(today?.querySelector(".day-legend + .day-plot svg")).not.toBeNull();
    expect(today?.querySelector("[data-break]")).toBeNull();
    expect(today?.querySelector("svg")?.getAttribute("aria-label")).toBe(
      "Verbrauch je Stunde nach Quelle: PV, Batterie, Netz",
    );
    expect(today?.querySelector("[data-now]")).not.toBeNull();
    const ticks = [...(today?.querySelectorAll(".day-axis span") ?? [])];
    expect(ticks.map((tick) => tick.textContent)).toEqual(["0", "6", "12", "18", "24 h"]);
  });

  it("Heute: Ausreißer gekappt mit einem Bruch, ohne Zahl", async () => {
    // Laden des Autos um 3 Uhr, sonst 400 Wh je Stunde bis 5 Uhr
    const buckets = Array.from({ length: 24 }, (_, hour) =>
      bucket(hour, hour > 5 ? 0 : hour === 3 ? 8000 : 400, hour === 3 ? 8000 : 400),
    );
    const report = { ...REPORT, buckets };
    const view = await render({ api: { "/api/v1/history/energy?period=day": report } });
    const today = await view.waitFor(() => deep(view.root, "view-overview-today")?.shadowRoot);
    const breaks = await view.waitFor(() => {
      const found = [...(today?.querySelectorAll("[data-break]") ?? [])];
      return found.length > 0 ? found : null;
    });
    expect(breaks).toHaveLength(1);
    const bars = [...(today?.querySelectorAll("rect") ?? [])];
    // Skala 600 Wh: die Ladestunde reicht bis oben, die übrigen bis zwei Drittel
    expect(bars.map((bar) => bar.getAttribute("y"))).toEqual([
      "21.3",
      "21.3",
      "21.3",
      "0",
      "21.3",
      "21.3",
    ]);
    expect(today?.querySelector(".day-plot")?.textContent?.trim()).toBe("");
  });

  it("Heute: „bis“ nennt den Stand des Berichts, neu geladen nach fünf Minuten", async () => {
    const view = await render();
    const card = () => deep(view.root, '[data-testid="today"]');
    await view.waitFor(() => text(card())?.includes("bis 12:40"));
    const reports = () => view.ctx.calls.filter((c) => c.path.startsWith("/api/v1/history/energy"));
    view.ctx.publish("site.live", { ...LIVE, ts: NOW + 4 * 60_000 });
    await view.update();
    expect(text(card())).toContain("bis 12:40");
    expect(reports()).toHaveLength(1);
    view.ctx.publish("site.live", { ...LIVE, ts: NOW + 5 * 60_000 });
    await view.waitFor(() => text(card())?.includes("bis 12:45"));
    expect(reports()).toHaveLength(2);
  });

  it("meldet einen Fehler beim Laden des Schattenbetriebs", async () => {
    const view = await renderView(
      "view-overview-page",
      {},
      {
        addon: "view-overview",
        messages,
        api: (path) => {
          if (path === "/api/v1/control/shadow") throw viewApiError(500, "internal", "kaputt");
          if (path === "/api/v1/assets") return { assets: ASSETS };
          if (path === "/api/v1/favorites") return { assets: [], owner: "admin" };
          return REPORT;
        },
        live: { "site.live": LIVE, control: { dryRun: true, pause: null } },
      },
    );
    const alert = await view.waitFor(() =>
      view.query('[role="alert"]')?.textContent?.includes("kaputt"),
    );
    expect(alert).toBe(true);
  });
});

const ANON: SessionInfo = { authenticated: false, scope: "read", user: null, switchable: [] };
const JONAS: SessionInfo = { authenticated: true, scope: "read", user: USER, switchable: ["wb"] };

/** Vier weitere laufende Verbraucher, damit nicht alles in die Karte passt */
const MORE = [
  ["trockner", "Trockner", 500],
  ["spueler", "Spüler", 400],
  ["pumpe", "Pumpe", 300],
  ["lampe", "Lampe", 200],
] as const;
const MANY_LIVE: SiteLive = {
  ...LIVE,
  nodes: [
    ...LIVE.nodes,
    ...MORE.map(([id, name, power]) => ({
      ...{ id, type: "consumer" as const, name, parent: "netz", power },
      quality: "good" as const,
    })),
  ],
};
const MANY_ASSETS = [...ASSETS, ...MORE.map(([id, name]) => asset(id, name, "consumer"))];

function renderMany(options: { favorites: string[] }) {
  return render({
    ...options,
    live: MANY_LIVE,
    api: { "/api/v1/assets": { assets: MANY_ASSETS } },
  });
}

/** Zeilen einer Karte als `data-asset` */
function rowsOf(card: Element | null): string[] {
  const rows = [...(card?.querySelectorAll<HTMLElement>("voltgate-device-row") ?? [])];
  return rows.map((row) => row.dataset.asset ?? "");
}

describe("Übersicht je Rolle", () => {
  it("Admin: Favoriten in ihrer Reihenfolge, unter der Linie die laufenden, kein Hinweis", async () => {
    const view = await render({ favorites: ["pv", "wb"] });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 3 ? found : null;
    });
    expect(card?.getAttribute("heading")).toBe("Favoriten & Aktiv");
    expect(rowsOf(card)).toEqual(["pv", "wb", "haus"]);
    const divider = card?.querySelector('[data-testid="active-divider"]');
    expect(divider?.previousElementSibling?.getAttribute("data-asset")).toBe("wb");
    expect(divider?.nextElementSibling?.getAttribute("data-asset")).toBe("haus");
    expect(deep(view.root, "voltgate-mode-buttons")).not.toBeNull();
    expect(deep(view.root, '[data-testid="others"]')).toBeNull();
    expect(deep(view.root, '[data-testid="favorites-hint"]')).toBeNull();
    // Stern am Icon nur bei den Favoriten
    const favorite = (id: string) =>
      card?.querySelector(`voltgate-device-row[data-asset=${id}]`)?.hasAttribute("favorite");
    expect([favorite("pv"), favorite("wb"), favorite("haus")]).toEqual([true, true, false]);
  });

  it("Zeile: Begründung und Raum im Status, Steuerung vor der Leistung, ohne Modus leer", async () => {
    const view = await render({ favorites: ["wb"] });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 2 ? found : null;
    });
    const [wallbox, house] = [...(card?.querySelectorAll("voltgate-device-row") ?? [])];
    expect(wallbox?.getAttribute("status")).toBe("core.reason.surplus · Garage");
    expect(wallbox?.getAttribute("power")).toBe("3,7 kW");
    expect(wallbox?.querySelector(".control voltgate-mode-buttons")).not.toBeNull();
    // Hauslast misst nur: Platz der Steuerung bleibt leer, kein Schloss
    expect(house?.querySelector(".control")?.children).toHaveLength(0);
  });

  it("ohne Favoriten: geregelte Verbraucher, darunter die laufenden und der Hinweis auf den Stern", async () => {
    const view = await render();
    const hint = await view.waitFor(() => deep(view.root, '[data-testid="favorites-hint"]'));
    expect(text(hint)).toBe("Mit dem Stern bei einem Gerät legst du es hier oben ab.");
    expect(rowsOf(deep(view.root, '[data-testid="active"]'))).toEqual(["wb", "haus"]);
  });

  it("mobil vier Plätze; Favoriten ohne Platz über „Alle Favoriten“ zur Geräteliste", async () => {
    const view = await renderMany({ favorites: ["netz", "pv", "wb", "haus"] });
    (view.el as HTMLElement & { narrow: boolean }).narrow = true;
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 3 ? found : null;
    });
    expect(rowsOf(card)).toEqual(["netz", "pv", "wb"]);
    expect(text(card?.querySelector('[data-testid="others"]') ?? null)).toBe(
      "Außerdem an: Trockner 500 W · Spüler 400 W · Pumpe 300 W · Lampe 200 W",
    );
    const all = card?.querySelector<HTMLElement>('[data-testid="all-favorites"]');
    expect(text(all ?? null)).toBe("Alle Favoriten");
    all?.click();
    expect(view.ctx.navigated).toEqual(["/devices"]);
  });

  it("lädt die Favoriten nach einem Ereignis `favorites` neu", async () => {
    const view = await render();
    const favoriteCalls = () =>
      view.ctx.calls.filter((call) => call.path === "/api/v1/favorites").length;
    await view.waitFor(() => favoriteCalls() === 1);
    view.ctx.publish("favorites", { user: 1 });
    await view.waitFor(() => favoriteCalls() === 2);
  });

  it("anonym: Pille „Nur lesen“, „· nur lesen“ in der Unterzeile, Modus mit Schloss", async () => {
    const view = await render({ session: ANON, favorites: ["wb"], dryRun: false });
    const pill = await view.waitFor(() => view.query('[data-testid="read-only"]'));
    expect(text(pill)).toBe("Nur lesen");
    await view.waitFor(() => (text(view.query('[slot="subtitle"]'))?.includes("12:40") ? 1 : null));
    expect(text(view.query('[slot="subtitle"]'))).toMatch(/12:40 · nur lesen$/);
    await view.waitFor(() => deep(view.root, '[data-testid="locked"]'));
    expect(deep(view.root, '[data-testid="favorites-hint"]')).toBeNull();
  });

  it("User: dieselbe Karte, oben eigene Favoriten, unter der Linie die laufenden Verbraucher", async () => {
    const view = await render({ session: JONAS, favorites: ["pv"] });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 3 ? found : null;
    });
    expect(card?.getAttribute("heading")).toBe("Favoriten & Aktiv");
    // Die freigegebene Wallbox steht nicht oben, sondern läuft und steht unter der Linie
    expect(rowsOf(card)).toEqual(["pv", "wb", "haus"]);
    const divider = card?.querySelector('[data-testid="active-divider"]');
    expect(divider?.previousElementSibling?.getAttribute("data-asset")).toBe("pv");
    expect(divider?.nextElementSibling?.getAttribute("data-asset")).toBe("wb");
    const rows = [...(card?.querySelectorAll("voltgate-device-row") ?? [])];
    expect(rows[0]?.getAttribute("data-sort-group")).toBe("devices");
    expect(rows[1]?.getAttribute("data-sort-group")).toBeNull();
    expect(rows[1]?.querySelector("voltgate-mode-buttons")).not.toBeNull();
    // Hauslast hat keinen Modus: weder Schalter noch Schloss
    expect(rows[2]?.querySelector('[data-testid="locked"]')).toBeNull();
    expect(rows[2]?.querySelector("voltgate-mode-buttons")).toBeNull();
    expect(card?.querySelector('[data-testid="favorites-hint"]')).toBeNull();
    expect(deep(view.root, '[data-testid="others"]')).toBeNull();
    expect(view.query("voltgate-page-header")?.getAttribute("heading")).toBe("Übersicht");
    expect(view.query('[data-testid="read-only"]')).toBeNull();
  });

  it("User ohne Favoriten: wie der Admin geregelte Verbraucher, Hinweis auf den Stern", async () => {
    const view = await render({ session: JONAS });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 2 ? found : null;
    });
    expect(text(card?.querySelector('[data-testid="favorites-hint"]') ?? null)).toBe(
      "Mit dem Stern bei einem Gerät legst du es hier oben ab.",
    );
    expect(rowsOf(card)).toEqual(["wb", "haus"]);
    expect(card?.querySelector("voltgate-mode-buttons")).not.toBeNull();
    expect(card?.querySelector('[data-testid="active-divider"]')).not.toBeNull();
    document.body.replaceChildren();
    const quiet: SiteLive = { ...LIVE, nodes: LIVE.nodes.map((node) => ({ ...node, power: 0 })) };
    const idle = await render({ session: JONAS, live: quiet });
    const empty = await idle.waitFor(() => deep(idle.root, '[data-testid="favorites-hint"]'));
    expect(empty).not.toBeNull();
    // Die Wallbox steht als geregelter Verbraucher auch still oben
    expect(rowsOf(deep(idle.root, '[data-testid="active"]'))).toEqual(["wb"]);
  });

  it("User mobil: „Hallo Jonas“ und „Haus · Uhrzeit · User“", async () => {
    const view = await render({ session: JONAS, houseName: "Haus Lindenweg", dryRun: false });
    (view.el as HTMLElement & { narrow: boolean }).narrow = true;
    const header = await view.waitFor(() => {
      const found = view.query("voltgate-page-header");
      return found?.getAttribute("heading") === "Hallo Jonas" ? found : null;
    });
    await view.waitFor(() => (text(view.query('[slot="subtitle"]'))?.includes("12:40") ? 1 : null));
    expect(header).not.toBeNull();
    expect(text(view.query('[slot="subtitle"]'))).toBe("Haus Lindenweg · 12:40 · Benutzer");
  });
});

it("lädt Favoriten, Geräte und Anordnung nach einem Wechsel der Sitzung neu", async () => {
  const view = await render({ session: ANON, favorites: ["wb"] });
  const calls = (path: string) => view.ctx.calls.filter((call) => call.path === path).length;
  await view.waitFor(() => (calls("/api/v1/favorites") === 1 ? 1 : null));
  expect(calls("/api/v1/dashboard")).toBe(0);
  view.ctx.session = () => JONAS;
  (view.el as HTMLElement & { requestUpdate(): void }).requestUpdate();
  await view.waitFor(() => (calls("/api/v1/favorites") === 2 ? 1 : null));
  expect(calls("/api/v1/assets")).toBe(2);
  expect(calls("/api/v1/dashboard")).toBe(1);
});

describe("Übersicht anordnen", () => {
  const LAYOUT: DashboardLayout = {
    ...{ kpis: ["grid", "pv"], main: ["active", "flow"] },
    ...{ cards: ["x/x-card", "lead"], devices: ["wb", "pv"] },
    cardOptions: { "x/x-card": { days: 2 } },
  };

  /** Schlüssel einer Gruppe in der Reihenfolge des DOM */
  const keysOf = (root: ParentNode, group: string) =>
    [...root.querySelectorAll<HTMLElement>(`[data-sort-group="${group}"]`)].map(
      (el) => el.dataset.sortKey,
    );

  it("zeigt Kennzahlen, Karten und Favoriten in der gespeicherten Reihenfolge", async () => {
    const view = await render({ favorites: ["pv", "wb"], layout: LAYOUT });
    await view.waitFor(() => (keysOf(view.root, "kpis")[0] === "grid" ? 1 : null));
    expect(keysOf(view.root, "kpis")).toEqual(["grid", "pv", "consumption"]);
    expect(keysOf(view.root, "main")).toEqual(["active", "flow"]);
    type Slot = HTMLElement & { order: string[]; cardOptions: DashboardLayout["cardOptions"] };
    const slot = view.query<Slot>("voltgate-slot");
    expect(slot?.order).toEqual(["x/x-card", "lead"]);
    expect(slot?.cardOptions).toEqual({ "x/x-card": { days: 2 } });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 3 ? found : null;
    });
    expect(rowsOf(card)).toEqual(["wb", "pv", "haus"]);
    expect(view.ctx.calls.some((call) => call.path === "/api/v1/dashboard")).toBe(true);
  });

  it("mobil dieselbe Reihenfolge wie am Desktop, untereinander", async () => {
    const view = await render({ favorites: ["pv", "wb"], layout: LAYOUT });
    (view.el as HTMLElement & { narrow: boolean }).narrow = true;
    await view.waitFor(() => (keysOf(view.root, "main")[0] === "active" ? 1 : null));
    expect(keysOf(view.root, "main")).toEqual(["active", "flow"]);
    expect(view.query(".row")).toBeNull();
    // Reihenfolge im DOM: Kennzahlen, „Favoriten & Aktiv“, Energiefluss, Slot mit „Heute“
    const children = [...view.root.children] as HTMLElement[];
    const order = children.map((el) => el.dataset.sortKey ?? el.localName);
    expect(order.slice(-4)).toEqual(["voltgate-card", "active", "flow", "voltgate-slot"]);
    type Slot = HTMLElement & { order: string[] };
    const slot = view.query<Slot>("voltgate-slot");
    expect(slot?.order).toEqual(["x/x-card", "lead"]);
    expect(slot?.querySelector("view-overview-today")?.getAttribute("slot")).toBe("lead");
  });

  it("„Anordnen“ macht Karten und Favoriten ziehbar, sonst ändert sich nichts", async () => {
    const view = await render({ favorites: ["pv", "wb"] });
    const button = await view.waitFor(() => view.query<HTMLElement>('[data-testid="arrange"]'));
    expect(button?.getAttribute("slot")).toBe("actions");
    expect(text(button)).toBe("Anordnen");
    expect(view.query('[draggable="true"]')).toBeNull();
    button?.click();
    await view.waitFor(() => (text(button) === "Fertig" ? 1 : null));
    const draggable = (group: string) =>
      [...view.root.querySelectorAll(`[data-sort-group="${group}"]`)].every(
        (el) => el.getAttribute("draggable") === "true",
      );
    expect(draggable("kpis") && draggable("main")).toBe(true);
    expect(view.query("voltgate-slot")?.hasAttribute("arranging")).toBe(true);
    const rows = await view.waitFor(() => {
      const card = deep(view.root, '[data-testid="active"]');
      const found = [...(card?.querySelectorAll('[data-sort-group="devices"]') ?? [])];
      return found.length === 2 && found.every((row) => row.getAttribute("draggable"))
        ? found
        : null;
    });
    expect(rows).toHaveLength(2);
    // Dieselben Karten wie vorher, keine Liste und keine Griffe
    expect(deep(view.root, "voltgate-sortable-list")).toBeNull();
    button?.click();
    await view.waitFor(() => (view.query('[draggable="true"]') ? null : 1));
  });

  it("speichert die neue Reihenfolge der Karten und Geräte je Feld", async () => {
    const view = await render({ favorites: ["pv", "wb"] });
    const slot = await view.waitFor(() => view.query("voltgate-slot"));
    const order = ["x/x-card", "lead"];
    slot?.dispatchEvent(new CustomEvent("voltgate-reorder", { detail: { order } }));
    await view.waitFor(() =>
      view.query<HTMLElement & { order: string[] }>("voltgate-slot")?.order === order ? 1 : null,
    );
    const card = await view.waitFor(() => deep(view.root, "view-overview-favorites"));
    card?.dispatchEvent(new CustomEvent("voltgate-reorder", { detail: { order: ["wb", "pv"] } }));
    await view.waitFor(() =>
      rowsOf(deep(view.root, '[data-testid="active"]'))[0] === "wb" ? 1 : null,
    );
    const puts = view.ctx.calls.filter(
      (call) => call.init?.method === "PUT" && call.path === "/api/v1/dashboard",
    );
    expect(puts.map((call) => call.init?.body)).toEqual([
      { cards: order },
      { devices: ["wb", "pv"] },
    ]);
  });

  it("speichert die Einstellungen einer Karte, die übrigen bleiben", async () => {
    const LAYOUT_WITH = { ...EMPTY_LAYOUT, cardOptions: { "y/y-card": { days: 2 } } };
    const view = await render({ layout: LAYOUT_WITH });
    type Slot = HTMLElement & { cardOptions: DashboardLayout["cardOptions"] };
    const slot = await view.waitFor(() => {
      const found = view.query<Slot>("voltgate-slot");
      return found?.cardOptions["y/y-card"] ? found : null;
    });
    const detail = { key: "x/x-card", options: { days: 1 } };
    slot?.dispatchEvent(new CustomEvent("voltgate-card-options", { detail }));
    const expected = { "y/y-card": { days: 2 }, "x/x-card": { days: 1 } };
    await view.waitFor(() =>
      view.query<Slot>("voltgate-slot")?.cardOptions["x/x-card"] ? 1 : null,
    );
    expect(view.query<Slot>("voltgate-slot")?.cardOptions).toEqual(expected);
    const puts = view.ctx.calls.filter(
      (call) => call.init?.method === "PUT" && call.path === "/api/v1/dashboard",
    );
    expect(puts.map((call) => call.init?.body)).toEqual([{ cardOptions: expected }]);
  });

  it("ohne Anmeldung und mobil kein „Anordnen“, ohne Anmeldung keine gespeicherte Anordnung", async () => {
    const anon = await render({ session: ANON, dryRun: false });
    await anon.waitFor(() => anon.query('[data-testid="read-only"]'));
    expect(anon.query('[data-testid="arrange"]')).toBeNull();
    expect(anon.ctx.calls.some((call) => call.path === "/api/v1/dashboard")).toBe(false);
    document.body.replaceChildren();
    const phone = await render();
    (phone.el as HTMLElement & { narrow: boolean }).narrow = true;
    await phone.waitFor(() => (phone.query('[data-testid="arrange"]') ? null : 1));
  });
});

describe("Übersicht: Popup „Verhalten im Modus Smart“", () => {
  const OUTLOOK = {
    ...{ asset: "wb", function: "consumer", from: NOW, to: NOW + 86_400_000 },
    ...{ switching: "allowed", mode: "smart", manual: null, battery: null, strategies: [] },
    reason: { key: "core.reason.waitingSurplus", params: { available: 300, need: 4140 } },
    threshold: { watts: 4140, need: 4140, sunShare: 100, basis: "charger" },
  };
  const LOCKED = { ...OUTLOOK, switching: "not-allowed", threshold: null };
  const HAUS = { ...LOCKED, asset: "haus", switching: "unsupported" };
  const ANONYMOUS = { authenticated: false, scope: null, user: null, switchable: [] };

  const rowOf = (view: Awaited<ReturnType<typeof render>>, id: string) =>
    view.waitFor(() => deep<HTMLElement>(view.root, `voltgate-device-row[data-asset="${id}"]`));
  const nameButton = (row: HTMLElement) =>
    row.shadowRoot?.querySelector<HTMLButtonElement>("button.name") ?? null;

  async function open(view: Awaited<ReturnType<typeof render>>, id: string) {
    const row = await rowOf(view, id);
    const button = await view.waitFor(() => nameButton(row));
    button.click();
    return view.waitFor(() => deep<HTMLElement>(view.root, '[data-testid="outlook"]'));
  }

  /** Fetter Anfang und Text des Hinweises mit Schloss */
  const lockNote = (note: HTMLElement) => [note.getAttribute("heading"), text(note)];

  const part = (view: Awaited<ReturnType<typeof render>>, id: string) =>
    view.waitFor(() => deep<HTMLElement>(view.root, `[data-testid="${id}"]`));

  it("Klick auf den Namen zeigt Begründung und Schwelle, „Einstellungen ändern“ führt zum Gerät", async () => {
    const view = await render({ api: { "/api/v1/assets/wb/outlook": OUTLOOK } });
    const row = await rowOf(view, "wb");
    expect(nameButton(row)?.getAttribute("aria-label")).toBe("Wallbox: Verhalten im Modus Smart");
    const dialog = await open(view, "wb");
    expect(dialog.getAttribute("heading")).toBe("Wallbox");
    expect(text(await part(view, "outlook-status"))).toBe("core.control.mode.smart");
    expect(text(await part(view, "outlook-sub"))).toBe("Garage · 3,7 kW");
    expect(text(await part(view, "outlook-reason"))).toBe("core.reason.waitingSurplus");
    expect(text(await part(view, "outlook-threshold"))).toBe(
      "Schaltet ein ab 4,1 kW Überschuss (Mindestleistung der Wallbox 4,1 kW × Sonnenanteil 100 %)",
    );
    expect(view.ctx.calls.map((call) => call.path)).toContain("/api/v1/assets/wb/outlook");
    const link = await part(view, "outlook-link");
    expect(text(link)).toBe("Einstellungen ändern →");
    link.click();
    expect(view.ctx.navigated).toEqual(["/devices/wb"]);
    // geschlossen, damit es beim Zurückkehren nicht wieder offen ist
    await view.waitFor(() => (deep(view.root, '[data-testid="outlook"]') ? null : 1));
  });

  it("ohne Erlaubnis der Hinweis je Rolle; ohne Anmeldung „Zum Gerät“", async () => {
    const admin = await render({ api: { "/api/v1/assets/wb/outlook": LOCKED } });
    await open(admin, "wb");
    expect(lockNote(await part(admin, "outlook-locked"))).toEqual([
      "Schalten ist nicht erlaubt: voltgate misst nur.",
      "Du findest „Schalten erlauben“ in den Einstellungen des Geräts.",
    ]);
    expect(deep(admin.root, '[data-testid="outlook-threshold"]')).toBeNull();
    expect(text(await part(admin, "outlook-status"))).toBe("Nur messen");
    document.body.replaceChildren();
    const anonymous = await render({
      session: ANONYMOUS,
      api: { "/api/v1/assets/wb/outlook": LOCKED },
    });
    await open(anonymous, "wb");
    expect(lockNote(await part(anonymous, "outlook-locked"))).toEqual([
      "Schalten ist nicht erlaubt: voltgate misst nur.",
      "Nur ein Admin kann das Schalten erlauben.",
    ]);
    expect(text(await part(anonymous, "outlook-link"))).toBe("Zum Gerät →");
  });

  it("Hauslast ohne Schaltfunktion „misst nur“; Schließen entfernt das Popup", async () => {
    const view = await render({ api: { "/api/v1/assets/haus/outlook": HAUS } });
    const dialog = await open(view, "haus");
    expect(lockNote(await part(view, "outlook-locked"))).toEqual([
      "Dieses Gerät misst nur, voltgate kann es nicht schalten.",
      "",
    ]);
    dialog.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
    await view.waitFor(() => (deep(view.root, '[data-testid="outlook"]') ? null : 1));
  });

  it("kein Knopf für PV, beim Anordnen keiner", async () => {
    const view = await render({ favorites: ["pv", "wb"] });
    // Erst mit den Favoriten steht PV in der Karte
    const pv = await rowOf(view, "pv");
    await view.waitFor(() => nameButton(deep<HTMLElement>(view.root, '[data-asset="wb"]')!));
    expect(nameButton(pv)).toBeNull();
    const arrange = await view.waitFor(() => view.query<HTMLElement>('[data-testid="arrange"]'));
    arrange.click();
    await view.waitFor(() => (text(arrange) === "Fertig" ? 1 : null));
    const arranged = await rowOf(view, "wb");
    await view.waitFor(() => (nameButton(arranged) ? null : 1));
    expect(arranged.hasAttribute("name-action")).toBe(false);
  });

  it("Fehler beim Laden erscheint im Popup", async () => {
    const view = await render({
      // Erst beim Laden abgelehnt (ein schon abgelehntes Promise wäre vorher unbehandelt)
      api: {
        "/api/v1/assets/wb/outlook": {
          then: (_: unknown, reject: (err: Error) => void) =>
            reject(viewApiError(422, "outlook-unsupported")),
        },
      },
    });
    await open(view, "wb");
    expect(text(await part(view, "outlook"))).toContain("outlook-unsupported");
  });
});
