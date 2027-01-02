// Dialoge unter „Haus“: Etage, Netzanschluss, Raum und Stromkreis (alle ohne Rückfrage)
import type { Asset, Circuit, FeedInRate, Room } from "@voltgate/sdk/schema";
import type { LitElement } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CircuitDialog } from "../src/pages/house/circuit-dialog.js";
import type { FloorDialog } from "../src/pages/house/floor-dialog.js";
import type { GridDialog } from "../src/pages/house/grid-dialog.js";
import type { RoomEditor } from "../src/pages/house/room-dialog.js";
import { t } from "../src/store.js";
import { assetInfo, HOUSE } from "./device-fixtures.js";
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
  hold,
  mount,
  submit,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/house/circuit-dialog.js");
await import("../src/pages/house/floor-dialog.js");
await import("../src/pages/house/grid-dialog.js");
await import("../src/pages/house/room-dialog.js");

const changed = vi.fn();
const onChanged = (event: Event) => changed((event as CustomEvent).detail);

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  changed.mockClear();
  document.addEventListener("voltgate-house-changed", onChanged);
});
afterEach(() => {
  document.removeEventListener("voltgate-house-changed", onChanged);
  core.restore();
});

const type = (root: LitElement, name: string, value: string) =>
  fill(find<HTMLInputElement>(root, `[name=${name}]`), value);

