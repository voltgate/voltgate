// Ladeplan (strategy-plan): Netz-Slots in der günstigen Stunde, Ziel bis zur Deadline erreicht.
// Benachrichtigungen dazu testet das Repo voltgate-addons (notify).
import type { Page } from "@playwright/test";
import type { DecisionList } from "@voltgate/sdk/schema";
import { siteNode, voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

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
  const grid = await createDevice(page, core, "sim-grid", "Netzzähler");
  const house = await createDevice(page, core, "sim-house", "Hauslast");
  const wallbox = await createDevice(page, core, "sim-charger", "Wallbox");
  const nodes = [
    siteNode("netz", "grid", grid, "meter.power@1"),
    siteNode("haus", "consumer", house, "meter.power@1"),
    siteNode("wallbox", "consumer", wallbox, "charger@1"),
  ];
  await api.put("/api/v1/site", { version: 0, nodes });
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
  await page.getByRole("navigation").getByRole("link", { name: "Verbraucher" }).click();
  await page.locator("[data-consumer=wallbox]").getByRole("button", { name: "wallbox" }).click();
  await expect(page.getByTestId("plan-summary")).toContainText("10 kWh bis 07:00 · Ziel erreicht");
});
