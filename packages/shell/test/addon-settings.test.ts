import type { AddonInfo } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../src/store.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  fakeCore,
  find,
  hold,
  mount as mountIn,
  twice,
} from "./fake-core.js";

// Einstellungen eines Addons: beim Wechsel zu einem anderen Addon gelten dessen Werte und Pfad
await import("@voltgate/ui");
await import("../src/pages/addons/addon-settings.js");
type AddonSettingsElement = import("../src/pages/addons/addon-settings.js").AddonSettingsElement;

const addon = (id: string) => ({ id }) as unknown as AddonInfo;
const settingsOf = (id: string) => ({ schema: { fields: [] }, values: { owner: id } });
const PATH = /\/addons\/([a-z]+)\/settings$/;

/** Antworten je Addon; mit `hold` warten sie auf `release` */
function stubSettings(hold: string[] = []) {
  const release = new Map<string, () => void>();
  vi.stubGlobal("fetch", (url: string) => {
    const id = PATH.exec(String(url))?.[1];
    if (!id) return Promise.resolve(Response.json({}));
    const answer = () => Response.json(settingsOf(id));
    if (!hold.includes(id)) return Promise.resolve(answer());
    return new Promise<Response>((resolve) => release.set(id, () => resolve(answer())));
  });
  return release;
}

function mount(): AddonSettingsElement {
  const element = document.createElement("voltgate-addon-settings") as AddonSettingsElement;
  element.addon = addon("first");
  document.body.append(element);
  return element;
}

const owner = (element: AddonSettingsElement) => element.data?.values.owner;

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("voltgate-addon-settings", () => {
  it("lädt beim Wechsel des Addons dessen Werte", async () => {
    stubSettings();
    const element = mount();
    await vi.waitFor(() => expect(owner(element)).toBe("first"));
    element.addon = addon("second");
    await element.updateComplete;
    expect(owner(element)).not.toBe("first");
    await vi.waitFor(() => expect(owner(element)).toBe("second"));
  });

  it("behält die Werte bei neuem Stand desselben Addons", async () => {
    stubSettings();
    const element = mount();
    await vi.waitFor(() => expect(owner(element)).toBe("first"));
    const data = element.data;
    element.addon = addon("first");
    await element.updateComplete;
    expect(element.data).toBe(data);
  });

  it("verwirft eine späte Antwort des vorigen Addons", async () => {
    const release = stubSettings(["first"]);
    const element = mount();
    await element.updateComplete;
    element.addon = addon("second");
    await vi.waitFor(() => expect(owner(element)).toBe("second"));
    release.get("first")!();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(owner(element)).toBe("second");
  });
});

describe("voltgate-addon-settings: Speichern", () => {
  const PATH_FIRST = "/api/v1/addons/first/settings";
  const data = {
    schema: { fields: [{ key: "host", type: "string", label: "x.host" }] },
    values: { host: "a" },
  };
  const open = () =>
    mountIn<AddonSettingsElement>("voltgate-addon-settings", { addon: addon("first") });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const core = fakeCore({ [`GET ${PATH_FIRST}`]: data });
    const release = hold(core, `PUT ${PATH_FIRST}`, data);
    const element = await open();
    await twice(() => button(element, t("shell.save")).click());
    expect(core.writes()).toEqual([
      { method: "PUT", path: PATH_FIRST, body: { values: { host: "a" } } },
    ]);
    await release();
    expect(element.saved).toBe(true);
    core.restore();
  });

  it("zeigt Fehler des Cores am Feld, ein anderer Fehler lässt sie stehen", async () => {
    const core = fakeCore({ [`GET ${PATH_FIRST}`]: data });
    const fields = { host: { code: "required" } };
    core.answer(`PUT ${PATH_FIRST}`, new ApiFailure(422, "settings-invalid", { fields }));
    const element = await open();
    await click(button(element, t("shell.save")));
    expect(alertText(element)).toBe(coreError("settings-invalid"));
    expect(find(element, "voltgate-form", "[data-key=host] [role=alert]").textContent).toBe(
      t("core.settings.error.required"),
    );
    core.answer(`PUT ${PATH_FIRST}`, new ApiFailure(500, "internal"));
    await click(button(element, t("shell.save")));
    expect(alertText(element)).toBe(coreError("internal"));
    expect(element.errors).toEqual(fields);
    core.restore();
  });
});
