import {
  createTestAddonContext,
  FakeClock,
  flushPromises,
  testStrategyImage,
} from "@voltgate/sdk/testing";
import type {
  AddonHistoryQuery,
  HistorySeries,
  ImageSlot,
  SettingValues,
  StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { ForecastStrategy } from "../src/forecast.js";

const H = 3_600_000;
const MIN = 60_000;
const QUARTER = 15 * MIN;
const TZ = "Europe/Berlin";
/** Montag, 2026-01-12 00:00 Europe/Berlin */
const NOW = Date.parse("2026-01-12T00:00:00+01:00");
const at = (hour: number, minute = 0) => NOW + hour * H + minute * MIN;

/** Nacht 0–6 Uhr 10 ct, Abend 17–22 Uhr 40 ct, sonst 25 ct (48 h) */
const TARIFF: ImageSlot[] = Array.from({ length: 48 }, (_, i) => ({
  start: at(i),
  end: at(i + 1),
  value: i % 24 < 6 ? 10 : i % 24 >= 17 && i % 24 < 22 ? 40 : 25,
}));
const NO_PV: ImageSlot[] = [{ start: at(0), end: at(48), value: 0 }];

/** Verlauf: Haus 2000 W von 17 bis 22 Uhr, sonst 0; Verbraucher 0; `days` Tage vor `to` */
/** Abend 17–22 Uhr 2000 W */
const EVENING = (hour: number) => (hour >= 17 && hour < 22 ? 2000 : 0);

function history(days = 28, demand: (hour: number) => number = EVENING) {
  return (query: AddonHistoryQuery): HistorySeries => {
    const from = Math.max(query.from, query.to - days * 24 * H);
    const points = (key: string) =>
      Array.from({ length: Math.round((query.to - from) / QUARTER) }, (_, i) => {
        const ts = from + i * QUARTER;
        const hour = new Date(ts + H).getUTCHours();
        const avg = key === "home.power" ? demand(hour) : 0;
        return { ts, avg, min: null, max: null, energy: null };
      });
    const keys = query.key.split(",");
    return { resolution: "15m", series: keys.map((key) => ({ key, points: points(key) })) };
  };
}

interface Scene {
  now?: number;
  soc?: number | { value: number; quality: "stale"; ts: number };
  capacity?: number | null;
  tariff?: ImageSlot[] | null;
  forecast?: ImageSlot[] | null;
  wallbox?: string;
  extraStorage?: number;
  /** Einstellungen des Speichers (`ImageNode.settings`) */
  settings?: Record<string, unknown>;
  /** Reserve, die der Speicher meldet (`battery@1/reserveSoc`) */
  reserve?: number;
}

function image(scene: Scene = {}) {
  const { now = NOW, soc = 10, capacity = 10_000, wallbox = "connected" } = scene;
  const storage = (id: string, wh: number | null) => ({
    id,
    type: "storage" as const,
    ...(scene.settings ? { settings: scene.settings } : {}),
    readings: {
      "battery@1/soc": soc,
      "battery@1/power": 0,
      "battery.control@1/mode": "normal",
      ...(wh === null ? {} : { "battery@1/capacity": wh }),
      ...(scene.reserve === undefined ? {} : { "battery@1/reserveSoc": scene.reserve }),
    },
  });
  return testStrategyImage({
    ts: now,
    timezone: TZ,
    tariff: scene.tariff === undefined ? TARIFF : scene.tariff,
    forecast: scene.forecast === undefined ? NO_PV : scene.forecast,
    nodes: [
      storage("speicher", capacity),
      ...(scene.extraStorage ? [storage("zweiter", scene.extraStorage)] : []),
      { id: "wallbox", readings: { "charger@1/status": wallbox } },
      { id: "heizstab" },
      { id: "pv", type: "producer", readings: { "meter.power@1/power": 0 } },
    ],
    consumers: [
      { id: "wallbox", kind: "charger", power: wallbox === "charging" ? 7000 : 0 },
      { id: "heizstab", kind: "switch", power: 0 },
    ],
  });
}

const target = (config: SettingValues = {}, node = "speicher"): StrategyTargetInput => ({
  node,
  type: "storage",
  config,
});

function setup(days = 28, demand: (hour: number) => number = EVENING) {
  const queries: AddonHistoryQuery[] = [];
  const respond = history(days, demand);
  const ctx = createTestAddonContext({
    clock: new FakeClock(NOW),
    history: (query) => {
      queries.push(query);
      return respond(query);
    },
  });
  const strategy = new ForecastStrategy();
  const run = (scene: Scene = {}, config: SettingValues = {}) =>
    strategy.evaluate(image(scene), [target(config)], scene.now ?? NOW, ctx);
  /** Erster Zyklus stößt das Profil an; danach ist es geladen */
  const warm = async (config: SettingValues = {}) => {
    await run({}, config);
    await flushPromises();
  };
  return { ctx, strategy, queries, run, warm };
}

const modeOf = (directives: { value?: unknown }[]) => directives.map((d) => d.value);

describe("strategy-battery/forecast: Netzladen", () => {
  it("ohne Laden jetzt ausdrücklich normal mit der Zeit des Netzladens", async () => {
    const { run, warm } = setup();
    await warm();
    expect(await run()).toEqual([
      {
        target: "speicher",
        kind: "battery-mode",
        value: "normal",
        until: NOW + 60_000,
        reason: { key: "strategy-battery.forecast.reason.planned", params: { time: "02:45" } },
      },
    ]);
  });

  it("lädt in der geplanten Viertelstunde bis zum Ziel und hört dort auf", async () => {
    const { run, warm } = setup();
    await warm();
    const charge = await run({ now: at(5, 45) });
    expect(charge).toEqual([
      expect.objectContaining({
        value: "charge",
        reason: {
          key: "strategy-battery.forecast.reason.charge",
          params: { soc: 16, from: "17:00", to: "21:00", price: 10, versus: 40 },
        },
      }),
    ]);
    expect(modeOf(await run({ now: at(5, 50), soc: 14 }))).toEqual(["charge"]);
    expect(modeOf(await run({ now: at(5, 55), soc: 17 }))).toEqual(["normal"]);
    // Ziel erreicht: in dieser Viertelstunde kein neuer Start
    expect(modeOf(await run({ now: at(5, 56), soc: 15 }))).toEqual(["normal"]);
  });

  it("Hysterese: kein Start unter 1 % der Kapazität", async () => {
    const { run, warm } = setup();
    await warm();
    // Letzte Minute der günstigen Zeit: 3000 W × 1 min × 0,85 ≈ 43 Wh < 100 Wh
    expect(modeOf(await run({ now: at(5, 59) }))).toEqual(["normal"]);
  });

  it("das gemerkte Ziel gilt bis zum Ende der Viertelstunde, auch wenn der Plan weniger vorsieht", async () => {
    const { run, warm } = setup();
    await warm();
    expect(modeOf(await run({ now: at(5, 45) }))).toEqual(["charge"]);
    expect(modeOf(await run({ now: at(5, 50), soc: 12 }, { maxSoc: 12 }))).toEqual(["charge"]);
    expect(modeOf(await run({ now: at(6), soc: 14 }, { maxSoc: 12 }))).toEqual(["normal"]);
  });

  it("Verbraucher der Halte-Liste des Speichers fehlen im Profil; kein hold bei laufender Wallbox", async () => {
    const queries: AddonHistoryQuery[] = [];
    const respond = history(28, EVENING);
    const ctx = createTestAddonContext({
      clock: new FakeClock(NOW),
      history: (query) => {
        queries.push(query);
        return respond(query);
      },
    });
    const strategy = new ForecastStrategy();
    const settings = { holdWhile: ["wallbox"] };
    const run = (scene: Scene) =>
      strategy.evaluate(image({ settings, ...scene }), [target({ historyDays: 14 })], NOW, ctx);
    await run({});
    await flushPromises();
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ key: "home.power,consumer:heizstab.power" });
    expect((queries[0].to - queries[0].from) / (24 * H)).toBe(14);
    // Halten, solange die Wallbox lädt, macht der Core; die Strategie bleibt beim Plan
    expect(modeOf(await run({ wallbox: "charging" }))).toEqual(["normal"]);
  });
});

