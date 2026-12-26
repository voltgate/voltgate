import type { Page } from "@playwright/test";
import { addonZip } from "../helpers/addon-zip.js";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { login, navLink } from "../helpers/session.js";

/** ZIP über den Dialog „Addon hochladen“ installieren (erst nach Bestätigung der Warnung) */
async function uploadHelloWorker(page: Page) {
  await page.getByRole("button", { name: "Addon hochladen" }).click();
  const dialog = page.getByRole("dialog", { name: "Addon hochladen" });
  await dialog.getByLabel("ZIP-Datei").setInputFiles(addonZip("hello-worker"));
  const install = dialog.getByRole("button", { name: "Installieren" });
  await expect(install).toBeDisabled();
  await dialog.getByLabel("Ich habe verstanden, dass dieses Addon nicht geprüft ist.").check();
  await install.click();
  await expect(dialog).toHaveCount(0);
}

test("Addon: ZIP hochladen, Warnung bestätigen, aktivieren, Settings ändern, deaktivieren, entfernen", async ({
  page,
  core,
}) => {
  await page.goto(core.url);
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill(ADMIN_PASSWORD);
  await page.getByLabel("Passwort wiederholen").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Einrichten" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await page.goto(`${core.url}/#/addons`);

  // Upload; der Simulator ist mitgeliefert
  await expect(page.locator("tr[data-addon=simulator]")).toBeVisible();
  await uploadHelloWorker(page);
  await expect(page.getByRole("status")).toHaveText(
    "Hallo Worker 1.0.0 ist installiert und noch inaktiv.",
  );
  const row = page.locator("tr[data-addon=hello-worker]");
  await expect(row.getByText("Lokal")).toBeVisible();
  const toggle = row.getByRole("switch", { name: "Aktiv" });
  await expect(toggle).not.toBeChecked();

  // Aktivieren mit Bestätigung der Berechtigungen
  await toggle.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("permissions").locator("li")).toHaveText([
    /Standort des Hauses lesen/,
    "Nimmt Dateien bis 1 MB an",
  ]);
  await dialog.getByRole("button", { name: "Aktivieren" }).click();
  await expect(toggle).toBeChecked();

  // Seite des Addons über ⚙: Status, Settings mit bedingtem Feld und neuem Wert
  await row.getByRole("link", { name: "Einstellungen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hallo Worker");
  await expect(page.getByTestId("state")).toHaveText("Läuft");
  await expect(page.getByLabel("API-Token")).toHaveCount(0);
  await page.getByLabel("Cloud verwenden").check();
  await expect(page.getByLabel("API-Token")).toBeVisible();
  await page.getByLabel("Cloud verwenden").uncheck();
  await page.getByLabel("Gruß").fill("Servus");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status")).toHaveText("Gespeichert.");
  const greeting = await page.request.get(`${core.url}/api/v1/addons/hello-worker/routes/greeting`);
  expect(await greeting.json()).toEqual({ greeting: "Servus" });

  // Deaktivieren und entfernen auf der Seite des Addons
  await page.getByRole("switch", { name: "Aktiv" }).click();
  await expect(page.getByTestId("state")).toHaveText("Inaktiv");
  await page.getByRole("button", { name: "Entfernen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entfernen" }).click();
  await expect(page).toHaveURL(/#\/addons$/);
  await expect(page.locator("tr[data-addon=simulator]")).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("Settings: Fehler pro Feld verhindern das Speichern", async ({ page, core }) => {
  await login(page, core, "/addons");
  await uploadHelloWorker(page);
  // Die Zeile ist anklickbar
  await page.locator("tr[data-addon=hello-worker]").getByText("Hallo Worker").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hallo Worker");

  await page.getByLabel("Cloud verwenden").check();
  await page.getByLabel("Nennleistung").fill("1805");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator("[data-key=token] .error")).toHaveText("Pflichtfeld.");
  await expect(page.locator("[data-key=power] .error")).toHaveText("Nur in Schritten von 10.");
  await expect(page.getByText("Gespeichert.")).toHaveCount(0);
});

test("Pflicht-Views: ohne Schalter und ohne Entfernen", async ({ page, core }) => {
  await login(page, core, "/addons");
  const row = page.locator("tr[data-addon=view-overview]");
  await expect(row.getByText("fester Bestandteil")).toBeVisible();
  await expect(row.getByRole("switch")).toHaveCount(0);
  await expect(
    page.locator("tr[data-addon=strategy-tariff]").getByRole("switch"),
  ).not.toBeChecked();

  await row.getByRole("link", { name: "Einstellungen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Übersicht");
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Entfernen" })).toHaveCount(0);
  await expect(navLink(page, "Übersicht")).toBeVisible();
});

test("Addon öffnen und zurück baut die Seite nicht neu auf, der Stand kommt neu vom Core", async ({
  page,
  core,
}) => {
  await login(page, core, "/addons");
  const row = page.locator("tr[data-addon=simulator]");
  await expect(row).toBeVisible();
  const addonsPage = page.locator("voltgate-addons-page");
  await addonsPage.evaluate((element) => element.setAttribute("data-same", ""));
  let loads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/devices")) loads++;
  });
  await row.getByRole("link", { name: "Einstellungen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Simulator");
  await expect.poll(() => loads).toBe(1);
  await page.goBack();
  await expect(row).toBeVisible();
  await expect.poll(() => loads).toBe(2);
  await expect(addonsPage).toHaveAttribute("data-same", "");
});
