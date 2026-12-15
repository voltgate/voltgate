import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";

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
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Einstellungen" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Abmelden" }).click();
  await page.getByRole("link", { name: "Anmelden" }).click();
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByTestId("no-site")).toBeVisible();
  await expect(page.getByRole("button", { name: "Abmelden" })).toBeVisible();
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

test("Einstellungen: Token anlegen und System-Logs sehen", async ({ page, core }) => {
  await page.request.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  await page.goto(`${core.url}/#/settings/security`);
  await page.getByLabel("Name").fill("Home Assistant");
  await page.getByRole("button", { name: "Token anlegen" }).click();
  await expect(page.getByTestId("new-token")).toContainText("voltgate_");
  await expect(page.getByText("Home Assistant", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "System" }).click();
  await expect(page.getByTestId("logs")).toContainText("voltgate started");
});
