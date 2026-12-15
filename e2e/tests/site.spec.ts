import type { Page } from "@playwright/test";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Knoten über das Formular des Editors anlegen */
async function addNode(page: Page, parent: string, type: string, name: string, device: string) {
  await page.locator(`[data-add=${parent}]`).click();
  const editor = page.getByTestId("node-editor");
  await editor.getByLabel("Art").selectOption({ label: type });
  await editor.getByLabel("Name").fill(name);
  await editor.getByLabel("Gerät").selectOption({ label: device });
  await editor.getByRole("button", { name: "Übernehmen" }).click();
  await expect(editor).toHaveCount(0);
}

async function gridPower(page: Page, core: StartedCore, id: string): Promise<string> {
  const detail = (await (await page.request.get(`${core.url}/api/v1/devices/${id}`)).json()) as {
    datapoints: { capability: string; key: string; value: unknown }[];
  };
  const power = detail.datapoints.find(
    (d) => d.capability === "meter.power@1" && d.key === "power",
  );
  return String(power?.value);
}

test("Anlage: Baum im Editor, Energiefluss in der Übersicht", async ({ page, core }) => {
  await login(page, core, "/login");
  await expect(page.getByTestId("no-site")).toBeVisible();
  const grid = await createDevice(page, core, "sim-grid", "Netzzähler");
  await createDevice(page, core, "sim-pv", "Dach-PV", { kwp: 8 });
  await createDevice(page, core, "sim-switch", "Trockner", { power: 2000 });

  // Editor: Netzanschluss als Wurzel, darunter Erzeuger und Verbraucher
  await page.getByRole("button", { name: "Anlage einrichten" }).click();
  await page.getByRole("button", { name: "Netzanschluss anlegen" }).click();
  const editor = page.getByTestId("node-editor");
  await editor.getByLabel("Name").fill("Netz");
  await editor.getByLabel("Gerät").selectOption({ label: "Netzzähler" });
  await editor.getByRole("button", { name: "Übernehmen" }).click();
  await addNode(page, "netz", "Erzeuger", "PV", "Dach-PV");
  await addNode(page, "netz", "Verbraucher", "Trockner", "Trockner");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status")).toHaveText("Gespeichert (Version 1).");

  // Übersicht: Netz im Energiefluss mit dem Wert des Zählers
  await page.getByRole("navigation").getByRole("link", { name: "Übersicht" }).click();
  const flow = page.locator("g[data-node=netz]");
  await expect(flow).toBeVisible();
  await expect(page.locator("g[data-node=home]")).toBeVisible();
  await expect
    .poll(async () =>
      (await flow.getAttribute("data-power")) === (await gridPower(page, core, grid)) ? "ok" : "",
    )
    .toBe("ok");
});

test("Views: Karte eines Addons, fehlende Capability, deaktivierte Seite", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const zip = addonZip("hello-worker");
  const upload = await page.request.post(`${core.url}/api/v1/addons`, {
    data: zip.buffer,
    headers: { origin: core.url, "content-type": zip.mimeType },
  });
  expect(upload.status(), await upload.text()).toBe(201);
  const enable = sameOrigin(core, { enabled: true, confirm: true });
  await page.request.put(`${core.url}/api/v1/addons/hello-worker/enabled`, enable);

  // Karte mit Wert aus den Settings; die View mit fehlender Capability erscheint nicht
  await page.reload();
  await expect(page.getByTestId("hello-greeting")).toHaveText("Hallo");
  await expect(page.locator("hello-worker-missing")).toHaveCount(0);

  // Übersicht deaktivieren: der Menüeintrag verschwindet
  const nav = page.getByRole("navigation").getByRole("link", { name: "Übersicht" });
  await expect(nav).toBeVisible();
  const disable = sameOrigin(core, { enabled: false });
  await page.request.put(`${core.url}/api/v1/addons/view-overview/enabled`, disable);
  await expect(nav).toHaveCount(0);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Anlage" })).toBeVisible();
});
