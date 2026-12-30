import {
  createTestAddonContext,
  FakeClock,
  testStrategyImage,
  type TestAddonOptions,
} from "@voltgate/sdk/testing";
import type { HistorySeries, ImageSlot, StrategyTargetInput } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { nextRepeat } from "../src/schedule.js";
import { PlanStrategy } from "../src/strategy.js";

const H = 3_600_000;
const MIN = 60_000;
const TZ = "Europe/Berlin";
/** Samstag, 2026-01-10 00:00 Europe/Berlin */
const SAT = Date.parse("2026-01-10T00:00:00+01:00");
/** 16 A × 3 Phasen × 230 V */
const MAX_POWER = 11_040;

function at(day: number, hour: number, minute = 0): number {
  return SAT + day * 24 * H + hour * H + minute * MIN;
}

function hourly(start: number, values: Record<number, number>, hours = 48): ImageSlot[] {
  return Array.from({ length: hours }, (_, i) => ({
    start: start + i * H,
    end: start + (i + 1) * H,
    value: values[i] ?? 30,
  }));
}

function target(config: Record<string, unknown>): StrategyTargetInput {
  return { node: "wallbox", type: "consumer", config: { deadline: "07:00", ...config } };
}

interface Scene {
  now: number;
  power?: number;
  tariff?: ImageSlot[] | null;
  forecast?: ImageSlot[] | null;
}

function image(scene: Scene) {
  return testStrategyImage({
    ts: scene.now,
    timezone: TZ,
    tariff: scene.tariff ?? null,
    forecast: scene.forecast ?? null,
    nodes: [
      {
        id: "wallbox",
        readings: {
          "charger@1/maxCurrent": 16,
          "charger@1/minCurrent": 6,
          "charger.phases@1/phases": 3,
        },
      },
    ],
    consumers: [{ id: "wallbox", kind: "charger", power: scene.power ?? 0 }],
  });
}

function setup(options: TestAddonOptions = {}) {
  const ctx = createTestAddonContext({ clock: new FakeClock(SAT), ...options });
  const strategy = new PlanStrategy();
  const run = (scene: Scene, config: Record<string, unknown>) =>
    strategy.evaluate(image(scene), [target(config)], scene.now, ctx);
  /** Zyklen alle 5 min von `from` bis `to` (exklusiv) */
  const runEvery = async (
    from: number,
    to: number,
    scene: Omit<Scene, "now">,
    config: Record<string, unknown>,
  ) => {
    for (let now = from; now < to; now += 5 * MIN) await run({ ...scene, now }, config);
  };
  return { ctx, strategy, run, runEvery };
}

