// Benutzer: Admin legt einen User an (Startpasswort einmal sichtbar), der User ändert es bei der ersten
// Anmeldung und sieht keine Verwaltung; Rollenwechsel, Löschsperre für sich selbst, Passwort
// zurücksetzen; Backup mit Benutzern
import type { Browser, Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { isMobile, login, loginAs, navLink } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

const JONAS_PASSWORD = "jonas-eigenes-42";

/** „Anlegen“ in der Karte „Benutzer“; liefert das angezeigte Startpasswort */
async function createJonas(page: Page): Promise<string> {
  await page.getByTestId("users").getByRole("button", { name: "Anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Benutzer anlegen" });
  await dialog.getByLabel("Name", { exact: true }).fill("Jonas Keller");
  await expect(dialog.getByLabel("Anmeldename")).toHaveValue("jonas");
  await expect(dialog.getByRole("radio", { name: "Benutzer" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  const shown = dialog.getByTestId("start-password");
  await expect(shown).toHaveText(/^[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
  const password = (await shown.textContent()) ?? "";
  await dialog.getByRole("button", { name: "Weiter: Geräte freigeben" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/users\/\d+$/);
  return password;
}

/** Zweiter Browser-Kontext: Jonas meldet sich an und legt sein eigenes Passwort fest */
async function jonasFirstLogin(browser: Browser, core: StartedCore, start: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginAs(page, core, "jonas", start, "/login");
  await expect(page.getByRole("heading", { name: "Neues Passwort festlegen" })).toBeVisible();
  await page.getByLabel("Neues Passwort", { exact: true }).fill(JONAS_PASSWORD);
  await page.getByLabel("Neues Passwort wiederholen").fill(JONAS_PASSWORD);
  await page.getByRole("button", { name: "Passwort festlegen" }).click();
  await expect(navLink(page, "Übersicht")).toBeVisible();
  return { context, page };
}

/** Rolle in der Karte des gewählten Benutzers setzen und speichern */
async function setRole(page: Page, role: "Admin" | "Benutzer") {
  const card = page.getByTestId("user-card");
  await card.getByRole("radio", { name: role }).click();
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByRole("status")).toHaveText("Gespeichert.");
}

/** Zeile in der Karte „Benutzer“ öffnen (mobil liegt die Karte des Benutzers auf eigener Seite) */
async function openUser(page: Page, core: StartedCore, name: string) {
  await page.goto(`${core.url}/#/users`);
  await page.getByTestId("users").locator(`[data-user=${name}]`).click();
  await expect(page).toHaveURL(/#\/users\/\d+$/);
  return page.getByTestId("user-card");
}

/** Admin sieht „Verwaltung“ in der Seitenleiste bzw. mobil „Mehr“, ein User nicht bzw. „Konto“ */
async function expectAdminNav(page: Page, admin: boolean) {
  if (isMobile()) {
    await expect(navLink(page, admin ? "Mehr" : "Konto")).toBeVisible();
    return;
  }
  await expect(page.getByText("Verwaltung", { exact: true })).toHaveCount(admin ? 1 : 0);
}

/** Sitzung der Seite laut Core (`null` = anonym) */
async function sessionUser(page: Page, core: StartedCore) {
  const info = (await (await page.request.get(`${core.url}/api/v1/system/info`)).json()) as {
    session: { user: { login: string } | null };
  };
  return info.session.user?.login ?? null;
}

test("Benutzer anlegen, erste Anmeldung mit Startpasswort, Rolle wechseln, Passwort zurücksetzen", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/users");
  const start = await createJonas(page);
  await expect(page.getByTestId("user-card")).toBeVisible();
  await page.goto(`${core.url}/#/users`);
  await expect(page.getByTestId("users").locator("[data-user=jonas]")).toContainText(
    "noch nie angemeldet",
  );

  const jonas = await jonasFirstLogin(browser, core, start);
  await expectAdminNav(jonas.page, false);
  await jonas.page.goto(`${core.url}/#/account`);
  const account = jonas.page.getByTestId("account");
  await expect(account.getByRole("heading", { name: "Jonas Keller" })).toBeVisible();
  await expect(account).toContainText("jonas");

  // Rolle Admin: beim nächsten Routenwechsel erscheint „Verwaltung“. Zurück zu User beendet seine
  // Sitzungen (offene Sockets 4401): die Shell zeigt „Nicht angemeldet“, nach dem Anmelden ohne
  // „Verwaltung“
  await openUser(page, core, "jonas");
  await setRole(page, "Admin");
  await jonas.page.goto(`${core.url}/#/devices`);
  await expectAdminNav(jonas.page, true);
  await setRole(page, "Benutzer");
  await expect.poll(() => sessionUser(jonas.page, core)).toBeNull();
  if (isMobile()) await navLink(jonas.page, "Mehr").click();
  await expect(jonas.page.getByText("Nicht angemeldet").filter({ visible: true })).toBeVisible();
  await expect(jonas.page.getByText("Verwaltung", { exact: true })).toHaveCount(0);
  await loginAs(jonas.page, core, "jonas", JONAS_PASSWORD, "/login");
  await expectAdminNav(jonas.page, false);

  // Der eigene Admin lässt sich nicht löschen
  const own = await openUser(page, core, "admin");
  await expect(own.getByRole("heading", { name: "Admin" })).toBeVisible();
  await expect(own.getByRole("button", { name: "Löschen" })).toBeDisabled();

  // Zurücksetzen beendet die Sitzung von Jonas; das neue Startpasswort erscheint einmal
  const card = await openUser(page, core, "jonas");
  await card.getByRole("button", { name: "Passwort zurücksetzen" }).click();
  await page
    .getByRole("dialog", { name: "Passwort von Jonas Keller zurücksetzen?" })
    .getByRole("button", { name: "Passwort zurücksetzen" })
    .click();
  await expect(card.getByTestId("start-password")).toHaveText(/^[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
  await expect.poll(() => sessionUser(jonas.page, core)).toBeNull();
  await jonas.context.close();
});

test("Benutzer öffnen baut die Seite nicht neu auf; zurück in der Liste ist sie aktuell", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await api.post("/api/v1/users", { name: "Jonas Keller", login: "jonas", role: "user" });
  await page.goto(`${core.url}/#/users`);
  const users = page.getByTestId("users");
  const usersPage = page.locator("voltgate-users-page");
  await expect(users.locator("[data-user=jonas]")).toBeVisible();
  await usersPage.evaluate((element) => element.setAttribute("data-same", ""));
  await users.locator("[data-user=jonas]").click();
  await expect(page.getByTestId("user-card")).toContainText("Jonas Keller");
  await expect(usersPage).toHaveAttribute("data-same", "");

  // Inzwischen anderswo angelegt: erscheint bei der Rückkehr
  await api.post("/api/v1/users", { name: "Kim", login: "kim", role: "user" });
  await page.goBack();
  await expect(users.locator("[data-user=kim]")).toBeVisible();
  await expect(usersPage).toHaveAttribute("data-same", "");
});

test("Backup mit Benutzern: Import meldet ab, die Anmeldung zeigt den Hinweis zum Neustart", async ({
  page,
  core,
}, testInfo) => {
  await login(page, core, "/settings");
  const exported = await page.request.get(`${core.url}/api/v1/backup/config`);
  expect(exported.ok()).toBe(true);
  const file = testInfo.outputPath("voltgate-config.json");
  await writeFile(file, await exported.body());

  const card = page.getByTestId("system-backup");
  await expect(card).toContainText("Die Datei enthält die Passwörter als Hash");
  await card.getByRole("button", { name: "Importieren" }).click();
  await page.getByTestId("backup-file").setInputFiles(file);
  await expect(page.getByTestId("backup-users")).toContainText("Dazu 1 Benutzer und 0 Tokens");
  await page.getByTestId("backup-apply").click();

  await expect(page.getByTestId("login-notice")).toContainText("Starte voltgate neu");
  await loginAs(page, core, "admin", ADMIN_PASSWORD, "/login");
  await page.goto(`${core.url}/#/login`);
  await expect(page.getByLabel("Anmeldename")).toBeVisible();
  await expect(page.getByTestId("login-notice")).toHaveCount(0);
});
