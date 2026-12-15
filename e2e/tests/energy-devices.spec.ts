import type { Page } from "@playwright/test";
import { startFakeGoe, type FakeGoe } from "../../addons/goe/test/fake-goe.js";
import { startFakeEss, type FakeEss } from "../../addons/lg-ess/test/fake-lg-ess.js";
import {
  startFakeBridge,
  startFakeTibber,
  type FakeBridge,
  type FakePrice,
  type FakeTibber,
} from "../../addons/tibber/test/fake-tibber.js";
import { expect, test } from "../helpers/fixtures.js";
import { login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag, 11 Uhr Ortszeit; 1 s echte Zeit = 1 min Core-Zeit */
const START = new Date(2026, 5, 21, 11, 0);
test.use({ coreArgs: ["--time-scale", "60", "--start-time", START.toISOString()] });

/** Hausverbrauch ohne Wallbox in W */
const HOUSE = 1500;
const QUARTER = 900_000;

interface Fakes {
  goe: FakeGoe;
  ess: FakeEss;
  bridge: FakeBridge;
  tibber: FakeTibber;
}

let fakes: Fakes | undefined;

test.afterEach(async () => {
  if (!fakes) return;
  await Promise.all(Object.values(fakes).map((fake: { close(): Promise<void> }) => fake.close()));
  fakes = undefined;
});

/** Preise für heute und morgen ab Mitternacht (Ortszeit) des Testtags */
function prices(): { today: FakePrice[]; tomorrow: FakePrice[] } {
  const midnight = new Date(START.getFullYear(), START.getMonth(), START.getDate()).getTime();
  const slot = (i: number): FakePrice => ({
    total: 0.2 + (i % 96) / 1000,
    startsAt: new Date(midnight + i * QUARTER).toISOString(),
    currency: "EUR",
  });
  return {
    today: Array.from({ length: 96 }, (_, i) => slot(i)),
    tomorrow: Array.from({ length: 96 }, (_, i) => slot(96 + i)),
  };
}

/** Netz am Pulse = Haus + Wallbox − PV − Entladen (positiv = Bezug); folgt den anderen Fakes */
async function startFakes(): Promise<Fakes> {
  const goe = await startFakeGoe();
  const ess = await startFakeEss({ model: "home-8-10" });
  ess.state.battery = 0;
  const bridge = await startFakeBridge();
  Object.defineProperty(bridge.state, "power", {
    get: () => HOUSE + goe.power() - ess.state.pv - ess.state.battery,
  });
  const tibber = await startFakeTibber(prices());
  return { goe, ess, bridge, tibber };
}

async function addDevice(
  page: Page,
  core: StartedCore,
  device: { addon: string; type: string; name: string; config: object },
): Promise<string> {
  const response = await page.request.post(`${core.url}/api/v1/devices`, sameOrigin(core, device));
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function plant(page: Page, core: StartedCore, f: Fakes): Promise<void> {
  const at = (fake: { host: string; port: number }) => ({ host: fake.host, port: fake.port });
  const ess = { ...at(f.ess), password: f.ess.password };
  const ids = {
    grid: await addDevice(page, core, {
      ...{ addon: "tibber", type: "tibber-pulse-local", name: "Pulse" },
      config: { ...at(f.bridge), password: f.bridge.state.password },
    }),
    ess: await addDevice(page, core, {
      ...{ addon: "lg-ess", type: "lg-ess-home-8-10", name: "LG ESS" },
      config: ess,
    }),
    goe: await addDevice(page, core, {
      ...{ addon: "goe", type: "goe-charger", name: "go-e" },
      config: at(f.goe),
    }),
  };
  await addDevice(page, core, {
    ...{ addon: "tibber", type: "tibber-tariff", name: "Tarif" },
    config: { token: f.tibber.state.token, apiUrl: f.tibber.url },
  });
  const node = (id: string, type: string, device: string, capability: string) => ({
    ...{ id, type, name: id, parent: type === "grid" ? null : "netz" },
    ...{ device, capability, settings: {} },
  });
  const nodes = [
    node("netz", "grid", ids.grid, "meter.power@1"),
    node("pv", "producer", ids.ess, "meter.power@1"),
    node("speicher", "storage", ids.ess, "battery@1"),
    node("wallbox", "consumer", ids.goe, "charger@1"),
  ];
  const put = async (path: string, data: object) => {
    const response = await page.request.put(`${core.url}${path}`, sameOrigin(core, data));
    expect(response.ok(), await response.text()).toBe(true);
  };
  await put("/api/v1/site", { version: 0, nodes });
  await put("/api/v1/control/settings", { dryRun: false });
}

test("Energiegeräte: go-e, LG ESS und Tibber Pulse lokal ergeben eine geschlossene Bilanz", async ({
  page,
  core,
}) => {
  fakes = await startFakes();
  const { goe, ess, bridge } = fakes;
  await login(page, core, "/login");
  goe.plugIn();
  await plant(page, core, fakes);

  // Die Regelung schaltet bei 2,5 kW Überschuss auf eine Phase und gibt Strom frei
  await expect.poll(() => goe.state.psm, { timeout: 30_000 }).toBe(1);
  await expect.poll(() => goe.state.frc, { timeout: 15_000 }).toBe(2);
  expect(goe.state.amp).toBeGreaterThanOrEqual(6);
  expect(goe.state.amp).toBeLessThanOrEqual(11);
  expect(goe.power()).toBeGreaterThan(0);

  // Übersicht: Netz vom Pulse, PV vom ESS, Wallbox; das Haus ergibt sich als Rest
  await page.getByRole("navigation").getByRole("link", { name: "Übersicht" }).click();
  const home = page.locator("g[data-node=home]");
  await expect(home).toBeVisible();
  await expect
    .poll(async () => Math.abs(Number(await home.getAttribute("data-power")) - HOUSE), {
      timeout: 15_000,
    })
    .toBeLessThan(50);
  const grid = page.locator("g[data-node=netz]");
  await expect
    .poll(async () => Number(await grid.getAttribute("data-power")) === bridge.state.power)
    .toBe(true);
  expect(ess.state.logins).toBe(1);

  // Die Preiskarte von Tibber zeigt heute und morgen, der aktuelle Preis ist hervorgehoben
  const card = page.locator("tibber-prices");
  await expect(card.getByText("Strompreis")).toBeVisible();
  await expect(card.getByTestId("tibber-day")).toHaveCount(2);
  await expect(card.getByTestId("tibber-current")).toContainText("ct/kWh");
});
