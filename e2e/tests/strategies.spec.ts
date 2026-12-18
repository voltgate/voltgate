import type { Page } from "@playwright/test";
import type { AssetFunction } from "@voltgate/sdk/schema";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Winternacht 01:45 Ortszeit (Berlin); 1 s echte Zeit = 1 min Core-Zeit */
test.use({ coreArgs: ["--time-scale", "60", "--start-time", "2026-01-10T01:45:00+01:00"] });

function apiOf(page: Page, core: StartedCore) {
  const url = (path: string) => `${core.url}${path}`;
  return {
    put: async (path: string, data: object) => {
      const response = await page.request.put(url(path), sameOrigin(core, data));
      expect(response.ok(), await response.text()).toBe(true);
      return response.json() as Promise<unknown>;
    },
    get: async <T>(path: string) => (await (await page.request.get(url(path))).json()) as T,
  };
}

type Api = ReturnType<typeof apiOf>;

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/** Wert eines Datenpunkts des Geräts */
async function datapoint(api: Api, device: string, capability: string, key: string) {
  const detail = await api.get<{
    datapoints: { capability: string; key: string; value: unknown }[];
  }>(`/api/v1/devices/${device}`);
  return detail.datapoints.find((d) => d.capability === capability && d.key === key)?.value;
}

/** Netz, Haus, Heizstab, Speicher, Wallbox und Tarif mit günstiger Stunde 02:00–03:00 */
async function plant(page: Page, core: StartedCore) {
  const api = apiOf(page, core);
  await api.put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  for (const addon of ["strategy-tariff", "strategy-battery"]) {
    await api.put(`/api/v1/addons/${addon}/enabled`, { enabled: true, confirm: true });
  }
  const prices = Array.from({ length: 24 }, (_, hour) => (hour === 2 ? 5 : 30));
  await createDevice(page, core, "sim-tariff", "Tarif", { prices });
  const asset = async (device: ReturnType<typeof sim>, fn: AssetFunction, switchable = false) =>
    (await createAsset(page, core, device, { function: fn, switchable })).device;
  const ids = {
    grid: await asset(sim("sim-grid", "Netz"), "grid"),
    house: await asset(sim("sim-house", "Haus"), "consumer"),
    heater: await asset(sim("sim-switch", "Heizstab", { power: 2000 }), "consumer", true),
    battery: await asset(sim("sim-battery", "Speicher", { soc: 60 }), "storage", true),
    wallbox: await asset(sim("sim-charger", "Wallbox"), "consumer", true),
  };
  await api.put("/api/v1/control/settings", { dryRun: false });
  return { api, ids };
}

test("Strategien: Heizstab zur günstigen Stunde, Speicher hält während der Wallbox-Ladung", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  const target = (strategy: string, nodeId: string) =>
    `/api/v1/strategies/${strategy}/targets/${nodeId}`;
  await api.put(target("strategy-tariff/tariff", "heizstab"), {
    enabled: true,
    config: { dailyHours: 1, deadline: "06:00" },
  });
  await api.put(target("strategy-battery/battery", "speicher"), {
    enabled: true,
    config: { holdWhile: ["wallbox"] },
  });

  // Vor 02:00 bleibt der Heizstab aus, in der günstigen Stunde geht er an
  expect(await datapoint(api, ids.heater, "switch@1", "on")).toBe(false);
  await expect
    .poll(() => datapoint(api, ids.heater, "switch@1", "on"), { timeout: 45_000 })
    .toBe(true);
  await page.goto(`${core.url}/#/devices/heizstab`);
  const heater = page.getByTestId("now");
  await expect(heater.getByTestId("reason")).toContainText("Günstige Stunde (5 ct/kWh)");
  await expect(heater.getByTestId("directive")).toContainText("Vorgabe: Strompreis");
  await expect(page.getByTestId("pill")).toHaveText("Smart · an");

  // Kurzinfo der Strategie in der Karte „Strategien“ des Geräts
  await expect(page.getByTestId("strategies").getByTestId("tariff-summary")).toHaveText(
    "Sollzeiten 1 h bis 06:00",
  );
  // Speicher: Slot `storage.actions` im Detail, Pille mit der Strategie
  await page.goto(`${core.url}/#/devices/speicher`);
  await expect(page.getByTestId("strategies").getByTestId("battery-summary")).toContainText(
    "Wallbox",
  );
  await expect(page.getByTestId("pill")).toHaveText("Smart · Batterie");

  // Speicher: normal, bis die Wallbox lädt; dann halten
  expect(await datapoint(api, ids.battery, "battery.control@1", "mode")).toBe("normal");
  await api.put("/api/v1/consumers/wallbox/mode", { mode: "on" });
  await expect
    .poll(() => datapoint(api, ids.wallbox, "charger@1", "status"), { timeout: 15_000 })
    .toBe("charging");
  await expect
    .poll(() => datapoint(api, ids.battery, "battery.control@1", "mode"), { timeout: 15_000 })
    .toBe("hold");
  await api.put("/api/v1/consumers/wallbox/mode", { mode: "off" });
  await expect
    .poll(() => datapoint(api, ids.battery, "battery.control@1", "mode"), { timeout: 15_000 })
    .toBe("normal");

  // Reihenfolge der Strategien unter Addons → Strategien, Vorgaben im Entscheidungs-Log
  await page.goto(`${core.url}/#/addons/strategies`);
  const strategies = page.getByTestId("strategies");
  await expect(strategies.locator("[data-strategy]")).toHaveCount(2);
  await expect(strategies.locator("[data-strategy]").first()).toContainText("Ziele aktiv");
  // Schalter „aktiv“: das Addon geht aus, seine Zeile bleibt als „Addon inaktiv“
  await strategies.getByRole("switch", { name: "Strategie Batterie aktiv" }).click();
  await expect(strategies.locator("[data-strategy]")).toHaveCount(1);
  await expect(strategies.locator("[data-addon=strategy-battery]")).toContainText("Addon inaktiv");
  await strategies.getByRole("switch", { name: "Strategie Batterie aktiv" }).click();
  await expect(strategies.locator("[data-strategy]")).toHaveCount(2);
  await page.goto(`${core.url}/#/settings/decisions`);
  await expect(page.getByTestId("decisions")).toContainText("Vorgabe Strompreis für Heizstab");
});
