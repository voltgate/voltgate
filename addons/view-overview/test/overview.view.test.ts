import type { ConsumerStatus, EnergyReport, ShadowStatus, SiteLive } from "@voltgate/sdk/schema";
import { loadViewMessages, renderView, viewApiError } from "@voltgate/sdk/testing";
import "@voltgate/ui";
import { afterEach, describe, expect, it } from "vitest";
import { othersOn } from "../src/active-card.js";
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

function info(scope: string | null) {
  return { session: { authenticated: scope !== null, scope } };
}

function render(
  options: {
    dryRun?: boolean;
    scope?: string | null;
    api?: object;
    houseName?: string;
    live?: SiteLive;
  } = {},
) {
  const { dryRun = true, scope = "admin" } = options;
  return renderView(
    "view-overview-page",
    {},
    {
      addon: "view-overview",
      houseName: options.houseName ?? null,
      messages,
      api: {
        "/api/v1/control/shadow": SHADOW,
        "/api/v1/system/info": info(scope),
        "/api/v1/history/energy?period=day": REPORT,
        "PUT /api/v1/consumers/wb/mode": {},
        ...options.api,
      },
      live: {
        "site.live": options.live ?? LIVE,
        control: { dryRun, pause: null },
        consumers: { dryRun, consumers: [WALLBOX, METER] },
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

describe("Übersicht", () => {
  it("Probelauf: Pille und Unterzeile mit Schattenbetrieb und Link zur Checkliste", async () => {
    const view = await render();
    const shadow = await view.waitFor(() => view.query('[data-testid="shadow"]'));
    expect(text(shadow)).toBe(
      "· Probelauf · Schattenbetrieb seit 9 Tagen · Checkliste für den Umstieg",
    );
    expect(shadow.querySelector("a")?.getAttribute("href")).toBe(GUIDE);
    expect(text(view.query('[slot="subtitle"]'))).toMatch(/^Sa\., 18\. April · 12:40/);
    expect(text(view.query('[data-testid="control-status"]'))).toBe("Probelauf");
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

  it("ohne Probelauf: Pille „Regelung aktiv“, kein Hinweis", async () => {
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

  it("Aktiv ohne Stufe control: Modus als Text mit Schloss", async () => {
    const view = await render({ scope: "read" });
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
          return path === "/api/v1/system/info" ? info("admin") : REPORT;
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
