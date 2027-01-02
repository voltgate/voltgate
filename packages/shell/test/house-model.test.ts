import type { AddonInfo, Asset, Circuit, LiveNode, Room, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import de from "../i18n/de.json" with { type: "json" };
import {
  circuitRows,
  feedInDraft,
  type FeedInField,
  feedInOf,
  feedInText,
  floorLabel,
  floorsTopDown,
  limitText,
  locationUsers,
  roomTiles,
  sameFeedIn,
  suggestedTimezone,
  timezoneLabel,
  treeRows,
} from "../src/pages/house/house-model.js";

/** Texte wie in der Shell: Schlüssel aus de.json, Parameter eingesetzt */
const t = (key: string, params: Record<string, string | number> = {}) => {
  const path = key.split(".").slice(1);
  let value: unknown = de;
  for (const part of path) value = (value as Record<string, unknown>)[part];
  return String(value).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
};

const room = (id: string, floor: string | null, sort = 0): Room => ({
  ...{ id, name: id, floor, icon: "home", sort },
});
const asset = (id: string, roomId: string | null, fn: Asset["function"]): Asset => ({
  ...{ id, device: id, function: fn, name: id, icon: null, room: roomId, circuit: null },
  ...{ switchable: false, capability: null, settings: {}, sort: 0, created: 0 },
});
const live = (id: string, power: number | null): LiveNode => ({
  ...{ id, type: "consumer", name: id, parent: null, power, quality: "good" },
});

describe("floorLabel", () => {
  it("Standardnamen mit und ohne Keller, Kurzformen ab dem 2. OG", () => {
    expect(floorLabel(-1, null, t)).toEqual({ short: "KG", name: "Keller" });
    expect(floorLabel(0, null, t)).toEqual({ short: "EG", name: "Erdgeschoss" });
    expect(floorLabel(1, null, t)).toEqual({ short: "OG", name: "Obergeschoss" });
    expect(floorLabel(2, null, t)).toEqual({ short: "2. OG", name: "2. Obergeschoss" });
    expect(floorLabel(3, null, t).short).toBe("3. OG");
  });

  it("eigener Name ersetzt nur den Namen", () => {
    expect(floorLabel(1, "Dachgeschoss", t)).toEqual({ short: "OG", name: "Dachgeschoss" });
  });

  it("Etagen von oben nach unten", () => {
    const floors = [-1, 0, 1].map((level) => ({ id: `l${level}`, level, name: null }));
    expect(floorsTopDown(floors).map((floor) => floor.level)).toEqual([1, 0, -1]);
  });
});

describe("roomTiles", () => {
  const rooms = [room("wasch", "kg", 2), room("technik", "kg", 1), room("garten", null)];
  const assets = [
    asset("trockner", "wasch", "consumer"),
    asset("waschmaschine", "wasch", "consumer"),
    asset("zaehler", "wasch", "measurement"),
    asset("speicher", "technik", "storage"),
  ];

  it("zählt alle Geräte, summiert nur Verbraucher, in ihrer Reihenfolge", () => {
    const values = [live("trockner", 800), live("waschmaschine", 1200), live("zaehler", 5000)];
    const tiles = roomTiles(rooms, "kg", assets, [...values, live("speicher", -2000)]);
    expect(tiles.map((tile) => [tile.room.id, tile.count, tile.power])).toEqual([
      ["technik", 1, null],
      ["wasch", 3, 2000],
    ]);
  });

  it("Verbraucher ohne guten Wert zählen nicht zur Leistung", () => {
    const stale = { ...live("waschmaschine", 1200), quality: "stale" as const };
    const power = (...nodes: LiveNode[]) => roomTiles(rooms, "kg", assets, nodes)[1]?.power;
    expect(power(live("trockner", 800), stale)).toBe(800);
    expect(power(stale)).toBeNull();
  });

  it("ohne Messwert keine Leistung; Außen = Etage null", () => {
    expect(roomTiles(rooms, "kg", assets, [live("trockner", null)])[1]?.power).toBeNull();
    expect(roomTiles(rooms, null, assets, []).map((tile) => tile.room.id)).toEqual(["garten"]);
  });
});

describe("Zeitzonen", () => {
  const SUMMER = Date.UTC(2026, 6, 1);
  it("Beschriftung mit Abkürzung und Versatz", () => {
    expect(timezoneLabel("Europe/Berlin", "de", SUMMER)).toBe("Europe/Berlin · MESZ (UTC+2)");
    expect(timezoneLabel("UTC", "de", SUMMER)).toBe("UTC (UTC+0)");
    expect(timezoneLabel("Asia/Kolkata", "de", SUMMER)).toMatch(/^Asia\/Kolkata.*\(UTC\+5:30\)$/);
  });

  it("schlägt die Zeitzone des Browsers vor, wenn nur UTC gespeichert ist", () => {
    expect(suggestedTimezone("Etc/UTC", "Europe/Berlin")).toBe("Europe/Berlin");
    expect(suggestedTimezone("America/New_York", "Europe/Berlin")).toBe("America/New_York");
  });
});

describe("Elektrik", () => {
  const circuit = (
    id: string,
    parent: string | null,
    sort: number,
    extra: Partial<Circuit> = {},
  ) => ({
    ...{ id, name: id, parent, maxCurrent: null, maxPower: null, meter: null, sort },
    ...extra,
  });
  const inCircuit = (id: string, circuitId: string | null, sort = 0): Asset => ({
    ...asset(id, null, "consumer"),
    circuit: circuitId,
    sort,
  });

  it("circuitRows: verschachtelt nach Elternkreis, mit Tiefe und Gerätenamen", () => {
    const circuits = [
      circuit("keller", null, 2),
      circuit("garage", null, 1),
      circuit("uv", "keller", 3),
    ];
    const assets = [
      inCircuit("trockner", "uv", 2),
      inCircuit("heizstab", "uv", 1),
      inCircuit("wb", "garage"),
    ];
    expect(circuitRows(circuits, assets).map((r) => [r.circuit.id, r.depth, r.devices])).toEqual([
      ["garage", 0, ["wb"]],
      ["keller", 0, []],
      ["uv", 1, ["heizstab", "trockner"]],
    ]);
  });

  it("treeRows: Verbraucher eines Elternknotens in einer Zeile, ohne Kreis gezählt", () => {
    const n = (id: string, type: SiteNode["type"], parent: string | null): SiteNode => ({
      ...{ id, type, name: id, parent, settings: {} },
    });
    const nodes = [
      n("netz", "grid", null),
      n("pv", "producer", "netz"),
      n("haus", "consumer", "netz"),
      n("garage", "circuit", "netz"),
      n("wallbox", "consumer", "garage"),
      n("auto2", "consumer", "garage"),
      n("pumpe", "consumer", "netz"),
    ];
    expect(treeRows(nodes).map((r) => [r.depth, r.type, r.names.join(","), r.unassigned])).toEqual([
      [0, "grid", "netz", false],
      [1, "producer", "pv", false],
      [1, "circuit", "garage", false],
      [2, "consumer", "wallbox,auto2", false],
      [1, "consumer", "haus,pumpe", true],
    ]);
    expect(treeRows([])).toEqual([]);
  });

  it("limitText: Strom je Phase und Leistung, sonst ohne Grenze", () => {
    expect(limitText({ maxCurrent: 35, maxPower: 24_000 }, t, "de")).toBe(
      "35 A je Phase · 24,0 kW",
    );
    expect(limitText({ maxCurrent: 16, maxPower: null }, t, "de")).toBe("16 A je Phase");
    expect(limitText({ maxPower: 11_000 }, t, "de")).toBe("11,0 kW");
    expect(limitText({}, t, "de")).toBe("ohne Grenze");
  });
});

describe("locationUsers", () => {
  const addon = (id: string, location: boolean, enabled = true) =>
    ({
      ...{ id, name: `${id}.name`, enabled, categories: ["device"] },
      permissions: location ? { location: "read" } : {},
    }) as AddonInfo;
  const weather = { provides: ["weather@1"] };
  const pv = { provides: ["forecast.pv@1"] };

  it("nur Addons mit permissions.location, aktiv und inaktiv", () => {
    const users = locationUsers(
      [addon("forecast-solar", true), addon("notify", false), addon("hello", true, false)],
      [pv],
      [],
    );
    expect(users.addons).toEqual([
      { id: "forecast-solar", name: "forecast-solar.name", enabled: true, categories: ["device"] },
      { id: "hello", name: "hello.name", enabled: false, categories: ["device"] },
    ]);
    expect(users.weatherOffer).toBe(false);
  });

  it("Wetter-Angebot nur, wenn kein installiertes Addon Wetter liefert", () => {
    expect(locationUsers([], [pv], [weather]).weatherOffer).toBe(true);
    expect(locationUsers([], [weather], [weather]).weatherOffer).toBe(false);
    expect(locationUsers([], [], [pv]).weatherOffer).toBe(false);
  });
});

describe("Vergütung für Einspeisung", () => {
  const RATES = [
    { from: null, price: 7.7 },
    { from: "2029-06-01", price: 7.315 },
  ];
  const field = (text: string, badInput = false): FeedInField => ({ text, badInput });
  const row = (from: FeedInField, price: FeedInField, id = 1) => ({ id, from, price });
  const key = (name: string) => ({ error: `shell.house.circuit.${name}` });

  it("Text mit zwei Nachkommastellen, ohne Satz „nicht eingetragen“", () => {
    expect(feedInText(RATES, "2027-01-02", t, "de")).toBe("7,70 ct/kWh");
    expect(feedInText(RATES, "2029-06-01", t, "de")).toMatch(/^7,3[12] ct\/kWh$/);
    expect(feedInText([{ from: null, price: 0 }], "2027-01-02", t, "de")).toBe("0,00 ct/kWh");
    expect(feedInText([], "2027-01-02", t, "de")).toBe("nicht eingetragen");
  });

  it("Entwurf und zurück ergibt dieselben Sätze", () => {
    const draft = feedInDraft(RATES);
    expect(draft.start).toEqual(field("7.70"));
    expect(draft.rows).toEqual([row(field("2029-06-01"), field("7.315"))]);
    expect(feedInOf(draft)).toEqual({ rates: RATES });
    expect(feedInDraft([])).toEqual({ start: field(""), rows: [] });
  });

  it("alles leer = keine Sätze, Komma erlaubt, 0 ist ein Satz", () => {
    expect(feedInOf({ start: field(""), rows: [] })).toEqual({ rates: [] });
    expect(feedInOf({ start: field(" "), rows: [row(field(""), field(""))] })).toEqual({
      rates: [],
    });
    expect(feedInOf({ start: field("7,7"), rows: [] })).toEqual({
      rates: [{ from: null, price: 7.7 }],
    });
    expect(feedInOf({ start: field("0"), rows: [] })).toEqual({
      rates: [{ from: null, price: 0 }],
    });
  });

  it("ein Tippfehler löscht nichts, sondern ist ein Fehler", () => {
    expect(feedInOf({ start: field("", true), rows: [] })).toEqual(key("feedInPriceInvalid"));
    const badDate = row(field("", true), field("7"));
    expect(feedInOf({ start: field("7"), rows: [badDate] })).toEqual(key("feedInDateMissing"));
    const badPrice = row(field("2029-06-01"), field("", true));
    expect(feedInOf({ start: field("7"), rows: [badPrice] })).toEqual(key("feedInPriceInvalid"));
  });

  it.each(["-1", "100.1", "abc"])("Preis %s ist ungültig", (text) => {
    expect(feedInOf({ start: field(text), rows: [] })).toEqual(key("feedInPriceInvalid"));
  });

  it("eine Zeile braucht Datum und Preis", () => {
    const start = field("7.7");
    const noDate = [row(field(""), field("7"))];
    expect(feedInOf({ start, rows: noDate })).toEqual(key("feedInDateMissing"));
    const noPrice = [row(field("2029-06-01"), field(""))];
    expect(feedInOf({ start, rows: noPrice })).toEqual(key("feedInPriceMissing"));
  });

  it("sameFeedIn vergleicht Datum, Preis und Anzahl", () => {
    expect(sameFeedIn(RATES, [...RATES])).toBe(true);
    expect(sameFeedIn(RATES, RATES.slice(0, 1))).toBe(false);
    expect(sameFeedIn(RATES.slice(0, 1), RATES)).toBe(false);
    expect(sameFeedIn(RATES, [RATES[0], { ...RATES[1], price: 7 }])).toBe(false);
  });
});