describe("strategy-plan: Ladeplan", () => {
  it("PV reicht: kein Netz, keine Vorgabe", async () => {
    const { strategy, run } = setup();
    const forecast = hourly(SAT, { 10: 10_000, 11: 10_000, 12: 10_000 }, 24).map((s) => ({
      ...s,
      value: s.value === 30 ? 0 : s.value,
    }));
    const config = { energyKwh: 20, deadline: "18:00" };
    expect(await run({ now: at(0, 6), forecast }, config)).toEqual([]);
    expect(strategy.status("wallbox")).toMatchObject({ pvWh: 20_000, gridWh: 0, slots: [] });
  });

  it("PV reicht nicht: Rest in den günstigsten Viertelstunden", async () => {
    const { strategy, run } = setup();
    const forecast = hourly(SAT, { 11: 4000, 12: 4000, 13: 4000 }, 24).map((s) => ({
      ...s,
      value: s.value === 30 ? 0 : s.value,
    }));
    const tariff = hourly(SAT, { 2: 12 }, 24);
    const config = { energyKwh: 20, deadline: "18:00" };
    expect(await run({ now: at(0, 1), forecast, tariff }, config)).toEqual([]);
    const status = strategy.status("wallbox");
    expect(status).toMatchObject({ pvWh: 12_000, gridWh: 8000, powerW: MAX_POWER });
    expect(status?.slots.map((s) => s.start)).toEqual([at(0, 2, 15), at(0, 2, 30), at(0, 2, 45)]);
    expect(await run({ now: at(0, 2, 20), forecast, tariff }, config)).toEqual([
      {
        target: "wallbox",
        kind: "min-power",
        value: MAX_POWER,
        until: at(0, 2, 30),
        reason: { key: "strategy-plan.reason.gridSlot", params: { energy: 20, deadline: "18:00" } },
      },
    ]);
  });

  it("zieht den mittleren Hausverbrauch (7 Tage) von der PV ab", async () => {
    const history = (): HistorySeries => ({
      resolution: "15m",
      series: [
        {
          key: "home.power",
          points: [0, 15, 30, 45].map((m) => ({
            ts: at(-1, 12, m),
            avg: 2000,
            min: null,
            max: null,
            energy: null,
          })),
        },
      ],
    });
    const { strategy, run } = setup({ history });
    const forecast = [{ start: at(0, 12), end: at(0, 13), value: 4000 }];
    await run({ now: at(0, 1), forecast }, { energyKwh: 20, deadline: "18:00" });
    expect(strategy.status("wallbox")?.pvWh).toBe(2000);
  });

  it("ohne Tarif: die spätesten Viertelstunden vor der Deadline", async () => {
    const { strategy, run } = setup();
    await run({ now: at(0, 23) }, { energyKwh: MAX_POWER / 2000 });
    const status = strategy.status("wallbox");
    expect(status?.deadline).toBe(at(1, 7));
    expect(status?.slots.map((s) => s.start)).toEqual([at(1, 6, 30), at(1, 6, 45)]);
  });

  it("Deadline am nächsten Tag: Slots nur bis dahin", async () => {
    const { strategy, run } = setup();
    const tariff = hourly(SAT, { 27: 10, 40: 5 });
    await run({ now: at(0, 20), tariff }, { energyKwh: MAX_POWER / 1000 });
    const status = strategy.status("wallbox");
    expect(status?.deadline).toBe(at(1, 7));
    expect(status?.slots.map((s) => s.start)).toEqual([
      at(1, 3),
      at(1, 3, 15),
      at(1, 3, 30),
      at(1, 3, 45),
    ]);
  });

  it("liegt der Plan zurück, beginnt das Netzladen früher", async () => {
    const config = { energyKwh: MAX_POWER / 1000 };
    const behind = setup();
    const ahead = setup();
    await behind.runEvery(at(0, 0), at(0, 2) + 1, { power: 0 }, config);
    await ahead.runEvery(at(0, 0), at(0, 2) + 1, { power: MAX_POWER / 4 }, config);
    expect(ahead.strategy.status("wallbox")?.deliveredWh).toBe(MAX_POWER / 2);
    const first = (s: PlanStrategy) => s.status("wallbox")?.slots[0]?.start;
    expect(first(behind.strategy)).toBe(at(0, 6));
    expect(first(ahead.strategy)).toBe(at(0, 6, 30));
  });

  it("Wiederholung nach Wochentag: aktiv erst 24 h vor dem gewählten Tag", async () => {
    const { strategy, run } = setup();
    const config = { energyKwh: 5, mon: true };
    expect(
      nextRepeat(at(0, 20), 7 * 60, [true, false, false, false, false, false, false], TZ),
    ).toBe(at(2, 7));
    await run({ now: at(0, 20) }, config);
    expect(strategy.status("wallbox")).toMatchObject({
      deadline: at(2, 7),
      active: false,
      slots: [],
    });
    await run({ now: at(1, 20) }, config);
    expect(strategy.status("wallbox")).toMatchObject({ deadline: at(2, 7), active: true });
    await run({ now: at(2, 8), power: 0 }, config);
    expect(strategy.status("wallbox")?.deadline).toBe(at(9, 7));
  });

  it("meldet plan.missed einmal und plant einmalige Pläne danach nicht neu", async () => {
    const { ctx, strategy, run, runEvery } = setup();
    const config = { energyKwh: 10 };
    await runEvery(at(0, 6), at(0, 7, 10), { power: MAX_POWER / 2 }, config);
    expect(ctx.emitted).toEqual([
      {
        name: "plan.missed",
        text: {
          key: "strategy-plan.event.missed",
          params: { consumer: "wallbox", energy: 10, delivered: 5.5 },
        },
        data: { node: "wallbox", deadline: at(0, 7), energyWh: 10_000, deliveredWh: MAX_POWER / 2 },
        assets: ["wallbox"],
      },
    ]);
    expect(await run({ now: at(1, 6, 30) }, config)).toEqual([]);
    expect(strategy.status("wallbox")).toMatchObject({ closed: true, active: false });
    expect(ctx.emitted).toHaveLength(1);
  });

  it("erreicht das Ziel: keine Vorgabe, kein Ereignis", async () => {
    const { ctx, strategy, runEvery } = setup();
    const config = { energyKwh: 5 };
    await runEvery(at(0, 6), at(0, 7, 10), { power: MAX_POWER }, config);
    expect(ctx.emitted).toEqual([]);
    expect(strategy.status("wallbox")).toMatchObject({ closed: true });
  });
});

