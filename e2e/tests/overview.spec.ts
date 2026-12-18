// Übersicht mit dem Simulator: Kennzahlen, Energiefluss mit vier Knoten, Moduswechsel in „Aktiv“,
// mobil die Modus-Pille als Sheet, „Alle Geräte“, Anordnen der Karten anderer Addons
import type { Page } from "@playwright/test";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, isMobile, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag, 11 Uhr Ortszeit */
const START = new Date(2026, 5, 21, 11, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "60", "--start-time", START] });

/** Netz, PV, Batterie, Hauslast und ein Trockner (schaltbar) */
async function plant(page: Page, core: StartedCore) {
  const sim = (type: string, name: string, config = {}) => ({ type, name, config });
  await createAsset(page, core, sim("sim-grid", "Netzzähler"), { function: "grid", name: "Netz" });
  await createAsset(page, core, sim("sim-pv", "Dach", { kwp: 6 }), { function: "producer" });
  await createAsset(page, core, sim("sim-battery", "Speicher"), {
    ...{ function: "storage", switchable: true },
  });
  await createAsset(page, core, sim("sim-house", "Hauslast"), { function: "consumer" });
  await createAsset(page, core, sim("sim-switch", "Trockner", { power: 1000 }), {
    ...{ function: "consumer", switchable: true },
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

test("„Alle Geräte“ in „Aktiv“ führt zur Geräteliste", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  await page.getByTestId("active").getByRole("button", { name: "Alle Geräte" }).click();
  await expect(page).toHaveURL(/#\/devices$/);
  await expect(page.locator("[data-asset=trockner]")).toBeVisible();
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
