// Marketplace gegen fake-catalog: Installation mit Abhängigkeit, Update, Kanal beta,
// manipulierter Index, Katalog von Dritten, Sprachpaket fr, „neu“, Empfehlung und Release-Hinweise
import { type Page } from "@playwright/test";
import { startCatalogCore } from "../helpers/catalog-core.js";
import {
  DEMO_RELEASES,
  FakeCatalogServer,
  THIRD_PARTY_KEY,
  THIRD_PARTY_PUB,
  type FixtureRelease,
} from "../helpers/fake-catalog.mjs";
import { expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

async function open(page: Page, core: StartedCore, path: string) {
  await page.goto(`${core.url}/#${path}`);
}

async function installFromMarketplace(page: Page, id: string, steps: number) {
  const entry = page.locator(`[data-entry=${id}]`);
  await entry.getByRole("button", { name: "Installieren" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("plan").locator(":scope > li")).toHaveCount(steps);
  await dialog.getByRole("button", { name: "Installieren und aktivieren" }).click();
  await expect(page.getByRole("status")).toContainText("ist installiert und aktiv.");
}

test("Addon mit Abhängigkeit installieren, aktualisieren und auf beta wechseln", async ({
  page,
}) => {
  const { core, catalog, cleanup } = await startCatalogCore();
  try {
    await login(page, core, "/addons/marketplace");
    await expect(page.getByTestId("sources")).toContainText(
      "Katalog voltgate · Signatur gültig · 3 Einträge",
    );
    const app = page.locator("[data-entry=demo-app]");
    await expect(app.getByTestId("dependencies")).toContainText("demo-lib ^1.0.0");
    await installFromMarketplace(page, "demo-app", 2);
    await expect(app.getByTestId("status")).toHaveText("Installiert (1.0.0)");

    // Beide Addons sind installiert und aktiv
    await open(page, core, "/addons");
    for (const id of ["demo-lib", "demo-app"]) {
      await expect(page.locator(`tr[data-addon=${id}]`).getByRole("switch")).toBeChecked();
    }

    // Ohne neue Version: „Nach Updates suchen“ meldet das als Popup
    const check = page.getByRole("button", { name: "Nach Updates suchen" });
    await check.click();
    await expect(page.getByTestId("toast")).toHaveText("Alle Addons sind auf dem neuesten Stand.");
    await expect(check).toBeEnabled();

    // Neue Version im Katalog: „Nach Updates suchen“ zeigt das Update im Banner
    const next: FixtureRelease = { ...DEMO_RELEASES[1], version: "1.1.0" };
    catalog.publish([...DEMO_RELEASES, next]);
    await page.getByRole("button", { name: "Nach Updates suchen" }).click();
    await expect(page.getByTestId("updates")).toContainText("1 Update verfügbar:");
    await expect(page.getByTestId("updates")).toContainText("1.0.0 → 1.1.0");
    await open(page, core, "/addons/marketplace");
    const updateButton = app.getByRole("button", { name: "Aktualisieren" });
    await expect(updateButton).toBeVisible();

    // Seite des Addons: Update, dann Kanal Beta über das Segment
    await open(page, core, "/addons/demo-app");
    await page.getByRole("button", { name: "Aktualisieren auf 1.1.0" }).click();
    await expect(page.getByTestId("version")).toHaveText("1.1.0");
    const updateState = page.getByTestId("addon-update-state");
    await expect(updateState).toHaveText("Aktualisiert auf 1.1.0.");
    await page.getByRole("radio", { name: "Beta" }).click();
    await page.getByRole("button", { name: "Aktualisieren auf 1.2.0-beta.1" }).click();
    await expect(page.getByTestId("version")).toHaveText("1.2.0-beta.1");
    await open(page, core, "/addons");
    await expect(page.locator("tr[data-addon=demo-lib]").getByTestId("version")).toHaveText(
      "1.0.0",
    );
  } finally {
    await cleanup();
  }
});

test("manipulierter Index wird abgelehnt, Katalog von Dritten mit Key hinzugefügt", async ({
  page,
}) => {
  const { core, cleanup } = await startCatalogCore({ prepare: (catalog) => catalog.tamper() });
  const third = await new FakeCatalogServer(THIRD_PARTY_KEY).start();
  third.publish([{ id: "extra-addon", version: "0.1.0", title: "Extra" }]);
  try {
    await login(page, core, "/addons/marketplace");
    await expect(page.getByText("Keine passenden Addons gefunden.")).toBeVisible();
    await expect(page.getByTestId("sources")).toContainText("Katalog voltgate · Abgelehnt");

    // Kataloge im eigenen Reiter
    await open(page, core, "/addons/catalogs");
    const official = page.locator("[data-catalog=voltgate]");
    await expect(official.getByTestId("catalog-state")).toHaveText("Abgelehnt");
    await expect(official.getByTestId("catalog-error")).toHaveText(
      "Der Katalog wurde abgelehnt. Signatur oder Inhalt stimmt nicht.",
    );
    const details = official.getByTestId("error-details");
    await expect(details.getByText("catalog-invalid")).toBeHidden();
    await details.getByText("Technische Details").click();
    await expect(details.getByText("catalog-invalid")).toBeVisible();
    // Ausdrücklich neu geladen: Popup, hier als Warnung, weil der offizielle Katalog abgelehnt ist
    await page.getByRole("button", { name: "Kataloge neu laden" }).click();
    await expect(page.getByTestId("toast")).toHaveText(
      "Kataloge neu geladen, aber nicht alle waren erreichbar.",
    );
    await page.getByLabel("URL des Index (index.json)").fill(third.url);
    await page.getByLabel("minisign-Public-Key").fill(THIRD_PARTY_PUB);
    const add = page.getByRole("button", { name: "Hinzufügen" });
    await expect(add).toBeDisabled();
    await page.getByLabel("Ich vertraue dem Herausgeber dieses Katalogs.").check();
    await add.click();
    const added = page.locator('[data-catalog="127-0-0-1"]');
    await expect(added.getByTestId("catalog-state")).toHaveText("Signatur gültig · 1 Einträge");
    await expect(added.getByText("Von Dritten")).toBeVisible();

    await open(page, core, "/addons/marketplace");
    const entry = page.locator("[data-entry=extra-addon]");
    await expect(entry.getByTestId("third-party")).toBeVisible();
    await installFromMarketplace(page, "extra-addon", 1);
  } finally {
    await cleanup();
    await third.close();
  }
});

test("Sprachpaket fr installieren und die Shell auf Französisch umschalten", async ({ page }) => {
  const { core, cleanup } = await startCatalogCore();
  try {
    await login(page, core, "/addons/marketplace");
    await page.getByRole("button", { name: "Sprachen", exact: true }).click();
    await expect(page.locator("[data-entry]")).toHaveCount(1);
    await installFromMarketplace(page, "locale-fr", 1);

    // Drei Sprachen: Segment unter „Mein Konto“
    await open(page, core, "/account");
    await page.getByRole("radio", { name: "français" }).click();
    await expect(page.getByRole("radiogroup", { name: "Langue" })).toBeVisible();
    await open(page, core, "/settings");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Paramètres");
  } finally {
    await cleanup();
  }
});

test("Installationsdialog zeigt „Standort des Hauses lesen“ aus extraPermissions", async ({
  page,
}) => {
  const weather: FixtureRelease = {
    ...{ id: "demo-weather", version: "1.0.0", title: "Demo Wetter" },
    permissions: { location: "read", network: ["api.example.org"] },
  };
  const { core, cleanup } = await startCatalogCore({ releases: [weather] });
  try {
    await login(page, core, "/addons/marketplace");
    const entry = page.locator("[data-entry=demo-weather]");
    await entry.getByRole("button", { name: "Installieren" }).click();
    const permissions = page.getByRole("dialog").getByTestId("permissions");
    await expect(permissions).toContainText("Standort des Hauses lesen");
    await expect(permissions).toContainText("api.example.org");
  } finally {
    await cleanup();
  }
});

test("„neu“, Empfehlung „Passt zu deinem Haus“ nach dem Standort und Release-Hinweise zum Update", async ({
  page,
}) => {
  // Der Index entsteht am 2026-12-15: `added` fünf Tage davor gilt als neu
  const weather: FixtureRelease = {
    ...{ id: "demo-weather", version: "1.0.0", title: "Demo Wetter", added: "2026-12-10" },
    permissions: { location: "read" },
    devices: [{ type: "weather", title: "Wetter", provides: ["weather@1"] }],
  };
  const lib: FixtureRelease = { ...DEMO_RELEASES[0], added: "2025-01-01" };
  const { core, catalog, cleanup } = await startCatalogCore({ releases: [weather, lib] });
  try {
    await login(page, core, "/addons/marketplace");
    // Der Simulator liefert selbst Wetter und Prognose; ohne ihn fehlt `weather@1`
    const removed = await page.request.delete(`${core.url}/api/v1/addons/simulator`, {
      headers: { origin: core.url },
    });
    expect(removed.ok(), await removed.text()).toBe(true);
    await page.reload();
    await expect(page.locator("[data-entry=demo-weather]").getByTestId("new")).toHaveText("neu");
    await expect(page.locator("[data-entry=demo-lib]").getByTestId("new")).toHaveCount(0);
    await expect(page.getByTestId("recommendation")).toHaveCount(0);

    // Mit Standort erscheint die Empfehlung; „Ansehen“ öffnet den Installationsdialog
    const location = { latitude: 47.98731, longitude: 7.88294 };
    const put = await page.request.put(
      `${core.url}/api/v1/settings/system`,
      sameOrigin(core, location),
    );
    expect(put.ok(), await put.text()).toBe(true);
    await page.reload();
    const banner = page.getByTestId("recommendation");
    await expect(banner).toContainText(
      "Passt zu deinem Haus: Demo Wetter nutzt den Standort deines Hauses.",
    );
    await banner.getByRole("button", { name: "Ansehen" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("permissions")).toContainText("Standort des Hauses lesen");
    await dialog.getByRole("button", { name: "Installieren und aktivieren" }).click();
    await expect(page.getByRole("status")).toContainText("ist installiert und aktiv.");
    await expect(banner).toHaveCount(0);

    // Update mit Release-Hinweisen: Link im Banner der Seite „Installiert“ zur Seite des Addons
    const notes = "Neu: Luftdruck.\nBehoben: Zeitzone im Winter.";
    catalog.publish([lib, weather, { ...weather, version: "1.1.0", notes }]);
    await open(page, core, "/addons");
    await page.getByRole("button", { name: "Nach Updates suchen" }).click();
    const updates = page.getByTestId("updates");
    await expect(updates).toContainText("1.0.0 → 1.1.0");
    await updates.getByRole("link", { name: "Demo Wetter 1.0.0 → 1.1.0" }).click();
    await page.getByRole("button", { name: "Release-Hinweise" }).click();
    const notesDialog = page.getByRole("dialog", { name: "Release-Hinweise Demo Wetter 1.1.0" });
    await expect(notesDialog.getByTestId("release-notes")).toHaveText(notes);

    // „Alle aktualisieren“ im Banner, auch bei nur einem Update
    await open(page, core, "/addons");
    await updates.getByRole("button", { name: "Alle aktualisieren" }).click();
    await expect(updates).toHaveCount(0);
    await expect(page.locator("tr[data-addon=demo-weather]").getByTestId("version")).toHaveText(
      "1.1.0",
    );
  } finally {
    await cleanup();
  }
});