describe("strategy-plan: Verbraucher ohne Messwert", () => {
  interface SwitchScene {
    now: number;
    on: boolean;
    power?: number | null;
  }

  const boiler = (config: Record<string, unknown> = {}): StrategyTargetInput => ({
    node: "boiler",
    type: "consumer",
    config: { deadline: "07:00", energyKwh: 2, power: 2000, ...config },
  });

  function setupSwitch(ctx = createTestAddonContext({ clock: new FakeClock(SAT) })) {
    const strategy = new PlanStrategy();
    const run = ({ now, on, power = null }: SwitchScene) => {
      const consumers = [{ id: "boiler", kind: "switch" as const, on, power }];
      const img = testStrategyImage({ ts: now, timezone: TZ, consumers });
      return strategy.evaluate(img, [boiler()], now, ctx);
    };
    /** Zyklen alle 5 min von `from` bis `to` (inklusive) */
    const runEvery = async (from: number, to: number, scene: Omit<SwitchScene, "now">) => {
      for (let now = from; now <= to; now += 5 * MIN) await run({ ...scene, now });
    };
    return { ctx, strategy, run, runEvery };
  }

  it("zählt die eingetragene Leistung, solange er an ist; der Plan endet", async () => {
    const { strategy, run, runEvery } = setupSwitch();
    await runEvery(at(0, 5), at(0, 6), { on: true });
    expect(strategy.status("boiler")).toMatchObject({ deliveredWh: 2000, estimated: true });
    expect(await run({ now: at(0, 6, 5), on: true })).toEqual([]);
  });

  it("aus: 0 Wh, nicht geschätzt", async () => {
    const { strategy, runEvery } = setupSwitch();
    await runEvery(at(0, 5), at(0, 6), { on: false });
    expect(strategy.status("boiler")).toMatchObject({ deliveredWh: 0, estimated: false });
  });

  it("mit Messwert wie bisher; kommt der Messwert im Fenster zurück, bleibt die Schätzung", async () => {
    const measured = setupSwitch();
    await measured.runEvery(at(0, 5), at(0, 5, 30), { on: true, power: 1000 });
    expect(measured.strategy.status("boiler")).toMatchObject({
      deliveredWh: 500,
      estimated: false,
    });
    await measured.run({ now: at(0, 5, 35), on: true });
    await measured.run({ now: at(0, 5, 40), on: true, power: 1000 });
    expect(measured.strategy.status("boiler")?.estimated).toBe(true);
  });

  it("die Schätzung übersteht einen Neustart (KV)", async () => {
    const first = setupSwitch();
    await first.strategy.store.load(first.ctx.kv);
    await first.runEvery(at(0, 5), at(0, 5, 10), { on: true });
    await first.strategy.store.flush();
    const second = setupSwitch(first.ctx);
    await second.strategy.store.load(first.ctx.kv);
    await second.run({ now: at(0, 5, 15), on: true, power: 1000 });
    expect(second.strategy.status("boiler")).toMatchObject({ estimated: true });
  });
});

