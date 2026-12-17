import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { SessionList, SiteNode } from "@voltgate/sdk/schema";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag ab 6 Uhr Ortszeit; Zeitraffer 600: 1 s echte Zeit = 10 min, ein Tag = 144 s */
const START = new Date(2026, 5, 21, 6, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "600", "--start-time", START] });

function apiOf(page: Page, core: StartedCore) {
  const url = (path: string) => `${core.url}${path}`;
  const send = async (method: "put" | "post", path: string, data: object) => {
    const response = await page.request[method](url(path), sameOrigin(core, data));
    expect(response.ok(), await response.text()).toBe(true);
  };
  return {
    put: (path: string, data: object) => send("put", path, data),
    post: (path: string, data: object) => send("post", path, data),
    get: async <T>(path: string) => (await (await page.request.get(url(path))).json()) as T,
  };
}

const node = (id: string, type: SiteNode["type"], device: string, capability: string) => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "netz", device, capability },
  settings: {},
});

/** Netz, PV 8 kWp, Haus, Trockner (1000 W) und Wallbox; Regelung aktiv, Historie jede Minute */
async function plant(page: Page, core: StartedCore) {
  const api = apiOf(page, core);
  const ids = {
    grid: await createDevice(page, core, "sim-grid", "Netzzähler"),
    pv: await createDevice(page, core, "sim-pv", "Dach", { kwp: 8 }),
    house: await createDevice(page, core, "sim-house", "Hauslast"),
    dryer: await createDevice(page, core, "sim-switch", "Trockner", { power: 1000 }),
    wallbox: await createDevice(page, core, "sim-charger", "Wallbox"),
  };
  await api.put("/api/v1/settings/system", { historyFlushInterval: 60 });
  await api.put("/api/v1/site", {
    version: 0,
    nodes: [
      node("netz", "grid", ids.grid, "meter.power@1"),
      node("pv", "producer", ids.pv, "meter.power@1"),
      node("haus", "consumer", ids.house, "meter.power@1"),
      node("trockner", "consumer", ids.dryer, "switch@1"),
      node("wallbox", "consumer", ids.wallbox, "charger@1"),
    ],
  });
  await api.put("/api/v1/consumers/trockner", { settings: { nominalPower: 1000 } });
  await api.put("/api/v1/control/settings", { dryRun: false });
  return { api, ids };
}

const consumersOf = (list: SessionList) => new Set(list.sessions.map((s) => s.consumer));

test("Historie: Kurve, Tagesenergie, Sitzungen von Wallbox und Steckdose, CSV", async ({
  page,
  core,
}) => {
  test.setTimeout(200_000);
  await login(page, core);
  const { api, ids } = await plant(page, core);

  // Bis zum Nachmittag laufen Trockner und Wallbox mit Überschuss
  await expect
    .poll(async () => consumersOf(await api.get<SessionList>("/api/v1/history/sessions")), {
      timeout: 120_000,
      intervals: [2_000],
    })
    .toEqual(new Set(["trockner", "wallbox"]));
  // Abstecken beendet die Sitzung der Wallbox
  await api.post(`/api/v1/addons/simulator/routes/charger/${ids.wallbox}`, { connected: false });
  await expect
    .poll(async () => {
      const list = await api.get<SessionList>("/api/v1/history/sessions?consumer=wallbox");
      return list.sessions[0]?.end ?? null;
    })
    .not.toBeNull();
  // Am Abend fehlt der Überschuss: der Trockner schaltet aus, seine Sitzung endet
  await expect
    .poll(
      async () => {
        const list = await api.get<SessionList>("/api/v1/history/sessions?consumer=trockner");
        return list.sessions.every((s) => s.end !== null);
      },
      { timeout: 150_000, intervals: [2_000] },
    )
    .toBe(true);
  // Auch im Zeitraffer hält der Watchdog die Addons nicht für hängend
  expect(core.logs.join("")).not.toMatch(/unresponsive|not ready within/);

  await page.goto(`${core.url}/#/history`);
  await expect(page.getByTestId("day-chart")).toBeVisible();
  // Reihen-Chips: PV, Verbrauch und Batterie % an, Netz aus; ein Klick blendet Netz ein
  const day = page.locator("view-history-day");
  const chip = (name: string) => day.getByRole("button", { name, exact: true });
  await expect(chip("PV")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Verbrauch")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Netz")).toHaveAttribute("aria-pressed", "false");
  await chip("Netz").click();
  await expect(chip("Netz")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("day-chart")).toBeVisible();
  const pv = page.getByTestId("total-pv").locator("dd");
  await expect(pv).toContainText("kWh");
  await expect(page.getByTestId("total-autarky").locator("dd")).toContainText("%");
  const table = page.getByTestId("sessions");
  await expect(table).toContainText("wallbox");
  await expect(table).toContainText("trockner");

  const download = page.waitForEvent("download");
  await page.getByTestId("sessions-csv").click();
  const file = await (await download).path();
  const csv = readFileSync(file, "utf8");
  expect(csv.split("\r\n")[0]).toMatch(/^consumer,name,start,end,duration_s,energy_kwh/);
  expect(csv).toContain("wallbox,");
  expect(csv).toContain("trockner,");

  // Sitzungsfilter per Chip
  const sessions = page.locator("view-history-sessions");
  await sessions.getByRole("button", { name: "wallbox", exact: true }).click();
  await expect(table).toContainText("wallbox");
  await expect(table).not.toContainText("trockner");

  // CSV des ganzen Tages: Link im Seitenkopf, Minutenwerte aller Reihen
  const dayCsv = page.getByRole("link", { name: "Ganzen Tag als CSV" });
  const href = await dayCsv.getAttribute("href");
  expect(href).toContain("/api/v1/history/series.csv?");
  const response = await page.request.get(`${core.url}${href}`);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["content-disposition"]).toMatch(
    /voltgate-series-\d{4}-\d{2}-\d{2}\.csv/,
  );
  const lines = (await response.text()).split("\r\n");
  expect(lines[0]).toMatch(/^time,pv\.power,grid\.power,battery\.power,battery\.soc,home\.power,/);
  expect(lines.length).toBeGreaterThan(10);

  // Woche: Balken statt Diagramm, kein CSV des Tages
  await page.getByRole("radio", { name: "Woche" }).click();
  await expect(page.getByTestId("energy-bars")).toBeVisible();
  await expect(dayCsv).toHaveCount(0);
  await expect(page.getByTestId("day-chart")).toHaveCount(0);
});
