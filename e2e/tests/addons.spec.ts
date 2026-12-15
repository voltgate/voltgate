import { addonZip } from "../helpers/addon-zip.js";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";

test("Addon: ZIP hochladen, Warnung bestätigen, aktivieren, Settings ändern, deaktivieren, löschen", async ({
  page,
  core,
}) => {
  await page.goto(core.url);
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill(ADMIN_PASSWORD);
  await page.getByLabel("Passwort wiederholen").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Passwort setzen" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await page.goto(`${core.url}/#/settings/addons`);

  // Upload: erst nach Bestätigung der Warnung möglich; der Simulator ist mitgeliefert
  await expect(page.locator("li[data-addon=simulator]")).toBeVisible();
  await page.getByLabel("ZIP-Datei").setInputFiles(addonZip("hello-worker"));
  const install = page.getByRole("button", { name: "Installieren" });
  await expect(install).toBeDisabled();
  await page.getByLabel("Ich habe verstanden, dass dieses Addon nicht geprüft ist.").check();
  await install.click();
  await expect(page.getByRole("status")).toHaveText(
    "Hallo Worker 1.0.0 ist installiert und noch inaktiv.",
  );
  const item = page.locator("li[data-addon=hello-worker]");
  await expect(item.getByTestId("state")).toHaveText("Inaktiv");
  await expect(item.getByText("Lokal")).toBeVisible();

  // Aktivieren mit Bestätigung der Berechtigungen
  await item.getByRole("switch", { name: "Aktiv" }).check();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("permissions")).toHaveText("Nimmt Dateien bis 1 MB an");
  await dialog.getByRole("button", { name: "Aktivieren" }).click();
  await expect(item.getByTestId("state")).toHaveText("Läuft");

  // Settings: bedingtes Feld und neuer Wert, den die Route des Addons liefert
  await item.getByRole("button", { name: "Einstellungen" }).click();
  await expect(page.getByLabel("API-Token")).toHaveCount(0);
  await page.getByLabel("Cloud verwenden").check();
  await expect(page.getByLabel("API-Token")).toBeVisible();
  await page.getByLabel("Cloud verwenden").uncheck();
  await page.getByLabel("Gruß").fill("Servus");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status")).toHaveText("Gespeichert.");
  const greeting = await page.request.get(`${core.url}/api/v1/addons/hello-worker/routes/greeting`);
  expect(await greeting.json()).toEqual({ greeting: "Servus" });
  await page.getByRole("button", { name: "Zurück" }).click();

  // Deaktivieren und löschen
  await item.getByRole("switch", { name: "Aktiv" }).uncheck();
  await expect(item.getByTestId("state")).toHaveText("Inaktiv");
  await item.getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Löschen" }).click();
  await expect(item).toHaveCount(0);
});

test("Settings: Fehler pro Feld verhindern das Speichern", async ({ page, core, request }) => {
  await request.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  await page.goto(`${core.url}/#/settings/addons`);
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await page.getByLabel("ZIP-Datei").setInputFiles(addonZip("hello-worker"));
  await page.getByLabel("Ich habe verstanden, dass dieses Addon nicht geprüft ist.").check();
  await page.getByRole("button", { name: "Installieren" }).click();
  const item = page.locator("li[data-addon=hello-worker]");
  await item.getByRole("button", { name: "Einstellungen" }).click();

  await page.getByLabel("Cloud verwenden").check();
  await page.getByLabel("Nennleistung").fill("1805");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator("[data-key=token] .error")).toHaveText("Pflichtfeld.");
  await expect(page.locator("[data-key=power] .error")).toHaveText("Nur in Schritten von 10.");
  await expect(page.getByText("Gespeichert.")).toHaveCount(0);
});
