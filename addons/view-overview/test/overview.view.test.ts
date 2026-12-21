import type {
  Asset,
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
import { othersOn } from "../src/favorites-model.js";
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
  reason: { key: "core.reason.surplus", params: {} },
} as unknown as ConsumerStatus;
const METER = { ...WALLBOX, id: "haus", name: "Haus", kind: "meter" } as ConsumerStatus;
const REPORT = {
  autarky: 0.78,
  totals: { pv: 12_300, consumption: 9100, gridImport: 2000, gridExport: 5200 },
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
        ...options.api,
      },
      live: {
        favorites: { user: null },
        site: { nodes: [] },
        "site.live": options.live ?? LIVE,
        control: { dryRun, pause: null },
        consumers: { dryRun, consumers: [WALLBOX, METER] },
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
    await view.waitFor(() => (subtitle()?.endsWith("User") ? 1 : null));
    expect(subtitle()).toBe("Haus · 12:40 · Regen, 17 °C · User");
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

  it("meldet die Pause der Regelung im Banner", async () => {
    const view = await render();
    view.ctx.publish("control", {
      dryRun: true,
      pause: { key: "core.reason.gridStale", params: { device: "Zähler", age: "2 min" } },
    });
    await view.update();
    expect(view.query('[data-testid="pause-banner"]')).not.toBeNull();
  });

  it("Aktiv: Moduswechsel ruft die API, „Außerdem an“ nennt den Zähler", async () => {
    const view = await render();
    const modeSwitch = await view.waitFor(() =>
      deep<HTMLElement>(view.root, "voltgate-mode-switch"),
    );
    deep<HTMLButtonElement>(modeSwitch.shadowRoot!, "button[data-value=on]")!.click();
    await view.waitFor(() => view.ctx.calls.some((call) => call.init?.method === "PUT"));
    const put = view.ctx.calls.find((call) => call.init?.method === "PUT");
    expect(put).toEqual({
      path: "/api/v1/consumers/wb/mode",
      init: { method: "PUT", body: { mode: "on" } },
    });
    expect(text(deep(view.root, '[data-testid="others"]'))).toBe("Außerdem an: Haus 900 W");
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

  it("„Außerdem an“: Kreise mit Zähler wie Messpunkte, Kreise ohne Zähler nicht", () => {
    const node = (id: string, type: "circuit" | "consumer", power: number | null) => ({
      ...{ id, type, name: id, parent: "grid", power },
      quality: power === null ? null : ("good" as const),
    });
    const live: SiteLive = {
      ts: NOW,
      home: null,
      nodes: [
        node("uv", "circuit", 2500),
        node("garage", "circuit", null),
        node("wb", "consumer", 3700),
        node("plug", "consumer", 400),
      ],
    };
    expect(othersOn(live, ["wb"], 3).map((n) => n.id)).toEqual(["uv", "plug"]);
  });

  it("Aktiv ohne Anmeldung: Modus als Text mit Schloss", async () => {
    const view = await render({
      session: { authenticated: false, scope: null, user: null, switchable: [] },
    });
    const locked = await view.waitFor(() => deep(view.root, '[data-testid="locked"]'));
    expect(text(locked)).toBe("core.control.mode.smart");
    expect(deep(view.root, "voltgate-mode-switch")).toBeNull();
  });

  it("Heute: Autarkie und Tageswerte aus der Energie-Antwort", async () => {
    const view = await render();
    const autarky = await view.waitFor(() => deep(view.root, '[data-testid="autarky"]'));
    expect(text(autarky)).toBe("78 %");
    expect(text(deep(view.root, '[data-testid="today-pv"]'))).toBe("12,3 kWh");
    expect(text(deep(view.root, '[data-testid="today-gridExport"]'))).toBe("5,2 kWh");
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

/** Zeilen einer Karte als `data-asset` */
function rowsOf(card: Element | null): string[] {
  const rows = [...(card?.querySelectorAll<HTMLElement>("voltgate-device-row") ?? [])];
  return rows.map((row) => row.dataset.asset ?? "");
}

describe("Übersicht je Rolle", () => {
  it("Admin: Favoriten in ihrer Reihenfolge, „Außerdem an“ ohne sie, kein Hinweis", async () => {
    const view = await render({ favorites: ["pv", "wb"] });
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 2 ? found : null;
    });
    expect(card?.getAttribute("heading")).toBe("Favoriten & Aktiv");
    expect(rowsOf(card)).toEqual(["pv", "wb"]);
    expect(deep(view.root, "voltgate-mode-switch")).not.toBeNull();
    expect(text(deep(view.root, '[data-testid="others"]'))).toBe("Außerdem an: Haus 900 W");
    expect(deep(view.root, '[data-testid="favorites-hint"]')).toBeNull();
  });

  it("Admin ohne Favoriten: geregelte Verbraucher und der Hinweis auf den Stern", async () => {
    const view = await render();
    const hint = await view.waitFor(() => deep(view.root, '[data-testid="favorites-hint"]'));
    expect(text(hint)).toBe("Mit dem Stern bei einem Gerät legst du es hier oben ab.");
    expect(rowsOf(deep(view.root, '[data-testid="active"]'))).toEqual(["wb"]);
  });

  it("mobil höchstens drei Favoriten und „Alle Favoriten“ zur Geräteliste", async () => {
    const view = await render({ favorites: ["netz", "pv", "wb", "haus"] });
    (view.el as HTMLElement & { narrow: boolean }).narrow = true;
    const card = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="active"]');
      return rowsOf(found).length === 3 ? found : null;
    });
    expect(rowsOf(card)).toEqual(["netz", "pv", "wb"]);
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

  it("User: „Meine Geräte“ mit Raum und Schalter, „Andere Geräte“ nur lesen", async () => {
    const view = await render({ session: JONAS });
    const mine = await view.waitFor(() => {
      const found = deep(view.root, '[data-testid="mine"]');
      return rowsOf(found).length === 1 ? found : null;
    });
    expect(rowsOf(mine)).toEqual(["wb"]);
    expect(text(mine)).toContain("1 freigegeben");
    const wallbox = mine?.querySelector("voltgate-device-row");
    expect(wallbox?.getAttribute("status")).toBe("3,7 kW · Garage");
    expect(wallbox?.querySelector("voltgate-mode-switch")).not.toBeNull();
    const others = deep(view.root, '[data-testid="others-card"]');
    expect(rowsOf(others)).toEqual(["haus"]);
    expect(text(others)).toContain("nur lesen");
    expect(others?.querySelector('[data-testid="locked"]')).not.toBeNull();
    expect(deep(view.root, '[data-testid="active"]')).toBeNull();
    expect(view.query("voltgate-page-header")?.getAttribute("heading")).toBe("Übersicht");
    expect(view.query('[data-testid="read-only"]')).toBeNull();
  });

  it("User ohne Freigaben: Hinweis in „Meine Geräte“", async () => {
    const view = await render({ session: { ...JONAS, switchable: [] } });
    const mine = await view.waitFor(() => deep(view.root, '[data-testid="mine"]'));
    await view.waitFor(() => (text(mine)?.includes("Dir sind") ? 1 : null));
    expect(text(mine)).toContain("Dir sind noch keine Geräte zum Schalten freigegeben.");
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
    expect(text(view.query('[slot="subtitle"]'))).toBe("Haus Lindenweg · 12:40 · User");
  });
});
