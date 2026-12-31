import type { Page } from "@playwright/test";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, login } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Winternacht; 1 s echte Zeit = 1 min Core-Zeit */
test.use({ coreArgs: ["--time-scale", "60", "--start-time", "2026-01-10T01:45:00+01:00"] });

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/** Modus und Ladestand des Speichers */
async function battery(page: Page, core: StartedCore, device: string) {
  const response = await page.request.get(`${core.url}/api/v1/devices/${device}`);
  const { datapoints } = (await response.json()) as {
    datapoints: { capability: string; key: string; value: unknown }[];
  };
  const value = (capability: string, key: string) =>
    datapoints.find((d) => d.capability === capability && d.key === key)?.value;
  return { mode: value("battery.control@1", "mode"), soc: value("battery@1", "soc") };
}

test("Reserve aus dem Netz halten: Schalter im Dialog, Nachladen bis zur Reserve", async ({
  page,
  core,
}) => {
  // Von 5 auf 10 % dauert es rund 15 s echte Zeit
  test.setTimeout(60_000);
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await createAsset(page, core, sim("sim-grid", "Netz"), { function: "grid" });
  const config = { soc: 5, reserveSoc: 10, capacity: 10_000, maxPower: 2000 };
  const { device } = await createAsset(page, core, sim("sim-battery", "Speicher", config), {
    function: "storage",
  });
  await api.put("/api/v1/favorites/speicher", {});
  await api.put("/api/v1/control/settings", { dryRun: false });

  // Karte „Regelung“ → Bearbeiten → Erweitert → Option einschalten → Speichern
  await page.goto(`${core.url}/#/devices/speicher`);
  const control = page.getByTestId("control");
  await expect(control.getByTestId("keepReserve")).toHaveText("Aus");
  await control.getByRole("button", { name: "Bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Regelung: Speicher" });
  await dialog.getByText("Erweitert", { exact: true }).click();
  await dialog.getByRole("switch", { name: "Reserve aus dem Netz halten" }).click();
  expect((await battery(page, core, device)).mode).toBe("normal");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(control.getByTestId("keepReserve")).toHaveText("An");

  // Ohne Strategie lädt der Speicher; das Popup der Übersicht nennt den Grund
  const mode = async () => (await battery(page, core, device)).mode;
  await expect.poll(mode, { timeout: 15_000 }).toBe("charge");
  await page.goto(`${core.url}/#/overview`);
  const row = page.locator("voltgate-device-row[data-asset=speicher]");
  await row.getByRole("button", { name: "Speicher: Verhalten im Modus Smart" }).click();
  await expect(page.getByRole("dialog", { name: "Speicher" })).toContainText("Reserve nachladen");

  // Bei erreichter Reserve endet das Netzladen
  await expect.poll(mode, { timeout: 30_000 }).toBe("normal");
  expect((await battery(page, core, device)).soc).toBeGreaterThanOrEqual(9.9);
});
