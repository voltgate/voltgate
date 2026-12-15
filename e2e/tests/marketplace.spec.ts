// Marketplace gegen fake-catalog: Installation mit Abhängigkeit, Update, Kanal beta,
// manipulierter Index, Katalog von Dritten, Sprachpaket fr
import { type Page } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEMO_RELEASES,
  FakeCatalogServer,
  TEST_CATALOG_PUB,
  THIRD_PARTY_KEY,
  THIRD_PARTY_PUB,
  type FixtureRelease,
} from "../helpers/fake-catalog.mjs";
import { expect, test } from "../helpers/fixtures.js";
import { login } from "../helpers/session.js";
import { startCore, type StartedCore } from "../helpers/start-core.js";

interface Setup {
  core: StartedCore;
  catalog: FakeCatalogServer;
  cleanup: () => Promise<void>;
}

/** Fake-Katalog als offizieller Katalog (config.json: catalogUrl, catalogKey) */
async function setup(
  prepare: (catalog: FakeCatalogServer) => void = () => undefined,
): Promise<Setup> {
  const catalog = await new FakeCatalogServer().start();
  catalog.publish(DEMO_RELEASES);
  prepare(catalog);
  const dir = mkdtempSync(join(tmpdir(), "voltgate-e2e-catalog-"));
  const config = join(dir, "config.json");
  writeFileSync(config, JSON.stringify({ catalogUrl: catalog.url, catalogKey: TEST_CATALOG_PUB }));
  const core = await startCore({ args: ["--config", config] });
  const cleanup = async () => {
    await core.stop();
    await catalog.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { core, catalog, cleanup };
}

async function openTab(page: Page, core: StartedCore, tab: string) {
  await page.goto(`${core.url}/#/settings/${tab}`);
}

async function installFromMarketplace(page: Page, id: string, steps: number) {
  const entry = page.locator(`li[data-entry=${id}]`);
  await entry.getByRole("button", { name: "Installieren" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("plan").locator(":scope > li")).toHaveCount(steps);
  await dialog.getByRole("button", { name: "Installieren" }).click();
  await expect(page.getByRole("status")).toContainText("ist installiert und aktiv.");
}

test("Addon mit Abhängigkeit installieren, aktualisieren und auf beta wechseln", async ({
  page,
}) => {
  const { core, catalog, cleanup } = await setup();
  try {
    await login(page, core, "/settings/marketplace");
    const official = page.locator("li[data-catalog=voltgate]");
    await expect(official.getByTestId("catalog-state")).toHaveText("Signatur gültig · 3 Einträge");
    const app = page.locator("li[data-entry=demo-app]");
    await expect(app.getByTestId("dependencies")).toContainText("demo-lib ^1.0.0");
    await installFromMarketplace(page, "demo-app", 2);
    await expect(app.getByTestId("status")).toHaveText("Installiert (1.0.0)");

    // Beide Addons sind installiert und aktiv
    await openTab(page, core, "addons");
    for (const id of ["demo-lib", "demo-app"]) {
      await expect(page.locator(`li[data-addon=${id}]`).getByRole("switch")).toBeChecked();
    }

    // Neue Version im Katalog: nach dem Neuladen der Kataloge erscheint das Update
    const next: FixtureRelease = { ...DEMO_RELEASES[1], version: "1.1.0" };
    catalog.publish([...DEMO_RELEASES, next]);
    await openTab(page, core, "marketplace");
    const updateButton = page
      .locator("li[data-entry=demo-app]")
      .getByRole("button", { name: "Aktualisieren" });
    await expect(updateButton).toBeVisible();
    await openTab(page, core, "addons");
    const item = page.locator("li[data-addon=demo-app]");
    await item.getByRole("button", { name: "Aktualisieren auf 1.1.0" }).click();
    await expect(item.getByText("1.1.0", { exact: true })).toBeVisible();

    // Kanal beta: das Update auf die Vorabversion wird angeboten
    await item.getByLabel("Kanal").selectOption("beta");
    await item.getByRole("button", { name: "Aktualisieren auf 1.2.0-beta.1" }).click();
    await expect(item.getByText("1.2.0-beta.1", { exact: true })).toBeVisible();
    await expect(page.locator("li[data-addon=demo-lib]").getByText("1.0.0")).toBeVisible();
  } finally {
    await cleanup();
  }
});

test("manipulierter Index wird abgelehnt, Katalog von Dritten mit Key hinzugefügt", async ({
  page,
}) => {
  const { core, cleanup } = await setup((catalog) => catalog.tamper());
  const third = await new FakeCatalogServer(THIRD_PARTY_KEY).start();
  third.publish([{ id: "extra-addon", version: "0.1.0", title: "Extra" }]);
  try {
    await login(page, core, "/settings/marketplace");
    const official = page.locator("li[data-catalog=voltgate]");
    await expect(official.getByTestId("catalog-state")).toHaveText("Abgelehnt");
    await expect(official.getByTestId("catalog-error")).toContainText("rejected");
    await expect(page.getByText("Keine passenden Addons gefunden.")).toBeVisible();

    await page.getByLabel("URL des Index (index.json)").fill(third.url);
    await page.getByLabel("minisign-Public-Key").fill(THIRD_PARTY_PUB);
    const add = page.getByRole("button", { name: "Hinzufügen" });
    await expect(add).toBeDisabled();
    await page.getByLabel("Ich vertraue dem Herausgeber dieses Katalogs.").check();
    await add.click();
    const added = page.locator('li[data-catalog="127-0-0-1"]');
    await expect(added.getByTestId("catalog-state")).toHaveText("Signatur gültig · 1 Einträge");
    await expect(added.getByText("Von Dritten")).toBeVisible();
    const entry = page.locator("li[data-entry=extra-addon]");
    await expect(entry.getByTestId("third-party")).toBeVisible();
    await installFromMarketplace(page, "extra-addon", 1);
  } finally {
    await cleanup();
    await third.close();
  }
});

test("Sprachpaket fr installieren und die Shell auf Französisch umschalten", async ({ page }) => {
  const { core, cleanup } = await setup();
  try {
    await login(page, core, "/settings/marketplace");
    await page.getByLabel("Kategorie").selectOption("locale");
    await expect(page.locator("li[data-entry]")).toHaveCount(1);
    await installFromMarketplace(page, "locale-fr", 1);

    await openTab(page, core, "system");
    await page.getByLabel("Sprache").selectOption("fr");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Paramètres");
    await expect(page.getByLabel("Langue")).toHaveValue("fr");
  } finally {
    await cleanup();
  }
});