describe("strategy-battery/forecast: fehlende Eingaben", () => {
  const reasonOf = async (scene: Scene, ctxSetup = setup()) => {
    await ctxSetup.warm();
    const [directive] = await ctxSetup.run(scene);
    expect(directive?.value).toBe("normal");
    return directive?.reason;
  };
  const key = (name: string) => `strategy-battery.forecast.reason.${name}`;

  it("Tarif, Prognose, Ladestand und Kapazität in dieser Reihenfolge", async () => {
    expect(await reasonOf({ tariff: null, forecast: null })).toEqual({ key: key("noTariff") });
    expect(await reasonOf({ forecast: null })).toEqual({ key: key("noForecast") });
    const stale = { value: 50, quality: "stale" as const, ts: 0 };
    expect(await reasonOf({ soc: stale, capacity: null })).toEqual({ key: key("noSoc") });
    expect(await reasonOf({ capacity: null })).toEqual({ key: key("noCapacity") });
  });

  it("Tarif ohne Slots in der Zukunft zählt als fehlend", async () => {
    const past = [{ start: at(-2), end: at(-1), value: 10 }];
    expect(await reasonOf({ tariff: past })).toEqual({ key: key("noTariff") });
  });

  it("weniger als 3 Tage Verlauf", async () => {
    expect(await reasonOf({}, setup(2))).toEqual({
      key: key("tooLittle"),
      params: { days: 2, min: 3 },
    });
  });

  it("Verlauf wird geladen: evaluate kehrt sofort zurück, auch wenn history nie antwortet", async () => {
    const { ctx, run } = setup();
    let calls = 0;
    ctx.history.query = () => {
      calls += 1;
      return new Promise<HistorySeries>(() => {});
    };
    expect(await run()).toEqual([
      expect.objectContaining({ value: "normal", reason: { key: key("loading") } }),
    ]);
    expect(await run()).toHaveLength(1);
    expect(calls).toBe(1);
  });
});

