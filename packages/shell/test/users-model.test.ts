import type { Asset, DeviceInfo, Floor, Room } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  grantCount,
  grantSummary,
  grantTree,
  lastLoginText,
  roomState,
  suggestLogin,
  toggleRoom,
} from "../src/pages/users/users-model.js";

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

const TZ = "Europe/Berlin";
const NOW = Date.parse("2026-12-18T12:40:00+01:00");

describe("lastLoginText", () => {
  it("heute und gestern mit Uhrzeit in der Zeitzone der Anlage, sonst das Datum", () => {
    const today = Date.parse("2026-12-18T12:31:00+01:00");
    expect(lastLoginText(today, NOW, TZ, t)).toBe('shell.users.today {"time":"12:31"}');
    const yesterday = Date.parse("2026-12-17T21:14:00+01:00");
    expect(lastLoginText(yesterday, NOW, TZ, t)).toBe('shell.users.yesterday {"time":"21:14"}');
    const earlier = Date.parse("2026-12-03T08:00:00+01:00");
    expect(lastLoginText(earlier, NOW, TZ, t, "de")).toBe("03.12.2026");
  });

  it("ohne Anmeldung „noch nie“", () => {
    expect(lastLoginText(null, NOW, TZ, t)).toBe("shell.users.never");
  });

  it("Mitternacht in der Zeitzone, nicht in UTC", () => {
    const justAfter = Date.parse("2026-12-18T00:05:00+01:00");
    expect(lastLoginText(justAfter, NOW, TZ, t)).toBe('shell.users.today {"time":"00:05"}');
  });
});

describe("grantSummary", () => {
  it("Admin alle, User nach Anzahl", () => {
    expect(grantSummary({ role: "admin", grants: [] }, t)).toBe("shell.users.grantsAll");
    expect(grantSummary({ role: "user", grants: [] }, t)).toBe("shell.users.grantsNone");
    expect(grantSummary({ role: "user", grants: ["a"] }, t)).toBe("shell.users.grantsOne");
    expect(grantSummary({ role: "user", grants: ["a", "b"] }, t)).toBe(
      'shell.users.grantsCount {"count":2}',
    );
  });
});

describe("suggestLogin", () => {
  it("erstes Wort, klein, Umlaute umschrieben, nur erlaubte Zeichen", () => {
    expect(suggestLogin("Jonas Keller")).toBe("jonas");
    expect(suggestLogin("  Jürgen  Groß")).toBe("juergen");
    expect(suggestLogin("Renée")).toBe("renee");
    expect(suggestLogin("Anna-Lena")).toBe("anna-lena");
    expect(suggestLogin("")).toBe("");
    expect(suggestLogin("x".repeat(40))).toHaveLength(32);
  });
});

const FLOORS: Floor[] = [
  { id: "kg", level: -1, name: null },
  { id: "eg", level: 0, name: null },
];
const ROOMS: Room[] = [
  { id: "kueche", name: "Küche", floor: "eg", icon: "home", sort: 0 },
  { id: "technik", name: "Technik", floor: "kg", icon: "home", sort: 0 },
  { id: "garten", name: "Garten", floor: null, icon: "tree", sort: 0 },
];
const asset = (
  id: string,
  fn: Asset["function"],
  room: string | null,
  switchable = true,
): Asset => ({
  ...{ id, device: id, function: fn, name: id, icon: null, room, circuit: null, switchable },
  ...{ capability: null, settings: {}, sort: 0, created: 0 },
});
const device = (id: string, provides: string[]): DeviceInfo => ({
  ...{
    id,
    addon: "simulator",
    type: "x",
    name: id,
    enabled: true,
    created: 0,
    provides,
    model: null,
    identity: null,
  },
  status: { state: "ok", message: null },
});
const GRANT_ASSETS = [
  asset("kaffee", "consumer", "kueche"),
  asset("herd", "consumer", "kueche", false),
  asset("licht", "consumer", "kueche"),
  asset("zaehler", "measurement", "kueche", false),
  asset("speicher", "storage", "technik"),
  asset("pumpe", "consumer", "garten"),
  asset("wallbox", "consumer", null),
  asset("haus", "consumer", null, false),
];
const GRANT_DEVICES = [
  ...["kaffee", "herd", "licht", "pumpe"].map((id) => device(id, ["switch@1", "meter.power@1"])),
  device("zaehler", ["meter.power@1"]),
  device("speicher", ["battery@1"]),
  device("wallbox", ["charger@1"]),
  device("haus", ["meter.power@1"]),
];

describe("grantTree", () => {
  const tree = grantTree(GRANT_ASSETS, GRANT_DEVICES, ROOMS, FLOORS);

  it("Räume von unten nach oben, Außen, dann ohne Raum; nur freigebbare Geräte", () => {
    expect(tree.map((room) => room.key)).toEqual(["technik", "kueche", "garten", "none"]);
    const kueche = tree[1];
    expect(kueche.items.map((item) => [item.asset.id, item.locked])).toEqual([
      ["kaffee", false],
      ["herd", true],
      ["licht", false],
    ]);
    expect(tree[3].items.map((item) => item.asset.id)).toEqual(["wallbox"]);
  });

  it("roomState und toggleRoom zählen nur Geräte mit Erlaubnis", () => {
    const kueche = tree[1];
    expect(roomState(kueche, [])).toBe("none");
    expect(roomState(kueche, ["kaffee", "herd"])).toBe("some");
    expect(roomState(kueche, ["kaffee", "licht"])).toBe("all");
    expect(toggleRoom(kueche, ["herd", "pumpe"])).toEqual(["herd", "pumpe", "kaffee", "licht"]);
    expect(toggleRoom(kueche, ["kaffee", "licht", "herd", "pumpe"])).toEqual(["herd", "pumpe"]);
  });

  it("grantCount: freigegeben von freigebbar und erlaubt", () => {
    expect(grantCount(tree, ["kaffee", "herd", "speicher"])).toEqual({ granted: 2, total: 5 });
  });
});
