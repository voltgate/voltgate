// Dialog „Reihenfolge der geregelten Verbraucher“
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDialog } from "../src/pages/devices/order-dialog.js";
import { t } from "../src/store.js";
import { consumerStatus } from "./device-fixtures.js";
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
  idle,
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/order-dialog.js");

const ORDER = "/api/v1/consumers/order";
const CONSUMERS = [
  consumerStatus("heater", { priority: 2 }),
  consumerStatus("boiler", { priority: 1 }),
  consumerStatus("fridge", { priority: 3, kind: "meter" }),
];
const closed = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  closed.mockClear();
});
afterEach(() => core.restore());

async function open(): Promise<OrderDialog> {
  const dialog = await mount<OrderDialog>("voltgate-order-dialog", {
    ...{ consumers: CONSUMERS, open: true },
  });
  dialog.addEventListener("voltgate-close", closed);
  return dialog;
}
const list = (dialog: OrderDialog) => find(dialog, "voltgate-sortable-list");
const ids = (dialog: OrderDialog) =>
  [...list(dialog).querySelectorAll<HTMLElement>("[data-consumer]")].map(
    (each) => each.dataset.consumer,
  );

/** Ersten Eintrag greifen, eine Stelle nach unten schieben, loslassen */
async function moveFirstDown(dialog: OrderDialog): Promise<void> {
  for (const key of [" ", "ArrowDown", " "]) {
    const handle = find(dialog, 'li[data-id="boiler"] .voltgate-sort-handle');
    handle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    await idle();
  }
}

describe("voltgate-order-dialog", () => {
  it("übernimmt die neue Reihenfolge der geregelten Verbraucher und schließt", async () => {
    core.answer(`PUT ${ORDER}`, { consumers: [] });
    const dialog = await open();
    expect(ids(dialog)).toEqual(["boiler", "heater"]);
    await moveFirstDown(dialog);
    expect(core.writes()).toEqual([]);
    await click(button(dialog, t("shell.devices.apply")));
    const body = { order: ["heater", "boiler"] };
    expect(core.writes()).toEqual([{ method: "PUT", path: ORDER, body }]);
    expect(closed).toHaveBeenCalledOnce();
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${ORDER}`, { consumers: [] });
    const dialog = await open();
    await twice(() => button(dialog, t("shell.devices.apply")).click());
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("bleibt bei einem Fehler mit der gewählten Reihenfolge offen", async () => {
    core.answer(`PUT ${ORDER}`, new ApiFailure(404, "consumer-not-found"));
    const dialog = await open();
    await moveFirstDown(dialog);
    await click(button(dialog, t("shell.devices.apply")));
    expect(alertText(dialog)).toBe(coreError("consumer-not-found"));
    expect(ids(dialog)).toEqual(["heater", "boiler"]);
    expect(closed).not.toHaveBeenCalled();
  });

  it("Schließen sendet nichts, das nächste Öffnen zeigt den gespeicherten Stand", async () => {
    const dialog = await open();
    await moveFirstDown(dialog);
    await click(find(dialog, "voltgate-dialog", "button.close"));
    expect(closed).toHaveBeenCalled();
    expect(core.writes()).toEqual([]);
    for (const value of [false, true]) {
      dialog.open = value;
      await idle();
    }
    expect(ids(dialog)).toEqual(["boiler", "heater"]);
  });
});