describe("strategy-battery/forecast: Ladeleistung und mehrere Speicher", () => {
  it("die gelernte Ladeleistung ersetzt das Feld", async () => {
    const { ctx, strategy, run, warm } = setup();
    await warm();
    const charging = image();
    charging.nodes[0].readings["battery.control@1/mode"] = {
      value: "charge",
      quality: "good",
      ts: 0,
    };
    charging.nodes[0].readings["battery@1/power"] = { value: -1000, quality: "good", ts: 0 };
    for (let i = 0; i < 20; i++) strategy.chargePower.observe(charging, "speicher", ctx.logger);
    const [directive] = await run({ now: at(5, 45) });
    // 1000 W × 15 min × 0,85 = 212,5 Wh → Ziel 12 %
    expect(directive?.reason.params).toMatchObject({ soc: 12 });
    const outlook = strategy.outlook(target(), image({ now: at(5, 45) }), at(5, 45), ctx);
    expect(outlook.note).toMatchObject({
      key: "strategy-battery.forecast.outlook.chargeLearned",
      params: { power: 1 },
    });
  });

  it("zwei Speicher teilen Bedarf und PV nach Kapazität", async () => {
    const { ctx, strategy, warm } = setup();
    await warm();
    const img = image({ extraStorage: 30_000 });
    await strategy.evaluate(img, [target(), target({}, "zweiter")], NOW, ctx);
    const demandOf = (node: string) =>
      strategy.outlook(target({}, node), img, NOW, ctx).note?.params?.demand;
    expect(demandOf("speicher")).toBe(2.5);
    expect(demandOf("zweiter")).toBe(7.5);
  });
});

