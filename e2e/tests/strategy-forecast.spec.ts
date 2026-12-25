import type { AssetFunction } from "@voltgate/sdk/schema";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, createDevice, login, sameOrigin } from "../helpers/session.js";
import { openStrategy } from "../helpers/strategies.js";

/** Winternacht 01:45 Ortszeit (Berlin); 1 s echte Zeit = 1 min Core-Zeit */
test.use({ coreArgs: ["--time-scale", "60", "--start-time", "2026-01-10T01:45:00+01:00"] });

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

test("Vorausschauend laden: über die Karte „Strategien“ einschalten, ohne Verlauf bleibt der Speicher normal", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const put = async (path: string, data: object) => {
    const response = await page.request.put(`${core.url}${path}`, sameOrigin(core, data));
    expect(response.ok(), await response.text()).toBe(true);
  };
  await put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  await put("/api/v1/addons/strategy-battery/enabled", { enabled: true, confirm: true });
  const prices = Array.from({ length: 24 }, (_, hour) => (hour < 6 ? 10 : 30));
  await createDevice(page, core, "sim-tariff", "Tarif", { prices });
  await createDevice(page, core, "sim-forecast", "Prognose");
  const asset = async (device: ReturnType<typeof sim>, fn: AssetFunction, switchable = false) =>
    (await createAsset(page, core, device, { function: fn, switchable })).device;
  await asset(sim("sim-grid", "Netz"), "grid");
  const battery = await asset(sim("sim-battery", "Speicher", { soc: 40 }), "storage", true);
  await asset(sim("sim-charger", "Wallbox"), "consumer", true);
  await put("/api/v1/control/settings", { dryRun: false });

  await page.goto(`${core.url}/#/devices/speicher`);
  const row = page.getByTestId("strategies").locator('[data-strategy="strategy-battery/forecast"]');
  await openStrategy(row);
  await expect(row.getByLabel("Netzladen höchstens bis", { exact: true })).toBeVisible();
  await expect(row.getByText("Nicht in die Prognose")).toBeVisible();
  await row.getByTestId("strategy-toggle").click();
  const footer = page.getByTestId("strategy-footer");
  await footer.getByRole("button", { name: "Übernehmen" }).click();
  await expect(footer).toContainText("Gespeichert – gilt ab dem nächsten Regelzyklus");
  await expect(row.getByTestId("strategy-summary")).toHaveText(
    "Noch zu wenig Verlauf (0 von 3 Tagen)",
    { timeout: 15_000 },
  );

  // Ohne Verlauf nie Netzladen: der Speicher bleibt normal
  const mode = async () => {
    const response = await page.request.get(`${core.url}/api/v1/devices/${battery}`);
    const detail = (await response.json()) as {
      datapoints: { capability: string; key: string; value: unknown }[];
    };
    return detail.datapoints.find((d) => d.capability === "battery.control@1" && d.key === "mode")
      ?.value;
  };
  await page.waitForTimeout(3000);
  expect(await mode()).toBe("normal");
});
