// Reiter „Installiert“: Schalter „Aktiv“ und „Aktualisieren“ im Banner
import type { AddonInfo } from "@voltgate/sdk/schema";
import type { VoltgateToggle } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonsInstalled } from "../src/pages/addons/installed.js";
import { t } from "../src/store.js";
import { addonInfo } from "./addon-fixtures.js";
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
  hold,
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/installed.js");

const ENABLED = "/api/v1/addons/demo/enabled";
const UPDATE = "/api/v1/addons/demo/update";

let core: FakeCore;
beforeEach(() => (core = fakeCore()));
afterEach(() => core.restore());

async function open(addon: AddonInfo) {
  const element = await mount<AddonsInstalled>("voltgate-addons-installed", { addons: [addon] });
  const replaced = vi.fn();
  const reload = vi.fn();
  element.addEventListener("voltgate-addon-replace", (event) =>
    replaced((event as CustomEvent<AddonInfo>).detail),
  );
  element.addEventListener("voltgate-addons-reload", reload);
  const toggle = find<VoltgateToggle>(element, "[data-testid=enabled]");
  return { element, replaced, reload, toggle };
}

describe("voltgate-addons-installed: Schalter", () => {
  it("deaktiviert und meldet das geänderte Addon", async () => {
    const off = addonInfo("demo", { enabled: false });
    core.answer(`PUT ${ENABLED}`, off);
    const { toggle, replaced } = await open(addonInfo("demo"));
    await click(toggle);
    expect(core.writes()).toEqual([{ method: "PUT", path: ENABLED, body: { enabled: false } }]);
    expect(replaced).toHaveBeenCalledExactlyOnceWith(off);
  });

  it("springt bei einem Fehler zurück und zeigt den Grund", async () => {
    core.answer(`PUT ${ENABLED}`, new ApiFailure(409, "dependency-in-use"));
    const { element, toggle, reload } = await open(addonInfo("demo"));
    await click(toggle);
    expect(alertText(element)).toBe(coreError("dependency-in-use"));
    expect(toggle.checked).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${ENABLED}`, addonInfo("demo", { enabled: false }));
    const { toggle, replaced } = await open(addonInfo("demo"));
    await twice(() => toggle.click());
    expect(core.writes()).toEqual([{ method: "PUT", path: ENABLED, body: { enabled: false } }]);
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(true);
    await release();
    expect(replaced).toHaveBeenCalledOnce();
    expect(toggle.disabled).toBe(false);
  });

  it("springt bei Abbruch der Berechtigungen zurück, ohne Anfrage", async () => {
    const addon = addonInfo("demo", { enabled: false, confirmRequired: true });
    core.answer("GET /api/v1/addons/demo", addon);
    const { element, toggle, replaced } = await open(addon);
    await click(toggle);
    await answerDialog(element, false);
    expect(core.writes()).toEqual([]);
    expect(toggle.checked).toBe(false);
    expect(replaced).not.toHaveBeenCalled();
  });
});

describe("voltgate-addons-installed: Update", () => {
  const demo = addonInfo("demo", { update: "1.1.0" });
  const update = (element: AddonsInstalled) => click(button(element, t("shell.addons.updateNow")));

  it("aktualisiert und lädt die Liste neu", async () => {
    core.answer(`POST ${UPDATE}`, { installed: [addonInfo("demo", { version: "1.1.0" })] });
    const { element, reload } = await open(demo);
    await update(element);
    expect(core.writes()).toEqual([{ method: "POST", path: UPDATE, body: {} }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("zeigt einen Fehler und gibt den Knopf wieder frei", async () => {
    core.answer(`POST ${UPDATE}`, new ApiFailure(502, "checksum-mismatch"));
    const { element } = await open(demo);
    await update(element);
    expect(alertText(element)).toBe(coreError("checksum-mismatch"));
    expect(button(element, t("shell.addons.updateNow")).hasAttribute("disabled")).toBe(false);
  });

  it("sendet bei Abbruch der Rückfrage kein `confirm`", async () => {
    core.answer(`POST ${UPDATE}`, new ApiFailure(409, "confirm-required"));
    const { element, reload } = await open(demo);
    await update(element);
    core.clear();
    await answerDialog(element, false);
    expect(core.writes()).toEqual([]);
    expect(alertText(element)).toBe("");
    expect(reload).not.toHaveBeenCalled();
  });
});
