// Befehl einer Capability von Hand: Argumente aus dem Formular bzw. dem aktuellen Zustand
import type { CommandDef } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DeviceCommand } from "../src/pages/devices/device-command.js";
import { t } from "../src/store.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  fill,
  find,
  findAll,
  mount,
  submit,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/device-command.js");

const PATH = "/api/v1/devices/plug/commands";
const SET = {
  ...{ name: "set", label: "x.set", confirms: { on: "on" } },
  args: [{ key: "on", type: "boolean", label: "x.on" }],
} as unknown as CommandDef;
const CONFIGURE = {
  ...{ name: "configure", label: "x.configure" },
  args: [
    { key: "power", type: "number", label: "x.power" },
    { key: "phases", type: "integer", label: "x.phases", values: [1, 3] },
  ],
} as unknown as CommandDef;

let core: FakeCore;
beforeEach(() => (core = fakeCore({ [`POST ${PATH}`]: { confirmed: true, ms: 41.6 } })));
afterEach(() => core.restore());

const open = (command: CommandDef, current: Record<string, unknown> = {}) =>
  mount<DeviceCommand>("voltgate-device-command", {
    ...{ device: "plug", capability: "switch@1", command, current },
  });

describe("voltgate-device-command", () => {
  it("„Ausschalten“ und „Einschalten“ senden direkt und melden die Bestätigung", async () => {
    const form = await open(SET, { on: true });
    expect(findAll(form, "input")).toEqual([]);
    await click(button(form, t("shell.devices.technik.turnOff")));
    const body = { capability: "switch@1", name: "set", args: { on: false } };
    expect(core.writes()).toEqual([{ method: "POST", path: PATH, body }]);
    expect(find(form, "[role=status]").textContent).toBe(t("shell.devices.confirmed", { ms: 42 }));
    await click(button(form, t("shell.devices.technik.turnOn")));
    expect(core.writes()[1].body).toMatchObject({ args: { on: true } });
  });

  it("mit weiteren Argumenten schlägt ein Ja/Nein-Feld das Gegenteil des Zustands vor", async () => {
    const args = [...SET.args, ...CONFIGURE.args];
    const form = await open({ ...SET, args }, { on: true });
    expect(find<HTMLInputElement>(form, "input[name=on]").checked).toBe(false);
    await fill(find(form, "input[name=power]"), "1500");
    await submit(form);
    expect(core.writes()[0].body).toMatchObject({ args: { on: false, power: 1500 } });
  });

  it("sendet Zahlen als Zahlen, ohne Eingabe den ersten erlaubten Wert", async () => {
    const form = await open(CONFIGURE);
    await fill(find(form, "input[name=power]"), "1500");
    await submit(form);
    expect(core.writes()[0].body).toMatchObject({ args: { power: 1500, phases: 1 } });
  });

  it("sendet den gewählten Wert der Auswahl", async () => {
    const form = await open(CONFIGURE, { power: 800 });
    await fill(find(form, "select[name=phases]"), "3");
    await submit(form);
    expect(core.writes()[0].body).toMatchObject({ args: { phases: 3 } });
  });

  it("zeigt einen Fehler, die Eingabe bleibt", async () => {
    core.answer(`POST ${PATH}`, new ApiFailure(504, "command-unconfirmed"));
    const form = await open(CONFIGURE);
    await fill(find(form, "input[name=power]"), "1500");
    await submit(form);
    expect(alertText(form)).toBe(coreError("command-unconfirmed"));
    expect(findAll(form, "[role=status]")).toEqual([]);
    expect(find<HTMLInputElement>(form, "input[name=power]").value).toBe("1500");
  });

  it("zweimal absenden ergibt einen Befehl", async () => {
    const form = await open(SET);
    await twice(() => button(form, t("shell.devices.technik.turnOn")).click());
    expect(core.writes()).toHaveLength(1);
  });
});
