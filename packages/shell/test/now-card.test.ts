// Statusleiste im Gerätedetail: Modus setzen und eine Handschaltung beenden
import type { ConsumerStatus } from "@voltgate/sdk/schema";
import type { VoltgateModeButtons } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { NowCard } from "../src/pages/devices/now-card.js";
import { t } from "../src/store.js";
import { assetInfo, consumerStatus } from "./device-fixtures.js";
import {
  alertText,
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
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/now-card.js");

const MODE = "/api/v1/consumers/boiler/mode";
const MANUAL: Partial<ConsumerStatus> = { manual: { mode: "on", since: 0, until: null } };

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  signIn();
});
afterEach(() => core.restore());

const open = (consumer: Partial<ConsumerStatus> = {}, switchable = true) =>
  mount<NowCard>("voltgate-now-card", {
    asset: assetInfo("boiler", { switchable }),
    consumer: consumerStatus("boiler", consumer),
  });
const modeButton = (card: NowCard, mode: string) =>
  find(card, "voltgate-mode-buttons", `button[data-value=${mode}]`);

describe("voltgate-now-card", () => {
  it("setzt den Modus", async () => {
    core.answer(`PUT ${MODE}`, {});
    const card = await open();
    await click(modeButton(card, "on"));
    expect(core.writes()).toEqual([{ method: "PUT", path: MODE, body: { mode: "on" } }]);
  });

  it("sendet zwei schnelle Moduswechsel beide, der letzte zuletzt", async () => {
    const release = hold(core, `PUT ${MODE}`);
    const card = await open({ mode: "off" });
    await click(modeButton(card, "on"));
    await click(modeButton(card, "smart"));
    expect(core.writes().map((call) => call.body)).toEqual([{ mode: "on" }, { mode: "smart" }]);
    await release();
  });

  it("zeigt einen Fehler und wieder den gespeicherten Modus", async () => {
    core.answer(`PUT ${MODE}`, new ApiFailure(403, "not-granted"));
    const card = await open();
    await click(modeButton(card, "on"));
    expect(alertText(card)).toBe(coreError("not-granted"));
    expect(find<VoltgateModeButtons>(card, "voltgate-mode-buttons").value).toBe("smart");
  });

  it("„Jetzt Smart“ beendet eine Handschaltung", async () => {
    core.answer(`PUT ${MODE}`, {});
    const card = await open(MANUAL);
    await click(button(card, t("shell.devices.now.toSmart")));
    expect(core.writes()).toEqual([{ method: "PUT", path: MODE, body: { mode: "smart" } }]);
  });

  it("der Schalter folgt einer Handschaltung, der gefüllte Knopf schaltet aus", async () => {
    core.answer(`PUT ${MODE}`, {});
    const card = await open({ ...MANUAL, mode: "off" });
    expect(find<VoltgateModeButtons>(card, "voltgate-mode-buttons").value).toBe("on");
    await click(modeButton(card, "on"));
    expect(core.writes()).toEqual([{ method: "PUT", path: MODE, body: { mode: "off" } }]);
  });

  it("ohne Freigabe zeigt sie Modus und Handschaltung ohne Knöpfe", async () => {
    signIn({ scope: "read", switchable: ["heater"] });
    const card = await open(MANUAL);
    expect(find(card, "[data-testid=manual]").textContent.trim()).not.toBe("");
    expect(find(card, ".mode").textContent.trim()).toBe(t("core.control.mode.on"));
    expect(findAll(card, "voltgate-mode-buttons, voltgate-button")).toEqual([]);
  });

  it("ohne „Schalten erlauben“ steht dort „Nur Messen“", async () => {
    const card = await open({}, false);
    expect(find(card, "[data-testid=measure-only]").textContent).toContain(
      t("shell.devices.now.measureTitle"),
    );
    expect(findAll(card, "voltgate-mode-buttons")).toEqual([]);
  });
});
