import type { Page } from "@playwright/test";
import type { SiteNode } from "@voltgate/sdk/schema";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag, 11 Uhr Ortszeit; 1 s echte Zeit = 1 min Core-Zeit */
const START = new Date(2026, 5, 21, 11, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "60", "--start-time", START] });

type Api = ReturnType<typeof apiOf>;

function apiOf(page: Page, core: StartedCore) {
  const url = (path: string) => `${core.url}${path}`;
  return {
    put: async (path: string, data: object) => {
      const response = await page.request.put(url(path), sameOrigin(core, data));
      expect(response.ok(), await response.text()).toBe(true);
      return response.json() as Promise<unknown>;
    },
    get: async <T>(path: string) => (await (await page.request.get(url(path))).json()) as T,
    post: async (path: string, data: object) => {
      const response = await page.request.post(url(path), sameOrigin(core, data));
      expect(response.ok(), await response.text()).toBe(true);
    },
  };
}

const node = (id: string, type: SiteNode["type"], device: string, capability: string) => ({
  id,
  type,
  name: id,
  parent: type === "grid" ? null : "netz",
  device,
  capability,
  settings: {},
});

/**
 * Netz, PV (3 kWp), Haus und zwei Steckdosen: Trockner 1000 W (Prio 1), Pumpe 2500 W (Prio 2,
 * mit Taster für die Handschaltung)
 */
async function plant(page: Page, core: StartedCore) {
  const api = apiOf(page, core);
  const ids = {
    grid: await createDevice(page, core, "sim-grid", "Netzzähler"),
    pv: await createDevice(page, core, "sim-pv", "Dach", { kwp: 3 }),
    house: await createDevice(page, core, "sim-house", "Hauslast"),
    dryer: await createDevice(page, core, "sim-switch", "Trockner", { power: 1000 }),
    pump: await createDevice(page, core, "sim-switch", "Pumpe", { power: 2500, manual: true }),
  };
  const nodes = [
    node("netz", "grid", ids.grid, "meter.power@1"),
    node("pv", "producer", ids.pv, "meter.power@1"),
    node("haus", "consumer", ids.house, "meter.power@1"),
    node("trockner", "consumer", ids.dryer, "switch@1"),
    node("pumpe", "consumer", ids.pump, "switch@1"),
  ];
  await api.put("/api/v1/site", { version: 0, nodes });
  await api.put("/api/v1/consumers/trockner", { settings: { nominalPower: 1000 } });
  await api.put("/api/v1/consumers/pumpe", { settings: { nominalPower: 2500 } });
  await api.put("/api/v1/consumers/order", { order: ["trockner", "pumpe"] });
  return { api, ids, nodes };
}

async function switchOn(api: Api, device: string): Promise<unknown> {
  const detail = await api.get<{
    datapoints: { capability: string; key: string; value: unknown }[];
  }>(`/api/v1/devices/${device}`);
  return detail.datapoints.find((d) => d.capability === "switch@1" && d.key === "on")?.value;
}

async function charger(api: Api, device: string): Promise<Record<string, unknown>> {
  const detail = await api.get<{
    datapoints: { capability: string; key: string; value: unknown }[];
  }>(`/api/v1/devices/${device}`);
  const values = detail.datapoints.filter((d) => d.capability === "charger@1");
  return Object.fromEntries(values.map((d) => [d.key, d.value]));
}

