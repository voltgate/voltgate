import type { Page } from "@playwright/test";
import type { AssetFunction } from "@voltgate/sdk/schema";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, login, sameOrigin } from "../helpers/session.js";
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

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/**
 * Netz, PV (3 kWp), Haus und zwei Steckdosen: Trockner 1000 W (Prio 1), Pumpe 2500 W (Prio 2,
 * mit Taster für die Handschaltung)
 */
async function plant(page: Page, core: StartedCore) {
  const api = apiOf(page, core);
  const asset = async (device: ReturnType<typeof sim>, fn: AssetFunction, switchable = false) =>
    (await createAsset(page, core, device, { function: fn, switchable })).device;
  const ids = {
    // Der Banner bei Ausfall nennt die Verbindung
    grid: await asset(sim("sim-grid", "Netzzähler"), "grid"),
    pv: await asset(sim("sim-pv", "PV", { kwp: 3 }), "producer"),
    house: await asset(sim("sim-house", "Haus"), "consumer"),
    dryer: await asset(sim("sim-switch", "Trockner", { power: 1000 }), "consumer", true),
    pump: await asset(sim("sim-switch", "Pumpe", { power: 2500, manual: true }), "consumer", true),
  };
  await api.put("/api/v1/consumers/trockner", { settings: { nominalPower: 1000 } });
  await api.put("/api/v1/consumers/pumpe", { settings: { nominalPower: 2500 } });
  await api.put("/api/v1/consumers/order", { order: ["trockner", "pumpe"] });
  return { api, ids };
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
  const { api, ids } = await plant(page, core);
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
  const box = sim("sim-charger", "Wallbox");
  const wallbox = (await createAsset(page, core, box, { function: "consumer", switchable: true }))
    .device;
  await api.put(`/api/v1/devices/${ids.pv}`, { config: { kwp: 16 } });
  await expect
    .poll(async () => (await charger(api, wallbox)).enabled, { timeout: 15_000 })
    .toBe(true);
  const current = (await charger(api, wallbox)).current as number;
  expect(current).toBeGreaterThanOrEqual(6);
  expect(current).toBeLessThanOrEqual(16);
});

test("Regelung: Modus-Umschalter im Gerätedetail und Entscheidungs-Log", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await api.put("/api/v1/control/settings", { dryRun: false });
  // Erst den Überschuss-Einschaltvorgang abwarten; „An“ für die Pumpe verbraucht ihn sonst
  await expect.poll(() => switchOn(api, ids.dryer), { timeout: 15_000 }).toBe(true);

  await page.goto(`${core.url}/#/devices/pumpe`);
  const pump = page.getByTestId("now");
  await expect(pump.getByTestId("reason")).toContainText("Wartet auf Überschuss");
  // Knöpfe wie in der Übersicht: ⏻ schaltet an, ein zweiter Klick auf den gefüllten aus
  const power = pump.getByRole("button", { name: "An", exact: true });
  await power.click();
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 10_000 }).toBe(true);
  await expect(pump.getByTestId("reason")).toHaveText("Modus „An“");
  await expect(power).toHaveAttribute("aria-pressed", "true");
  await power.click();
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 10_000 }).toBe(false);

  await page.goto(`${core.url}/#/settings/decisions`);
  const log = page.getByTestId("decisions");
  await expect(log).toContainText("PV-Überschuss reicht");
  await expect(log.locator("li[data-consumer=pumpe]").first()).toContainText("Modus „Aus“");
});

test("Regelung: im Schattenbetrieb schaltet der Simulator nicht", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await expect(page.getByTestId("control-status")).toHaveText("Schattenbetrieb");
  // Unterzeile mit dem Schattenbetrieb; die Checkliste für den Umstieg verlinkt nur „Umstieg von evcc“
  const shadow = page.getByTestId("shadow");
  await expect(shadow).toHaveText("· Schattenbetrieb seit 0 Tagen");
  await expect(page.getByText("Probelauf")).toHaveCount(0);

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

  await page.goto(`${core.url}/#/devices/pumpe`);
  const pump = page.getByTestId("now");
  await expect(pump.getByTestId("reason")).toContainText("Wartet auf Überschuss");
  await api.post(`/api/v1/addons/simulator/routes/switch/${ids.pump}`, { on: true });
  const manual = pump.getByTestId("manual");
  await expect(manual).toContainText("An (Handschaltung) · zurück zu Smart um 00:00");
  await expect(pump.getByTestId("reason")).toHaveText("Handschaltung am Gerät");
  const on = pump.getByRole("button", { name: "An", exact: true });
  await expect(on).toHaveAttribute("aria-pressed", "true");

  await manual.getByRole("button", { name: "Jetzt Smart" }).click();
  await expect(manual).toHaveCount(0);
  await expect(on).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => switchOn(api, ids.pump), { timeout: 15_000 }).toBe(false);
});

test("Einstellungen: Schattenbetrieb mit Bestätigung beenden und wieder starten, Regelung bearbeiten", async ({
  page,
  core,
}) => {
  await login(page, core, "/settings");
  const card = page.getByTestId("control");
  const dryRun = card.getByRole("switch", { name: "Schattenbetrieb (nur lesend)" });
  await expect(dryRun).toBeChecked();
  await expect(card.getByTestId("shadow")).toContainText("Schattenbetrieb seit");

  // Abbrechen lässt den Schattenbetrieb an
  await dryRun.click();
  const confirm = page.getByRole("dialog", { name: "Schattenbetrieb beenden?" });
  await confirm.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dryRun).toBeChecked();

  await dryRun.click();
  await confirm.getByRole("button", { name: "Schattenbetrieb beenden" }).click();
  await expect(dryRun).not.toBeChecked();
  await expect(card.getByTestId("shadow")).toContainText("Schattenbetrieb beendet am");
  await dryRun.click();
  await expect(dryRun).toBeChecked();
  await expect(card.getByTestId("shadow")).toContainText("Schattenbetrieb seit");

  // Bearbeiten im Dialog; der Schattenbetrieb steht dort nicht
  await card.getByRole("button", { name: "Bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Regelung bearbeiten" });
  await expect(dialog.getByLabel("Schattenbetrieb (nur lesend)")).toHaveCount(0);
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
