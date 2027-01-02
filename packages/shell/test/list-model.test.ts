import type {
  Asset,
  ConsumerStatus,
  DeviceInfo,
  DeviceTypeInfo,
  Floor,
  Room,
  StrategyInfo,
} from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  controlOf,
  filterGroups,
  floorOptions,
  groupAssets,
  headline,
  headlineText,
  idleAddons,
  NO_FILTER,
  statusOf,
} from "../src/pages/devices/list-model.js";
import { deviceLabelOf, searchTextOf } from "../src/pages/devices/type-name.js";

const floors: Floor[] = [
  { id: "kg", level: -1, name: null },
  { id: "eg", level: 0, name: null },
  { id: "og", level: 1, name: null },
];
const room = (id: string, floor: string | null, sort = 0): Room => ({
  ...{ id, name: id[0].toUpperCase() + id.slice(1), floor, icon: "home", sort },
});
const ROOMS = [
  room("bad", "og"),
  room("kueche", "eg"),
  room("technik", "kg", 1),
  room("waschkueche", "kg", 0),
  room("garage", null),
  room("leer", "eg", 5),
];

const asset = (id: string, fn: Asset["function"], roomId: string | null, extra = {}): Asset => ({
  ...{ id, device: `d-${id}`, function: fn, name: id, icon: null, room: roomId, circuit: null },
  ...{ switchable: false, capability: null, settings: {}, sort: 0, created: 0 },
  ...extra,
});
const ASSETS = [
  asset("heizstab", "consumer", "technik", { switchable: true }),
  asset("batterie", "storage", "technik", { switchable: true }),
  asset("trockner", "consumer", "waschkueche"),
  asset("herd", "consumer", "kueche"),
  asset("wallbox", "consumer", "garage", { switchable: true }),
  asset("pv", "producer", null),
  asset("tarif", "service", null),
];
const device = (
  id: string,
  name = id,
  state: DeviceInfo["status"]["state"] = "ok",
): DeviceInfo => ({
  ...{
    id,
    addon: "shelly",
    type: "plug",
    name,
    enabled: true,
    created: 0,
    provides: [],
    model: null,
    identity: null,
  },
  status: { state, message: null },
});
const PLUG_TYPE: DeviceTypeInfo = {
  ...{ addon: "shelly", type: "plug", name: "shelly.type.plug", provides: [] },
  ...{ config: { fields: [] }, addonEnabled: true },
};
const DEVICES = [...ASSETS.map((a) => device(a.device)), device("neu", "Shelly Plug S")];

const consumer = (extra: Partial<ConsumerStatus> = {}): ConsumerStatus => ({
  ...{ id: "heizstab", name: "Heizstab", kind: "switch", device: "d-heizstab", priority: 1 },
  ...{ mode: "smart", on: true, power: 0, quality: "good", current: null, learnedPower: null },
  ...{ sessionEnergy: 0, reason: null, reachable: true, manual: null, circuits: [] },
  ...{ directive: null, threshold: null },
  ...extra,
});

const keys = (groups: { key: string }[]) => groups.map((group) => group.key);

describe("groupAssets", () => {
  it("Räume nach Etage von unten nach oben, Außen, ohne Raum, nicht eingeordnet, Dienste", () => {
    const groups = groupAssets(ASSETS, ROOMS, floors, DEVICES);
    expect(keys(groups)).toEqual([
      "waschkueche",
      "technik",
      "kueche",
      "garage",
      "none",
      "unassigned",
      "services",
    ]);
    expect(groups[1]?.floor?.id).toBe("kg");
    expect(groups[3]?.floor).toBeNull();
    expect(groups.find((g) => g.kind === "none")?.assets.map((a) => a.id)).toEqual(["pv"]);
    expect(groups.find((g) => g.kind === "unassigned")?.devices.map((d) => d.device.id)).toEqual([
      "neu",
    ]);
    expect(groups.at(-1)?.assets.map((a) => a.id)).toEqual(["tarif"]);
  });
});

