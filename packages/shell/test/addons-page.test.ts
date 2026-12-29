// Seite „Addons“: „Nach Updates suchen“ lädt die Kataloge neu und meldet das Ergebnis
import type { AddonInfo, CatalogInfo } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AddonsPage } from "../src/pages/addons/index.js";
import { t } from "../src/store.js";
import type { ToastHost } from "../src/toast.js";
import { addonInfo } from "./addon-fixtures.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  idle,
  mount,
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/index.js");

const REFRESH = "POST /api/v1/catalogs/refresh";
const catalogs = (state: CatalogInfo["state"]) => ({ catalogs: [{ id: "voltgate", state }] });

let core: FakeCore;
let addons: AddonInfo[];
let toasts: ToastHost;

beforeEach(async () => {
  addons = [addonInfo("demo")];
  core = fakeCore({
    "GET /api/v1/addons": () => ({ addons }),
    "GET /api/v1/devices": { devices: [] },
    [REFRESH]: catalogs("ok"),
  });
  signIn();
  location.hash = "#/addons";
  toasts = await mount<ToastHost>("voltgate-toast-host");
});
afterEach(() => {
  core.restore();
  location.hash = "";
});

const check = (page: AddonsPage) => click(button(page, t("shell.addons.checkUpdates")));

describe("voltgate-addons-page", () => {
  it("lädt beim Suchen die Kataloge neu und danach die Liste", async () => {
    const page = await mount<AddonsPage>("voltgate-addons-page");
    expect(core.writes()).toEqual([]);
    core.clear();
    addons = [addonInfo("demo", { update: "1.1.0" })];
    await check(page);
    expect(core.writes()).toEqual([{ method: "POST", path: "/api/v1/catalogs/refresh" }]);
    expect(core.calls.map((call) => call.path)).toContain("/api/v1/addons");
    const banner = find(page, "voltgate-addons-installed", "[data-testid=updates]");
    expect(banner.textContent).toContain("1.0.0 → 1.1.0");
    expect(toasts.toast).toBeNull();
  });

  it("meldet ohne Update „aktuell“ bzw. eine Warnung bei einem nicht erreichbaren Katalog", async () => {
    const page = await mount<AddonsPage>("voltgate-addons-page");
    await check(page);
    expect(toasts.toast).toEqual({ text: t("shell.addons.upToDate"), variant: "success" });
    core.answer(REFRESH, catalogs("error"));
    await check(page);
    expect(toasts.toast).toEqual({ text: t("shell.addons.upToDateUnchecked"), variant: "warning" });
  });

  it("zeigt einen Fehler über der Seite und gibt den Knopf wieder frei", async () => {
    const page = await mount<AddonsPage>("voltgate-addons-page");
    core.answer(REFRESH, new ApiFailure(502, "download-failed"));
    await check(page);
    expect(alertText(page)).toBe(coreError("download-failed"));
    expect(page.checking).toBe(false);
    expect(toasts.toast).toBeNull();
  });

  it("übernimmt den Status aus dem WebSocket", async () => {
    const page = await mount<AddonsPage>("voltgate-addons-page");
    const status = { state: "failed", error: "boom", restarts: 1, nextRetryAt: null };
    core.emit("addons", { addons: [{ id: "demo", enabled: true, status }] });
    await idle();
    expect(find(page, "voltgate-addons-installed", "[data-testid=addon-error]").textContent).toBe(
      "boom",
    );
  });
});