test("Regelung: Prioritäten nach Überschuss, Wallbox regelt den Strom", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api, ids, nodes } = await plant(page, core);
  await api.put("/api/v1/control/settings", { dryRun: false });

  // ~1,7 kW Überschuss: Prio 1 (1000 W) geht an, Prio 2 (2500 W) wartet
  await expect.poll(() => switchOn(api, ids.dryer), { timeout: 15_000 }).toBe(true);
  expect(await switchOn(api, ids.pump)).toBe(false);
  const consumers = await api.get<{ consumers: { id: string; reason: { key: string } | null }[] }>(
    "/api/v1/consumers",
  );
  expect(consumers.consumers.find((c) => c.id === "pumpe")?.reason?.key).toBe(
    "core.reason.waitingSurplus",
  );

  // Größerer Überschuss: Prio 2 folgt
  await api.put(`/api/v1/devices/${ids.pv}`, { config: { kwp: 8 } });
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 15_000 }).toBe(true);

  // Wallbox mit niedrigster Priorität: Strom zwischen minCurrent und maxCurrent
  const wallbox = await createDevice(page, core, "sim-charger", "Wallbox");
  const site = await api.get<{ version: number }>("/api/v1/site");
  const withCharger = [...nodes, node("wallbox", "consumer", wallbox, "charger@1")];
  await api.put("/api/v1/site", { version: site.version, nodes: withCharger });
  await api.put(`/api/v1/devices/${ids.pv}`, { config: { kwp: 16 } });
  await expect
    .poll(async () => (await charger(api, wallbox)).enabled, { timeout: 15_000 })
    .toBe(true);
  const current = (await charger(api, wallbox)).current as number;
  expect(current).toBeGreaterThanOrEqual(6);
  expect(current).toBeLessThanOrEqual(16);
});

test("Regelung: Modus-Umschalter in der Verbraucher-Seite und Entscheidungs-Log", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await api.put("/api/v1/control/settings", { dryRun: false });
  // Erst den Überschuss-Einschaltvorgang abwarten; „An“ für die Pumpe verbraucht ihn sonst
  await expect.poll(() => switchOn(api, ids.dryer), { timeout: 15_000 }).toBe(true);

  await page.getByRole("navigation").getByRole("link", { name: "Verbraucher" }).click();
  const pump = page.locator("[data-consumer=pumpe]");
  await expect(pump.getByTestId("reason")).toContainText("Wartet auf Überschuss");
  await pump.getByRole("radio", { name: "An" }).click();
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 10_000 }).toBe(true);
  await expect(pump.getByTestId("reason")).toHaveText("Modus „An“");
  await pump.getByRole("radio", { name: "Aus" }).click();
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 10_000 }).toBe(false);

  await page.goto(`${core.url}/#/settings/decisions`);
  const log = page.getByTestId("decisions");
  await expect(log).toContainText("PV-Überschuss reicht");
  await expect(log.locator("li[data-consumer=pumpe]").first()).toContainText("Modus „Aus“");
});

