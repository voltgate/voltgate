// Gerätedetail: Favorit im Seitenkopf, Vorschau eines Entwurfs der Strategien, Karte
// „Benachrichtigungen“
import type { AssetNotifications, StrategyInfo, StrategyTarget } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevicePage } from "../src/pages/devices/device-page.js";
import { t } from "../src/store.js";
import {
  assetInfo,
  assetOutlook,
  consumerStatus,
  deviceInfo,
  deviceType,
  HOUSE,
} from "./device-fixtures.js";
import {
  alertText,
  ApiFailure,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  mount,
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/device-page.js");

const FAVORITE = "/api/v1/favorites/boiler";
const PREVIEW = "/api/v1/assets/boiler/outlook/preview";
const TARGET = "/api/v1/strategies/tariff/main/targets/boiler";
const strategy: StrategyInfo = {
  ...{ key: "tariff/main", addon: "tariff", id: "main", name: "tariff.strategy", priority: 1 },
  ...{ description: null, uses: [], targets: ["consumer"], config: {}, running: true },
  enabledTargets: [],
};
const target: StrategyTarget = {
  ...{ addon: "tariff", strategy: "main", node: "boiler", type: "consumer", enabled: false },
  ...{ config: {}, schema: { fields: [] }, directive: null },
};
const totals = {
  ...{ gridImport: 0, gridExport: 0, pv: 0, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 0, consumers: {}, cost: null },
};
const notifications: AssetNotifications = {
  ...{ asset: "boiler", rules: [{ kind: "finished", mode: "off" }], run: null, running: false },
  delivery: "ready",
};

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/assets": { assets: [assetInfo("boiler", { name: "Warmwasser" })] },
    "GET /api/v1/house": HOUSE,
    "GET /api/v1/devices": { devices: [deviceInfo("d-boiler")] },
    "GET /api/v1/device-types": { types: [deviceType("plug")] },
    "GET /api/v1/capabilities": { capabilities: [] },
    "GET /api/v1/strategies": { strategies: [strategy] },
    "GET /api/v1/history/energy": { totals },
    "GET /api/v1/site": { nodes: [] },
    "GET /api/v1/favorites": { assets: [] },
    "GET /api/v1/users": { users: [] },
    "GET /api/v1/addons": { addons: [] },
    "GET /api/v1/devices/d-boiler/config": { values: {}, schema: { fields: [] } },
    "GET /api/v1/assets/boiler/notifications": notifications,
    "GET /api/v1/consumers/boiler": { consumer: consumerStatus("boiler"), settings: {} },
    [`GET ${TARGET}`]: target,
    [`POST ${PREVIEW}`]: assetOutlook("boiler"),
  });
  signIn();
  location.hash = "#/devices/boiler";
});
afterEach(() => {
  core.restore();
  location.hash = "";
});

async function open(): Promise<DevicePage> {
  const page = await mount<DevicePage>("voltgate-device-page");
  await vi.waitFor(() => find(page, "voltgate-device-strategies", "voltgate-device-strategy-row"));
  core.clear();
  return page;
}
const favorite = (page: DevicePage) => find(page, "[data-testid=favorite]");

describe("voltgate-device-page: Favorit", () => {
  it("setzt und löscht den Favoriten", async () => {
    core.answer(`PUT ${FAVORITE}`, { assets: ["boiler"] });
    core.answer(`DELETE ${FAVORITE}`, { assets: [] });
    const page = await open();
    await click(favorite(page));
    expect(favorite(page).getAttribute("pressed")).toBe("true");
    await click(favorite(page));
    expect(favorite(page).getAttribute("pressed")).toBe("false");
    expect(core.writes()).toEqual([
      { method: "PUT", path: FAVORITE },
      { method: "DELETE", path: FAVORITE },
    ]);
  });

  it("zeigt einen Fehler und bleibt beim gespeicherten Stand", async () => {
    core.answer(`PUT ${FAVORITE}`, new ApiFailure(404, "asset-not-found"));
    const page = await open();
    await click(favorite(page));
    expect(alertText(page)).toBe(coreError("asset-not-found"));
    expect(favorite(page).getAttribute("pressed")).toBe("false");
  });

  it("ohne Anmeldung gibt es keinen Knopf", async () => {
    signIn(null);
    core.answer("GET /api/v1/assets/boiler/outlook", assetOutlook("boiler"));
    expect(findAll(await open(), "[data-testid=favorite]")).toEqual([]);
    expect(core.writes()).toEqual([]);
  });
});

describe("voltgate-device-page: Vorschau", () => {
  /** Schaltet die Strategie im Entwurf ein */
  const enable = (page: DevicePage) =>
    click(
      find(
        page,
        ...["voltgate-device-strategies", "voltgate-device-strategy-row"],
        "[data-testid=strategy-toggle]",
      ),
    );
  const outlook = (page: DevicePage) => find(page, "voltgate-device-outlook");

  it("rechnet den Entwurf, ohne ihn zu speichern", async () => {
    const page = await open();
    const drafted = assetOutlook("boiler", { power: 999 });
    core.answer(`POST ${PREVIEW}`, drafted);
    await enable(page);
    await vi.waitFor(() => expect(outlook(page)).toMatchObject({ outlook: drafted }));
    const body = { targets: { "tariff/main": { enabled: true, config: {} } } };
    expect(core.writes()).toEqual([{ method: "POST", path: PREVIEW, body }]);
    expect(outlook(page)).toMatchObject({ drafted: true, saved: assetOutlook("boiler") });
  });

  it("bei einem Fehler zeigt die Karte einen Hinweis und den letzten Stand", async () => {
    const page = await open();
    core.answer(`POST ${PREVIEW}`, new ApiFailure(504, "rpc-timeout"));
    await enable(page);
    const failed = t("shell.devices.outlook.failed");
    await vi.waitFor(() => expect(find(outlook(page), "voltgate-banner").textContent).toBe(failed));
    expect(outlook(page)).toMatchObject({ outlook: assetOutlook("boiler"), drafted: true });
  });
});

it("voltgate-device-page: „Benachrichtigungen“ steht rechts unter „Regelung“", async () => {
  const page = await open();
  const cards = findAll(page, ".columns > .stack:last-child > *").map((each) => each.localName);
  expect(cards).toEqual([
    ...["voltgate-asset-card", "voltgate-device-control-card"],
    "voltgate-device-notifications-card",
  ]);
  const card = find(page, "voltgate-device-notifications-card");
  expect(findAll(card, "[data-kind=finished]")).toHaveLength(1);
});
