import type { SessionList, SiteNode } from "@voltgate/sdk/schema";
import { resolve } from "node:path";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";

const FIXTURE = resolve(import.meta.dirname, "../../addons/evcc-import/test/fixtures/evcc.db");
/** Zwei Tage nach den Daten der Fixture (2026-03-01 und -02), Mittag in Berlin */
test.use({ coreArgs: ["--start-time", "2026-03-04T11:00:00.000Z"] });

const node = (id: string, name: string, type: SiteNode["type"], device: string, cap: string) => ({
  ...{ id, name, type, parent: type === "grid" ? null : "netz", device, capability: cap },
  settings: {},
});

test("evcc-Import: Fixture hochladen, Zuordnung bestätigen, importieren, in der Historie sehen", async ({
  page,
  core,
}) => {
  await login(page, core, "/settings/addons");
  const put = (path: string, data: object) =>
    page.request.put(`${core.url}${path}`, sameOrigin(core, data));
  const ids = {
    grid: await createDevice(page, core, "sim-grid", "Netzzähler"),
    garage: await createDevice(page, core, "sim-charger", "Wallbox"),
    heater: await createDevice(page, core, "sim-switch", "Heizstab", { power: 2000 }),
  };
  await put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  const site = await put("/api/v1/site", {
    version: 0,
    nodes: [
      node("netz", "Netz", "grid", ids.grid, "meter.power@1"),
      node("garage", "Garage", "consumer", ids.garage, "charger@1"),
      node("heizstab", "Heizstab", "consumer", ids.heater, "switch@1"),
    ],
  });
  expect(site.ok(), await site.text()).toBe(true);

  // Installieren und aktivieren: beide Berechtigungen werden bestätigt
  await page.getByLabel("ZIP-Datei").setInputFiles(addonZip("evcc-import"));
  await page.getByLabel("Ich habe verstanden, dass dieses Addon nicht geprüft ist.").check();
  await page.getByRole("button", { name: "Installieren" }).click();
  const item = page.locator("li[data-addon=evcc-import]");
  await item.getByRole("switch", { name: "Aktiv" }).check();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("permissions")).toContainText("Schreibt in die Historie");
  await expect(dialog.getByTestId("permissions")).toContainText("Nimmt Dateien bis 2048 MB an");
  await dialog.getByRole("button", { name: "Aktivieren" }).click();
  await expect(item.getByTestId("state")).toHaveText("Läuft");

  // Seite: Anleitung, Upload, Zuordnung nach Namen
  await page.getByRole("link", { name: "evcc-Import" }).click();
  await expect(page.getByText("scp pi:/var/lib/evcc/evcc.db .")).toBeVisible();
  await page.getByLabel("evcc.db auswählen").setInputFiles(FIXTURE);
  await expect(page.getByTestId("mapping-row")).toHaveCount(8);
  await expect(page.getByRole("combobox", { name: /^Garage(?! Dach)/ })).toHaveValue("garage");
  await expect(page.getByRole("combobox", { name: /^Heizstab/ })).toHaveValue("heizstab");
  await expect(page.getByRole("combobox", { name: /^Carport/ })).toHaveValue("");

  // Vorschau und Import
  await page.getByRole("button", { name: "Vorschau" }).click();
  await expect(page.getByTestId("preview-sessions")).toHaveText("2 Ladevorgänge mit 17 kWh");
  await page.getByRole("button", { name: "Importieren" }).click();
  const report = page.getByTestId("import-report");
  await expect(report).toContainText("Viertelstunden: 96 übernommen, 0 schon vorhanden");
  await expect(report).toContainText("Ladevorgänge: 2 übernommen");

  const sessions = await page.request.get(`${core.url}/api/v1/history/sessions?consumer=garage`);
  const list = (await sessions.json()) as SessionList;
  expect(list.sessions.map((s) => s.energy).sort()).toEqual([11_000, 6000]);

  // Historie: der 2. März zeigt Energie und die Ladevorgänge der Garage
  await page.getByRole("button", { name: "Zur Historie" }).click();
  await page.getByTestId("previous").click();
  await page.getByTestId("previous").click();
  await expect(page.getByTestId("period-title")).toContainText("2. März 2026");
  await expect(page.getByTestId("total-pv").locator("dd")).toHaveText(/^6(,0+)?\s*kWh$/);
  await expect(page.getByTestId("sessions")).toContainText("Garage");
});
