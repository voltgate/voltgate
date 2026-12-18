import type { Page } from "@playwright/test";
import type { Site } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

async function gridPower(page: Page, core: StartedCore, id: string): Promise<string> {
  const detail = (await (await page.request.get(`${core.url}/api/v1/devices/${id}`)).json()) as {
    datapoints: { capability: string; key: string; value: unknown }[];
  };
  const power = detail.datapoints.find(
    (d) => d.capability === "meter.power@1" && d.key === "power",
  );
  return String(Math.round(Number(power?.value)));
}

test("Anlage: Baum aus Geräten und Kreisen, Energiefluss in der Übersicht", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  await expect(page.getByTestId("no-site")).toBeVisible();
  const api = voltgateApi(page, core.url);
  const sim = (type: string, name: string, config = {}) => ({ type, name, config });
  const grid = await api.createAsset({
    ...{ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" },
  });
  await api.setHouse({
    grid: { maxCurrent: 35 },
    circuits: [{ name: "Garage", parent: null, maxCurrent: null, maxPower: 11000, meter: null }],
  });
  await api.createAsset({
    device: sim("sim-pv", "Dach-PV", { kwp: 8 }),
    function: "producer",
    name: "PV",
  });
  await api.createAsset({
    ...{ device: sim("sim-switch", "Trockner", { power: 2000 }), function: "consumer" },
    ...{ name: "Trockner", circuit: "garage", switchable: true },
  });

  // Abgeleiteter Baum: Netz mit Grenzen als Wurzel, Kreis und Geräte darunter
  const site = await api.get<Site>("/api/v1/site");
  expect(site.nodes.map((n) => [n.id, n.type, n.parent, n.capability ?? null])).toEqual([
    ["netz", "grid", null, "meter.power@1"],
    ["garage", "circuit", "netz", null],
    ["pv", "producer", "netz", "meter.power@1"],
    ["trockner", "consumer", "garage", "switch@1"],
  ]);
  expect(site.nodes[0]?.settings).toEqual({ maxCurrent: 35 });
  const put = await page.request.put(`${core.url}/api/v1/site`, sameOrigin(core, site));
  expect(put.status()).toBe(404);

  // Übersicht: Netz im Energiefluss mit dem Wert des Zählers
  const flow = page.locator("g[data-node=grid]");
  await expect(flow).toBeVisible();
  await expect(page.locator("g[data-node=consumption]")).toBeVisible();
  await expect
    .poll(async () =>
      (await flow.getAttribute("data-power")) === (await gridPower(page, core, grid.device))
        ? "ok"
        : "",
    )
    .toBe("ok");
});

test("Views: Karte eines Addons, fehlende Capability", async ({ page, core }) => {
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
});
