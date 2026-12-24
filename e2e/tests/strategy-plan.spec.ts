// Ladeplan (strategy-plan): Netz-Slots in der günstigen Stunde, Ziel bis zur Deadline erreicht.
// Benachrichtigungen dazu testet das Repo voltgate-addons (notify).
import type { Page } from "@playwright/test";
import type { DecisionList } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";
import { openStrategy } from "../helpers/strategies.js";

/** Winternacht 03:40 Ortszeit (Berlin), kaum PV; 1 s echte Zeit = 2 min Core-Zeit */
test.use({ coreArgs: ["--time-scale", "120", "--start-time", "2026-01-10T03:40:00+01:00"] });

const CHEAP_FROM = Date.parse("2026-01-10T04:00:00+01:00");
const DEADLINE = Date.parse("2026-01-10T07:00:00+01:00");

/** Netz, Haus, Wallbox, Tarif (04:00–05:00 günstig) und kleine PV-Prognose */
async function plant(page: Page, core: StartedCore) {
  const api = voltgateApi(page, core.url);
  await api.put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  await api.put("/api/v1/addons/strategy-plan/enabled", { enabled: true, confirm: true });
  const prices = Array.from({ length: 24 }, (_, hour) => (hour === 4 ? 5 : 30));
  await createDevice(page, core, "sim-tariff", "Tarif", { prices });
  await createDevice(page, core, "sim-forecast", "Prognose", { kwp: 1 });
  const sim = (type: string, name: string) => ({ type, name });
  await api.createAsset({ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" });
  await api.createAsset({
    device: sim("sim-house", "Hauslast"),
    function: "consumer",
    name: "Haus",
  });
  await api.createAsset({
    ...{ device: sim("sim-charger", "Wallbox"), function: "consumer", name: "Wallbox" },
    switchable: true,
  });
  await api.put("/api/v1/control/settings", { dryRun: false });
  return api;
}

interface PlanRoute {
  plan: { deliveredWh: number; energyWh: number; slots: { start: number }[] } | null;
}

test("Ladeplan: Wallbox lädt 10 kWh in der günstigen Nachtstunde", async ({ page, core }) => {
  test.setTimeout(150_000);
  await login(page, core, "/login");
  const api = await plant(page, core);
  await api.put("/api/v1/strategies/strategy-plan/plan/targets/wallbox", {
    enabled: true,
    config: { energyKwh: 10, deadline: "07:00" },
  });
  const plan = () => api.get<PlanRoute>("/api/v1/addons/strategy-plan/routes/plan/wallbox");

  // Der Plan legt die Netz-Slots in die günstige Stunde
  await expect
    .poll(async () => (await plan()).plan?.slots[0]?.start, { timeout: 15_000 })
    .toBe(CHEAP_FROM);

  // Ziel erreicht, die Vorgaben lagen in der günstigen Stunde
  await expect
    .poll(async () => (await plan()).plan?.deliveredWh ?? 0, {
      timeout: 90_000,
      intervals: [1000],
    })
    .toBeGreaterThanOrEqual(10_000);
  const { entries } = await api.get<DecisionList>("/api/v1/control/decisions?consumer=wallbox");
  const planned = entries.filter((e) => e.directives.some((d) => d.addon === "strategy-plan"));
  expect(planned.length).toBeGreaterThan(0);
  for (const entry of planned) {
    expect(entry.ts).toBeGreaterThanOrEqual(CHEAP_FROM);
    expect(entry.ts).toBeLessThan(DEADLINE);
  }

  // Kurzinfo im Detail des Verbrauchers
  await page.goto(`${core.url}/#/devices/wallbox`);
  const row = page.getByTestId("strategies").locator('[data-strategy="strategy-plan/plan"]');
  await expect(row.getByTestId("strategy-summary")).toHaveText("Ziel erreicht");
});

/** Dauer aus den Kennzahlen der Vorschau in Minuten, z. B. „1:30 h“ → 90 */
async function previewMinutes(page: Page): Promise<number> {
  const text = (await page.getByTestId("outlook-stats").textContent()) ?? "";
  const match = /Dauer\s*(\d+):(\d{2}) h/.exec(text);
  if (!match) throw new Error(`Dauer fehlt in „${text}“`);
  return Number(match[1]) * 60 + Number(match[2]);
}

test("Vorschau folgt dem Entwurf", async ({ page, core }) => {
  await login(page, core, "/login");
  const api = await plant(page, core);
  await api.put("/api/v1/strategies/strategy-plan/plan/targets/wallbox", {
    enabled: true,
    config: { energyKwh: 5, deadline: "07:00" },
  });
  await page.goto(`${core.url}/#/devices/wallbox`);
  const outlook = page.getByTestId("outlook");
  await expect(outlook.getByTestId("outlook-stats")).toContainText("Lädt");
  const before = await previewMinutes(page);
  await expect(outlook.getByTestId("outlook-saved")).toHaveCount(0);

  // Mehr Energie im Entwurf: längere Dauer, gestrichelt der gespeicherte Stand
  const row = page.getByTestId("strategies").locator('[data-strategy="strategy-plan/plan"]');
  await openStrategy(row);
  await row.getByLabel("Energie", { exact: true }).fill("15");
  await expect(outlook.getByTestId("outlook-saved")).toBeVisible();
  await expect.poll(() => previewMinutes(page)).toBeGreaterThan(before);

  // Verwerfen: wieder der gespeicherte Stand
  await page.getByTestId("strategy-footer").getByRole("button", { name: "Verwerfen" }).click();
  await expect(outlook.getByTestId("outlook-saved")).toHaveCount(0);
  await expect.poll(() => previewMinutes(page)).toBe(before);

  // Wochentage als Chips: an und wieder aus ist keine Änderung
  const footer = page.getByTestId("strategy-footer");
  const monday = row.getByRole("button", { name: "Mo", exact: true });
  await expect(monday).toHaveAttribute("aria-pressed", "false");
  await monday.click();
  await expect(footer).toContainText("Ungespeichert: Ladeplan");
  await monday.click();
  await expect(footer).toContainText("Alles gespeichert");
});
