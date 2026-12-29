// Formular „Einordnen“: ein oder mehrere Geräte an einer Verbindung anlegen
import type { AssetFn } from "@voltgate/sdk/internal";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Draft } from "../src/pages/devices/add-model.js";
import type { AssetForm } from "../src/pages/devices/asset-form.js";
import { t } from "../src/store.js";
import { assetInfo, deviceInfo, HOUSE } from "./device-fixtures.js";
import {
  alertText,
  ApiFailure,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  fill,
  find,
  findAll,
  idle,
  mount,
  submit,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/asset-form.js");

const ASSETS = "/api/v1/assets";
const ESS = ["meter.power@1", "battery@1", "battery.control@1"];
const created = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`POST ${ASSETS}`]: { assets: [assetInfo("boiler")] } });
  created.mockClear();
});
afterEach(() => core.restore());

async function open(props: Partial<AssetForm> = {}): Promise<AssetForm> {
  const { rooms, floors, circuits } = HOUSE;
  const device = deviceInfo("plug", { name: "Boiler" });
  const form = await mount<AssetForm>("voltgate-asset-form", {
    ...{ device, rooms, floors, circuits },
    ...props,
  });
  form.addEventListener("voltgate-assets-created", (event) =>
    created((event as CustomEvent).detail),
  );
  return form;
}
/** Verbindung mit PV und Speicher */
const openEss = () =>
  open({
    device: deviceInfo("ess", { name: "Anlage", provides: ESS }),
    suggested: ["storage", "producer"] as AssetFn[],
  });
const block = (index: number, selector: string) => `[data-block="${index}"] ${selector}`;

describe("voltgate-asset-form", () => {
  it("legt ein Gerät an der vorhandenen Verbindung an", async () => {
    const form = await open();
    await fill(find(form, block(0, "input[name=name]")), " Boiler Keller ");
    await fill(find(form, block(0, "select[name=room]")), "technik");
    await fill(find(form, block(0, "select[name=circuit]")), "werkstatt");
    await click(find(form, block(0, "voltgate-toggle")));
    await submit(form);
    const asset = {
      ...{ function: "consumer", name: "Boiler Keller", room: "technik", circuit: "werkstatt" },
      switchable: true,
    };
    const body = { device: { id: "plug" }, assets: [asset] };
    expect(core.writes()).toEqual([{ method: "POST", path: ASSETS, body }]);
    expect(created).toHaveBeenCalledExactlyOnceWith({ assets: [assetInfo("boiler")] });
  });

  it("legt die geprüfte neue Verbindung mit an", async () => {
    const connection = { addon: "shelly", type: "plug", name: "Boiler", config: { host: "h" } };
    const message = { key: "x.ok" };
    const draft: Draft = {
      ...{ body: connection, provides: ["switch@1"], result: { ok: true, message } },
    };
    const form = await open({ device: undefined, draft });
    await submit(form);
    expect(core.writes()[0].body).toMatchObject({ device: connection, assets: [{ room: null }] });
  });

  it("sendet mehrere Geräte in einer Anfrage", async () => {
    const form = await openEss();
    await fill(find(form, block(1, "select[name=room]")), "garage");
    await submit(form);
    expect(core.writes()).toHaveLength(1);
    expect(core.writes()[0].body).toMatchObject({
      device: { id: "ess" },
      assets: [
        { function: "storage", room: null },
        { function: "producer", room: "garage" },
      ],
    });
  });

  it("zeigt einen Fehler im passenden Block und behält die Eingaben", async () => {
    core.answer(`POST ${ASSETS}`, new ApiFailure(404, "room-not-found", { id: "garage" }));
    const form = await openEss();
    await fill(find(form, block(1, "select[name=room]")), "garage");
    await submit(form);
    expect(find(form, block(1, "[role=alert]")).textContent).toBe(coreError("room-not-found"));
    expect(findAll(form, "[role=alert]")).toHaveLength(1);
    expect(find<HTMLSelectElement>(form, block(1, "select[name=room]")).value).toBe("garage");
    expect(created).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehler ohne Bezug unter allen Blöcken", async () => {
    core.answer(`POST ${ASSETS}`, new ApiFailure(404, "device-not-found"));
    const form = await openEss();
    await submit(form);
    expect(alertText(form)).toBe(coreError("device-not-found"));
    expect(findAll(form, ".block [role=alert]")).toEqual([]);
  });

  it("ohne freie Funktion sendet es nichts", async () => {
    const own = assetInfo("boiler", { device: "plug" });
    const form = await open({ assets: [own] });
    await submit(form);
    expect(find(form, block(0, "[role=alert]")).textContent).toBe(
      t("shell.devices.form.noFunction"),
    );
    expect(core.writes()).toEqual([]);
  });

  it("zweimal absenden vor dem nächsten Rendern legt nur einmal an", async () => {
    const form = await open();
    const send = () =>
      find(form, "form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    send();
    send();
    await idle();
    expect(core.writes()).toHaveLength(1);
    expect(created).toHaveBeenCalledOnce();
  });
});
