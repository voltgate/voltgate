// Mein Konto (Passwort, Sprache, Farben) und Benutzer (API-Tokens anlegen und widerrufen)
import { request } from "@playwright/test";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";

const NEW_PASSWORD = "neues-passwort-42";

test("Mein Konto: Passwort ändern, danach gilt das neue", async ({ page, core }) => {
  await login(page, core, "/account");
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
    sameOrigin(core, { password: ADMIN_PASSWORD }),
  );
  expect(old.status()).toBe(401);
  const now = await fresh.post(
    `${core.url}/api/v1/auth/login`,
    sameOrigin(core, { password: NEW_PASSWORD }),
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
  await expect(page.getByRole("navigation").getByRole("link", { name: "Overview" })).toBeVisible();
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
