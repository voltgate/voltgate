// Übersicht mit dem Simulator: Kennzahlen, Energiefluss mit vier Knoten und Fokus auf „Verbrauch“, Moduswechsel in „Favoriten &
// Aktiv“, mobil die Modus-Pille als Sheet, „Alle Geräte“, Anordnen der Karten anderer Addons; Favoriten
// mit dem Stern in Liste und Detail, anonym nur lesen, für User „Meine Geräte“ und „Andere Geräte“;
// Wetter aus `sim-weather` in der Unterzeile
import type { Page } from "@playwright/test";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import {
  createAsset,
  createDevice,
  isMobile,
  login,
  sameOrigin,
  userContext,
} from "../helpers/session.js";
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

test("Klick auf den Ring „Verbrauch“ zeigt die aktiven Geräte", async ({ page, core }) => {
  test.skip(isMobile(), "auf dem Telefon ohne Fokus");
  await login(page, core, "/login");
  await plant(page, core);
  const focus = page.getByTestId("flow-focus");
  await expect(focus).toHaveAttribute("aria-expanded", "false");
  await focus.click();
  await expect(focus).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("g[data-device=rest]")).toBeVisible();
  await focus.click();
  await expect(focus).toHaveAttribute("aria-expanded", "false");
});

test("Wetter aus sim-weather steht in der Unterzeile", async ({ page, core }) => {
  await login(page, core, "/login");
  await createDevice(page, core, "sim-weather", "Wetter");
  const weather = page.locator('[slot="subtitle"]').getByTestId("weather");
  // Szenario „sonnig“ um 11 Uhr: „Sonnig“ mit der Quelle „Simulator“ als Text
  await expect(weather).toContainText(/Sonnig, \d+ °C · Simulator/);
  await expect(weather.locator("a")).toHaveCount(0);
});

test("Moduswechsel in „Favoriten & Aktiv“ ändert den Verbraucher", async ({ page, core }) => {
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

test("„Alle Geräte“ in „Favoriten & Aktiv“ führt zur Geräteliste", async ({ page, core }) => {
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

/** Zeilen einer Karte der Übersicht (`data-asset`) */
function rowsOf(page: Page, testId: string) {
  return page
    .getByTestId(testId)
    .locator("voltgate-device-row")
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.asset));
}

/** Stern: in der Tabelle (Desktop) bzw. „Favorit“ im Gerätedetail */
async function star(page: Page, core: StartedCore, id: string, inList: boolean) {
  if (inList) {
    await page.goto(`${core.url}/#/devices`);
    const cell = page.getByTestId("device-table").locator(`tr[data-asset=${id}] voltgate-star`);
    await cell.getByRole("button").click();
    await expect(cell.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#\/devices$/);
    return;
  }
  await page.goto(`${core.url}/#/devices/${id}`);
  const button = page.getByTestId("favorite").getByRole("button", { name: "Favorit" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

test("Favoriten: Stern in Liste und Detail, anonym nur lesen, Jonas mit eigenen Karten", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/login");
  await plant(page, core);
  await star(page, core, "dach", !isMobile());
  await star(page, core, "trockner", false);
  await page.goto(`${core.url}/#/overview`);
  await expect.poll(() => rowsOf(page, "active")).toEqual(["dach", "trockner"]);
  await expect(page.getByTestId("active").getByTestId("favorites-hint")).toHaveCount(0);

  // Ohne Anmeldung: Favoriten des Admins, Modus mit Schloss, Pille „Nur lesen“
  const anon = await browser.newContext();
  const reader = await anon.newPage();
  await reader.goto(`${core.url}/#/overview`);
  await expect(reader.getByTestId("read-only")).toHaveText("Nur lesen");
  await expect.poll(() => rowsOf(reader, "active")).toEqual(["dach", "trockner"]);
  const dryer = reader.locator("voltgate-device-row[data-asset=trockner]");
  await expect(dryer.getByTestId("locked")).toBeVisible();
  await expect(dryer.getByRole("radio")).toHaveCount(0);
  await anon.close();

  // Jonas darf den Trockner schalten; die Hauslast läuft und steht unter „Andere Geräte“
  const admin = voltgateApi(page, core.url);
  const jonas = await admin.createUser({ name: "Jonas Keller", login: "jonas" });
  await admin.setGrants(jonas.id, ["trockner"]);
  const user = await userContext(browser, core, "jonas", jonas.password);
  await user.page.goto(`${core.url}/#/overview`);
  await expect.poll(() => rowsOf(user.page, "mine")).toEqual(["trockner"]);
  await expect(user.page.getByTestId("mine")).toContainText("1 freigegeben");
  await expect.poll(() => rowsOf(user.page, "others-card")).toContain("hauslast");
  await expect(user.page.getByTestId("others-card").getByTestId("locked").first()).toBeVisible();
  const heading = isMobile() ? "Hallo Jonas" : "Übersicht";
  await expect(user.page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  await user.context.close();
});