describe("strategy-battery/forecast: Ausblick", () => {
  it("Netzlade-Viertelstunden als charge und Kurzinfo", async () => {
    const { ctx, strategy, warm } = setup();
    await warm();
    const outlook = strategy.outlook(target(), image(), NOW, ctx);
    // Je 13 Viertelstunden in beiden Nächten; der Core schneidet auf 24 h
    expect(outlook.slots).toHaveLength(26);
    expect(outlook.slots[0]).toEqual({
      ...{ start: at(2, 45), end: at(3), kind: "battery-mode", value: "charge" },
    });
    expect(outlook.slots[12]?.end).toBe(at(6));
    expect(outlook.slots.at(-1)?.end).toBe(at(30));
    expect(outlook.note).toEqual({
      key: "strategy-battery.forecast.outlook.charge",
      params: { energy: 9.4, soc: 90, demand: 10, pv: 0 },
    });
  });

  it("Kurzinfo bei fehlender Eingabe und ohne Netzladen", async () => {
    const { ctx, strategy, warm } = setup();
    await warm();
    expect(strategy.outlook(target(), image({ forecast: null }), NOW, ctx)).toEqual({
      slots: [],
      note: { key: "strategy-battery.forecast.outlook.noForecast" },
    });
    const tariff = TARIFF.slice(0, 24);
    expect(strategy.outlook(target(), image({ soc: 90, tariff }), NOW, ctx).note).toEqual({
      key: "strategy-battery.forecast.outlook.full",
    });
    const empty = { soc: 100, tariff, settings: { reserveSoc: 0 } };
    const full = strategy.outlook(target(), image(empty), NOW, ctx);
    const covered = { key: "strategy-battery.forecast.outlook.covered", params: { demand: 10 } };
    expect(full.note).toEqual(covered);
    // Ohne Feld am Speicher gilt die Reserve, die der Speicher meldet; das Feld geht vor
    const reported = strategy.outlook(target(), image({ soc: 100, tariff, reserve: 0 }), NOW, ctx);
    expect(reported.note).toEqual(covered);
    const field = { soc: 100, tariff, reserve: 0, settings: { reserveSoc: 10 } };
    expect(strategy.outlook(target(), image(field), NOW, ctx).note).toEqual(
      strategy.outlook(target(), image({ soc: 100, tariff }), NOW, ctx).note,
    );
  });

  it("Netzladen erst nach der Vorschau von 24 h: Kurzinfo und Grund nennen den Tag", async () => {
    const { ctx, strategy, run, warm } = setup();
    await warm();
    // Heute reicht der Speicher, geladen wird erst in der nächsten Nacht
    const outlook = strategy.outlook(target(), image({ soc: 90 }), NOW, ctx);
    expect(outlook.slots.every((slot) => slot.start >= at(24))).toBe(true);
    expect(outlook.note).toEqual({
      key: "strategy-battery.forecast.outlook.chargeTomorrow",
      params: { time: "02:45" },
    });
    expect((await run({ soc: 90 }))[0]?.reason).toEqual({
      key: "strategy-battery.forecast.reason.plannedTomorrow",
      params: { time: "02:45" },
    });
  });

  it("ändert keinen Zustand: evaluate danach wie ohne Ausblick", async () => {
    const withOutlook = setup();
    const without = setup();
    await withOutlook.warm();
    await without.warm();
    expect(modeOf(await withOutlook.run({ now: at(5, 45) }))).toEqual(["charge"]);
    await without.run({ now: at(5, 45) });
    const later = { now: at(5, 50), soc: 12 };
    withOutlook.strategy.outlook(target({ maxSoc: 12 }), image(later), later.now, withOutlook.ctx);
    expect(await withOutlook.run(later)).toEqual(await without.run(later));
  });
});