describe("strategy-plan: Grenzen der Wallbox aus dem Abbild", () => {
  it("plant mit charger.maxPower", async () => {
    const ctx = createTestAddonContext({ clock: new FakeClock(SAT) });
    const strategy = new PlanStrategy();
    const charger = { phases: 3, minPower: 4140, maxPower: 11_000 };
    const consumers = [{ id: "wallbox", kind: "charger" as const, power: 0, charger }];
    const img = testStrategyImage({ ts: at(0, 1), timezone: TZ, consumers });
    await strategy.evaluate(img, [target({ energyKwh: 10 })], at(0, 1), ctx);
    expect(strategy.status("wallbox")?.powerW).toBe(11_000);
  });

  it("maxPower 0: weder Slots noch Vorgabe, auch mit eigener Leistung und ohne Messwert", async () => {
    const ctx = createTestAddonContext({ clock: new FakeClock(SAT) });
    const strategy = new PlanStrategy();
    const charger = { phases: 3, minPower: 4140, maxPower: 0 };
    const consumers = [{ id: "wallbox", kind: "charger" as const, power: null, on: true, charger }];
    for (const config of [{ energyKwh: 10 }, { energyKwh: 10, power: 5000 }]) {
      const now = at(0, 6, 50);
      const img = testStrategyImage({ ts: now, timezone: TZ, consumers });
      expect(await strategy.evaluate(img, [target(config)], now, ctx)).toEqual([]);
      const status = strategy.status("wallbox");
      expect(status).toMatchObject({ powerW: 0, slots: [], pvWh: 0, gridWh: 0, deliveredWh: 0 });
      const outlook = await strategy.outlook(target(config), img, now, ctx);
      expect(outlook?.slots).toEqual([]);
    }
  });
});

