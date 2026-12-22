// Mein Konto (Konto, Passwort, Sprache, Farben, Sitzungen) und Benutzer (API-Tokens anlegen und
// widerrufen)
import { request } from "@playwright/test";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";

const NEW_PASSWORD = "neues-passwort-42";

test("Mein Konto: Passwort ändern, danach gilt das neue", async ({ page, core }) => {
  await login(page, core, "/account");
  const account = page.getByTestId("account");
  await expect(account.getByRole("heading", { name: "Admin" })).toBeVisible();
  await expect(account).toContainText("admin");
  await expect(account).toContainText("Rolle");
  // „Weitere Seiten“ nur für User und nur mit Addon-Seiten außer Übersicht und Verlauf
  await expect(page.getByTestId("more-pages")).toHaveCount(0);
  await page.getByRole("button", { name: "Passwort ändern" }).click();
  const dialog = page.getByRole("dialog", { name: "Passwort ändern" });
  await dialog.getByLabel("Aktuelles Passwort").fill(ADMIN_PASSWORD);
  await dialog.getByLabel("Neues Passwort", { exact: true }).fill(NEW_PASSWORD);
  await dialog.getByLabel("Neues Passwort wiederholen").fill(NEW_PASSWORD);
  await dialog.getByRole("button", { name: "Passwort ändern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Das Passwort wurde geändert.");

  // Eigener Kontext ohne Cookie: altes Passwort abgelehnt, neues angenommen
  const fresh = await request.newContext();
  const old = await fresh.post(
    `${core.url}/api/v1/auth/login`,
    sameOrigin(core, { login: "admin", password: ADMIN_PASSWORD }),
  );
  expect(old.status()).toBe(401);
  const now = await fresh.post(
    `${core.url}/api/v1/auth/login`,
    sameOrigin(core, { login: "admin", password: NEW_PASSWORD }),
  );
  expect(now.ok()).toBe(true);
  await fresh.dispose();
});

test("Mein Konto: Sprache wechselt die Oberfläche, Farben Automatisch/Hell/Dunkel", async ({
  page,
  core,
}) => {
  await login(page, core, "/account");
  const appearance = page.getByTestId("appearance");
  await appearance.getByRole("radio", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My account");
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Overview", exact: true }),
  ).toBeVisible();
  await appearance.getByRole("radio", { name: "Deutsch" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mein Konto");

  await appearance.getByRole("radio", { name: "Dunkel" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await appearance.getByRole("radio", { name: "Hell" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await appearance.getByRole("radio", { name: "Automatisch" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
  await page.reload();
  await expect(appearance.getByRole("radio", { name: "Automatisch" })).toBeChecked();
});

test("Benutzer: API-Token anlegen, einmal sehen und widerrufen", async ({ page, core }) => {
  await login(page, core, "/users");
  const tokens = page.getByTestId("tokens");
  await tokens.getByRole("button", { name: "Token", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Neues Token" });
  await dialog.getByLabel("Name").fill("Home Assistant");
  await dialog.getByLabel("Berechtigung").selectOption("control");
  await dialog.getByRole("button", { name: "Token anlegen" }).click();
  await expect(dialog.getByTestId("new-token")).toContainText("voltgate_");
  await dialog.getByRole("button", { name: "Fertig" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("new-token")).toHaveCount(0);

  const row = tokens.locator("[data-token]");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Home Assistant");
  await expect(row).toContainText("noch nie benutzt");
  await row.getByRole("button", { name: "Widerrufen" }).click();
  const confirm = page.getByRole("dialog", { name: "Token „Home Assistant“ widerrufen?" });
  await confirm.getByRole("button", { name: "Widerrufen" }).click();
  await expect(row).toHaveCount(0);
  await expect(tokens).toContainText("Keine Tokens angelegt.");
});

test("Mein Konto: Sitzungen aus zwei Browsern, „Alle anderen abmelden“", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/account");
  // Zweiter Browser: Anmeldung über die API
  const other = await browser.newContext();
  const second = await other.newPage();
  const loggedIn = await second.request.post(
    `${core.url}/api/v1/auth/login`,
    sameOrigin(core, { login: "admin", password: ADMIN_PASSWORD }),
  );
  expect(loggedIn.ok()).toBe(true);
  await page.reload();
  // Setup über die API, Anmeldung dieser Seite und der zweite Browser
  const sessions = page.getByTestId("sessions");
  await expect(sessions.locator("[data-session]")).toHaveCount(3);
  await expect(sessions.locator("[data-session][data-current]")).toContainText("Dieses Gerät");
  await expect(sessions.locator("[data-session][data-current]")).toContainText("aktiv");
  await expect(sessions.locator("[data-session]:not([data-current])").first()).toContainText(
    "zuletzt heute",
  );

  await sessions.getByTestId("end-others").click();
  await expect(sessions.locator("[data-session]")).toHaveCount(1);
  await expect(sessions.getByTestId("end-others")).toHaveCount(0);
  const info = await second.request.get(`${core.url}/api/v1/system/info`);
  const session = ((await info.json()) as { session: { user: unknown } }).session;
  expect(session.user).toBeNull();
  await other.close();
});
