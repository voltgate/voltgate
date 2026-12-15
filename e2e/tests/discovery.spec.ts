import type { Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeShelly, type FakeShelly } from "../../addons/shelly/test/fake-shelly.js";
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
