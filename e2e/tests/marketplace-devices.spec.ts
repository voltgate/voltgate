// Dialog „Gerät hinzufügen“ mit Gerätetypen aus dem Marketplace: Installation nach Plan und weiter
// zu Schritt 2, ohne installierte Geräte-Addons, nicht erreichbarer Katalog von Dritten
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCatalogCore } from "../helpers/catalog-core.js";
import {
  builtAddonZip,
  FakeCatalogServer,
  THIRD_PARTY_KEY,
  THIRD_PARTY_PUB,
} from "../helpers/fake-catalog.mjs";
import { addDialog, continueToPlace, pickMaker } from "../helpers/add-device.js";
import { expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";

const HELLO = { zipBytes: builtAddonZip("hello-worker") };

test("Gerät aus dem Marketplace: Addon installieren, dann Schritt 2 und 3", async ({ page }) => {
  const { core, cleanup } = await startCatalogCore({ releases: [HELLO] });
  try {
    await login(page, core);
    await page.getByRole("link", { name: "Gerät hinzufügen" }).click();
    // Je Gerätetyp eine Karte (Hallo-Schalter, Hallo-Steckdose)
    const offers = addDialog(page).getByTestId("marketplace").getByTestId("offer");
    await expect(offers).toHaveCount(2);
    const offer = offers.filter({ hasText: "Hallo-Schalter" });
    await expect(offer).toContainText("Addon „Hallo Worker“ 1.0.0");
    await offer.getByRole("button", { name: "Addon installieren" }).click();

    // Plan mit der Upload-Berechtigung bestätigen
    // Der Installationsdialog liegt über dem Dialog „Gerät hinzufügen“
    const dialog = page.getByRole("dialog", { name: "Hallo Worker installieren" });
    await expect(dialog).toContainText("Nimmt Dateien bis 1 MB an");
    await dialog.getByRole("button", { name: "Installieren" }).click();

    // Danach Schritt 2 mit dem Typ, dann Einordnen
    await expect(addDialog(page).getByTestId("connection-form")).toContainText("Hallo-Schalter");
    await expect(page.getByLabel("Name")).toHaveValue("Hallo-Schalter");
    await page.getByLabel("Name").fill("Testschalter");
    await page.getByLabel("Host").fill("127.0.0.1");
    const form = await continueToPlace(page);
    await form.getByRole("button", { name: "Gerät anlegen" }).click();
    await expect(page).toHaveURL(/#\/devices\/testschalter$/);

    // Das Addon steht jetzt unter „Hersteller“, nicht mehr im Marketplace
    await page.goto(`${core.url}/#/devices/new`);
    await expect(addDialog(page).getByTestId("makers")).toContainText("Hallo Worker");
    await expect(addDialog(page).getByTestId("offer")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("ohne installierte Geräte-Addons bietet der Dialog den Marketplace an", async ({ page }) => {
  const empty = mkdtempSync(join(tmpdir(), "voltgate-e2e-bundled-"));
  const { core, cleanup } = await startCatalogCore({
    releases: [HELLO],
    args: ["--bundled-addons-dir", empty],
  });
  try {
    await login(page, core);
    const add = page.getByRole("link", { name: "Gerät hinzufügen" });
    await expect(add).toBeEnabled();
    await add.click();
    await expect(addDialog(page).getByTestId("makers")).toContainText(
      "Noch keine Geräte-Addons installiert.",
    );
    await expect(
      addDialog(page).getByTestId("offer").filter({ hasText: "Hallo-Schalter" }),
    ).toBeVisible();
  } finally {
    await cleanup();
    rmSync(empty, { recursive: true, force: true });
  }
});

test("nicht erreichbarer Katalog von Dritten: Hinweis, installierte Typen bleiben", async ({
  page,
}) => {
  const { core, cleanup } = await startCatalogCore({ releases: [HELLO] });
  const third = await new FakeCatalogServer(THIRD_PARTY_KEY).start();
  third.publish([{ id: "extra-addon", version: "0.1.0", devices: [{ type: "extra-plug" }] }]);
  try {
    await login(page, core);
    const catalog = { url: third.url, publicKey: THIRD_PARTY_PUB, confirm: true };
    const added = await page.request.post(`${core.url}/api/v1/catalogs`, sameOrigin(core, catalog));
    expect(added.status(), await added.text()).toBe(201);
    await third.close();
    await page.request.post(`${core.url}/api/v1/catalogs/refresh`, sameOrigin(core, {}));

    await page.reload();
    await page.getByRole("link", { name: "Gerät hinzufügen" }).click();
    await expect(page.getByTestId("offer-error")).toContainText(
      "Marketplace 127-0-0-1 nicht erreichbar",
    );
    await expect(page.getByTestId("offer-error")).toContainText("Der Download ist fehlgeschlagen.");
    await expect(
      addDialog(page).getByTestId("offer").filter({ hasText: "Hallo-Schalter" }),
    ).toBeVisible();
    await pickMaker(page, "Simulator", "Simulierter Netzzähler");
    await expect(page.getByLabel("Name")).toHaveValue("Simulierter Netzzähler");
  } finally {
    await cleanup();
    if (third.server.listening) await third.close();
  }
});
