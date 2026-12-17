// Übersicht mit dem Simulator: Kennzahlen, Energiefluss mit vier Knoten, Moduswechsel in „Aktiv“,
// mobil die Modus-Pille als Sheet, Anordnen der Karten anderer Addons
import type { Page } from "@playwright/test";
import type { SiteNode } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, isMobile, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag, 11 Uhr Ortszeit */
const START = new Date(2026, 5, 21, 11, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "60", "--start-time", START] });

const node = (id: string, type: SiteNode["type"], device: string, capability: string) => ({
  id,
  type,
  name: id === "trockner" ? "Trockner" : id,
  parent: type === "grid" ? null : "netz",
  device,
  capability,
  settings: {},
});

/** Netz, PV, Batterie, Hauslast und ein Trockner */
async function plant(page: Page, core: StartedCore) {
  const ids = {
    grid: await createDevice(page, core, "sim-grid", "Netzzähler"),
    pv: await createDevice(page, core, "sim-pv", "Dach", { kwp: 6 }),
    battery: await createDevice(page, core, "sim-battery", "Speicher"),
    house: await createDevice(page, core, "sim-house", "Hauslast"),
    dryer: await createDevice(page, core, "sim-switch", "Trockner", { power: 1000 }),
  };
  await voltgateApi(page, core.url).put("/api/v1/site", {
    version: 0,
    nodes: [
      node("netz", "grid", ids.grid, "meter.power@1"),
      node("pv", "producer", ids.pv, "meter.power@1"),
      node("akku", "storage", ids.battery, "battery@1"),
      node("haus", "consumer", ids.house, "meter.power@1"),
      node("trockner", "consumer", ids.dryer, "switch@1"),
    ],
  });
}

async function mode(page: Page, core: StartedCore): Promise<string | undefined> {
  const detail = await page.request.get(`${core.url}/api/v1/consumers/trockner`);
  return ((await detail.json()) as { consumer?: { mode: string } }).consumer?.mode;
}

test("Kennzahlen und Energiefluss zeigen die Werte der Anlage", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  const kpis = page.locator("voltgate-kpi");
  await expect(kpis).toHaveCount(4);
  for (const id of ["pv", "consumption", "battery", "grid"]) {
    await expect(page.locator(`voltgate-kpi[data-kpi=${id}]`)).not.toHaveAttribute("value", "–");
  }
  for (const id of ["pv", "grid", "consumption", "battery"]) {
    await expect(page.locator(`g[data-node=${id}]`)).toBeVisible();
  }
  await expect(page.getByTestId("today")).toBeVisible();
});

test("Moduswechsel in „Aktiv“ ändert den Verbraucher", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  const row = page.locator("voltgate-device-row[data-consumer=trockner]");
  await expect(row).toBeVisible();
  if (isMobile()) {
    // Mobil: Pille öffnet die Auswahl als Sheet
    await row.getByRole("button", { name: /^Modus von Trockner/ }).click();
    const sheet = page.getByRole("dialog", { name: "Modus von Trockner" });
    await expect(sheet.getByRole("radiogroup")).toBeVisible();
    await sheet.getByRole("radio", { name: "An" }).click();
    await expect(sheet).toHaveCount(0);
  } else {
    await row.getByRole("radio", { name: "An" }).click();
  }
  await expect.poll(() => mode(page, core)).toBe("on");
});

test("der Admin ordnet die Karten anderer Addons unter den Kennzahlen", async ({ page, core }) => {
  await login(page, core, "/login");
  const zip = addonZip("hello-worker");
  const upload = await page.request.post(`${core.url}/api/v1/addons`, {
    data: zip.buffer,
    headers: { origin: core.url, "content-type": zip.mimeType },
  });
  expect(upload.status(), await upload.text()).toBe(201);
  const enable = sameOrigin(core, { enabled: true, confirm: true });
  await page.request.put(`${core.url}/api/v1/addons/hello-worker/enabled`, enable);
  await page.reload();
  await expect(page.getByTestId("hello-greeting")).toBeVisible();
  await page.getByRole("button", { name: "Anordnen" }).click();
  await expect(page.locator("voltgate-sortable-list")).toBeVisible();
  await page.getByRole("button", { name: "Fertig" }).click();
  await expect(page.getByTestId("hello-greeting")).toBeVisible();
});
