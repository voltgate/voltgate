// Inbox „Gefunden im Netzwerk“: erkannte Geräte (Shelly) und Vorschläge für Addons aus dem
// Marketplace bzw. installierte, inaktive Addons (hello-worker mit `_hello._tcp`)
import type { Locator, Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeShelly, type FakeShelly } from "../../addons/shelly/test/fake-shelly.js";
import { addonZip } from "../helpers/addon-zip.js";
import { startCatalogCore } from "../helpers/catalog-core.js";
import { builtAddonZip } from "../helpers/fake-catalog.mjs";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

// Treffer der Discovery kommen aus dieser Datei (`--mdns-file`), der Core liest sie bei jeder Suche
const MDNS_FILE = join(mkdtempSync(join(tmpdir(), "voltgate-e2e-mdns-")), "mdns.json");
writeFileSync(MDNS_FILE, JSON.stringify({ services: [] }));

/** Sonniger Junitag, 11 Uhr Ortszeit; 1 s echte Zeit = 1 min Core-Zeit */
const START = new Date(2026, 5, 21, 11, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "60", "--start-time", START, "--mdns-file", MDNS_FILE] });

let fake: FakeShelly | undefined;

test.afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

function announce(shelly: FakeShelly): void {
  const service = {
    name: shelly.id,
    type: "_shelly._tcp",
    host: `${shelly.id}.local`,
    addresses: [shelly.host],
    port: shelly.port,
    txt: { gen: "2", app: "PlugSG3" },
  };
  writeFileSync(MDNS_FILE, JSON.stringify({ services: [service] }));
}

/** Netz, PV (8 kWp) und Haus aus dem Simulator, dazu die Shelly-Steckdose als Verbraucher */
async function plant(page: Page, core: StartedCore, shelly: string): Promise<void> {
  const grid = await createDevice(page, core, "sim-grid", "Netzzähler");
  const pv = await createDevice(page, core, "sim-pv", "Dach", { kwp: 8 });
  const house = await createDevice(page, core, "sim-house", "Hauslast");
  const node = (id: string, type: string, device: string, capability: string) => ({
    ...{ id, type, name: id, parent: type === "grid" ? null : "netz" },
    ...{ device, capability, settings: {} },
  });
  const nodes = [
    node("netz", "grid", grid, "meter.power@1"),
    node("pv", "producer", pv, "meter.power@1"),
    node("haus", "consumer", house, "meter.power@1"),
    node("heizstab", "consumer", shelly, "switch@1"),
  ];
  const put = async (path: string, data: object) => {
    const response = await page.request.put(`${core.url}${path}`, sameOrigin(core, data));
    expect(response.ok(), await response.text()).toBe(true);
  };
  await put("/api/v1/site", { version: 0, nodes });
  await put("/api/v1/consumers/heizstab", { settings: { nominalPower: 1500 } });
  await put("/api/v1/control/settings", { dryRun: false });
}

test("Discovery: Shelly aus der Inbox hinzufügen, die Regelung schaltet ihn", async ({
  page,
  core,
}) => {
  fake = await startFakeShelly({ gen: 2, load: 1500 });
  announce(fake);
  await login(page, core);

  // Suchen: der Treffer kommt aus der mDNS-Datei, das Shelly-Addon erkennt ihn über GET /shelly
  const inbox = page.locator("voltgate-device-inbox");
  await inbox.getByRole("button", { name: "Suchen" }).click();
  const entry = inbox.locator("li[data-entry]");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("Fake Plug");
  await expect(entry).toContainText("Shelly-Schalter");
  await expect(entry).toContainText("S3PL-00112EU · 2 · 1.4.4");

  // Hinzufügen öffnet den Dialog vorausgefüllt
  await entry.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Fake Plug");
  await page.getByLabel("Name").fill("Heizstab");
  await page.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(page.getByTestId("test-result")).toHaveText(
    "Shelly PlugSG3 erreicht, Gen 2, Firmware 1.4.4",
  );
  await page.getByRole("button", { name: "Speichern" }).click();
  const power = page.locator("[data-capability='meter.power@1'] [data-key=power] voltgate-value");
  await expect(power).toBeVisible();

  // Das angelegte Gerät verschwindet aus der Inbox
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(inbox.getByText("Keine neuen Geräte gefunden.")).toBeVisible();

  // Als Verbraucher in der Anlage: bei Überschuss schaltet die Regelung die Steckdose ein
  const devices = (await (await page.request.get(`${core.url}/api/v1/devices`)).json()) as {
    devices: { id: string; addon: string }[];
  };
  const shelly = devices.devices.find((device) => device.addon === "shelly");
  expect(shelly?.id).toBe("heizstab");
  await plant(page, core, "heizstab");
  await expect.poll(() => fake?.state.on, { timeout: 20_000 }).toBe(true);
  expect(fake.state.requests).toContain("Switch.Set");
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