describe("voltgate-floor-dialog", () => {
  const FLOOR = "/api/v1/house/floors/kg";
  const open = (name: string | null) =>
    mount<FloorDialog>("voltgate-floor-dialog", { floor: { id: "kg", level: -1, name } });

  it.each([
    ["eigener Name", " Untergeschoss ", "Untergeschoss"],
    ["leer = Standardname", "  ", null],
  ])("%s", async (_name, text, name) => {
    core.answer(`PUT ${FLOOR}`, {});
    const dialog = await open("Alt");
    await type(dialog, "name", text);
    await submit(dialog);
    expect(core.writes()).toEqual([{ method: "PUT", path: FLOOR, body: { name } }]);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ room: null });
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${FLOOR}`);
    const dialog = await open("Alt");
    await twice(() => submit(dialog));
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("zeigt einen Fehler, die Eingabe bleibt", async () => {
    core.answer(`PUT ${FLOOR}`, new ApiFailure(404, "floor-not-found"));
    const dialog = await open(null);
    await type(dialog, "name", "Neu");
    await submit(dialog);
    expect(alertText(dialog)).toBe(coreError("floor-not-found"));
    expect(find<HTMLInputElement>(dialog, "input").value).toBe("Neu");
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("voltgate-grid-dialog", () => {
  const GRID = "/api/v1/house/grid";
  const open = () =>
    mount<GridDialog>("voltgate-grid-dialog", {
      ...{ open: true, limits: { maxCurrent: 35, maxPower: 11_000 } },
    });

  it("speichert Strom und Leistung in Watt", async () => {
    core.answer(`PUT ${GRID}`, {});
    const dialog = await open();
    expect(find<HTMLInputElement>(dialog, "[name=maxPower]").value).toBe("11");
    await type(dialog, "maxCurrent", "50");
    await type(dialog, "maxPower", "22.5");
    await submit(dialog);
    const body = { maxCurrent: 50, maxPower: 22_500 };
    expect(core.writes()).toEqual([{ method: "PUT", path: GRID, body }]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("ein leeres Feld heißt ohne Grenze", async () => {
    core.answer(`PUT ${GRID}`, {});
    const dialog = await open();
    await type(dialog, "maxPower", "");
    await submit(dialog);
    expect(core.writes()[0].body).toEqual({ maxCurrent: 35 });
  });

  it("zeigt einen Fehler", async () => {
    core.answer(`PUT ${GRID}`, new ApiFailure(400, "validation"));
    const dialog = await open();
    await submit(dialog);
    expect(alertText(dialog)).toBe(coreError("validation"));
    expect(changed).not.toHaveBeenCalled();
  });

  describe("Vergütung", () => {
    const FEED_IN = "/api/v1/house/feed-in";
    const START = { from: null, price: 7.7 };
    const LATER = { from: "2029-06-01", price: 7.31 };
    const limits = { maxCurrent: 35 };
    const openWith = (feedIn: FeedInRate[]) =>
      mount<GridDialog>("voltgate-grid-dialog", { open: true, limits, feedIn });
    const gridCall = { method: "PUT", path: GRID, body: limits };
    const feedInCall = (rates: FeedInRate[]) => ({ method: "PUT", path: FEED_IN, body: { rates } });

    it("mit höchstens einem Satz nur das erste Feld; unveränderte Sätze gehen nicht raus", async () => {
      core.answer(`PUT ${GRID}`, {});
      const dialog = await openWith([START]);
      expect(find<HTMLInputElement>(dialog, "[name=feedInStart]").value).toBe("7.70");
      expect(findAll(dialog, ".rate")).toEqual([]);
      await submit(dialog);
      expect(core.writes()).toEqual([gridCall]);
      expect(changed).toHaveBeenCalledExactlyOnceWith({ room: null, keepOpen: false });
    });

    it("fügt einen Satz ab einem Datum hinzu, zuerst die Vergütung, dann die Grenzen", async () => {
      core.answer(`PUT ${FEED_IN}`, {});
      core.answer(`PUT ${GRID}`, {});
      const dialog = await openWith([]);
      await type(dialog, "feedInStart", "7.7");
      await click(button(dialog, t("shell.house.circuit.feedInAdd")));
      await type(dialog, "feedInFrom", "2029-06-01");
      await type(dialog, "feedInPrice", "7.31");
      await submit(dialog);
      expect(core.writes()).toEqual([feedInCall([START, LATER]), gridCall]);
      expect(changed).toHaveBeenCalledOnce();
    });

    it("löscht einen Satz, die übrigen Zeilen behalten ihre Werte", async () => {
      core.answer(`PUT ${FEED_IN}`, {});
      core.answer(`PUT ${GRID}`, {});
      const last = { from: "2031-01-01", price: 6 };
      const dialog = await openWith([START, LATER, last]);
      await click(findAll(dialog, ".rate button")[0]);
      expect(findAll<HTMLInputElement>(dialog, ".rate input").map((each) => each.value)).toEqual([
        ...["2031-01-01", "6.00"],
      ]);
      await submit(dialog);
      expect(core.writes()[0]).toEqual(feedInCall([START, last]));
    });

    it("ein ungültiger Preis sendet nichts", async () => {
      const dialog = await openWith([START]);
      await type(dialog, "feedInStart", "101");
      await submit(dialog);
      expect(alertText(dialog)).toBe(t("shell.house.circuit.feedInPriceInvalid"));
      expect(core.writes()).toEqual([]);
    });

    it("ein Tippfehler im Zahlenfeld löscht den Satz nicht", async () => {
      const dialog = await openWith([START]);
      // Wie im Browser: Der Wert ist leer, das Feld meldet `badInput`
      const input = find<HTMLInputElement>(dialog, "[name=feedInStart]");
      Object.defineProperty(input, "validity", { value: { badInput: true } });
      await type(dialog, "feedInStart", "");
      await submit(dialog);
      expect(alertText(dialog)).toBe(t("shell.house.circuit.feedInPriceInvalid"));
      expect(core.writes()).toEqual([]);
    });

    it("abgelehnte Sätze: Grenzen bleiben unverändert", async () => {
      core.answer(`PUT ${FEED_IN}`, new ApiFailure(422, "feed-in-start-missing"));
      const dialog = await openWith([START, LATER]);
      await type(dialog, "feedInStart", "");
      await submit(dialog);
      expect(core.writes()).toEqual([feedInCall([LATER])]);
      expect(alertText(dialog)).toBe(coreError("feed-in-start-missing"));
      expect(changed).not.toHaveBeenCalled();
    });

    it("abgelehnte Grenzen nach gespeicherten Sätzen: Dialog bleibt offen", async () => {
      core.answer(`PUT ${FEED_IN}`, {});
      core.answer(`PUT ${GRID}`, new ApiFailure(400, "validation"));
      const dialog = await openWith([START]);
      await type(dialog, "feedInStart", "8");
      await submit(dialog);
      expect(alertText(dialog)).toBe(coreError("validation"));
      expect(changed).toHaveBeenCalledExactlyOnceWith({ room: null, keepOpen: true });
      expect(find<HTMLInputElement>(dialog, "[name=feedInStart]").value).toBe("8");
      // Die Seite hat neu geladen: Der zweite Versuch sendet nur noch die Grenzen
      dialog.feedIn = [{ from: null, price: 8 }];
      core.clear();
      core.answer(`PUT ${GRID}`, {});
      await submit(dialog);
      expect(core.writes()).toEqual([gridCall]);
    });

    it("zweimal auslösen speichert einmal", async () => {
      const release = hold(core, `PUT ${FEED_IN}`);
      core.answer(`PUT ${GRID}`, {});
      const dialog = await openWith([START]);
      await type(dialog, "feedInStart", "8");
      await twice(() => submit(dialog));
      expect(core.writes()).toHaveLength(1);
      await release();
      expect(core.writes()).toHaveLength(2);
      expect(changed).toHaveBeenCalledOnce();
    });
  });
});

describe("voltgate-room-editor", () => {
  const ROOMS = "/api/v1/house/rooms";
  const [technik] = HOUSE.rooms;
  const open = (room: Room | null, assets: Asset[] = []) =>
    mount<RoomEditor>("voltgate-room-editor", { room, floor: "kg", floors: HOUSE.floors, assets });

  it("legt einen Raum an", async () => {
    core.answer(`POST ${ROOMS}`, { ...technik, id: "waschkueche" });
    const editor = await open(null);
    await type(editor, "name", " Waschküche ");
    await click(find(editor, "voltgate-icon-picker", "button[data-value=fan]"));
    await submit(editor);
    const body = { name: "Waschküche", floor: "kg", icon: "fan" };
    expect(core.writes()).toEqual([{ method: "POST", path: ROOMS, body }]);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ room: "waschkueche" });
  });

  it("ändert Name und Etage", async () => {
    core.answer(`PUT ${ROOMS}/technik`, technik);
    const editor = await open(technik);
    await type(editor, "name", "Schuppen");
    await type(editor, "floor", "outside");
    await submit(editor);
    const body = { name: "Schuppen", floor: null, icon: "home" };
    expect(core.writes()).toEqual([{ method: "PUT", path: `${ROOMS}/technik`, body }]);
  });

  it("löscht einen leeren Raum", async () => {
    core.answer(`DELETE ${ROOMS}/technik`, { ok: true });
    const editor = await open(technik);
    await click(button(editor, t("shell.house.room.delete")));
    expect(core.writes()).toEqual([{ method: "DELETE", path: `${ROOMS}/technik` }]);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ room: null });
  });

  it("mit Geräten ist Löschen gesperrt", async () => {
    const editor = await open(technik, [assetInfo("boiler")]);
    const remove = button(editor, t("shell.house.room.delete"));
    expect(remove.hasAttribute("disabled")).toBe(true);
  });

  it.each([
    ["Anlegen", null, `POST ${ROOMS}`, "room-exists"],
    ["Ändern", technik, `PUT ${ROOMS}/technik`, "room-exists"],
  ])("%s: zeigt einen Fehler, die Eingabe bleibt", async (_name, room, key, code) => {
    core.answer(key, new ApiFailure(409, code));
    const editor = await open(room);
    await type(editor, "name", "Garage");
    await submit(editor);
    expect(alertText(editor)).toBe(coreError(code));
    expect(find<HTMLInputElement>(editor, "[name=name]").value).toBe("Garage");
    expect(changed).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehler beim Löschen", async () => {
    core.answer(`DELETE ${ROOMS}/technik`, new ApiFailure(409, "room-not-empty"));
    const editor = await open(technik);
    await click(button(editor, t("shell.house.room.delete")));
    expect(alertText(editor)).toBe(coreError("room-not-empty"));
  });
});

describe("voltgate-circuit-dialog", () => {
  const CIRCUITS = "/api/v1/house/circuits";
  const [werkstatt] = HOUSE.circuits;
  const meter = assetInfo("zaehler", { function: "measurement", switchable: false });
  const open = (circuit: Circuit | null, assets: Asset[] = [meter]) =>
    mount<CircuitDialog>("voltgate-circuit-dialog", {
      ...{ open: true, circuit, circuits: HOUSE.circuits, assets },
    });

  it("legt einen Stromkreis mit Grenzen und Zähler an", async () => {
    core.answer(`POST ${CIRCUITS}`, werkstatt);
    const dialog = await open(null);
    await type(dialog, "name", " Garage ");
    await type(dialog, "parent", "werkstatt");
    await type(dialog, "current", "16");
    await type(dialog, "power", "3.6");
    await type(dialog, "meter", "zaehler");
    await submit(dialog);
    const body = {
      ...{ name: "Garage", parent: "werkstatt", meter: "zaehler" },
      ...{ maxCurrent: 16, maxPower: 3600 },
    };
    expect(core.writes()).toEqual([{ method: "POST", path: CIRCUITS, body }]);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ room: null, keepOpen: false });
  });

  it("ändert einen Stromkreis", async () => {
    core.answer(`PUT ${CIRCUITS}/werkstatt`, werkstatt);
    const dialog = await open(werkstatt);
    await type(dialog, "name", "Werkbank");
    await submit(dialog);
    const body = {
      ...{ name: "Werkbank", parent: null, meter: null, maxCurrent: null, maxPower: null },
    };
    expect(core.writes()).toEqual([{ method: "PUT", path: `${CIRCUITS}/werkstatt`, body }]);
  });

  it("Löschen: zweimal auslösen ergibt eine Anfrage, „Speichern“ ist solange gesperrt", async () => {
    const release = hold(core, `DELETE ${CIRCUITS}/werkstatt`, { ok: true });
    const dialog = await open(werkstatt);
    await twice(() => button(dialog, t("shell.house.circuit.delete")).click());
    await submit(dialog);
    expect(core.writes()).toHaveLength(1);
    expect(button(dialog, t("shell.house.circuit.save")).hasAttribute("disabled")).toBe(true);
    await release();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("löscht einen leeren Stromkreis", async () => {
    core.answer(`DELETE ${CIRCUITS}/werkstatt`, { ok: true });
    const dialog = await open(werkstatt);
    await click(button(dialog, t("shell.house.circuit.delete")));
    expect(core.writes()).toEqual([{ method: "DELETE", path: `${CIRCUITS}/werkstatt` }]);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("ordnet ein Gerät zu, alle übrigen Felder bleiben", async () => {
    core.answer("PUT /api/v1/assets/boiler", {});
    const settings = { nominalPower: 2000 };
    const boiler = assetInfo("boiler", { name: "Boiler", icon: "drop", settings });
    const dialog = await open(werkstatt, [boiler]);
    await type(dialog, "assign", "boiler");
    await click(button(dialog, t("shell.house.circuit.assign")));
    const body = {
      ...{ function: "consumer", name: "Boiler", icon: "drop", room: "technik", settings },
      circuit: "werkstatt",
    };
    expect(core.writes()).toEqual([{ method: "PUT", path: "/api/v1/assets/boiler", body }]);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ room: null, keepOpen: true });
  });

  it("mit Geräten ist Löschen gesperrt", async () => {
    const dialog = await open(werkstatt, [assetInfo("boiler", { circuit: "werkstatt" })]);
    const remove = button(dialog, t("shell.house.circuit.delete"));
    expect(remove.hasAttribute("disabled")).toBe(true);
  });

  it.each([
    ["Ändern", "PUT", "circuit-cycle", (dialog: CircuitDialog) => submit(dialog)],
    [
      ...["Löschen", "DELETE", "circuit-not-empty"],
      (dialog: CircuitDialog) => click(button(dialog, t("shell.house.circuit.delete"))),
    ],
  ] as [string, string, string, (dialog: CircuitDialog) => Promise<void>][])(
    "%s: zeigt einen Fehler",
    async (_name, method, code, act) => {
      core.answer(`${method} ${CIRCUITS}/werkstatt`, new ApiFailure(409, code));
      const dialog = await open(werkstatt);
      await act(dialog);
      expect(alertText(dialog)).toBe(coreError(code));
      expect(changed).not.toHaveBeenCalled();
    },
  );

  it("zeigt einen Fehler beim Zuordnen", async () => {
    core.answer("PUT /api/v1/assets/zaehler", new ApiFailure(422, "meter-invalid"));
    const dialog = await open(werkstatt);
    await type(dialog, "assign", "zaehler");
    await click(button(dialog, t("shell.house.circuit.assign")));
    expect(alertText(dialog)).toBe(coreError("meter-invalid"));
    expect(findAll(dialog, "[data-testid=circuit-devices] .li")).toEqual([]);
  });
});
