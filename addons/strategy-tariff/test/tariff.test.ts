import { createTestAddonContext, testStrategyImage } from "@voltgate/sdk/testing";
import type { ImageSlot, StrategyTargetInput } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { cheapestSlots, quarters } from "@voltgate/sdk/worker";
import { deadlineWindow } from "../src/plan.js";
import { TariffStrategy } from "../src/tariff.js";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const TZ = "Europe/Berlin";

/** Stündliche Preise ab `start` (UTC-Zeitstempel) */
function hourly(start: number, prices: number[]): ImageSlot[] {
  return prices.map((value, i) => ({
    start: start + i * HOUR,
    end: start + (i + 1) * HOUR,
    value,
  }));
}

/** 24 h zu 30 ct, ausgewählte Stunden (Ortszeit-Index ab `start`) günstiger */
function day(start: number, cheap: Record<number, number>, hours = 24): ImageSlot[] {
  return hourly(
    start,
    Array.from({ length: hours }, (_, i) => cheap[i] ?? 30),
  );
}

function target(node: string, config: Record<string, unknown>): StrategyTargetInput {
  return {
    node,
    type: "consumer",
    config: { standbyPower: 50, deadline: "18:00", ...config },
  };
}

function image(
  now: number,
  tariff: ImageSlot[] | null,
  power = 0,
  kind: "switch" | "charger" = "switch",
) {
  const readings =
    kind === "charger" ? { "charger@1/minCurrent": 6, "charger.phases@1/phases": 3 } : {};
  return testStrategyImage({
    ts: now,
    timezone: TZ,
    tariff,
    nodes: [{ id: "heizstab", readings }],
    consumers: [{ id: "heizstab", kind, power }],
  });
}

async function run(
  strategy: TariffStrategy,
  now: number,
  tariff: ImageSlot[] | null,
  config: Record<string, unknown>,
  power = 0,
) {
  return strategy.evaluate(image(now, tariff, power), [target("heizstab", config)], now);
}

// 2026-01-10 00:00 Europe/Berlin (UTC+1)
const JAN10 = Date.parse("2026-01-10T00:00:00+01:00");

describe("strategy-tariff: Preisgrenze", () => {
  it("schaltet unter der Grenze ein, bis zum Ende des Slots", async () => {
    const tariff = day(JAN10, { 3: 12.34 });
    const strategy = new TariffStrategy();
    const now = JAN10 + 3 * HOUR + 10 * MINUTE;
    expect(await run(strategy, now, tariff, { priceLimit: 15 })).toEqual([
      {
        target: "heizstab",
        kind: "force-on",
        until: JAN10 + 4 * HOUR,
        reason: { key: "strategy-tariff.reason.priceBelow", params: { price: 12.3, limit: 15 } },
      },
    ]);
    expect(await run(strategy, now + HOUR, tariff, { priceLimit: 15 })).toEqual([]);
    expect(await run(strategy, now, null, { priceLimit: 15 })).toEqual([]);
  });

  it("verlangt bei der Wallbox die Mindestleistung (minCurrent × 230 V × Phasen)", async () => {
    const tariff = day(JAN10, { 3: 10 });
    const now = JAN10 + 3 * HOUR;
    const result = await new TariffStrategy().evaluate(
      image(now, tariff, 0, "charger"),
      [target("heizstab", { priceLimit: 15 })],
      now,
    );
    expect(result).toEqual([expect.objectContaining({ kind: "min-power", value: 6 * 230 * 3 })]);
  });

  it("nimmt die Mindestleistung der Regelung aus ImageConsumer.charger", async () => {
    const tariff = day(JAN10, { 3: 10 });
    const now = JAN10 + 3 * HOUR;
    const charger = { phases: 1, minPower: 2000, maxPower: 3680 };
    const img = testStrategyImage({
      ts: now,
      timezone: TZ,
      tariff,
      consumers: [{ id: "heizstab", kind: "charger", power: 0, charger }],
    });
    const result = await new TariffStrategy().evaluate(
      img,
      [target("heizstab", { priceLimit: 15 })],
      now,
    );
    expect(result).toEqual([expect.objectContaining({ kind: "min-power", value: 2000 })]);
  });

  it("Wallbox mit maxPower 0: keine Vorgabe und keine Zeiten im Ausblick", async () => {
    const tariff = day(JAN10, { 3: 10 });
    const now = JAN10 + 3 * HOUR;
    const charger = { phases: 3, minPower: 4140, maxPower: 0 };
    const consumers = [{ id: "heizstab", kind: "charger" as const, power: 0, charger }];
    const img = testStrategyImage({ ts: now, timezone: TZ, tariff, consumers });
    const strategy = new TariffStrategy();
    const wanted = target("heizstab", { priceLimit: 15, dailyHours: 2 });
    expect(await strategy.evaluate(img, [wanted], now)).toEqual([]);
    expect(strategy.outlook(wanted, img, now)?.slots).toEqual([]);
  });
});