describe("groupAssets: unvollständig eingeordnet", () => {
  const ESS = ["meter.power@1", "battery@1", "battery.control@1"];
  const connection = (id: string, provides: string[]): DeviceInfo => ({
    ...device(id),
    provides,
  });
  const at = (id: string, fn: Asset["function"], deviceId: string) =>
    asset(id, fn, "technik", { device: deviceId });
  const SUGGESTED = ["storage", "producer"] as const;
  const suggestedOf = (d: DeviceInfo) => (d.id === "ess" ? SUGGESTED : []);
  const pending = (assets: Asset[], devices: DeviceInfo[], of = suggestedOf) =>
    groupAssets(assets, ROOMS, floors, devices, of).find((g) => g.kind === "unassigned")?.devices ??
    [];

  it("ESS nur mit Speicher: unvollständig, es fehlt der Erzeuger", () => {
    const ess = connection("ess", ESS);
    expect(pending([at("speicher", "storage", "ess")], [ess])).toEqual([
      { device: ess, partial: true, missing: "producer" },
    ]);
  });

  it("ESS ohne `assets`: unvollständig ohne fehlende Funktion", () => {
    const ess = connection("ess", ESS);
    expect(pending([at("speicher", "storage", "ess")], [ess], () => [])).toEqual([
      { device: ess, partial: true, missing: null },
    ]);
  });

  it("vollständig: ESS mit Speicher und Erzeuger, go-e, Shelly als Messpunkt", () => {
    const assets = [
      at("speicher", "storage", "ess"),
      at("pv", "producer", "ess"),
      at("wallbox", "consumer", "goe"),
      at("zaehler", "measurement", "shelly"),
    ];
    const devices = [
      connection("ess", ESS),
      connection("goe", ["charger@1", "charger.phases@1", "meter.power@1"]),
      connection("shelly", ["switch@1", "meter.power@1"]),
    ];
    expect(pending(assets, devices)).toEqual([]);
  });

  it("Verbindung ohne Gerät: nicht unvollständig, sondern frei", () => {
    const ess = connection("ess", ESS);
    expect(pending([], [ess])).toEqual([{ device: ess, partial: false, missing: null }]);
  });

  it("Filter nach Funktion blendet beide aus", () => {
    const groups = groupAssets(
      [at("speicher", "storage", "ess")],
      ROOMS,
      floors,
      [connection("ess", ESS), connection("frei", ESS)],
      suggestedOf,
    );
    expect(groups.find((g) => g.kind === "unassigned")?.devices).toHaveLength(2);
    const filtered = filterGroups(groups, { ...NO_FILTER, fn: "storage" }, () => "");
    expect(filtered.some((g) => g.kind === "unassigned")).toBe(false);
  });
});

describe("filterGroups", () => {
  const groups = groupAssets(ASSETS, ROOMS, floors, DEVICES);
  const typeName = (id: string) => (id === "d-herd" ? "Shelly Pro 1PM" : "Typ");

  it("Etage: Räume der Etage, Außen bzw. Dienste; „Ohne Raum“ nur bei Alle", () => {
    expect(keys(filterGroups(groups, { ...NO_FILTER, floor: "kg" }, typeName))).toEqual([
      "waschkueche",
      "technik",
    ]);
    expect(keys(filterGroups(groups, { ...NO_FILTER, floor: "outside" }, typeName))).toEqual([
      "garage",
    ]);
    expect(keys(filterGroups(groups, { ...NO_FILTER, floor: "services" }, typeName))).toEqual([
      "services",
    ]);
    expect(filterGroups(groups, NO_FILTER, typeName)).toHaveLength(groups.length);
  });

  it("Suche trifft das Modell und den Typnamen der Verbindung", () => {
    const types = [{ ...PLUG_TYPE }];
    const withModel = DEVICES.map((d) =>
      d.id === "d-herd" ? { ...d, model: "Shelly Pro 1PM" } : d,
    );
    const text = (id: string) =>
      searchTextOf(
        withModel.find((d) => d.id === id),
        types,
      );
    const search = (query: string) =>
      filterGroups(groups, { ...NO_FILTER, query }, text).flatMap((g) => g.assets.map((a) => a.id));
    expect(search("pro 1pm")).toEqual(["herd"]);
    expect(search("type.plug")).toContain("herd");
    expect(
      deviceLabelOf(
        withModel.find((d) => d.id === "d-herd"),
        types,
      ),
    ).toBe("Shelly Pro 1PM");
    expect(deviceLabelOf(DEVICES[0], types)).toBe("shelly.type.plug");
  });

  it("Funktion blendet „Nicht eingeordnet“ aus", () => {
    const storage = filterGroups(groups, { ...NO_FILTER, fn: "storage" }, typeName);
    expect(keys(storage)).toEqual(["technik"]);
    expect(storage[0]?.assets.map((a) => a.id)).toEqual(["batterie"]);
  });

  it("Suche trifft Name, Typ und Raum ohne Groß- und Kleinschreibung", () => {
    const search = (query: string) =>
      filterGroups(groups, { ...NO_FILTER, query }, typeName).flatMap((g) => [
        ...g.assets.map((a) => a.id),
        ...g.devices.map((d) => d.device.id),
      ]);
    expect(search("HEIZ")).toEqual(["heizstab"]);
    expect(search("pro 1pm")).toEqual(["herd"]);
    expect(search("garage")).toEqual(["wallbox"]);
    expect(search("plug s")).toEqual(["neu"]);
  });
});

