// Geräteliste nach Räumen: Modus und Favorit je Zeile, ohne Recht nur der Modus als Text
import type { ConsumerStatus } from "@voltgate/sdk/schema";
import type { VoltgateModeButtons, VoltgateStar } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentSession } from "../src/access.js";
import type { DeviceGroups, DeviceLookups } from "../src/pages/devices/device-groups.js";
import type { DeviceGroup } from "../src/pages/devices/list-model.js";
import { t } from "../src/store.js";
import { assetInfo, consumerStatus, deviceInfo, HOUSE } from "./device-fixtures.js";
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
await import("../src/pages/devices/device-groups.js");

const MODE = "/api/v1/consumers/boiler/mode";
const FAVORITE = "/api/v1/favorites/boiler";
const boiler = assetInfo("boiler");

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ "GET /api/v1/favorites": { assets: [] } });
  signIn();
  location.hash = "#/devices";
});
afterEach(() => core.restore());

const group = (): DeviceGroup =>
  ({
    ...{ key: "technik", kind: "room", room: HOUSE.rooms[0], floor: HOUSE.floors[0] },
    ...{ assets: [boiler], devices: [], addons: [] },
  }) as unknown as DeviceGroup;

const lookups = (consumer: Partial<ConsumerStatus>): DeviceLookups => ({
  ...{ consumers: new Map([["boiler", consumerStatus("boiler", consumer)]]), live: new Map() },
  ...{ devices: new Map([["d-boiler", deviceInfo("d-boiler")]]), strategies: [] },
  ...{ scope: currentSession().scope, session: currentSession() },
  ...{ typeName: () => "Plug", serviceValue: () => "–" },
});

const open = (wide = true, consumer: Partial<ConsumerStatus> = {}) =>
  mount<DeviceGroups>("voltgate-device-groups", {
    ...{ groups: [group()], lookups: lookups(consumer), wide },
  });
const modeOf = (list: DeviceGroups) => find<VoltgateModeButtons>(list, "voltgate-mode-buttons");
const modeButton = (list: DeviceGroups, mode: string) =>
  find(list, "voltgate-mode-buttons", `button[data-value=${mode}]`);
const star = (list: DeviceGroups) => find<VoltgateStar>(list, "td voltgate-star");

describe("voltgate-device-groups: Modus", () => {
  it.each([
    ["Tabelle", true],
    ["Karten", false],
  ])("%s: setzt den Modus, ohne das Gerät zu öffnen", async (_name, wide) => {
    core.answer(`PUT ${MODE}`, {});
    const list = await open(wide);
    await click(modeButton(list, "on"));
    expect(core.writes()).toEqual([{ method: "PUT", path: MODE, body: { mode: "on" } }]);
    expect(location.hash).toBe("#/devices");
  });

  it("der gefüllte Knopf schaltet aus", async () => {
    core.answer(`PUT ${MODE}`, {});
    const list = await open(true, { mode: "smart" });
    await click(modeButton(list, "smart"));
    expect(core.writes()).toEqual([{ method: "PUT", path: MODE, body: { mode: "off" } }]);
  });

  it("zeigt einen Fehler und wieder den gespeicherten Modus", async () => {
    core.answer(`PUT ${MODE}`, new ApiFailure(403, "not-granted"));
    const list = await open();
    await click(modeButton(list, "on"));
    expect(alertText(list)).toBe(coreError("not-granted"));
    expect(modeOf(list).value).toBe("smart");
  });

  it("ohne Recht steht der Modus als Text da, ohne Knopf", async () => {
    signIn({ scope: "read", switchable: [] });
    const list = await open();
    expect(findAll(list, "voltgate-mode-buttons")).toEqual([]);
    expect(find(list, ".lock").textContent.trim()).toBe(t("core.control.mode.smart"));
  });
});

describe("voltgate-device-groups: Favorit", () => {
  it("setzt und löscht den Favoriten, ohne das Gerät zu öffnen", async () => {
    core.answer(`PUT ${FAVORITE}`, { assets: ["boiler"] });
    core.answer(`DELETE ${FAVORITE}`, { assets: [] });
    const list = await open();
    await click(find(star(list), "button"));
    expect(star(list).pressed).toBe(true);
    await click(find(star(list), "button"));
    expect(star(list).pressed).toBe(false);
    expect(core.writes()).toEqual([
      { method: "PUT", path: FAVORITE },
      { method: "DELETE", path: FAVORITE },
    ]);
    expect(location.hash).toBe("#/devices");
  });

  it("springt bei einem Fehler zurück", async () => {
    core.answer(`PUT ${FAVORITE}`, new ApiFailure(404, "asset-not-found"));
    const list = await open();
    await click(find(star(list), "button"));
    expect(alertText(list)).toBe(coreError("asset-not-found"));
    expect(star(list).pressed).toBe(false);
  });

  it("ohne Anmeldung gibt es keinen Stern", async () => {
    signIn(null);
    expect(findAll(await open(), "voltgate-star")).toEqual([]);
  });
});
