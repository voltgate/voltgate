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
  OutlookStorage,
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

  it("lädt in der geplanten Viertelstunde, bis der Plan nichts mehr vorsieht", async () => {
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
    // Ziel 16 % erreicht, der Plan will noch: weiter mit nachgerücktem Ziel (5 min × 3000 W × 0,85)
    const further = await run({ now: at(5, 55), soc: 17 });
    expect(modeOf(further)).toEqual(["charge"]);
    expect(further[0]?.reason.params).toMatchObject({ soc: 19 });
    // Ziel erreicht und der Plan will nichts mehr (maxSoc): Ende, in dieser Viertelstunde kein neuer Start
    expect(modeOf(await run({ now: at(5, 57), soc: 20 }, { maxSoc: 20 }))).toEqual(["normal"]);
    expect(modeOf(await run({ now: at(5, 57), soc: 15 }))).toEqual(["normal"]);
  });

  it("Hysterese: kein Start unter 1 % der Kapazität, auch nicht mit PV-Überschuss darüber", async () => {
    const { run, warm } = setup();
    await warm();
    // Letzte Minute der günstigen Zeit: 3000 W × 1 min × 0,85 ≈ 43 Wh < 100 Wh
    expect(modeOf(await run({ now: at(5, 59) }))).toEqual(["normal"]);
    // 2,6 kW PV bringen in 15 min 650 Wh, das Netz nur (750 − 650) × 0,85 = 85 Wh
    const sunny = [
      { start: at(5, 45), end: at(6), value: 2600 },
      { start: at(6), end: at(48), value: 0 },
    ];
    const [directive] = await run({ now: at(5, 45), forecast: sunny });
    expect(directive).toMatchObject({
      value: "normal",
      reason: { key: "strategy-battery.forecast.reason.heldNormal", params: { time: "06:00" } },
    });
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

describe("strategy-battery/forecast: Netzladen mit PV und am Übergang", () => {
  const SEC = 1000;
  /** Bis `until` 14,9 ct, abends 17–21 Uhr 30 ct, sonst 26 ct */
  const cheapUntil = (until: number): ImageSlot[] =>
    Array.from({ length: 96 }, (_, i) => {
      const [start, hour] = [at(0, i * 15), i / 4];
      const value = start < until ? 14.9 : hour >= 17 && hour < 21 ? 30 : 26;
      return { start, end: start + QUARTER, value };
    });
  /** 3 kW PV von 9 bis 11 Uhr */
  const sun = [
    { start: at(9), end: at(11), value: 3000 },
    { start: at(11), end: at(24), value: 0 },
  ];
  const plant = { capacity: 10_700, settings: { chargePower: 4000, reserveSoc: 10 } };

  /** Gemessener Ladestand: lädt mit `watts`, das Gerät meldet ihn nur etwa alle 2 min (1,2–1,4 %) */
  function meter(start: number, watts: number) {
    return (elapsedMs: number) => {
      const steps = Math.floor(elapsedMs / (2 * MIN));
      return start + steps * ((watts * 2) / 60 / plant.capacity) * 100;
    };
  }

  it("wie am 01.01.2027: lädt ohne Lücke und nennt nie die laufende Viertelstunde als Beginn", async () => {
    const { run, warm } = setup(28, () => 500);
    await warm();
    const soc = meter(18.4, 4000);
    const tariff = cheapUntil(at(10));
    const modes: unknown[] = [];
    for (let t = 0; t < QUARTER; t += 10 * SEC) {
      const now = at(9, 45) + t;
      const scene = { ...plant, now, soc: soc(t), tariff, forecast: sun };
      const [directive] = await run(scene);
      modes.push(directive?.value);
      if (directive?.value === "normal") {
        expect(directive.reason).not.toMatchObject({
          key: "strategy-battery.forecast.reason.planned",
        });
      }
    }
    const end = modes.indexOf("normal");
    // Ohne Lücke bis mindestens eine Minute vor dem Ende; einmal beendet bleibt es dabei
    expect(end === -1 || end * 10 * SEC >= QUARTER - MIN).toBe(true);
    if (end >= 0) expect(modes.slice(end).every((mode) => mode === "normal")).toBe(true);
  });

  /** Lädt ab 9:45, meldet `restMs` vor 10:00 mehr als das Ziel und läuft bis 10:01 weiter */
  async function across(restMs: number, tariff: ImageSlot[], values: SettingValues = {}) {
    const config = { saveForLater: false, ...values };
    const { run, warm } = setup(28, () => 500);
    await warm(config);
    const scene = { ...plant, tariff };
    const first = await run({ ...scene, now: at(9, 45), soc: 18 }, config);
    const atEnd = await run({ ...scene, now: at(10) - restMs, soc: 27.5 }, config);
    const later = await run({ ...scene, now: at(10) - restMs + 5 * SEC, soc: 27.5 }, config);
    const next = await run({ ...scene, now: at(10), soc: 27.5 }, config);
    return modeOf([...first, ...atEnd, ...later, ...next]);
  }

  it("zwei günstige Viertelstunden: kein normal am Übergang", async () => {
    const all = ["charge", "charge", "charge", "charge"];
    expect(await across(11 * SEC, cheapUntil(at(10, 15)))).toEqual(all);
    expect(await across(40 * SEC, cheapUntil(at(10, 15)))).toEqual(all);
    // Die zweite plant unter 1 % (bis maxSoc fehlen 0,5 %)
    expect(await across(11 * SEC, cheapUntil(at(10, 15)), { maxSoc: 28 })).toEqual(all);
  });

  it("lädt die nächste Viertelstunde nicht, endet das Laden", async () => {
    const modes = await across(8 * SEC, cheapUntil(at(10)));
    expect(modes).toEqual(["charge", "normal", "normal", "normal"]);
  });

  it("nach dem Ende gilt normal bis zum Ende der Viertelstunde, auch wenn der Plan laden will", async () => {
    const { run, warm } = setup();
    await warm();
    await run({ now: at(5, 45) });
    await run({ now: at(5, 50), soc: 17 }, { maxSoc: 17 });
    const [directive] = await run({ now: at(5, 51), soc: 15 });
    expect(directive).toMatchObject({
      value: "normal",
      reason: { key: "strategy-battery.forecast.reason.heldNormal", params: { time: "06:00" } },
    });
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

  it("Verlauf nicht geladen: sagt das auch im Ausblick, nach einer Stunde klappt es wieder", async () => {
    const { ctx, strategy, run, warm } = setup();
    const { history: working } = ctx;
    ctx.history = {
      ...working,
      query: () => Promise.reject(new Error("RPC message exceeds 1048576 bytes")),
    };
    await warm();
    expect(await run()).toEqual([
      expect.objectContaining({ value: "normal", reason: { key: key("loadFailed") } }),
    ]);
    const outlook = strategy.outlook(target(), image(), NOW, ctx);
    expect(outlook).toEqual({
      slots: [],
      note: { key: "strategy-battery.forecast.outlook.loadFailed" },
    });
    ctx.history = working;
    const later = { now: NOW + H };
    expect((await run(later))[0]?.reason.key).toBe(key("loading"));
    await flushPromises();
    expect((await run(later))[0]?.reason.key).toBe(key("planned"));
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

  const storageAt = (storage: OutlookStorage | null | undefined, ts: number) =>
    storage?.soc.find((point) => point.ts === ts)?.value;

  it("geplanter Ladestand: beginnt jetzt, Ladeziel am Ende des Ladens, Kennzahlen wie die Kurzinfo", async () => {
    const { ctx, strategy, warm } = setup();
    await warm();
    const now = at(0, 5);
    const { storage } = strategy.outlook(target(), image({ now }), now, ctx);
    expect(storage?.soc[0]).toEqual({ ts: now, value: 10 });
    expect(storage?.soc.at(-1)?.ts).toBe(at(48));
    expect(storage?.soc.length).toBeLessThanOrEqual(194);
    expect(storageAt(storage, at(6))).toBe(storage?.targetSoc);
    expect(storage).toMatchObject({
      ...{ reserveSoc: 10, demandWh: 10_000, pvWh: 0, targetSoc: 90, holdMs: 0 },
      nextChargeAt: at(2, 45),
    });
    expect(storage?.gridWh).toBeCloseTo(9412, -1);
    expect(storage?.chargePowerW).toBeGreaterThan(0);
  });

  it("Netzladen erst nach 24 h: nextChargeAt gesetzt, Kennzahlen ohne Laden", async () => {
    const { ctx, strategy, warm } = setup();
    await warm();
    const { storage } = strategy.outlook(target(), image({ soc: 90 }), NOW, ctx);
    expect(storage).toMatchObject({ gridWh: 0, targetSoc: null, nextChargeAt: at(26, 45) });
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

  it("der Ausblick nennt die Dauer des Haltens, der Ladestand bleibt dabei gleich", async () => {
    const { ctx, strategy, warm } = setup(28, afternoon);
    await warm(config);
    const { slots, storage } = strategy.outlook(target(config), image(scene), scene.now, ctx);
    const [held] = slots;
    expect(held?.value).toBe("hold");
    expect(storage?.holdMs).toBeGreaterThan(0);
    const levels = storage?.soc.filter(({ ts }) => ts === held?.start || ts === held?.end);
    expect(levels?.map(({ value }) => value)).toEqual([50, 50]);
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