describe("idleAddons: aktive Addons ohne Gerät", () => {
  const type = (addon: string, id: string, addonEnabled = true): DeviceTypeInfo => ({
    ...PLUG_TYPE,
    ...{ addon, type: id, name: `${addon}.type.${id}`, addonEnabled },
  });
  const TYPES = [
    PLUG_TYPE,
    type("open-meteo", "weather"),
    type("notify", "ntfy"),
    type("notify", "telegram"),
    type("tapo", "plug", false),
  ];
  const names: Record<string, string> = { "open-meteo": "Wetter", notify: "Benachrichtigungen" };
  const idle = () =>
    idleAddons(
      TYPES,
      DEVICES,
      (id) => names[id] ?? id,
      (key) => key.split(".").pop() ?? key,
    );

  it("nur aktive Addons mit Gerätetypen und ohne Verbindung, nach Name", () => {
    // shelly hat Verbindungen, tapo ist nicht aktiv
    expect(idle().map((maker) => [maker.addon, maker.name, maker.summary])).toEqual([
      ["notify", "Benachrichtigungen", "ntfy, telegram"],
      ["open-meteo", "Wetter", "weather"],
    ]);
  });

  it("stehen unter „Nicht eingeordnet“, auch ohne offene Verbindung", () => {
    const groups = groupAssets([], ROOMS, floors, [], () => [], idle());
    expect(groups.map((g) => [g.key, g.addons.map((m) => m.addon)])).toEqual([
      ["unassigned", ["notify", "open-meteo"]],
    ]);
  });

  it("Suche über Name und Gerätetypen; ein Funktionsfilter blendet sie aus", () => {
    const groups = groupAssets([], ROOMS, floors, [], () => [], idle());
    const addons = (filter: typeof NO_FILTER) =>
      filterGroups(groups, filter, () => "").flatMap((g) => g.addons.map((m) => m.addon));
    expect(addons({ ...NO_FILTER, query: "wetter" })).toEqual(["open-meteo"]);
    expect(addons({ ...NO_FILTER, query: "telegram" })).toEqual(["notify"]);
    expect(addons({ ...NO_FILTER, fn: "service" })).toEqual([]);
    expect(addons({ ...NO_FILTER, floor: "kg" })).toEqual([]);
  });
});

describe("headline", () => {
  it("zählt Geräte ohne Dienste, belegte Räume, geregelte Verbraucher und Speicher", () => {
    expect(headline(ASSETS)).toEqual({ devices: 6, rooms: 4, controlled: 3, services: 1 });
  });
});

describe("statusOf", () => {
  const time = () => "13:30";

  it("Handschaltung vor dem Zustand der Verbindung", () => {
    const manual = { mode: "on" as const, since: 0, until: 1 };
    expect(statusOf(consumer({ manual }), device("x"), time)).toEqual({
      key: "shell.devices.status.manualUntil",
      params: { time: "13:30" },
      variant: "warning",
    });
    const keep = consumer({ manual: { ...manual, until: null } });
    expect(statusOf(keep, device("x", "x", "error"), time).key).toBe("shell.devices.status.manual");
  });

  it("Zustand der Verbindung; ausgeschaltete Verbraucher zeigen „aus“", () => {
    expect(statusOf(undefined, device("x"), time)).toEqual({
      key: "shell.devices.status.ok",
      variant: "success",
    });
    expect(statusOf(consumer({ on: false }), device("x"), time).key).toBe(
      "shell.devices.status.off",
    );
    expect(statusOf(consumer({ on: false, kind: "meter" }), device("x"), time).key).toBe(
      "shell.devices.status.ok",
    );
    expect(statusOf(consumer({ on: false }), device("x", "x", "offline"), time)).toEqual({
      key: "shell.devices.status.offline",
      variant: "warning",
    });
    expect(statusOf(undefined, undefined, time).key).toBe("shell.devices.status.offline");
  });
});

