// Reiter „Installiert“: Schalter „Aktiv“, Links und „Alle aktualisieren“ im Banner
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
  findAll,
  hold,
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/installed.js");

const ENABLED = "/api/v1/addons/demo/enabled";

let core: FakeCore;
beforeEach(() => (core = fakeCore()));
afterEach(() => core.restore());

async function open(...addons: AddonInfo[]) {
  const element = await mount<AddonsInstalled>("voltgate-addons-installed", { addons });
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

describe("voltgate-addons-installed: Updates", () => {
  const pending = (id: string) => addonInfo(id, { update: "1.1.0" });
  const updated = (...ids: string[]) => ({
    installed: ids.map((id) => addonInfo(id, { version: "1.1.0" })),
  });
  const path = (id: string) => `/api/v1/addons/${id}/update`;
  const post = (id: string, body = {}) => ({ method: "POST", path: path(id), body });
  const allButton = (element: AddonsInstalled) => button(element, t("shell.addons.updateAll"));
  const updateAll = (element: AddonsInstalled) => click(allButton(element));
  const links = (element: AddonsInstalled) =>
    findAll(element, "[data-testid=updates] a").map((link) => link.getAttribute("href"));

  it("zeigt Links und „Alle aktualisieren“ bei einem und bei mehreren Updates", async () => {
    const one = (await open(pending("demo"), addonInfo("other"))).element;
    expect(links(one)).toEqual(["#/addons/demo"]);
    expect(allButton(one)).toBeDefined();
    const two = (await open(pending("demo"), pending("other"))).element;
    expect(links(two)).toEqual(["#/addons/demo", "#/addons/other"]);
    expect(findAll(two, "[data-testid=updates] voltgate-button")).toHaveLength(1);
  });

  it("aktualisiert alle nacheinander und lädt die Liste einmal neu", async () => {
    const release = hold(core, `POST ${path("demo")}`, updated("demo"));
    core.answer(`POST ${path("other")}`, updated("other"));
    const { element, reload } = await open(pending("demo"), addonInfo("idle"), pending("other"));
    await twice(() => allButton(element).click());
    expect(core.writes()).toEqual([post("demo")]);
    expect(allButton(element).hasAttribute("busy")).toBe(true);
    await release();
    expect(core.writes()).toEqual([post("demo"), post("other")]);
    expect(reload).toHaveBeenCalledOnce();
    expect(allButton(element).hasAttribute("busy")).toBe(false);
  });

  it("macht nach einem Fehler weiter und nennt das Addon", async () => {
    core.answer(`POST ${path("demo")}`, new ApiFailure(502, "checksum-mismatch"));
    core.answer(`POST ${path("other")}`, updated("other"));
    const { element, reload } = await open(pending("demo"), pending("other"));
    await updateAll(element);
    expect(core.writes()).toEqual([post("demo"), post("other")]);
    expect(alertText(element)).toBe(`demo.name: ${coreError("checksum-mismatch")}`);
    expect(reload).toHaveBeenCalledOnce();
    expect(allButton(element).hasAttribute("disabled")).toBe(false);
  });

  it("überspringt, was als Abhängigkeit schon aktualisiert ist", async () => {
    core.answer(`POST ${path("app")}`, updated("lib", "app"));
    const { element } = await open(pending("app"), pending("lib"));
    await updateAll(element);
    expect(core.writes()).toEqual([post("app")]);
    expect(alertText(element)).toBe("");
  });

  it("meldet keinen Fehler, wenn ein späteres Update das Addon mitbringt", async () => {
    const reason = { reason: "app needs lib ^1.0.0" };
    core.answer(`POST ${path("lib")}`, new ApiFailure(409, "plan-conflict", reason));
    core.answer(`POST ${path("app")}`, updated("lib", "app"));
    const { element } = await open(pending("lib"), pending("app"));
    await updateAll(element);
    expect(core.writes()).toEqual([post("lib"), post("app")]);
    expect(alertText(element)).toBe("");
  });

  it("sendet bei Abbruch der Rückfrage kein `confirm` und macht mit dem nächsten weiter", async () => {
    core.answer(`POST ${path("demo")}`, new ApiFailure(409, "confirm-required"));
    core.answer(`POST ${path("other")}`, updated("other"));
    const { element } = await open(pending("demo"), pending("other"));
    await updateAll(element);
    expect(allButton(element).hasAttribute("busy")).toBe(false);
    core.clear();
    await answerDialog(element, false);
    expect(core.writes()).toEqual([post("other")]);
    expect(alertText(element)).toBe("");
  });

  it("sendet nach der Bestätigung `confirm`", async () => {
    core.answer(`POST ${path("demo")}`, ({ body }) =>
      (body as { confirm?: true }).confirm
        ? updated("demo")
        : new ApiFailure(409, "confirm-required"),
    );
    const { element, reload } = await open(pending("demo"));
    await updateAll(element);
    core.clear();
    await answerDialog(element, true);
    expect(core.writes()).toEqual([post("demo", { confirm: true })]);
    expect(reload).toHaveBeenCalledOnce();
  });
});
