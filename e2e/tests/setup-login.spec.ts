import type { Page } from "@playwright/test";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { isMobile, menuLink, navLink } from "../helpers/session.js";

/** Abmelden: auf dem Desktop im Benutzerblock, auf dem Telefon über „Mehr“ → „Mein Konto“ */
async function logout(page: Page) {
  if (isMobile()) {
    await navLink(page, "Mehr").click();
    await page.locator('a[href="#/account"]').filter({ visible: true }).click();
    await expect(page.getByRole("heading", { name: "Mein Konto" })).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Abmelden" }).click();
    // Danach die Übersicht; „Anmelden“ steht unter „Mehr“
    await expect(page).toHaveURL(/#\/overview$/);
    await navLink(page, "Mehr").click();
    return;
  }
  await page.getByRole("button", { name: "Abmelden" }).click();
}

test("erster Start: Setup-Dialog, danach Übersicht; Abmelden und wieder Anmelden", async ({
  page,
  core,
}) => {
  await page.goto(core.url);
  await expect(page.getByRole("heading", { name: "Willkommen bei voltgate" })).toBeVisible();
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill(ADMIN_PASSWORD);
  await page.getByLabel("Passwort wiederholen").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Passwort setzen" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await expect(page).toHaveURL(/#\/overview$/);
  await expect(await menuLink(page, "Einstellungen")).toBeVisible();
  await expect(await menuLink(page, "Haus")).toBeVisible();

  await logout(page);
  await page.getByRole("link", { name: "Anmelden", exact: true }).click();
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await expect(await menuLink(page, "Einstellungen")).toBeVisible();
});

test("Setup prüft Länge und Wiederholung des Passworts", async ({ page, core }) => {
  await page.goto(core.url);
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill("kurz");
  await page.getByLabel("Passwort wiederholen").fill("kurz");
  await page.getByRole("button", { name: "Passwort setzen" }).click();
  await expect(page.getByRole("alert")).toHaveText("Das Passwort ist zu kurz.");
});

test("mit publicRead=false führt ein Aufruf ohne Login zur Login-Seite", async ({
  page,
  core,
  request,
}) => {
  const headers = { origin: core.url };
  await request.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  const put = await request.put(`${core.url}/api/v1/settings/security`, {
    data: { publicRead: false },
    headers,
  });
  expect(put.ok()).toBe(true);

  await page.goto(core.url);
  await expect(page.getByRole("heading", { name: "Anmelden" })).toBeVisible();
  await page.getByLabel("Passwort").fill("falsches-passwort");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByRole("alert")).toHaveText("Das Passwort ist falsch.");
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
});

test("Benutzer: Lesen ohne Anmeldung; Einstellungen: System-Logs im Dialog", async ({
  page,
  core,
}) => {
  await page.request.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  await page.goto(`${core.url}/#/users`);
  const publicRead = page.getByRole("switch", { name: "Lesen ohne Anmeldung" });
  await expect(publicRead).toBeChecked();
  await publicRead.click();
  await expect(publicRead).not.toBeChecked();
  await expect
    .poll(async () => (await page.request.get(`${core.url}/api/v1/settings/security`)).json())
    .toEqual({ publicRead: false });

  await page.goto(`${core.url}/#/settings`);
  await page.getByTestId("system-info").getByRole("button", { name: "Anzeigen" }).click();
  const dialog = page.getByRole("dialog", { name: "Logs" });
  await expect(dialog.getByTestId("logs")).toContainText("voltgate started");
  await dialog.getByRole("button", { name: "Schließen" }).first().click();
  await expect(dialog).toHaveCount(0);
});
