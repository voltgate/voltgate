// Karte „Verbindung“ im Bereich „Technik“: Zustand und Status als Text, Schalter „Verbindung aktiv“ im
// Dialog „Verbindung bearbeiten“, „Gerät entfernen“ unten in der Karte
import type { DeviceInfo, DeviceState } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionCard } from "../src/pages/devices/connection-card.js";
import type { ConnectionForm } from "../src/pages/devices/connection-form.js";
import { t } from "../src/store.js";
import { assetInfo, deviceInfo, deviceType, HOUSE } from "./device-fixtures.js";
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
  mount,
  signIn,
  submit,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/connection-card.js");

const DEVICE = "/api/v1/devices/d-boiler";
const ASSET = "/api/v1/assets/boiler";
const REQUIRED = { fields: [{ key: "host", type: "string", label: "x.host", required: true }] };
const changed = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/addons": { addons: [] },
    [`GET ${DEVICE}/config`]: { values: {}, schema: REQUIRED },
  });
  changed.mockClear();
  signIn();
});
afterEach(() => {
  core.restore();
  location.hash = "";
});

async function open(more: Partial<DeviceInfo> = {}): Promise<ConnectionCard> {
  const asset = assetInfo("boiler");
  const card = await mount<ConnectionCard>("voltgate-connection-card", {
    ...{ device: deviceInfo("d-boiler", more), asset, assets: [asset] },
    ...{ house: HOUSE, types: [deviceType("plug")] },
  });
  card.addEventListener("voltgate-devices-changed", changed);
  return card;
}
const inState = (state: DeviceState, enabled = true) =>
  open({ enabled, status: { state, message: null } });
const textOf = (card: ConnectionCard, id: string) =>
  find(card, `[data-testid=${id}]`).textContent.trim();

async function edit(card: ConnectionCard): Promise<ConnectionForm> {
  await click(button(card, t("shell.devices.edit")));
  return find<ConnectionForm>(card, "voltgate-connection-form");
}
const toggle = (form: ConnectionForm) =>
  click(find(form, "voltgate-toggle[data-testid=enabled]", "[role=switch]"));

describe("voltgate-connection-card: Zustand", () => {
  it.each([
    ["ok", "verbunden"],
    ["error", "Fehler"],
    ["offline", "nicht erreichbar"],
  ] as const)("%s: „%s“ und Status „aktiv“", async (state, word) => {
    const card = await inState(state);
    expect(textOf(card, "state")).toBe(word);
    expect(find(card, "[data-testid=state]").dataset.state).toBe(state);
    expect(textOf(card, "enabled")).toBe("aktiv");
  });

  it("deaktiviert: „getrennt“ und Status „inaktiv“", async () => {
    const card = await inState("disabled", false);
    expect(textOf(card, "state")).toBe("getrennt");
    expect(textOf(card, "enabled")).toBe("inaktiv");
  });

  it("weitere Geräte der Verbindung stehen als Links in einer Zeile der Liste", async () => {
    const card = await open();
    expect(findAll(card, "[data-testid=siblings]")).toEqual([]);
    const sibling = { ...assetInfo("dach"), device: "d-boiler", name: "Wechselrichter" };
    card.assets = [card.asset, sibling, { ...assetInfo("fremd"), device: "d-andere" }];
    await card.updateComplete;
    const value = find(card, "dl [data-testid=siblings]");
    expect(value.tagName).toBe("DD");
    expect(value.previousElementSibling?.textContent).toBe("Weitere");
    const links = [...value.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Wechselrichter", "#/devices/dach"],
    ]);
  });

  it("steht oben, vor Addon und Typ, ohne Schalter in der Karte", async () => {
    const card = await open();
    const labels = findAll(card, "dt").map((each) => each.textContent);
    expect(labels.slice(0, 4)).toEqual(["Verbindung", "Status", "Addon", "Typ"]);
    expect(findAll(card, "voltgate-toggle")).toEqual([]);
  });
});

describe("voltgate-connection-card: Verbindung aktiv", () => {
  it("sendet nur `enabled`, auch wenn Pflichtfelder fehlen", async () => {
    core.answer(`PUT ${DEVICE}`, deviceInfo("d-boiler", { enabled: false }));
    const card = await open();
    const form = await edit(card);
    await toggle(form);
    expect(core.writes()).toEqual([]);
    await submit(form);
    expect(core.writes()).toEqual([{ method: "PUT", path: DEVICE, body: { enabled: false } }]);
    expect(changed).toHaveBeenCalledOnce();
    expect(findAll(card, "voltgate-connection-form")).toEqual([]);
  });

  it("Abbrechen ändert nichts", async () => {
    const card = await open();
    const form = await edit(card);
    await toggle(form);
    await click(button(form, t("shell.cancel")));
    expect(core.writes()).toEqual([]);
    expect((await edit(card)).enabled).toBe(true);
  });

  it("zeigt einen Fehler im Dialog, die Auswahl bleibt", async () => {
    core.answer(`PUT ${DEVICE}`, new ApiFailure(404, "device-not-found"));
    const form = await edit(await open());
    await toggle(form);
    await submit(form);
    expect(alertText(form)).toBe(coreError("device-not-found"));
    expect(form.enabled).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("voltgate-connection-card: Gerät entfernen", () => {
  it("entfernt nach der Rückfrage", async () => {
    core.answer(`DELETE ${ASSET}`, { ok: true });
    const card = await open();
    void click(button(card, t("shell.devices.connection.remove")));
    await answerDialog(card, true);
    expect(core.writes()).toEqual([{ method: "DELETE", path: ASSET }]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("ohne Bestätigung passiert nichts", async () => {
    const card = await open();
    void click(button(card, t("shell.devices.connection.remove")));
    await answerDialog(card, false);
    expect(core.writes()).toEqual([]);
  });

  it("ohne Admin: weder Knöpfe noch Trennlinie, Zustand bleibt", async () => {
    signIn(null);
    const card = await open();
    expect(findAll(card, "voltgate-button, .foot")).toEqual([]);
    expect(textOf(card, "state")).toBe("verbunden");
    expect(textOf(card, "enabled")).toBe("aktiv");
  });
});