describe("strategy-tariff: Sollzeiten", () => {
  it("legt die fehlende Zeit auf die günstigsten Viertelstunden bis zur Deadline", async () => {
    const tariff = day(JAN10, { 12: 5, 14: 6, 20: 1 });
    const strategy = new TariffStrategy();
    const config = { dailyHours: 2, deadline: "18:00" };
    expect(await run(strategy, JAN10 + 8 * HOUR, tariff, config)).toEqual([]);
    const plan = strategy.plan("heizstab")!;
    expect(plan.window).toEqual({ start: JAN10 - 6 * HOUR, end: JAN10 + 18 * HOUR });
    expect(plan.slots.map((slot) => (slot.start - JAN10) / HOUR)).toEqual([
      12, 12.25, 12.5, 12.75, 14, 14.25, 14.5, 14.75,
    ]);
    expect(await run(strategy, JAN10 + 12 * HOUR, tariff, config)).toEqual([
      {
        target: "heizstab",
        kind: "force-on",
        until: JAN10 + 12.25 * HOUR,
        reason: { key: "strategy-tariff.reason.cheapSlot", params: { price: 5 } },
      },
    ]);
  });

  it("zählt Laufzeit mit PV mit und plant nur den Rest", async () => {
    const tariff = day(JAN10, { 12: 5, 14: 6 });
    const strategy = new TariffStrategy();
    const config = { dailyHours: 2 };
    // 08:00–09:00 läuft der Heizstab mit PV-Überschuss (2 kW)
    for (let t = 8 * HOUR; t < 9 * HOUR; t += MINUTE)
      await run(strategy, JAN10 + t, tariff, config, 2000);
    await run(strategy, JAN10 + 9 * HOUR, tariff, config, 30);
    const plan = strategy.plan("heizstab")!;
    expect(plan.runtimeMs).toBe(HOUR);
    expect(plan.slots.map((slot) => (slot.start - JAN10) / HOUR)).toEqual([12, 12.25, 12.5, 12.75]);
  });

  it("plant über Mitternacht bis zur Deadline am nächsten Morgen", async () => {
    const tariff = [...day(JAN10, {}), ...day(JAN10 + 24 * HOUR, { 2: 4 })];
    const strategy = new TariffStrategy();
    await run(strategy, JAN10 + 22 * HOUR, tariff, { dailyHours: 1, deadline: "06:00" });
    const plan = strategy.plan("heizstab")!;
    expect(plan.window).toEqual({ start: JAN10 + 6 * HOUR, end: JAN10 + 30 * HOUR });
    expect(plan.slots[0]?.start).toBe(JAN10 + 26 * HOUR);
    expect(plan.slots).toHaveLength(4);
  });

  it("rechnet am Tag der Zeitumstellung mit 23 h und Ortszeit", async () => {
    // 29.03.2026: 02:00 MEZ → 03:00 MESZ
    const midnight = Date.parse("2026-03-29T00:00:00+01:00");
    const deadline = Date.parse("2026-03-29T06:00:00+02:00");
    expect(deadlineWindow(midnight, 6 * 60, TZ)).toEqual({
      start: Date.parse("2026-03-28T06:00:00+01:00"),
      end: deadline,
    });
    expect(deadlineWindow(midnight + 30 * MINUTE, 6 * 60, TZ).end - midnight).toBe(5 * HOUR);
    const strategy = new TariffStrategy();
    // Ohne Tarif: die letzte Stunde vor der Deadline (05:00–06:00 MESZ)
    await run(strategy, midnight + 30 * MINUTE, null, { dailyHours: 1, deadline: "06:00" });
    expect(strategy.plan("heizstab")!.slots.map((slot) => slot.start)).toEqual(
      [4, 3, 2, 1].map((n) => deadline - n * 15 * MINUTE),
    );
    // Günstig ist die Stunde ab 03:00 MESZ (= 01:00 UTC)
    const cheap = Date.parse("2026-03-29T03:00:00+02:00");
    const tariff = hourly(midnight, [30, 30, 30, 30, 30]).map((slot) =>
      slot.start === cheap ? { ...slot, value: 3 } : slot,
    );
    await run(strategy, midnight + 30 * MINUTE, tariff, { dailyHours: 1, deadline: "06:00" });
    expect(strategy.plan("heizstab")!.slots[0]?.start).toBe(cheap);
    const result = await run(strategy, cheap, tariff, { dailyHours: 1, deadline: "06:00" });
    expect(result[0]?.reason).toEqual({
      key: "strategy-tariff.reason.cheapSlot",
      params: { price: 3 },
    });
  });

  it("fängt mit dem neuen Fenster bei 0 an und speichert die Laufzeit im KV", async () => {
    const ctx = createTestAddonContext();
    const strategy = new TariffStrategy();
    await strategy.runtime.load(ctx.kv);
    const config = { dailyHours: 1 };
    for (let t = 17 * HOUR; t <= 17.5 * HOUR; t += MINUTE)
      await run(strategy, JAN10 + t, null, config, 500);
    expect(ctx.kvData.get("runtime")).toMatchObject({
      heizstab: { windowStart: JAN10 - 6 * HOUR },
    });
    await run(strategy, JAN10 + 18 * HOUR + MINUTE, null, config, 500);
    expect(strategy.plan("heizstab")!.runtimeMs).toBe(0);

    const restored = new TariffStrategy();
    await strategy.runtime.flush();
    await restored.runtime.load(ctx.kv);
    await run(restored, JAN10 + 18 * HOUR + 2 * MINUTE, null, config, 500);
    expect(restored.plan("heizstab")!.runtimeMs).toBe(MINUTE);
  });

  it("wählt bei gleichem Preis die spätere Viertelstunde und schneidet am Rand an", () => {
    const now = JAN10 + 10 * MINUTE;
    const slots = quarters(now, JAN10 + HOUR, hourly(JAN10, [7]));
    expect(slots[0]).toEqual({ start: now, end: JAN10 + 15 * MINUTE, price: 7 });
    expect(cheapestSlots(slots, 20 * MINUTE).map((slot) => slot.start)).toEqual([
      JAN10 + 30 * MINUTE,
      JAN10 + 45 * MINUTE,
    ]);
    expect(cheapestSlots(slots, 0)).toEqual([]);
  });
});