test("Regelung: im dry-run schaltet der Simulator nicht", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await expect(page.getByTestId("control-status")).toHaveText("Probelauf");
  // Unterzeile mit dem Schattenbetrieb und Link zur Checkliste für den Umstieg von evcc
  const shadow = page.getByTestId("shadow");
  await expect(shadow).toContainText("Schattenbetrieb seit 0 Tagen");
  await expect(shadow.getByRole("link", { name: "Checkliste für den Umstieg" })).toHaveAttribute(
    "href",
    /docs\/migration-from-evcc\.md$/,
  );

  // Die Regelung entscheidet „an“, sendet aber nichts
  await expect
    .poll(
      async () => {
        const list = await api.get<{ consumers: { id: string; on: boolean | null }[] }>(
          "/api/v1/consumers",
        );
        return list.consumers.find((c) => c.id === "trockner")?.on;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  const log = await api.get<{
    entries: { dryRun: boolean; decisions: { consumer: string; changed: boolean }[] }[];
  }>("/api/v1/control/decisions?consumer=trockner");
  expect(log.entries.some((e) => e.dryRun && e.decisions.some((d) => d.changed))).toBe(true);
  expect(await switchOn(api, ids.dryer)).toBe(false);
});

test("Regelung: Ausfall des Netzzählers – sicherer Zustand und Banner", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await api.put("/api/v1/control/settings", { dryRun: false });
  // 8 kWp: genug Überschuss für den Trockner, obwohl die Pumpe im Modus „An“ läuft
  await api.put(`/api/v1/devices/${ids.pv}`, { config: { kwp: 8 } });
  await api.put("/api/v1/consumers/pumpe/mode", { mode: "on" });
  await expect.poll(() => switchOn(api, ids.dryer), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 15_000 }).toBe(true);

  // Der Zähler meldet nichts mehr: nach 60 s Core-Zeit (1 s echt) sicherer Zustand
  await api.post(`/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "stale" });
  await expect.poll(() => switchOn(api, ids.dryer), { timeout: 15_000 }).toBe(false);
  expect(await switchOn(api, ids.pump)).toBe(true);
  await page.goto(`${core.url}/#/overview`);
  await expect(page.getByTestId("pause-banner")).toContainText("Regelung pausiert: Netzzähler");

  // Daten kommen zurück: Banner verschwindet
  await api.post(`/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "none" });
  await expect(page.getByTestId("pause-banner")).toHaveCount(0, { timeout: 15_000 });
});

test("Regelung: Handschaltung am Gerät mit Ablauf und „Jetzt Smart“", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await api.put("/api/v1/control/settings", { dryRun: false });
  await expect.poll(() => switchOn(api, ids.dryer), { timeout: 15_000 }).toBe(true);

  await page.getByRole("navigation").getByRole("link", { name: "Verbraucher" }).click();
  const pump = page.locator("[data-consumer=pumpe]");
  await expect(pump.getByTestId("reason")).toContainText("Wartet auf Überschuss");
  await api.post(`/api/v1/addons/simulator/routes/switch/${ids.pump}`, { on: true });
  const manual = pump.getByTestId("manual");
  await expect(manual).toContainText("An (Handschaltung) · zurück zu Smart um 00:00");
  await expect(pump.getByTestId("reason")).toHaveText("Handschaltung am Gerät");

  await manual.getByRole("button", { name: "Jetzt Smart" }).click();
  await expect(manual).toHaveCount(0);
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 15_000 }).toBe(false);
});

test("Einstellungen: Probelauf mit Bestätigung beenden und wieder starten, Regelung bearbeiten", async ({
  page,
  core,
}) => {
  await login(page, core, "/settings");
  const card = page.getByTestId("control");
  const dryRun = card.getByRole("switch", { name: "Probelauf (dry-run)" });
  await expect(dryRun).toBeChecked();
  await expect(card.getByTestId("shadow")).toContainText("Schattenbetrieb seit");

  // Abbrechen lässt den Probelauf an
  await dryRun.click();
  const confirm = page.getByRole("dialog", { name: "Probelauf beenden?" });
  await confirm.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dryRun).toBeChecked();

  await dryRun.click();
  await confirm.getByRole("button", { name: "Probelauf beenden" }).click();
  await expect(dryRun).not.toBeChecked();
  await expect(card.getByTestId("shadow")).toContainText("Schattenbetrieb beendet am");
  await dryRun.click();
  await expect(dryRun).toBeChecked();
  await expect(card.getByTestId("shadow")).toContainText("Schattenbetrieb seit");

  // Bearbeiten im Dialog; der Probelauf steht dort nicht
  await card.getByRole("button", { name: "Bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Regelung bearbeiten" });
  await expect(dialog.getByLabel("Probelauf (dry-run)")).toHaveCount(0);
  await dialog.getByLabel("Takt der Regelung").fill("5");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card.getByTestId("fact-cycle")).toContainText("5 s");
  await expect(dryRun).toBeChecked();

  // Entscheidungen: „Alle anzeigen“ führt zum Log mit Zurück zu den Einstellungen
  await page.getByRole("link", { name: "Alle anzeigen" }).click();
  await expect(page).toHaveURL(/#\/settings\/decisions$/);
  await page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/#\/settings$/);
});
