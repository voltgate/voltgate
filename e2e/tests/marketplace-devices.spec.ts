// Dialog „Gerät hinzufügen“ mit Gerätetypen aus dem Marketplace: Installation nach Plan und weiter
// zum Formular, ohne installierte Geräte-Addons, nicht erreichbarer Katalog von Dritten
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
import { expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";

const HELLO = { zipBytes: builtAddonZip("hello-worker") };
const OFFER_LABEL = "Hallo-Schalter · Hallo Worker";

test("Gerät aus dem Marketplace: Addon installieren, dann das Formular ausfüllen", async ({
  page,
}) => {
  const { core, cleanup } = await startCatalogCore({ releases: [HELLO] });
  try {
    await login(page, core);
    await page.getByRole("button", { name: "Gerät hinzufügen" }).click();
    const marketplace = page.locator("optgroup[label='Im Marketplace'] option");
    await expect(marketplace).toHaveText([OFFER_LABEL]);
    await page.getByLabel("Gerätetyp").selectOption({ label: OFFER_LABEL });

    // Statt Name und Formular die Karte des Angebots
    const offer = page.getByTestId("offer");
    await expect(offer).toContainText("Hallo-Schalter");
    await expect(offer).toContainText("Addon „Hallo Worker“ 1.0.0");
    await expect(page.getByLabel("Name")).toHaveCount(0);
    await offer.getByRole("button", { name: "Addon installieren" }).click();

    // Plan mit der Upload-Berechtigung bestätigen
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("plan")).toContainText("Nimmt Dateien bis 1 MB an");
    await dialog.getByRole("button", { name: "Installieren" }).click();

    // Danach das Formular des Typs
    await expect(page.locator("select[name=type] option:checked")).toHaveText("Hallo-Schalter");
    await expect(page.getByLabel("Name")).toHaveValue("Hallo-Schalter");
    await page.getByLabel("Name").fill("Testschalter");
    await page.getByLabel("Host").fill("127.0.0.1");
    await page.getByRole("button", { name: "Speichern" }).click();
    await page.getByRole("button", { name: "Zurück" }).click();
    await expect(page.locator("li[data-device]")).toContainText("Testschalter");
    await page.getByRole("button", { name: "Gerät hinzufügen" }).click();
    await expect(marketplace).toHaveCount(0);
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
    const add = page.getByRole("button", { name: "Gerät hinzufügen" });
    await expect(add).toBeEnabled();
    await add.click();
    await expect(page.locator("optgroup[label='Installiert']")).toHaveCount(0);
    await expect(page.locator("optgroup[label='Im Marketplace'] option")).toHaveText([OFFER_LABEL]);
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
    await page.getByRole("button", { name: "Gerät hinzufügen" }).click();
    await expect(page.getByTestId("offer-error")).toContainText(
      "Marketplace 127-0-0-1 nicht erreichbar",
    );
    await expect(page.locator("optgroup[label='Im Marketplace'] option")).toHaveText([OFFER_LABEL]);
    await page.getByLabel("Gerätetyp").selectOption({ label: "Simulierter Netzzähler" });
    await expect(page.getByLabel("Name")).toHaveValue("Simulierter Netzzähler");
  } finally {
    await cleanup();
    if (third.server.listening) await third.close();
  }
});
