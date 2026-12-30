// „Befehle senden“ in der Karte „Messwerte“: wer welche Befehle sieht, Dialog mit Name und Wert
import type { Asset, CapabilityDef, DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatapointsCard } from "../src/pages/devices/datapoints-card.js";
import type { DeviceCommands } from "../src/pages/devices/device-commands.js";
import { t } from "../src/store.js";
import { assetInfo, deviceInfo } from "./device-fixtures.js";
import { click, type FakeCore, fakeCore, find, findAll, idle, mount, signIn } from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/datapoints-card.js");

const ON = { key: "on", type: "boolean", label: "core.datapoint.on" };
const CURRENT = { key: "current", type: "number", unit: "A", label: "core.datapoint.current" };
const SWITCH = {
  ...{ id: "switch@1", name: "core.capability.switch@1", datapoints: [ON] },
  commands: [{ name: "set", label: "core.command.set", args: [ON], confirms: { on: "on" } }],
} as unknown as CapabilityDef;
const METER = {
  ...{ id: "meter.power@1", name: "core.capability.meter.power@1", datapoints: [] },
} as unknown as CapabilityDef;
const CHARGER = {
  ...{ id: "charger@1", name: "core.capability.charger@1", datapoints: [ON, CURRENT] },
  commands: [
    { name: "enable", label: "core.command.enable", args: [ON], confirms: { on: "on" } },
    {
      ...{ name: "setCurrent", label: "core.command.setCurrent", args: [CURRENT] },
      confirms: { current: "current" },
    },
  ],
} as unknown as CapabilityDef;
const OFF = {
  ...{ device: "d-plug", capability: "switch@1", key: "on", value: false },
  ...{ quality: "good", ts: 0 },
} as unknown as DatapointEntry;

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  signIn();
});
afterEach(() => core.restore());

interface Options {
  device?: Partial<DeviceInfo>;
  asset?: Partial<Asset>;
}
async function open({ device, asset }: Options = {}): Promise<DeviceCommands> {
  const card = await mount<DatapointsCard>("voltgate-device-datapoints", {
    ...{ device: deviceInfo("d-plug", device), assets: [assetInfo("plug", asset)] },
    ...{ capabilities: [SWITCH, METER, CHARGER], entries: [OFF] },
  });
  await idle();
  return find<DeviceCommands>(card, "voltgate-device-commands");
}
const openButton = (element: DeviceCommands) => findAll(element, "[data-testid=commands]");
const rows = (element: DeviceCommands) => findAll(element, "voltgate-device-command");

describe("voltgate-device-commands", () => {
  it("öffnet den Dialog mit Name und aktuellem Wert", async () => {
    const element = await open();
    expect(rows(element)).toEqual([]);
    await click(openButton(element)[0]);
    expect(findAll(element, "voltgate-dialog")).toHaveLength(1);
    expect(rows(element)).toHaveLength(1);
    expect(find(element, "voltgate-device-command", "strong").textContent).toBe("Schalter");
    expect(find(element, "voltgate-device-command", "[data-testid=now]").textContent).toBe(
      "Aktuell: Aus",
    );
  });

  it("mehrere Befehle einer Capability tragen den Namen des Befehls", async () => {
    const element = await open({ device: { provides: ["charger@1"] } });
    await click(openButton(element)[0]);
    const names = rows(element).map((row) => find(row, "strong").textContent);
    expect(names).toEqual(["Wallbox · Freigeben", "Wallbox · Ladestrom setzen"]);
  });

  it("ohne „Schalten erlauben“: Hinweis statt Befehl", async () => {
    const element = await open({ asset: { switchable: false } });
    await click(openButton(element)[0]);
    expect(rows(element)).toEqual([]);
    expect(find(element, "[data-testid=commands-locked]").textContent).toContain(
      t("shell.devices.connection.locked"),
    );
  });

  it("ohne Befehle, inaktiv oder ohne Freigabe gibt es keinen Knopf", async () => {
    expect(openButton(await open({ device: { provides: ["meter.power@1"] } }))).toEqual([]);
    expect(openButton(await open({ device: { enabled: false } }))).toEqual([]);
    signIn({ scope: "read", switchable: [] });
    expect(openButton(await open())).toEqual([]);
  });

  it("mit Freigabe sieht ein User den Befehl", async () => {
    signIn({ scope: "read", switchable: ["plug"] });
    expect(openButton(await open())).toHaveLength(1);
  });
});
