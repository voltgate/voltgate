// Karte „Im Haus“: „Schalten erlauben“ (aus nur nach Rückfrage) und „Bearbeiten“
import type { VoltgateToggle } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssetCard } from "../src/pages/devices/asset-card.js";
import { t } from "../src/store.js";
import { assetInfo, deviceInfo, HOUSE } from "./device-fixtures.js";
import {
  alertText,
  answerDialog,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  fill,
  find,
  findAll,
  hold,
  mount,
  signIn,
  submit,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/asset-card.js");

const ASSET = "/api/v1/assets/boiler";
const SWITCHABLE = `${ASSET}/switchable`;
const changed = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ "GET /api/v1/users": { users: [] } });
  signIn();
  changed.mockClear();
});
afterEach(() => core.restore());

async function open(switchable: boolean): Promise<AssetCard> {
  const asset = assetInfo("boiler", { switchable, settings: { nominalPower: 2000 } });
  const card = await mount<AssetCard>("voltgate-asset-card", {
    ...{ asset, assets: [asset], device: deviceInfo("d-boiler"), house: HOUSE },
  });
  card.addEventListener("voltgate-devices-changed", changed);
  return card;
}
const toggle = (card: AssetCard) => find<VoltgateToggle>(card, "[data-testid=switchable]");

describe("voltgate-asset-card: „Schalten erlauben“", () => {
  it("an ohne Rückfrage", async () => {
    core.answer(`PUT ${SWITCHABLE}`, {});
    const card = await open(false);
    await click(toggle(card));
    expect(core.writes()).toEqual([
      { method: "PUT", path: SWITCHABLE, body: { switchable: true } },
    ]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("aus erst nach der Bestätigung", async () => {
    core.answer(`PUT ${SWITCHABLE}`, {});
    const card = await open(true);
    await click(toggle(card));
    expect(core.writes()).toEqual([]);
    await answerDialog(card, true);
    expect(core.writes()).toEqual([
      { method: "PUT", path: SWITCHABLE, body: { switchable: false } },
    ]);
  });

  it("bei Abbruch springt der Schalter zurück, ohne Anfrage", async () => {
    const card = await open(true);
    await click(toggle(card));
    await answerDialog(card, false);
    expect(core.writes()).toEqual([]);
    expect(toggle(card).checked).toBe(true);
  });

  it("springt bei einem Fehler zurück", async () => {
    core.answer(`PUT ${SWITCHABLE}`, new ApiFailure(404, "asset-not-found"));
    const card = await open(false);
    await click(toggle(card));
    expect(alertText(card)).toBe(coreError("asset-not-found"));
    expect(toggle(card).checked).toBe(false);
    expect(changed).not.toHaveBeenCalled();
  });

  it("ist nur für den Admin bedienbar", async () => {
    signIn({ scope: "control" });
    const card = await open(true);
    expect(toggle(card).hasAttribute("disabled")).toBe(true);
    expect(findAll(card, "voltgate-button")).toEqual([]);
  });
});

describe("voltgate-asset-card: „Bearbeiten“", () => {
  const edit = async (card: AssetCard) => {
    await click(button(card, t("shell.devices.asset.edit")));
    await fill(find(card, "input[name=name]"), " Warmwasser ");
    await fill(find(card, "select[name=room]"), "");
    await fill(find(card, "select[name=circuit]"), "werkstatt");
    await click(find(card, "voltgate-icon-picker", "button[data-value=drop]"));
  };

  it("speichert alle Felder, die Regelparameter bleiben", async () => {
    core.answer(`PUT ${ASSET}`, {});
    const card = await open(true);
    await edit(card);
    await click(button(card, t("shell.devices.control.save")));
    const body = {
      ...{ function: "consumer", name: "Warmwasser", room: null, circuit: "werkstatt" },
      ...{ icon: "drop", settings: { nominalPower: 2000 } },
    };
    expect(core.writes()).toEqual([{ method: "PUT", path: ASSET, body }]);
    expect(findAll(card, "form")).toEqual([]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${ASSET}`);
    const card = await open(true);
    await edit(card);
    await twice(() => submit(card));
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("ohne Stromkreis bei einer Funktion, die keinen hat", async () => {
    core.answer(`PUT ${ASSET}`, {});
    const card = await open(true);
    await edit(card);
    await fill(find(card, "select[name=fn]"), "grid");
    expect(findAll(card, "select[name=circuit]")).toEqual([]);
    await submit(card);
    expect(core.writes()[0].body).toMatchObject({ function: "grid", circuit: null });
  });

  it("bei einem Fehler bleiben Dialog und Eingaben", async () => {
    core.answer(`PUT ${ASSET}`, new ApiFailure(409, "capability-in-use"));
    const card = await open(true);
    await edit(card);
    await submit(card);
    expect(alertText(card)).toBe(coreError("capability-in-use"));
    expect(find<HTMLInputElement>(card, "input[name=name]").value).toBe(" Warmwasser ");
  });
});
