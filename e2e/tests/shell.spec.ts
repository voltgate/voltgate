// Rahmen der Shell: Seitenleiste, Hell/Dunkel, Navigation ohne Anmeldung, feste Routen, mobile Reiter
import { expect, test } from "../helpers/fixtures.js";
import { isMobile, login, navLink, setupAdmin } from "../helpers/session.js";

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
  const toggle = page.getByRole("navigation").getByRole("button", { name: "Hell oder dunkel" });
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  // Abmelden gibt es nur noch unter „Mein Konto“
  await expect(page.getByRole("navigation").getByRole("button", { name: "Abmelden" })).toHaveCount(
    0,
  );
});

test("Haus-Box: Symbol nur im Schattenbetrieb", async ({ page, core }) => {
  test.skip(isMobile(), "Seitenleiste nur auf dem Desktop");
  await login(page, core, "/settings");
  const mark = page.getByRole("img", { name: /^Schattenbetrieb/ });
  // Das Thema „control“ liefert den Stand ab dem ersten Zyklus (Takt 10 s)
  await expect(mark).toBeVisible({ timeout: 15_000 });
  const card = page.getByTestId("control");
  await card.getByRole("switch", { name: "Schattenbetrieb (nur lesend)" }).click();
  await page
    .getByRole("dialog", { name: "Schattenbetrieb beenden?" })
    .getByRole("button", { name: "Schattenbetrieb beenden" })
    .click();
  // ... und folgt dem Schalter mit dem nächsten Zyklus
  await expect(mark).toHaveCount(0, { timeout: 15_000 });
});

test("ohne Anmeldung: nur „Betrieb“, „Nicht angemeldet“ führt zur Anmeldung", async ({
  page,
  core,
}) => {
  await setupAdmin(core);
  await page.goto(`${core.url}/#/overview`);
  await expect(navLink(page, "Übersicht")).toBeVisible();
  if (isMobile()) await navLink(page, "Mehr").click();
  await expect(page.getByText("Nicht angemeldet").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Verwaltung", { exact: true })).toHaveCount(0);
  // „Geräte“ gehört zu „Betrieb“ und ist auch ohne Anmeldung da
  await expect(navLink(page, "Geräte")).toBeVisible();
  await expect(page.getByRole("link", { name: "Haus", exact: true })).toHaveCount(0);
  const signIn = page.getByRole("link", { name: /^Nicht angemeldet/ }).filter({ visible: true });
  await signIn.click();
  await expect(page).toHaveURL(/#\/login$/);
  await expect(page.getByLabel("Anmeldename")).toBeVisible();
  await expect(page.getByLabel("Passwort")).toBeVisible();
});

test("unbekannte Routen und Pflicht-Views unter #/a/ führen zur Übersicht", async ({
  page,
  core,
}) => {
  await setupAdmin(core);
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