describe("strategy-plan: Ausblick", () => {
  const PV_FORECAST = hourly(SAT, { 11: 4000, 12: 4000, 13: 4000 }, 24).map((s) => ({
    ...s,
    value: s.value === 30 ? 0 : s.value,
  }));
  const TARIFF = hourly(SAT, { 2: 12 }, 24);
  const quarter = (start: number) => ({
    ...{ start, end: start + 15 * MIN, kind: "min-power", value: MAX_POWER },
  });

  it("Netz-Viertelstunden mit Ladeleistung, Kurzinfo und Deadline aus der Config", async () => {
    const { ctx, strategy, run } = setup();
    const config = { energyKwh: 20, deadline: "18:00" };
    const scene = { now: at(0, 1), forecast: PV_FORECAST, tariff: TARIFF };
    await run(scene, config);
    const outlook = await strategy.outlook(target(config), image(scene), scene.now, ctx);
    expect(outlook).toEqual({
      slots: [at(0, 2, 15), at(0, 2, 30), at(0, 2, 45)].map(quarter),
      note: {
        key: "strategy-plan.outlook.expected",
        params: { energy: 20, pv: 12, grid: 8, deadline: "18:00" },
      },
      deadline: at(0, 18),
    });
  });

  it("folgt Energie, Uhrzeit und Wochentagen der Config ohne vorheriges evaluate", async () => {
    const { ctx, strategy } = setup();
    const scene = { now: at(0, 1), forecast: PV_FORECAST, tariff: TARIFF };
    const outlookOf = (config: Record<string, unknown>) =>
      strategy.outlook(target(config), image(scene), scene.now, ctx);
    const small = await outlookOf({ energyKwh: 20, deadline: "18:00" });
    expect(small?.slots).toHaveLength(3);
    const big = await outlookOf({ energyKwh: 30, deadline: "18:00" });
    expect(big?.note?.params).toMatchObject({ energy: 30, grid: 18 });
    expect(big?.slots.length).toBeGreaterThan(3);
    const early = await outlookOf({ energyKwh: 20, deadline: "10:00" });
    expect(early).toMatchObject({ deadline: at(0, 10), note: { params: { pv: 0, grid: 20 } } });
    const monday = await outlookOf({ energyKwh: 20, deadline: "18:00", mon: true });
    expect(monday).toEqual({
      slots: [],
      note: { key: "strategy-plan.outlook.waiting" },
      deadline: at(2, 18),
    });
    expect(await outlookOf({ energyKwh: 0 })).toBeNull();
  });

  it("ändert keinen Stand: evaluate danach wie ohne Ausblick", async () => {
    const with_ = setup();
    const without = setup();
    const config = { energyKwh: 20, deadline: "18:00" };
    const scene = { now: at(0, 1), forecast: PV_FORECAST, tariff: TARIFF };
    await with_.run(scene, config);
    await without.run(scene, config);
    const later = { ...scene, now: at(0, 2, 20) };
    await with_.strategy.outlook(
      target({ energyKwh: 40, deadline: "09:00" }),
      image(later),
      later.now,
      with_.ctx,
    );
    await with_.strategy.outlook(target(config), image(later), later.now, with_.ctx);
    expect(await with_.run(later, config)).toEqual(await without.run(later, config));
    expect(with_.strategy.status("wallbox")).toEqual(without.strategy.status("wallbox"));
    expect(with_.strategy.store.get("wallbox")).toEqual(without.strategy.store.get("wallbox"));
  });

  it("nutzt das Hausprofil auch ohne vorheriges evaluate", async () => {
    const history = (): HistorySeries => ({
      resolution: "15m",
      series: [
        {
          key: "home.power",
          points: [0, 15, 30, 45].map((m) => ({
            ...{ ts: at(-1, 12, m), avg: 2000, min: null, max: null, energy: null },
          })),
        },
      ],
    });
    const { ctx, strategy } = setup({ history });
    const scene = { now: at(0, 1), forecast: [{ start: at(0, 12), end: at(0, 13), value: 4000 }] };
    const outlook = await strategy.outlook(
      target({ energyKwh: 20, deadline: "18:00" }),
      image(scene),
      scene.now,
      ctx,
    );
    expect(outlook?.note?.params).toMatchObject({ pv: 2 });
  });

  it("geladene Energie aus dem Stand nur bei gleicher Deadline; Ziel erreicht, vorbei", async () => {
    const { ctx, strategy, run, runEvery } = setup();
    const once = { energyKwh: 1, deadline: "07:00" };
    await runEvery(at(0, 5), at(0, 6, 5), { power: MAX_POWER }, once);
    const done = await strategy.outlook(target(once), image({ now: at(0, 6) }), at(0, 6), ctx);
    expect(done).toEqual({
      slots: [],
      note: { key: "strategy-plan.outlook.done" },
      deadline: at(0, 7),
    });
    // Andere Energie: neuer einmaliger Plan, also wieder bei 0 Wh
    const other = { energyKwh: 2, deadline: "07:00" };
    const fresh = await strategy.outlook(target(other), image({ now: at(0, 6) }), at(0, 6), ctx);
    expect(fresh?.note?.key).toBe("strategy-plan.outlook.expected");
    await run({ now: at(0, 8) }, once);
    const closed = await strategy.outlook(target(once), image({ now: at(0, 8) }), at(0, 8), ctx);
    expect(closed?.note).toEqual({ key: "strategy-plan.outlook.closed" });
  });
});