describe("strategy-battery/forecast: Für teure Stunden aufheben", () => {
  /** Nachmittag 12–17 Uhr 35 ct, Abend 17–22 Uhr 40 ct, sonst 45 ct; Bedarf 1000 W von 12 bis 22 Uhr */
  const tariff: ImageSlot[] = Array.from({ length: 48 }, (_, i) => ({
    start: at(i),
    end: at(i + 1),
    value: i % 24 >= 12 && i % 24 < 17 ? 35 : i % 24 >= 17 && i % 24 < 22 ? 40 : 45,
  }));
  const afternoon = (hour: number) => (hour >= 12 && hour < 22 ? 1000 : 0);
  // Wirkungsgrad 85 %: Laden lohnt sich nicht (35 / 0,85 + 1 > 40), nur Halten (35 + 1 < 40)
  const config = {};
  const scene = { now: at(16, 45), soc: 50, tariff };

  it("hält in der günstigen Viertelstunde mit Grund", async () => {
    const { run, warm } = setup(28, afternoon);
    await warm(config);
    expect(await run(scene, config)).toEqual([
      expect.objectContaining({
        value: "hold",
        reason: {
          key: "strategy-battery.forecast.reason.saved",
          params: { time: "20:45", price: 35, versus: 40 },
        },
      }),
    ]);
    const off = { ...config, saveForLater: false };
    expect(modeOf(await run(scene, off))).toEqual(["normal"]);
  });

  /** Ohne Preisabstand sieht der Plan kein Halten vor */
  const flat = tariff.map((slot) => ({ ...slot, value: 40 }));
  const reasonOf = (directives: { reason?: unknown }[]) => directives[0]?.reason;

  it("hold bleibt bis zur nächsten Viertelstunde, auch wenn der Plan kippt", async () => {
    const { run, warm } = setup(28, afternoon);
    await warm(config);
    const [first] = await run(scene, config);
    const tipped = await run({ ...scene, now: at(16, 50), tariff: flat }, config);
    expect(modeOf(tipped)).toEqual(["hold"]);
    expect(reasonOf(tipped)).toEqual(first?.reason);
    expect(modeOf(await run({ ...scene, now: at(17), tariff: flat }, config))).toEqual(["normal"]);
  });

  it("normal bleibt bis zur nächsten Viertelstunde und nennt deren Ende", async () => {
    const { run, warm } = setup(28, afternoon);
    await warm(config);
    const early = { ...scene, now: at(16, 30) };
    expect(modeOf(await run({ ...early, tariff: flat }, config))).toEqual(["normal"]);
    const wants = await run({ ...early, now: at(16, 40) }, config);
    expect(modeOf(wants)).toEqual(["normal"]);
    expect(reasonOf(wants)).toEqual({
      key: "strategy-battery.forecast.reason.heldNormal",
      params: { time: "16:45" },
    });
    expect(modeOf(await run(scene, config))).toEqual(["hold"]);
  });

  it("ein fehlender Tarif ergibt sofort normal, danach entscheidet der Plan neu", async () => {
    const { run, warm } = setup(28, afternoon);
    await warm(config);
    expect(modeOf(await run(scene, config))).toEqual(["hold"]);
    const missing = await run({ ...scene, now: at(16, 46), tariff: null }, config);
    expect(modeOf(missing)).toEqual(["normal"]);
    expect(modeOf(await run({ ...scene, now: at(16, 47) }, config))).toEqual(["hold"]);
  });

  it("eine geänderte Config entscheidet sofort neu", async () => {
    const { run, warm } = setup(28, afternoon);
    await warm(config);
    expect(modeOf(await run(scene, config))).toEqual(["hold"]);
    const off = { ...config, saveForLater: false };
    expect(modeOf(await run({ ...scene, now: at(16, 46) }, off))).toEqual(["normal"]);
  });

  it("Netzladen beginnt trotz festgelegtem normal", async () => {
    const { run, warm } = setup();
    await warm();
    const flatNight = TARIFF.map((slot) => ({ ...slot, value: 25 }));
    expect(modeOf(await run({ now: at(5, 45), tariff: flatNight }))).toEqual(["normal"]);
    expect(modeOf(await run({ now: at(5, 46) }))).toEqual(["charge"]);
  });

  it("Ausblick mit hold-Slots und Dauer in der Kurzinfo", async () => {
    const { ctx, strategy, warm } = setup(28, afternoon);
    await warm(config);
    const outlook = strategy.outlook(target(config), image(scene), scene.now, ctx);
    expect(outlook.slots).toEqual([
      { start: at(16, 45), end: at(17), kind: "battery-mode", value: "hold" },
    ]);
    expect(outlook.note).toEqual({
      key: "strategy-battery.forecast.outlook.holdOnly",
      params: { demand: 10, hold: "0:15" },
    });
  });
});
