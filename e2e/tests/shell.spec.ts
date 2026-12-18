// Rahmen der Shell: Seitenleiste, Hell/Dunkel, Navigation ohne Anmeldung, feste Routen, mobile Reiter
import { request } from "@playwright/test";
import { ADMIN_PASSWORD, expect, test } from "../helpers/fixtures.js";
import { isMobile, login, navLink } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Setup in einem eigenen Kontext, damit die Seite ohne Sitzung bleibt */
async function setupOnly(core: StartedCore) {
  const setup = await request.newContext();
  await setup.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  await setup.dispose();
}

test("Seitenleiste einklappen und ausklappen; der Zustand bleibt nach dem Neuladen", async ({
  page,
  core,
}) => {
  test.skip(isMobile(), "Seitenleiste nur auf dem Desktop");
  await login(page, core, "/login");
  await page.getByRole("button", { name: "Leiste einklappen" }).click();
  const expand = page.getByRole("button", { name: "Leiste ausklappen" });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(navLink(page, "Geräte")).toBeVisible();
  await expect(page.getByText("Verwaltung", { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(page.getByRole("button", { name: "Leiste einklappen" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Verwaltung", { exact: true })).toBeVisible();
});

test("Hell/Dunkel in der Seitenleiste bleibt nach dem Neuladen", async ({ page, core }) => {
  test.skip(isMobile(), "Seitenleiste nur auf dem Desktop");
  await login(page, core, "/login");
  await page.getByRole("button", { name: "Dunkel" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Dunkel" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Hell" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("ohne Anmeldung: nur „Betrieb“, Benutzerblock mit „Anmelden“", async ({ page, core }) => {
  await setupOnly(core);
  await page.goto(`${core.url}/#/overview`);
  await expect(navLink(page, "Übersicht")).toBeVisible();
  if (isMobile()) await navLink(page, "Mehr").click();
  await expect(page.getByText("Nicht angemeldet").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Verwaltung", { exact: true })).toHaveCount(0);
  // „Geräte“ gehört zu „Betrieb“ und ist auch ohne Anmeldung da
  await expect(navLink(page, "Geräte")).toBeVisible();
  await expect(page.getByRole("link", { name: "Haus", exact: true })).toHaveCount(0);
  const signIn = page
    .getByRole("link", { name: "Anmelden", exact: true })
    .filter({ visible: true });
  await signIn.click();
  await expect(page).toHaveURL(/#\/login$/);
  await expect(page.getByLabel("Passwort")).toBeVisible();
});

test("unbekannte Routen und Pflicht-Views unter #/a/ führen zur Übersicht", async ({
  page,
  core,
}) => {
  await setupOnly(core);
  await page.goto(`${core.url}/#/gibt-es-nicht`);
  await expect(page).toHaveURL(/#\/overview$/);
  await page.goto(`${core.url}/#/a/view-history`);
  await expect(page).toHaveURL(/#\/overview$/);
  await page.goto(`${core.url}/#/`);
  await expect(page).toHaveURL(/#\/overview$/);
  // Die Reiter stehen erst fest, wenn die Views geladen sind
  await expect(navLink(page, "Geräte")).toBeVisible();
  await navLink(page, "Verlauf").click();
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole("heading", { name: "Verlauf", level: 1 })).toBeVisible();
});

test("mobil: vier Reiter und „Mehr“ mit „Verwaltung“ für den Admin", async ({ page, core }) => {
  test.skip(!isMobile(), "Reiter nur auf dem Telefon");
  await login(page, core, "/login");
  const tabs = page.getByRole("navigation", { name: "Reiter" }).getByRole("link");
  await expect(tabs).toHaveText(["Übersicht", "Geräte", "Verlauf", "Mehr"]);
  await expect(page.getByRole("navigation", { name: "Navigation" })).toBeHidden();

  await navLink(page, "Mehr").click();
  await expect(page.getByRole("heading", { name: "Mehr", level: 1 })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByText("Verwaltung", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "Haus", exact: true })).toBeVisible();
  // „Geräte“ ist ein Reiter und steht nicht mehr unter „Verwaltung“
  await expect(main.getByRole("link", { name: "Geräte" })).toHaveCount(0);
  await navLink(page, "Geräte").click();
  await expect(page).toHaveURL(/#\/devices$/);
  await expect(page.getByRole("heading", { name: "Geräte", level: 1 })).toBeVisible();
});
