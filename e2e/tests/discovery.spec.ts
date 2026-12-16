// Inbox „Gefunden im Netzwerk“: erkannte Geräte und Vorschläge für Addons aus dem Marketplace bzw.
// installierte, inaktive Addons (hello-worker mit `_hello._tcp`). Geräte-Addons wie Shelly testet
// das Repo voltgate-addons.
import type { Locator, Page } from "@playwright/test";
import { siteNode, voltgateApi } from "@voltgate/sdk/testing/playwright";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

/** Netz, PV (8 kWp) und Haus aus dem Simulator, dazu der Hallo-Schalter als Verbraucher */
async function plant(page: Page, core: StartedCore, device: string): Promise<void> {
  const api = voltgateApi(page, core.url);
  const grid = await api.createDevice({ type: "sim-grid", name: "Netzzähler" });
  const pv = await api.createDevice({ type: "sim-pv", name: "Dach", config: { kwp: 8 } });
  const house = await api.createDevice({ type: "sim-house", name: "Hauslast" });
  await api.setSite([
    siteNode("netz", "grid", grid, "meter.power@1"),
    siteNode("pv", "producer", pv, "meter.power@1"),
    siteNode("haus", "consumer", house, "meter.power@1"),
    siteNode("heizstab", "consumer", device, "switch@1"),
  ]);
  await api.put("/api/v1/consumers/heizstab", { settings: { nominalPower: 1500 } });
  await api.put("/api/v1/control/settings", { dryRun: false });
}

test("Discovery: erkanntes Gerät aus der Inbox hinzufügen, die Regelung schaltet es", async ({
  page,
  core,
}) => {
  await login(page, core);
  await installHello(page, core);

  // Suchen: der Treffer kommt aus der mDNS-Datei, hello-worker erkennt ihn über `discover.identify`
  const inbox = page.locator("voltgate-device-inbox");
  await inbox.getByRole("button", { name: "Suchen" }).click();
  const entry = inbox.locator("li[data-entry]");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("hallo-flur");
  await expect(entry).toContainText("Hallo-Schalter");

  // Hinzufügen öffnet den Dialog vorausgefüllt; danach ist die Inbox leer
  await entry.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("hallo-flur");
  await page.getByLabel("Name").fill("Heizstab");
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(page.locator("li[data-device]")).toContainText("Heizstab");
  await expect(inbox.getByText("Keine neuen Geräte gefunden.")).toBeVisible();

  // Als Verbraucher in der Anlage: bei Überschuss schaltet die Regelung den Schalter ein
  const api = voltgateApi(page, core.url);
  const { devices } = await api.get<{ devices: { id: string; addon: string }[] }>(
    "/api/v1/devices",
  );
  const device = devices.find((d) => d.addon === "hello-worker")?.id;
  expect(device).toBe("heizstab");
  await plant(page, core, "heizstab");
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

/** Vorausgefüllter Dialog aus dem erkannten Eintrag: speichern, danach ist die Inbox leer */
async function saveRecognized(page: Page, inbox: Locator): Promise<void> {
  await expect(page.locator("select[name=type] option:checked")).toHaveText("Hallo-Schalter");
  await expect(page.getByLabel("Name")).toHaveValue("hallo-flur");
  await expect(page.getByLabel("Host")).toHaveValue("127.0.0.1");
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(page.locator("li[data-device]")).toContainText("hallo-flur");
  await expect(inbox.getByText("Keine neuen Geräte gefunden.")).toBeVisible();
}

test("Vorschlag: Addon aus dem Marketplace installieren, dann das Gerät anlegen", async ({
  page,
}) => {
  const { core, cleanup } = await startCatalogCore({
    releases: [{ zipBytes: builtAddonZip("hello-worker") }],
    args: ["--mdns-file", helloMdnsFile()],
  });
  try {
    await login(page, core);
    // Ohne „Suchen“: nach dem Laden des Katalogs sucht der Core selbst neu
    const inbox = page.locator("voltgate-device-inbox");
    const suggestion = inbox.locator("li[data-suggestion]");
    await expect(suggestion).toHaveCount(1);
    await expect(suggestion).toContainText("hallo-flur");
    await expect(suggestion).toContainText("127.0.0.1");
    await expect(suggestion).toContainText(
      "braucht Addon „Hallo Worker“ · Marketplace · Offiziell",
    );
    await expect(inbox.locator("li[data-entry]")).toHaveCount(0);

    await suggestion.getByRole("button", { name: "Addon installieren" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("plan")).toContainText("Nimmt Dateien bis 1 MB an");
    await dialog.getByRole("button", { name: "Installieren" }).click();
    await saveRecognized(page, inbox);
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
    await login(page, core);
    const zip = addonZip("hello-worker");
    const upload = await page.request.post(`${core.url}/api/v1/addons`, {
      data: zip.buffer,
      headers: { origin: core.url, "content-type": zip.mimeType },
    });
    expect(upload.status(), await upload.text()).toBe(201);
    // Hochgeladen über die API: die Seite lädt die Texte des Addons erst neu
    await page.reload();

    const inbox = page.locator("voltgate-device-inbox");
    await inbox.getByRole("button", { name: "Suchen" }).click();
    const suggestion = inbox.locator("li[data-suggestion]");
    await expect(suggestion).toContainText("braucht Addon „Hallo Worker“ · installiert, inaktiv");
    await suggestion.getByRole("button", { name: "Addon aktivieren" }).click();

    // Hochgeladen (Stufe lokal): die Upload-Berechtigung bestätigen
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("permissions")).toContainText("Nimmt Dateien bis 1 MB an");
    await dialog.getByRole("button", { name: "Aktivieren" }).click();
    await saveRecognized(page, inbox);
  } finally {
    await cleanup();
  }
});
