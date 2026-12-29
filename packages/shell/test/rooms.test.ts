// Reiter „Etagen & Räume“: Anzahl der Etagen und Keller
import type { VoltgateStepper, VoltgateToggle } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HouseRooms } from "../src/pages/house/rooms.js";
import { HOUSE } from "./device-fixtures.js";
import {
  alertText,
  ApiFailure,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  mount,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/house/rooms.js");

const FLOORS = "/api/v1/house/floors";
const floor = (id: string, level: number) => ({ id, level, name: null });
const house = (...floors: ReturnType<typeof floor>[]) => ({ ...HOUSE, floors });
const TWO = house(floor("kg", -1), floor("eg", 0));

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ "GET /api/v1/house": TWO, "GET /api/v1/assets": { assets: [] } });
});
afterEach(() => core.restore());

const open = () => mount<HouseRooms>("voltgate-house-rooms");
const stepper = (page: HouseRooms) => find<VoltgateStepper>(page, "voltgate-stepper");
const basement = (page: HouseRooms) => find<VoltgateToggle>(page, "voltgate-toggle");
/** Klick auf „+“ */
const increase = (page: HouseRooms) => click(findAll(stepper(page), "button")[1]);

describe("voltgate-house-rooms: Etagen", () => {
  it("speichert die Anzahl und lädt das Haus neu", async () => {
    core.answer(`PUT ${FLOORS}`, { floors: [] });
    const page = await open();
    core.answer("GET /api/v1/house", house(...TWO.floors, floor("og", 1)));
    await increase(page);
    const body = { count: 3, basement: true };
    expect(core.writes()).toEqual([{ method: "PUT", path: FLOORS, body }]);
    expect(stepper(page).value).toBe(3);
    expect(findAll(page, "[data-floor=og]")).toHaveLength(1);
  });

  it("speichert „unterste ist Keller“", async () => {
    core.answer(`PUT ${FLOORS}`, { floors: [] });
    const page = await open();
    core.answer("GET /api/v1/house", house(floor("eg", 0), floor("og", 1)));
    await click(basement(page));
    const body = { count: 2, basement: false };
    expect(core.writes()).toEqual([{ method: "PUT", path: FLOORS, body }]);
    expect(basement(page).checked).toBe(false);
  });

  it("die Anzahl steht nach einem Fehler wieder auf dem gespeicherten Stand", async () => {
    core.answer(`PUT ${FLOORS}`, new ApiFailure(422, "floors-invalid"));
    const page = await open();
    await increase(page);
    expect(alertText(page)).toBe(coreError("floors-invalid"));
    expect(stepper(page).value).toBe(2);
  });

  it("der Keller-Schalter springt nach einem Fehler zurück", async () => {
    core.answer(`PUT ${FLOORS}`, new ApiFailure(409, "floor-not-empty"));
    const page = await open();
    await click(basement(page));
    expect(alertText(page)).toBe(coreError("floor-not-empty"));
    expect(basement(page).checked).toBe(true);
  });
});
