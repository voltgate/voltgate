import type { Page } from "@playwright/test";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, login } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Winternacht; 1 s echte Zeit = 1 min Core-Zeit */
test.use({ coreArgs: ["--time-scale", "60", "--start-time", "2026-01-10T01:45:00+01:00"] });

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/** Wert eines Datenpunkts des Geräts */
async function datapoint(
  page: Page,
  core: StartedCore,
  device: string,
  capability: string,
  key: string,
) {
  const response = await page.request.get(`${core.url}/api/v1/devices/${device}`);
  const detail = (await response.json()) as {
    datapoints: { capability: string; key: string; value: unknown }[];
  };
  return detail.datapoints.find((d) => d.capability === capability && d.key === key)?.value;
}

test("Halten am Speicher: Liste im Dialog, hold ohne Strategie, Begründung im Popup", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await createAsset(page, core, sim("sim-grid", "Netz"), { function: "grid" });
  const battery = (
    await createAsset(page, core, sim("sim-battery", "Speicher", { soc: 60 }), {
      function: "storage",
    })
  ).device;
  const wallbox = (
    await createAsset(page, core, sim("sim-charger", "Wallbox"), {
      function: "consumer",
      switchable: true,
    })
  ).device;
  await api.put("/api/v1/control/settings", { dryRun: false });

  // Karte „Regelung“ → Bearbeiten → Wallbox im Menü wählen → Speichern
  await page.goto(`${core.url}/#/devices/speicher`);
  const control = page.getByTestId("control");
  await expect(control.getByTestId("holdWhile")).toHaveText("–");
  await control.getByRole("button", { name: "Bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Regelung: Speicher" });
  await expect(dialog.getByText("Erweitert", { exact: true })).toHaveCount(0);
  const more = dialog.getByRole("button", { name: "+1 weiteres" });
  const entry = dialog.getByRole("group", { name: "Auswählen" }).getByRole("button");
  await more.click();
  await expect(entry).toHaveText("Wallbox");
  // Esc schließt nur das Menü, nicht den Dialog
  await page.keyboard.press("Escape");
  await expect(entry).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await more.click();
  await entry.click();
  await expect(dialog.getByRole("button", { name: "Wallbox", pressed: true })).toBeVisible();
  await expect(more).toHaveCount(0);
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(control.getByTestId("holdWhile")).toHaveText("Wallbox");

  // Ohne Strategie: Lädt die Wallbox, hält der Speicher
  expect(await datapoint(page, core, battery, "battery.control@1", "mode")).toBe("normal");
  await api.put("/api/v1/consumers/wallbox/mode", { mode: "on" });
  await expect
    .poll(() => datapoint(page, core, wallbox, "charger@1", "status"), { timeout: 15_000 })
    .toBe("charging");
  await expect
    .poll(() => datapoint(page, core, battery, "battery.control@1", "mode"), { timeout: 15_000 })
    .toBe("hold");

  // Popup „Verhalten im Modus Smart“ des Speichers nennt den Grund
  await api.put("/api/v1/favorites/speicher", {});
  await page.goto(`${core.url}/#/overview`);
  const row = page.locator("voltgate-device-row[data-asset=speicher]");
  await row.getByRole("button", { name: "Speicher: Verhalten im Modus Smart" }).click();
  const popup = page.getByRole("dialog", { name: "Speicher" });
  await expect(popup).toContainText("Speicher halten: Wallbox läuft");
});
