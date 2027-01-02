// Enter sendet Formulare mit mehreren Feldern ab (Konto, Benutzer, Haus, Einordnen); gedrückt gehalten
// legt es nichts doppelt an, und beim Katalog von Dritten ersetzt es die Bestätigung nicht
import type { Locator, Page } from "@playwright/test";
import type { Asset, HouseInfo } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { continueToPlace, pickMaker } from "../helpers/add-device.js";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { login } from "../helpers/session.js";

/** Enter wie gedrückt gehalten: ein Anschlag und mehrere Wiederholungen */
async function holdEnter(page: Page, field: Locator) {
  await field.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
}

test("Konto: Enter ändert das Passwort", async ({ page, core }) => {
  await login(page, core, "/account");
  await page.getByRole("button", { name: "Passwort ändern" }).click();
  const dialog = page.getByRole("dialog", { name: "Passwort ändern" });
  await dialog.getByLabel("Aktuelles Passwort").fill(ADMIN_PASSWORD);
  await dialog.getByLabel("Neues Passwort", { exact: true }).fill("neues-passwort-42");
  await dialog.getByLabel("Neues Passwort wiederholen").fill("neues-passwort-42");
  await dialog.getByLabel("Neues Passwort wiederholen").press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Das Passwort wurde geändert.");
});

test("Benutzer: Enter legt an und speichert die Karte", async ({ page, core }) => {
  await login(page, core, "/users");
  await page.getByTestId("users").getByRole("button", { name: "Anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Benutzer anlegen" });
  await dialog.getByLabel("Name", { exact: true }).fill("Jonas Keller");
  await dialog.getByLabel("Anmeldename").press("Enter");
  await expect(dialog.getByTestId("start-password")).toBeVisible();
  await dialog.getByRole("button", { name: "Weiter: Geräte freigeben" }).click();

  const card = page.getByTestId("user-card");
  await expect(card.getByRole("heading", { name: "Jonas Keller" })).toBeVisible();
  await card.getByLabel("Name", { exact: true }).fill("Jonas Berg");
  await card.getByLabel("Name", { exact: true }).press("Enter");
  await expect(card.getByRole("status")).toHaveText("Gespeichert.");
  await expect(card.getByRole("heading", { name: "Jonas Berg" })).toBeVisible();
});

test("Haus: Enter speichert Netzanschluss, Stromkreis und Raum, gehalten nur einmal", async ({
  page,
  core,
}) => {
  await login(page, core, "/house/electric");
  const api = voltgateApi(page, core.url);
  const house = () => api.get<HouseInfo>("/api/v1/house");
  await page.locator('[data-circuit="grid"]').click();
  const grid = page.locator("voltgate-grid-dialog");
  await grid.locator("input[name=maxCurrent]").fill("35");
  await grid.locator("input[name=maxCurrent]").press("Enter");
  await expect(grid.locator("form")).toHaveCount(0);
  expect((await house()).grid).toMatchObject({ maxCurrent: 35 });
  await page.locator('[data-circuit="grid"]').click();
  await grid.locator("input[name=feedInStart]").fill("7.7");
  await grid.locator("input[name=feedInStart]").press("Enter");
  await expect(grid.locator("form")).toHaveCount(0);
  expect((await house()).feedIn).toEqual([{ from: null, price: 7.7 }]);

  await page.getByRole("button", { name: "Stromkreis anlegen" }).click();
  const circuit = page.locator("voltgate-circuit-dialog");
  await circuit.locator("input[name=name]").fill("Garage");
  await holdEnter(page, circuit.locator("input[name=name]"));
  await expect(circuit.locator("form")).toHaveCount(0);
  await expect(page.locator('[data-circuit="garage"]')).toBeVisible();
  expect((await house()).circuits.map((each) => each.name)).toEqual(["Garage"]);

  await page.goto(`${core.url}/#/house/rooms`);
  await page.locator('[data-floor="eg"]').getByRole("button", { name: "Raum" }).click();
  const room = page.locator("voltgate-room-editor input[name=name]");
  await room.fill("Wohnzimmer");
  await holdEnter(page, room);
  await expect(page.locator('[data-room="wohnzimmer"]')).toBeVisible();
  expect((await house()).rooms.map((each) => each.name)).toEqual(["Wohnzimmer"]);
});

test("Einordnen: Enter legt mehrere Geräte einer Verbindung genau einmal an", async ({
  page,
  core,
}) => {
  await login(page, core, "/devices/new");
  await pickMaker(page, "Simulator", "Simuliertes Speichersystem");
  await page.getByLabel("Name").fill("Wechselrichter");
  const form = await continueToPlace(page);
  await expect(form.locator("[data-block]")).toHaveCount(2);
  await holdEnter(page, form.locator("[data-block='1']").getByLabel("Name"));
  await expect(page).toHaveURL(/#\/devices\/wechselrichter-speicher$/);
  const { assets } = await voltgateApi(page, core.url).get<{ assets: Asset[] }>("/api/v1/assets");
  expect(assets.map((each) => each.function).sort()).toEqual(["producer", "storage"]);
});

test("Katalog von Dritten: Enter ohne Haken sendet nichts", async ({ page, core }) => {
  await login(page, core, "/addons/catalogs");
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/catalogs"))
      sent.push(request.postData() ?? "");
  });
  const url = page.getByLabel("URL des Index (index.json)");
  await url.fill("http://127.0.0.1:9/index.json");
  await page.getByLabel("minisign-Public-Key").fill("RWTest");
  await url.press("Enter");
  // Mit Haken geht dieselbe Taste durch: die einzige Anfrage ist die zweite
  const accept = page.getByLabel("Ich vertraue dem Herausgeber dieses Katalogs.");
  await expect(accept).not.toBeChecked();
  expect(sent).toEqual([]);
  await accept.check();
  await url.press("Enter");
  await expect.poll(() => sent.length).toBe(1);
});
