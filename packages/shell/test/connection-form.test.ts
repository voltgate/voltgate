// Schritt 2 von „Gerät hinzufügen“ und „Verbindung bearbeiten“: Test und Speichern senden je eine Anfrage
import type { DeviceTestResult } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionForm } from "../src/pages/devices/connection-form.js";
import { t } from "../src/store.js";
import { deviceInfo, deviceType } from "./device-fixtures.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  hold,
  mount,
  submit,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/connection-form.js");

const TEST = "/api/v1/devices/test";
const DEVICE = "/api/v1/devices/plug";
const HOST = { fields: [{ key: "host", type: "string", label: "x.host" }] };
const OK: DeviceTestResult = { ok: true, message: { key: "core.test.ok" } };
const connected = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  connected.mockClear();
});
afterEach(() => core.restore());

async function open(props: Partial<ConnectionForm> = {}): Promise<ConnectionForm> {
  const type = deviceType("plug", { config: HOST } as object);
  const form = await mount<ConnectionForm>("voltgate-connection-form", {
    ...{ type, name: "Steckdose", values: { host: "192.0.2.1" } },
    ...props,
  });
  form.addEventListener("voltgate-connected", connected);
  return form;
}
const testButton = (form: ConnectionForm) => button(form, t("shell.devices.test"));

describe("voltgate-connection-form", () => {
  it("Test: zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${TEST}`, OK);
    const form = await open();
    await twice(() => testButton(form).click());
    expect(core.writes()).toHaveLength(1);
    expect(testButton(form).hasAttribute("busy")).toBe(true);
    await release();
    expect(testButton(form).hasAttribute("busy")).toBe(false);
    expect(find(form, "[data-testid=test-result]").classList).toContain("success");
  });

  it("„Weiter“ testet einmal und meldet einen Entwurf", async () => {
    const release = hold(core, `POST ${TEST}`, OK);
    const form = await open();
    await twice(() => submit(form));
    expect(core.writes()).toHaveLength(1);
    expect(connected).not.toHaveBeenCalled();
    await release();
    expect(connected).toHaveBeenCalledOnce();
  });

  it("Speichern: zweimal auslösen ergibt eine Anfrage", async () => {
    core.answer(`GET ${DEVICE}/config`, { schema: HOST, values: { host: "192.0.2.1" } });
    const release = hold(core, `PUT ${DEVICE}`, deviceInfo("plug"));
    const form = await open({ device: deviceInfo("plug") });
    await twice(() => submit(form));
    expect(core.writes()).toHaveLength(1);
    expect(core.writes()[0].body).toEqual({
      ...{ name: "Steckdose", enabled: true, config: { host: "192.0.2.1" } },
    });
    await release();
    expect(form.busy).toBe(false);
  });

  it("zeigt Fehler des Cores am Feld und lässt erneut testen", async () => {
    const fields = { host: { code: "required" } };
    core.answer(`POST ${TEST}`, new ApiFailure(422, "settings-invalid", { fields }));
    const form = await open();
    await click(testButton(form));
    expect(alertText(form)).toBe(coreError("settings-invalid"));
    expect(find(form, "voltgate-form", "[data-key=host] [role=alert]").textContent).toBe(
      t("core.settings.error.required"),
    );
    core.answer(`POST ${TEST}`, OK);
    await click(testButton(form));
    expect(alertText(form)).toBe("");
    expect(core.writes()).toHaveLength(2);
  });
});
