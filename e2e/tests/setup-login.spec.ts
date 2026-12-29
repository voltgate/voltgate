import type { Page } from "@playwright/test";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import {
  ADMIN_LOGIN,
  isMobile,
  login,
  menuLink,
  navLink,
  sameOrigin,
  setupAdmin,
  USER_PASSWORD,
} from "../helpers/session.js";

const CREDENTIALS_WRONG = "Anmeldename oder Passwort ist falsch.";

/** Abmelden nur unter „Mein Konto“: auf dem Desktop über den Benutzerblock, auf dem Telefon über „Mehr“ */
async function logout(page: Page) {
  if (isMobile()) await navLink(page, "Mehr").click();
  await page.locator('a[href="#/account"]').filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { name: "Mein Konto" })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Abmelden" }).click();
  // Danach die Übersicht; „Nicht angemeldet“ führt in der Seitenleiste bzw. unter „Mehr“ zur Anmeldung
  await expect(page).toHaveURL(/#\/overview$/);
  if (isMobile()) await navLink(page, "Mehr").click();
}

test("erster Start: Setup-Dialog, danach Übersicht; Abmelden und wieder Anmelden", async ({
  page,
  core,
}) => {
  await page.goto(core.url);
  await expect(page.getByRole("heading", { name: "Willkommen bei voltgate" })).toBeVisible();
  await expect(page.getByLabel("Dein Name")).toHaveValue("Admin");
  await expect(page.getByLabel("Anmeldename")).toHaveValue("admin");
  await page.getByLabel("Dein Name").fill("Mara Keller");
  await page.getByLabel("Anmeldename").fill("mara");
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill(ADMIN_PASSWORD);
  await page.getByLabel("Passwort wiederholen").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Einrichten" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await expect(page).toHaveURL(/#\/overview$/);
  await expect(await menuLink(page, "Einstellungen")).toBeVisible();
  await expect(await menuLink(page, "Haus")).toBeVisible();

  await logout(page);
  await page
    .getByRole("link", { name: /^Nicht angemeldet/ })
    .filter({ visible: true })
    .click();
  await page.getByLabel("Anmeldename").fill("Mara");
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await expect(await menuLink(page, "Einstellungen")).toBeVisible();
});

/** Die Karte steht mittig in `area` und ist weder geschrumpft noch über die ganze Breite gezogen */
async function expectCentered(page: Page, form: string, area: string) {
  const card = page.locator(form);
  await expect(card).toBeVisible();
  const [inner, outer] = [await card.boundingBox(), await page.locator(area).boundingBox()];
  if (!inner || !outer) throw new Error(`${form} oder ${area} ohne Maße`);
  const offset = inner.x + inner.width / 2 - (outer.x + outer.width / 2);
  expect(Math.abs(offset)).toBeLessThanOrEqual(1);
  expect(inner.width).toBeGreaterThan(350);
  expect(inner.width).toBeLessThanOrEqual(420);
}

test("Setup, Anmeldung und neues Passwort stehen mittig, auch innerhalb des Rahmens", async ({
  page,
  core,
  request,
}) => {
  await page.goto(core.url);
  await expectCentered(page, "voltgate-setup-page", "voltgate-app");
  await setupAdmin(core);
  await page.reload();
  // Lesen ohne Anmeldung: Seiten nur für Angemeldete zeigen das Formular neben der Seitenleiste
  for (const path of ["settings", "house", "users", "addons", "account"]) {
    await page.goto(`${core.url}/#/${path}`);
    await expectCentered(page, `voltgate-${path}-page voltgate-login-page`, "main");
  }
  await page.goto(`${core.url}/#/login`);
  await expectCentered(page, ".center voltgate-login-page", "voltgate-app");

  const credentials = { login: ADMIN_LOGIN, password: ADMIN_PASSWORD };
  await request.post(`${core.url}/api/v1/auth/login`, sameOrigin(core, credentials));
  const kim = { name: "Kim", login: "kim", role: "user" };
  const created = await request.post(`${core.url}/api/v1/users`, sameOrigin(core, kim));
  const { password } = (await created.json()) as { password: string };
  await page.getByLabel("Anmeldename").fill("kim");
  await page.getByLabel("Passwort").fill(password);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expectCentered(page, "voltgate-password-required", "voltgate-app");
});

