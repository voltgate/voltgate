import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { AssetFunction, SessionList } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, login, sameOrigin } from "../helpers/session.js";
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

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/**
 * Netz, PV 8 kWp, Haus (ohne Raum), Trockner (1000 W, Keller) und Wallbox (Garage); Regelung aktiv,
 * Historie jede Minute
 */
async function plant(page: Page, core: StartedCore) {
  const api = apiOf(page, core);
  await voltgateApi(page, core.url).setHouse({
    floors: { count: 2, basement: true },
    rooms: [
      { name: "Keller", floor: "kg", icon: "box" },
      { name: "Garage", floor: "eg", icon: "car" },
    ],
  });
  const asset = async (
    device: ReturnType<typeof sim>,
    fn: AssetFunction,
    { switchable = false, room = null as string | null } = {},
  ) => (await createAsset(page, core, device, { function: fn, switchable, room })).device;
  await api.put("/api/v1/settings/system", { historyFlushInterval: 60 });
  const ids = {
    grid: await asset(sim("sim-grid", "Netz"), "grid"),
    pv: await asset(sim("sim-pv", "PV", { kwp: 8 }), "producer"),
    house: await asset(sim("sim-house", "Haus"), "consumer"),
    dryer: await asset(sim("sim-switch", "Trockner", { power: 1000 }), "consumer", {
      switchable: true,
      room: "keller",
    }),
    wallbox: await asset(sim("sim-charger", "Wallbox"), "consumer", {
      switchable: true,
      room: "garage",
    }),
  };
  await api.put("/api/v1/consumers/trockner", { settings: { nominalPower: 1000 } });
  await api.put("/api/v1/control/settings", { dryRun: false });
  return { api, ids };
}

const consumersOf = (list: SessionList) => new Set(list.sessions.map((s) => s.consumer));

test("Historie: Kurve, Tagesenergie, Verbrauch nach Raum, Sitzungen, CSV", async ({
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
  // Der Browser merkt sich die Auswahl über das Neuladen hinweg
  await page.reload();
  await expect(chip("Netz")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("day-chart")).toBeVisible();
  const pv = page.getByTestId("total-pv").locator("dd");
  await expect(pv).toContainText("kWh");
  await expect(page.getByTestId("total-autarky").locator("dd")).toContainText("%");

  // Verbrauch nach Raum: beide Räume und „Übrige“ (das Haus steht in keinem Raum)
  const rooms = page.getByTestId("rooms").locator("li");
  await expect(rooms).toHaveCount(3);
  await expect(rooms.filter({ hasText: "Garage" })).toContainText("kWh");
  await expect(rooms.filter({ hasText: "Keller" })).toContainText("kWh");
  await expect(rooms.last()).toContainText("Übrige");
  const table = page.getByTestId("sessions");
  await expect(table).toContainText("Wallbox");
  await expect(table).toContainText("Trockner");

  const download = page.waitForEvent("download");
  await page.getByTestId("sessions-csv").click();
  const file = await (await download).path();
  const csv = readFileSync(file, "utf8");
  expect(csv.split("\r\n")[0]).toMatch(/^consumer,name,start,end,duration_s,energy_kwh/);
  expect(csv).toContain("wallbox,");
  expect(csv).toContain("trockner,");

  // Sitzungsfilter per Chip
  const sessions = page.locator("view-history-sessions");
  await sessions.getByRole("button", { name: "Wallbox", exact: true }).click();
  await expect(table).toContainText("Wallbox");
  await expect(table).not.toContainText("Trockner");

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

  // Heute ist der letzte Tag: kein Weiter, nach Zurück wieder möglich
  await expect(page.getByTestId("next")).toBeDisabled();
  await page.getByTestId("previous").click();
  await expect(page.getByTestId("next")).toBeEnabled();
  await page.getByTestId("next").click();
  await expect(page.getByTestId("next")).toBeDisabled();

  // Ansicht Geräte: eine Reihe je Verbraucher, Verbrauch nach Gerät statt nach Raum
  await page.getByRole("radio", { name: "Geräte" }).click();
  await expect(chip("Wallbox")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Trockner")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("PV")).toHaveCount(0);
  const devices = page.getByTestId("devices").locator("li");
  await expect(devices.filter({ hasText: "Wallbox" })).toContainText("kWh");
  await expect(devices.filter({ hasText: "Trockner" })).toContainText("kWh");
  await expect(page.getByTestId("rooms")).toHaveCount(0);
  await page.getByRole("radio", { name: "Haus" }).click();
  await expect(chip("PV")).toHaveAttribute("aria-pressed", "true");

  // Woche: Balken statt Diagramm, kein CSV des Tages
  await page.getByRole("radio", { name: "Woche" }).click();
  await expect(page.getByTestId("energy-bars")).toBeVisible();
  await expect(dayCsv).toHaveCount(0);
  await expect(page.getByTestId("day-chart")).toHaveCount(0);
});
