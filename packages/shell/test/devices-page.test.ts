// Geräteliste: Verbindung ohne Gerät entfernen
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DevicesPage } from "../src/pages/devices/index.js";
import { t } from "../src/store.js";
import { addonInfo } from "./addon-fixtures.js";
import { deviceInfo, deviceType, HOUSE } from "./device-fixtures.js";
import {
  alertText,
  answerDialog,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  mount,
  openDialog,
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/index.js");

const DEVICE = "/api/v1/devices/plug";
const DEVICES = "GET /api/v1/devices";
const REMOVE = { method: "DELETE", path: DEVICE };

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/assets": { assets: [] },
    "GET /api/v1/house": HOUSE,
    [DEVICES]: { devices: [deviceInfo("plug", { name: "Steckdose" })] },
    "GET /api/v1/device-types": { types: [deviceType("plug")] },
    "GET /api/v1/capabilities": { capabilities: [] },
    "GET /api/v1/strategies": { strategies: [] },
    "GET /api/v1/addons": { addons: [addonInfo("shelly")] },
    "GET /api/v1/favorites": { assets: [] },
  });
  signIn();
  location.hash = "#/devices";
});
afterEach(() => core.restore());

/** Öffnet die Liste und klickt bei der Verbindung auf „Entfernen“ */
async function remove(): Promise<DevicesPage> {
  const page = await mount<DevicesPage>("voltgate-devices-page");
  core.clear();
  const groups = find(page, "voltgate-device-groups");
  await click(button(groups, t("shell.devices.removeConnection")));
  return page;
}

describe("voltgate-devices-page: Verbindung entfernen", () => {
  it("entfernt sie nach der Bestätigung und lädt die Liste neu", async () => {
    core.answer(`DELETE ${DEVICE}`, { ok: true });
    const page = await remove();
    expect((await openDialog(page)).request?.heading).toBe(
      t("shell.devices.removeConnectionTitle", { name: "Steckdose" }),
    );
    expect(core.writes()).toEqual([]);
    await answerDialog(page, true);
    expect(core.writes()).toEqual([REMOVE]);
    expect(core.calls.map((call) => `${call.method} ${call.path}`)).toContain(DEVICES);
  });

  it("sendet bei Abbruch nichts", async () => {
    const page = await remove();
    await answerDialog(page, false);
    expect(core.calls).toEqual([]);
  });

  it("zeigt einen Fehler, die Verbindung bleibt in der Liste", async () => {
    core.answer(`DELETE ${DEVICE}`, new ApiFailure(404, "device-not-found"));
    const page = await remove();
    await answerDialog(page, true);
    expect(alertText(page)).toBe(coreError("device-not-found"));
    expect(find(page, "voltgate-device-groups", '[data-device="plug"]')).toBeDefined();
  });
});