test("Enter sendet Setup, Anmeldung und neues Passwort ab", async ({ page, core, request }) => {
  await page.goto(core.url);
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill(ADMIN_PASSWORD);
  await page.getByLabel("Passwort wiederholen").fill(ADMIN_PASSWORD);
  await page.getByLabel("Passwort wiederholen").press("Enter");
  await expect(page.getByTestId("no-site")).toBeVisible();

  const credentials = { login: ADMIN_LOGIN, password: ADMIN_PASSWORD };
  await request.post(`${core.url}/api/v1/auth/login`, sameOrigin(core, credentials));
  const kim = { name: "Kim", login: "kim", role: "user" };
  const created = await request.post(`${core.url}/api/v1/users`, sameOrigin(core, kim));
  const { password } = (await created.json()) as { password: string };

  await page.context().clearCookies();
  await page.goto(`${core.url}/#/login`);
  await page.reload();
  await page.getByLabel("Anmeldename").fill("kim");
  await page.getByLabel("Passwort").fill("falsches-passwort");
  await page.getByLabel("Passwort").press("Enter");
  await expect(page.getByRole("alert")).toHaveText(CREDENTIALS_WRONG);
  // Auch aus dem ersten Feld
  await page.getByLabel("Passwort").fill(password);
  await page.getByLabel("Anmeldename").press("Enter");

  const form = page.locator("voltgate-password-required");
  await form.locator('input[name="new"]').fill(USER_PASSWORD);
  await form.locator('input[name="confirm"]').fill(USER_PASSWORD);
  await form.locator('input[name="confirm"]').press("Enter");
  await expect(form).toHaveCount(0);
  await expect(navLink(page, "Übersicht")).toBeVisible();
});

test("Setup prüft Länge und Wiederholung des Passworts", async ({ page, core }) => {
  await page.goto(core.url);
  await page.getByLabel("Passwort (mindestens 8 Zeichen)").fill("kurz");
  await page.getByLabel("Passwort wiederholen").fill("kurz");
  await page.getByRole("button", { name: "Einrichten" }).click();
  await expect(page.getByRole("alert")).toHaveText("Das Passwort ist zu kurz.");
});

test("mit publicRead=false führt ein Aufruf ohne Login zur Login-Seite", async ({
  page,
  core,
  request,
}) => {
  const headers = { origin: core.url };
  await setupAdmin(core);
  const login = await request.post(
    `${core.url}/api/v1/auth/login`,
    sameOrigin(core, { login: ADMIN_LOGIN, password: ADMIN_PASSWORD }),
  );
  expect(login.ok()).toBe(true);
  const put = await request.put(`${core.url}/api/v1/settings/security`, {
    data: { publicRead: false },
    headers,
  });
  expect(put.ok()).toBe(true);

  await page.goto(core.url);
  await expect(page.getByRole("heading", { name: "Anmelden" })).toBeVisible();
  // Falscher Name und falsches Passwort ergeben dieselbe Meldung
  const alert = page.getByRole("alert");
  await page.getByLabel("Anmeldename").fill("niemand");
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(alert).toHaveText(CREDENTIALS_WRONG);
  await page.getByLabel("Anmeldename").fill(ADMIN_LOGIN);
  await page.getByLabel("Passwort").fill("falsches-passwort");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(alert).toHaveText(CREDENTIALS_WRONG);
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
});

test("Benutzer: Lesen ohne Anmeldung; Einstellungen: Log-Level und System-Logs im Dialog", async ({
  page,
  core,
}) => {
  await login(page, core, "/users");
  const publicRead = page.getByRole("switch", { name: "Lesen ohne Anmeldung" });
  await expect(publicRead).toBeChecked();
  await publicRead.click();
  await expect(publicRead).not.toBeChecked();
  await expect
    .poll(async () => (await page.request.get(`${core.url}/api/v1/settings/security`)).json())
    .toMatchObject({ publicRead: false });

  await page.goto(`${core.url}/#/settings`);
  const system = page.getByTestId("system-info");
  // Debug für 24 h: Ende unter „Log-Level“, Hinweis aufs Journal im Dialog
  await expect(system.getByTestId("log-level-hint")).toHaveText(
    "Standard · Debug nur zur Fehlersuche",
  );
  await system.getByTestId("log-level").selectOption({ label: "Debug für 24 h" });
  await expect(system.getByTestId("log-level-hint")).toContainText("Debug bis");
  await system.getByRole("button", { name: "Logs anzeigen" }).click();
  const dialog = page.getByRole("dialog", { name: "Logs" });
  await expect(dialog.getByTestId("logs")).toContainText("voltgate started");
  await expect(dialog.getByTestId("logs")).toContainText("log level changed");
  await expect(dialog.getByTestId("logs-debug")).toBeVisible();
  // Ohne systemd kein Download des Journals
  await expect(dialog.getByTestId("journal")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Schließen" }).first().click();
  await expect(dialog).toHaveCount(0);
  // Nach dem Neuladen steht die Auswahl auf dem gespeicherten Level
  await page.reload();
  await expect(system.getByTestId("log-level")).toHaveValue("24h");
  await system.getByTestId("log-level").selectOption({ label: "Info" });
  await expect(system.getByTestId("log-level-hint")).toHaveText(
    "Standard · Debug nur zur Fehlersuche",
  );
  await expect
    .poll(async () => (await page.request.get(`${core.url}/api/v1/system/log-level`)).json())
    .toMatchObject({ level: "info", until: null });
});