describe("strategy-tariff: Ausblick", () => {
  const hours = (slots: { start: number; end: number }[]) =>
    slots.map((slot) => [(slot.start - JAN10) / HOUR, (slot.end - JAN10) / HOUR]);

  it("Sollzeit-Viertelstunden und Slots unter der Preisgrenze, Hinweis zur Grenze", async () => {
    const tariff = day(JAN10, { 12: 5, 14: 6, 20: 1, 6: 10 });
    const strategy = new TariffStrategy();
    const config = { dailyHours: 1, deadline: "18:00", priceLimit: 8 };
    const now = JAN10 + 8 * HOUR;
    await run(strategy, now, tariff, config);
    const outlook = strategy.outlook(target("heizstab", config), image(now, tariff), now);
    expect(outlook?.note).toEqual({
      key: "strategy-tariff.outlook.both",
      params: { limit: 8, hours: 1, deadline: "18:00" },
    });
    expect(outlook?.deadline).toBe(JAN10 + 18 * HOUR);
    expect(outlook?.slots.every((slot) => slot.kind === "force-on")).toBe(true);
    // Plan: 12:00–13:00 in Viertelstunden; Preisgrenze: 12, 14 und 20 Uhr (6 Uhr ist vorbei)
    expect(hours(outlook?.slots ?? [])).toEqual([
      [12, 12.25],
      [12.25, 12.5],
      [12.5, 12.75],
      [12.75, 13],
      [12, 13],
      [14, 15],
      [20, 21],
    ]);
  });

  it("Wallbox mit Mindestleistung; ohne Preisgrenze und Sollzeit nichts geplant", async () => {
    const tariff = day(JAN10, { 3: 10 });
    const strategy = new TariffStrategy();
    const charger = strategy.outlook(
      target("heizstab", { priceLimit: 15 }),
      image(JAN10, tariff, 0, "charger"),
      JAN10,
    );
    expect(charger?.slots).toEqual([
      { start: JAN10 + 3 * HOUR, end: JAN10 + 4 * HOUR, kind: "min-power", value: 6 * 230 * 3 },
    ]);
    expect(charger?.note).toEqual({
      key: "strategy-tariff.outlook.limit",
      params: { limit: 15 },
    });
    const none = strategy.outlook(target("heizstab", {}), image(JAN10, tariff), JAN10);
    expect(none).toEqual({ slots: [], note: null, deadline: null });
    expect(strategy.outlook(target("fehlt", {}), image(JAN10, tariff), JAN10)).toBeNull();
  });

  it("Sollzeiten aus der Config ohne evaluate; bisherige Laufzeit über peek, ohne Stand zu ändern", async () => {
    const tariff = day(JAN10, { 12: 5, 14: 6, 16: 7 });
    const strategy = new TariffStrategy();
    const now = JAN10 + 8 * HOUR;
    const outlookOf = (config: Record<string, unknown>) =>
      strategy.outlook(target("heizstab", config), image(now, tariff), now);
    expect(hours(outlookOf({ dailyHours: 1 })?.slots ?? [])).toHaveLength(4);
    expect(hours(outlookOf({ dailyHours: 2 })?.slots ?? [])).toHaveLength(8);
    const early = outlookOf({ dailyHours: 1, deadline: "13:00" });
    expect(early).toMatchObject({
      deadline: JAN10 + 13 * HOUR,
      note: { key: "strategy-tariff.outlook.hours", params: { hours: 1, deadline: "13:00" } },
    });
    expect(strategy.plan("heizstab")).toBeNull();
    // 08:00–09:00 läuft der Heizstab mit PV-Überschuss: dann fehlt nur noch 1 h
    for (let t = 8 * HOUR; t <= 9 * HOUR; t += MINUTE)
      await run(strategy, JAN10 + t, tariff, { dailyHours: 1 }, 2000);
    const before = structuredClone(strategy.plan("heizstab"));
    const later = JAN10 + 9 * HOUR + 2 * MINUTE;
    const outlook = strategy.outlook(
      target("heizstab", { dailyHours: 2 }),
      image(later, tariff),
      later,
    );
    // Laufzeit 1 h + 2 min (läuft noch): 58 min fehlen, also vier Viertelstunden
    expect(outlook?.slots).toHaveLength(4);
    expect(strategy.plan("heizstab")).toEqual(before);
    expect(strategy.runtime.peek("heizstab", JAN10 - 6 * HOUR, later)).toBe(HOUR + 2 * MINUTE);
    expect(strategy.runtime.peek("heizstab", JAN10 + 18 * HOUR, later)).toBe(0);
  });
});