describe("controlOf", () => {
  const heizstab = ASSETS[0];
  const strategies = [
    { name: "Netzladen nach Preis", enabledTargets: ["batterie"] },
  ] as unknown as StrategyInfo[];

  const admin = { scope: "admin" as const, switchable: "all" as const };
  const reader = { scope: "read" as const, switchable: [] };

  it("Modus-Schalter, wenn die Sitzung schalten darf, sonst der Modus mit Schloss", () => {
    expect(controlOf(heizstab, consumer(), admin, [])).toEqual({ kind: "switch", mode: "smart" });
    const granted = { scope: "read" as const, switchable: [heizstab.id] };
    expect(controlOf(heizstab, consumer(), granted, [])).toEqual({
      kind: "switch",
      mode: "smart",
    });
    const other = { scope: "read" as const, switchable: ["batterie"] };
    expect(controlOf(heizstab, consumer({ mode: "on" }), other, [])).toEqual({
      kind: "mode",
      mode: "on",
    });
    expect(controlOf(heizstab, consumer({ mode: "on" }), reader, [])).toEqual({
      kind: "mode",
      mode: "on",
    });
  });

  it("Handschaltung am Gerät geht dem gesetzten Modus vor", () => {
    const manual = (mode: "on" | "off") => ({ mode, since: 0, until: null });
    const on = consumer({ mode: "off", manual: manual("on") });
    expect(controlOf(heizstab, on, admin, [])).toEqual({ kind: "switch", mode: "on" });
    expect(controlOf(heizstab, on, reader, [])).toEqual({ kind: "mode", mode: "on" });
    const off = consumer({ mode: "smart", manual: manual("off") });
    expect(controlOf(heizstab, off, admin, [])).toEqual({ kind: "switch", mode: "off" });
  });

  it("ohne Erlaubnis bzw. Art meter „Nur Messen“", () => {
    const trockner = ASSETS[2];
    expect(controlOf(trockner, consumer({ kind: "meter" }), admin, [])).toEqual({
      kind: "measure",
    });
    expect(controlOf(heizstab, consumer({ kind: "meter" }), admin, [])).toEqual({
      kind: "measure",
    });
  });

  it("Speicher mit Strategie bzw. Normal, andere Funktionen ohne Steuerung", () => {
    const batterie = ASSETS[1];
    expect(controlOf(batterie, undefined, reader, strategies)).toEqual({
      kind: "strategy",
      name: "Netzladen nach Preis",
    });
    expect(controlOf(batterie, undefined, reader, [])).toEqual({ kind: "strategy", name: null });
    expect(controlOf(ASSETS[5], undefined, admin, strategies)).toEqual({ kind: "none" });
  });
});

describe("headlineText und floorOptions", () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    params ? `${key.split(".").pop()}(${Object.values(params).join(",")})` : key.split(".").pop()!;

  it("nennt Räume und Dienste nur, wenn es sie gibt", () => {
    expect(headlineText({ devices: 16, rooms: 11, controlled: 7, services: 2 }, t)).toBe(
      "devices(16) rooms(11) · controlled(7) · services(2)",
    );
    expect(headlineText({ devices: 1, rooms: 0, controlled: 0, services: 1 }, t)).toBe(
      "devicesOne · controlled(0) · servicesOne",
    );
  });

  it("Etagen von unten nach oben, Außen und Dienste nur belegt", () => {
    const labels = (rooms: Room[], assets: Asset[]) =>
      floorOptions(floors, rooms, assets, t).map((option) => option.value);
    expect(labels(ROOMS, ASSETS)).toEqual(["all", "kg", "eg", "og", "outside", "services"]);
    expect(labels([], [])).toEqual(["all", "kg", "eg", "og"]);
  });
});
