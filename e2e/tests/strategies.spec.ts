import type { Page } from "@playwright/test";
import type { AssetFunction } from "@voltgate/sdk/schema";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";
import { openStrategy } from "../helpers/strategies.js";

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

const tariffRow = (page: Page) =>
  page.getByTestId("strategies").locator('[data-strategy="strategy-tariff/tariff"]');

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

test("Strategien: Heizstab zur günstigen Stunde, Netzladen nach Preis, Wallbox nach Ladestand", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const { api, ids } = await plant(page, core);
  await api.put("/api/v1/strategies/strategy-battery/battery/targets/speicher", {
    enabled: true,
    config: { priceLimit: 10 },
  });
  // Heizstab: Preisgrenze über die Karte „Strategien“ (Zeile öffnen, Schalter, „Übernehmen“)
  expect(await datapoint(api, ids.heater, "switch@1", "on")).toBe(false);
  await page.goto(`${core.url}/#/devices/heizstab`);
  const tariff = tariffRow(page);
  await openStrategy(tariff);
  await tariff.getByLabel("Preisgrenze", { exact: true }).fill("10");
  await tariff.getByTestId("strategy-toggle").click();
  const footer = page.getByTestId("strategy-footer");
  await expect(footer).toContainText("Ungespeichert: Strompreis");
  await footer.getByRole("button", { name: "Übernehmen" }).click();
  await expect(footer).toContainText("Gespeichert – gilt ab dem nächsten Regelzyklus");
  await expect(tariff.getByTestId("strategy-summary")).toHaveText("Unter 10 ct/kWh");
  // In der günstigen Stunde (5 ct/kWh) geht der Heizstab an
  await expect
    .poll(() => datapoint(api, ids.heater, "switch@1", "on"), { timeout: 45_000 })
    .toBe(true);
  const heater = page.getByTestId("now");
  await expect(heater.getByTestId("reason")).toContainText("unter 10 ct/kWh");
  await expect(heater.getByTestId("directive")).toContainText("Vorgabe: Strompreis");
  await expect(page.getByTestId("pill")).toHaveText("Smart · an");

  // Speicher: Kurzinfo von „Netzladen nach Preis“, Pille mit der Strategie, Netzladen bei 5 ct/kWh
  await page.goto(`${core.url}/#/devices/speicher`);
  const battery = page
    .getByTestId("strategies")
    .locator('[data-strategy="strategy-battery/battery"]');
  await expect(battery.getByTestId("strategy-summary")).toContainText("Netzladen unter 10 ct/kWh");
  await expect(page.getByTestId("pill")).toHaveText("Smart · Netzladen nach Preis");
  await expect
    .poll(() => datapoint(api, ids.battery, "battery.control@1", "mode"), { timeout: 15_000 })
    .toBe("charge");

  // Wallbox: „Schalten nach Ladestand“ schaltet ein, weil der Speicher voll genug ist
  await api.put("/api/v1/strategies/strategy-battery/socSwitch/targets/wallbox", {
    enabled: true,
    config: { onAboveSoc: 50, offBelowSoc: 20 },
  });
  await page.goto(`${core.url}/#/devices/wallbox`);
  const soc = page
    .getByTestId("strategies")
    .locator('[data-strategy="strategy-battery/socSwitch"]');
  await expect(soc.getByTestId("strategy-summary")).toHaveText(
    "An ab 50 %, aus unter 20 % Ladestand",
  );
  await expect
    .poll(() => datapoint(api, ids.wallbox, "charger@1", "status"), { timeout: 15_000 })
    .toBe("charging");

  // Reihenfolge der Strategien unter Addons → Strategien, Vorgaben im Entscheidungs-Log
  await page.goto(`${core.url}/#/addons/strategies`);
  const strategies = page.getByTestId("strategies");
  // Strompreis, Netzladen nach Preis, Schalten nach Ladestand und Netzladen nach Prognose
  await expect(strategies.locator("[data-strategy]")).toHaveCount(4);
  await expect(strategies.locator("[data-strategy]").first()).toContainText("Ziele aktiv");
  // Schalter „aktiv“: das Addon geht aus, seine Zeile bleibt als „Addon inaktiv“
  // Alle Strategien des Addons haben einen Schalter; er schaltet das ganze Addon
  await strategies.getByRole("switch", { name: "Strategie Batterie aktiv" }).first().click();
  await expect(strategies.locator("[data-strategy]")).toHaveCount(1);
  await expect(strategies.locator("[data-addon=strategy-battery]")).toContainText("Addon inaktiv");
  await strategies.getByRole("switch", { name: "Strategie Batterie aktiv" }).click();
  await expect(strategies.locator("[data-strategy]")).toHaveCount(4);
  await page.goto(`${core.url}/#/settings/decisions`);
  await expect(page.getByTestId("decisions")).toContainText("Vorgabe Strompreis für Heizstab");
});

test("Entwurf: Änderung verwerfen und übernehmen", async ({ page, core }) => {
  await login(page, core, "/login");
  const { api } = await plant(page, core);
  await page.goto(`${core.url}/#/devices/heizstab`);
  const tariff = tariffRow(page);
  const footer = page.getByTestId("strategy-footer");
  await expect(footer).toContainText("Alles gespeichert");

  // Formular auch bei ausgeschalteter Strategie; Änderung nur im Entwurf
  await openStrategy(tariff);
  await tariff.getByLabel("Sollzeit pro Tag", { exact: true }).fill("1");
  await expect(tariff.getByTestId("strategy-effect")).toHaveText(
    "Aus – wirkt erst, wenn du sie einschaltest.",
  );
  await tariff.getByTestId("strategy-toggle").click();
  await expect(footer).toContainText("Ungespeichert: Strompreis");
  // Die Vorschau rechnet den Entwurf: eine Stunde in der günstigen Zeit 02:00–03:00
  await expect(tariff.getByTestId("strategy-effect")).toContainText("Läuft 02:00–03:00");
  const path = "/api/v1/strategies/strategy-tariff/tariff/targets/heizstab";
  expect((await api.get<{ enabled: boolean }>(path)).enabled).toBe(false);

  // Verwerfen stellt alles zurück
  await footer.getByRole("button", { name: "Verwerfen" }).click();
  await expect(footer).toContainText("Alles gespeichert");
  await expect(tariff.getByTestId("strategy-toggle").getByRole("switch")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(tariff.getByLabel("Sollzeit pro Tag", { exact: true })).toHaveValue("0");

  // Übernehmen speichert
  await tariff.getByTestId("strategy-toggle").click();
  await footer.getByRole("button", { name: "Übernehmen" }).click();
  await expect(footer).toContainText("Gespeichert – gilt ab dem nächsten Regelzyklus");
  expect((await api.get<{ enabled: boolean }>(path)).enabled).toBe(true);
});
