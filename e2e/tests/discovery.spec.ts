// Banner über der Geräteliste und „Gefunden im Netzwerk“ in Schritt 1 von „Gerät hinzufügen“:
// erkannte Geräte (Fund → Schritt 2 vorbelegt → Schritt 3) und Vorschläge für Addons aus dem
// Marketplace bzw. installierte, inaktive Addons (hello-worker mit `_hello._tcp`). Geräte-Addons wie
// Shelly testet das Repo voltgate-addons.
import type { Page } from "@playwright/test";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addDialog, continueToPlace } from "../helpers/add-device.js";
import { addonZip } from "../helpers/addon-zip.js";
import { startCatalogCore } from "../helpers/catalog-core.js";
import { builtAddonZip } from "../helpers/fake-catalog.mjs";
import { expect, test } from "../helpers/fixtures.js";
import { login } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag, 11 Uhr Ortszeit; 1 s echte Zeit = 1 min Core-Zeit */
const START = new Date(2026, 5, 21, 11, 0).toISOString();
test.use({
  coreArgs: ["--time-scale", "60", "--start-time", START, "--mdns-file", helloMdnsFile()],
});

/** hello-worker hochladen und aktivieren (Upload-Berechtigung bestätigt) */
async function installHello(page: Page, core: StartedCore): Promise<void> {
  const zip = addonZip("hello-worker");
  const upload = await page.request.post(`${core.url}/api/v1/addons`, {
    data: zip.buffer,
    headers: { origin: core.url, "content-type": zip.mimeType },
  });
  expect(upload.status(), await upload.text()).toBe(201);
  const api = voltgateApi(page, core.url);
  await api.put("/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
  // Hochgeladen über die API: die Seite lädt die Texte des Addons erst neu
  await page.reload();
}

/** Netz, PV (8 kWp) und Haus aus dem Simulator; der Heizstab mit Nennleistung */
async function plant(page: Page, core: StartedCore): Promise<void> {
  const api = voltgateApi(page, core.url);
  const sim = (type: string, name: string, config = {}) => ({ type, name, config });
  await api.createAsset({ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" });
  await api.createAsset({
    device: sim("sim-pv", "Dach", { kwp: 8 }),
    function: "producer",
    name: "PV",
  });
  await api.createAsset({
    device: sim("sim-house", "Hauslast"),
    function: "consumer",
    name: "Haus",
  });
  await api.put("/api/v1/consumers/heizstab", { settings: { nominalPower: 1500 } });
  await api.put("/api/v1/control/settings", { dryRun: false });
}

test("Discovery: erkanntes Gerät in drei Schritten hinzufügen, die Regelung schaltet es", async ({
  page,
  core,
}) => {
  await login(page, core);
  await installHello(page, core);

  // Banner über der Liste: nach dem Aktivieren sucht der Core selbst, der Treffer kommt aus der
  // mDNS-Datei, hello-worker erkennt ihn über `discover.identify`
  const banner = page.getByTestId("discovery-banner");
  await expect(banner).toContainText("1 neues Gerät im Netzwerk: hallo-flur");
  await banner.getByRole("link", { name: "Hinzufügen" }).click();
  await expect(page).toHaveURL(/#\/devices\/new$/);
  const entry = addDialog(page).getByTestId("found").locator("[data-entry]");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("hallo-flur");
  await expect(entry).toContainText("127.0.0.1 · Addon Hallo Worker");

  // Hinzufügen belegt Schritt 2 vor; Schritt 3 legt einen schaltbaren Verbraucher an
  await entry.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("hallo-flur");
  await page.getByLabel("Name").fill("Heizstab");
  const form = await continueToPlace(page);
  await expect(form.getByTestId("connection-head")).toContainText("Heizstab · 127.0.0.1");
  await form.getByRole("switch", { name: "Schalten erlauben" }).click();
  await form.getByRole("button", { name: "Gerät anlegen" }).click();
  await expect(page).toHaveURL(/#\/devices\/heizstab$/);
  await page.getByRole("link", { name: "Geräte" }).first().click();
  await expect(page.locator("[data-asset=heizstab]")).toBeVisible();
  await expect(banner).toHaveCount(0);

  // Als Verbraucher in der Anlage: bei Überschuss schaltet die Regelung den Schalter ein
  const api = voltgateApi(page, core.url);
  const { devices } = await api.get<{ devices: { id: string; addon: string }[] }>(
    "/api/v1/devices",
  );
  expect(devices.find((d) => d.addon === "hello-worker")?.id).toBe("heizstab");
  await plant(page, core);
  const on = async () =>
    (await api.get<{ consumer: { on: boolean | null } }>("/api/v1/consumers/heizstab")).consumer.on;
  await expect.poll(on, { timeout: 20_000 }).toBe(true);
});

/** Eigene mDNS-Datei mit einem Hallo-Schalter auf 127.0.0.1 (`_hello._tcp`, TXT `kind=switch`) */
function helloMdnsFile(): string {
  const file = join(mkdtempSync(join(tmpdir(), "voltgate-e2e-mdns-")), "mdns.json");
  const service = {
    ...{ name: "hallo-flur", type: "_hello._tcp", host: "hallo-flur.local" },
    ...{ addresses: ["127.0.0.1"], port: 8080, txt: { kind: "switch" } },
  };
  writeFileSync(file, JSON.stringify({ services: [service] }));
  return file;
}

/** Schritt 2 aus dem erkannten Eintrag vorbelegt: weiter, als Verbraucher anlegen */
async function saveRecognized(page: Page): Promise<void> {
  const connection = addDialog(page).getByTestId("connection-form");
  await expect(connection).toContainText("Hallo-Schalter");
  await expect(page.getByLabel("Name")).toHaveValue("hallo-flur");
  await expect(page.getByLabel("Host")).toHaveValue("127.0.0.1");
  const form = await continueToPlace(page);
  await form.getByRole("button", { name: "Gerät anlegen" }).click();
  await expect(page).toHaveURL(/#\/devices\/hallo-flur$/);
  await page.getByRole("link", { name: "Geräte" }).first().click();
  await expect(page.locator("[data-asset=hallo-flur]")).toBeVisible();
  await expect(page.getByTestId("discovery-banner")).toHaveCount(0);
}

test("Vorschlag: Addon aus dem Marketplace installieren, dann das Gerät anlegen", async ({
  page,
}) => {
  const { core, cleanup } = await startCatalogCore({
    releases: [{ zipBytes: builtAddonZip("hello-worker") }],
    args: ["--mdns-file", helloMdnsFile()],
  });
  try {
    await login(page, core, "/devices/new");
    // Ohne „Suchen“: nach dem Laden des Katalogs sucht der Core selbst neu
    const found = addDialog(page).getByTestId("found");
    const suggestion = found.locator("[data-suggestion]");
    await expect(suggestion).toHaveCount(1);
    await expect(suggestion).toContainText("hallo-flur");
    await expect(suggestion).toContainText("127.0.0.1");
    await expect(suggestion).toContainText(
      "braucht Addon „Hallo Worker“ · Marketplace · Offiziell",
    );
    await expect(found.locator("[data-entry]")).toHaveCount(0);

    await suggestion.getByRole("button", { name: "Addon installieren" }).click();
    // Der Installationsdialog liegt über dem Dialog „Gerät hinzufügen“
    const dialog = page.getByRole("dialog", { name: "Hallo Worker installieren" });
    await expect(dialog).toContainText("Nimmt Dateien bis 1 MB an");
    await dialog.getByRole("button", { name: "Installieren" }).click();
    await saveRecognized(page);
  } finally {
    await cleanup();
  }
});

test("Vorschlag: installiertes, inaktives Addon aktivieren, dann das Gerät anlegen", async ({
  page,
}) => {
  const { core, cleanup } = await startCatalogCore({
    releases: [],
    args: ["--mdns-file", helloMdnsFile()],
  });
  try {
    await login(page, core, "/devices/new");
    const zip = addonZip("hello-worker");
    const upload = await page.request.post(`${core.url}/api/v1/addons`, {
      data: zip.buffer,
      headers: { origin: core.url, "content-type": zip.mimeType },
    });
    expect(upload.status(), await upload.text()).toBe(201);
    // Hochgeladen über die API: die Seite lädt die Texte des Addons erst neu
    await page.reload();

    const found = addDialog(page).getByTestId("found");
    await found.getByRole("button", { name: "Suchen" }).click();
    const suggestion = found.locator("[data-suggestion]");
    await expect(suggestion).toContainText("braucht Addon „Hallo Worker“ · installiert, inaktiv");
    await suggestion.getByRole("button", { name: "Addon aktivieren" }).click();

    // Hochgeladen (Stufe lokal): die Upload-Berechtigung bestätigen
    await expect(page.getByTestId("permissions")).toContainText("Nimmt Dateien bis 1 MB an");
    await page.getByTestId("confirm").getByRole("button", { name: "Aktivieren" }).click();
    await saveRecognized(page);
  } finally {
    await cleanup();
  }
});
