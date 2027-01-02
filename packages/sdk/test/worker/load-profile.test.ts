import { describe, expect, it } from "vitest";
import { ADDON_HISTORY_MAX_DAYS, type AddonHistoryQuery } from "../../src/schema/history.js";
import { RPC_MAX_MESSAGE_BYTES } from "../../src/schema/rpc.js";
import { createTestAddonContext, FakeClock, flushPromises } from "../../src/testing/index.js";
import { keyGroups } from "../../src/worker/load-profile.js";
import {
  buildLoadProfile,
  LoadProfile,
  type HistorySeries,
  type SeriesPoint,
} from "../../src/worker.js";

const H = 3_600_000;
const MIN = 60_000;
const DAY = 24 * H;
const TZ = "Europe/Berlin";
/** Montag, 2026-01-12 00:00 Europe/Berlin (kein Zeitwechsel in der Nähe) */
const MON = Date.parse("2026-01-12T00:00:00+01:00");

function at(day: number, hour: number, minute = 0): number {
  return MON + day * DAY + hour * H + minute * MIN;
}

const point = (ts: number, avg: number | null): SeriesPoint => ({
  ...{ ts, avg, min: null, max: null, energy: null },
});

function series(entries: Record<string, SeriesPoint[]>): HistorySeries {
  return {
    resolution: "15m",
    series: Object.entries(entries).map(([key, points]) => ({ key, points })),
  };
}

/** Alle 96 Viertelstunden eines Tages (relativ zu `MON`) mit demselben Wert */
function fullDay(day: number, avg: number, count = 96): SeriesPoint[] {
  return Array.from({ length: count }, (_, i) => point(at(day, 0, i * 15), avg));
}

describe("buildLoadProfile", () => {
  it("mittelt je Viertelstunde des Tages (ohne Werte 0)", () => {
    const history = series({
      "home.power": [point(at(-2, 12), 1000), point(at(-1, 12), 3000), point(at(-1, 13), null)],
    });
    const profile = buildLoadProfile(history, TZ, at(0, 8), { days: 7 });
    expect(profile.powerAt(at(0, 12))).toBe(2000);
    expect(profile.powerAt(at(0, 12, 14))).toBe(2000);
    expect(profile.powerAt(at(0, 13))).toBe(0);
  });

  it("Halbwertszeit 7 Tage: ein Tag zählt doppelt so viel wie einer 7 Tage älter", () => {
    const history = series({ "home.power": [point(at(-1, 12), 1000), point(at(-8, 12), 4000)] });
    const weighted = buildLoadProfile(history, TZ, at(0, 8), { days: 14, halfLifeDays: 7 });
    expect(weighted.powerAt(at(0, 12))).toBeCloseTo(2000, 6);
    const equal = buildLoadProfile(history, TZ, at(0, 8), { days: 14 });
    expect(equal.powerAt(at(0, 12))).toBe(2500);
  });

  it("trennt Werktag und Wochenende", () => {
    const weekend = [...fullDay(-1, 500), ...fullDay(-2, 500)];
    const weekdays = [-3, -4, -5, -6, -7].flatMap((day) => fullDay(day, 1500));
    const history = series({ "home.power": [...weekend, ...weekdays] });
    const split = buildLoadProfile(history, TZ, at(0, 8), { days: 7, splitWeekend: true });
    expect(split.powerAt(at(0, 12))).toBe(1500);
    expect(split.powerAt(at(5, 12))).toBe(500);
    expect(split.daysWithData).toBe(7);
    const all = buildLoadProfile(history, TZ, at(0, 8), { days: 7 });
    expect(all.powerAt(at(5, 12))).toBeCloseTo((2 * 500 + 5 * 1500) / 7, 6);
  });

  it("ein Tagestyp mit weniger als 2 Tagen mit Werten nimmt das Profil aller Tage", () => {
    const history = series({
      "home.power": [...fullDay(-1, 600), ...fullDay(-3, 1200), ...fullDay(-4, 1200)],
    });
    const profile = buildLoadProfile(history, TZ, at(0, 8), { days: 7, splitWeekend: true });
    expect(profile.powerAt(at(0, 12))).toBe(1200);
    expect(profile.powerAt(at(5, 12))).toBe(1000);
  });

  it("summiert mehrere Schlüssel: Verbraucher fehlt → 0, home.power fehlt → Viertelstunde fällt weg", () => {
    const history = series({
      "home.power": [point(at(-1, 10), 1000), point(at(-1, 11), 1000)],
      "consumer:a.power": [point(at(-1, 10), 500), point(at(-1, 12), 9000)],
      "consumer:b.power": [point(at(-1, 10), null), point(at(-1, 11), 200)],
    });
    const keys = ["home.power", "consumer:a.power", "consumer:b.power"];
    const profile = buildLoadProfile(history, TZ, at(0, 8), { days: 7, keys });
    expect(profile.powerAt(at(0, 10))).toBe(1500);
    expect(profile.powerAt(at(0, 11))).toBe(1200);
    expect(profile.powerAt(at(0, 12))).toBe(0);
  });

  it("daysWithData zählt Tage ab 48 Viertelstunden mit Wert", () => {
    const history = series({
      "home.power": [...fullDay(-1, 1, 48), ...fullDay(-2, 1, 47), ...fullDay(-3, 1)],
    });
    expect(buildLoadProfile(history, TZ, at(0, 8), { days: 7 }).daysWithData).toBe(2);
  });

  it("Ortsminute über den Zeitwechsel Ende Oktober (Europe/Berlin)", () => {
    // 2026-10-25: 02:30 kommt zweimal vor (00:30Z als CEST, 01:30Z als CET)
    const history = series({
      "home.power": [
        point(Date.parse("2026-10-25T00:30:00Z"), 1000),
        point(Date.parse("2026-10-25T01:30:00Z"), 3000),
        point(Date.parse("2026-10-25T10:00:00Z"), 700),
      ],
    });
    const now = Date.parse("2026-10-26T12:00:00+01:00");
    const profile = buildLoadProfile(history, TZ, now, { days: 7 });
    expect(profile.powerAt(Date.parse("2026-10-26T02:30:00+01:00"))).toBe(2000);
    expect(profile.powerAt(Date.parse("2026-10-26T11:00:00+01:00"))).toBe(700);
    expect(profile.powerAt(Date.parse("2026-10-26T10:00:00+01:00"))).toBe(0);
  });

  it("Zone mit halber Stunde (Asia/Kolkata): Tageswechsel mitten in der UTC-Stunde", () => {
    const tz = "Asia/Kolkata";
    // 18:45Z = 00:15 am Folgetag, 18:15Z = 23:45 am selben Tag
    const history = series({
      "home.power": [
        point(Date.parse("2026-01-10T18:45:00Z"), 400),
        point(Date.parse("2026-01-10T18:15:00Z"), 800),
      ],
    });
    const now = Date.parse("2026-01-13T12:00:00+05:30");
    const profile = buildLoadProfile(history, tz, now, { days: 7 });
    expect(profile.powerAt(Date.parse("2026-01-13T00:15:00+05:30"))).toBe(400);
    expect(profile.powerAt(Date.parse("2026-01-13T23:45:00+05:30"))).toBe(800);
    expect(profile.powerAt(Date.parse("2026-01-13T00:00:00+05:30"))).toBe(0);
  });
});

/** Jede Viertelstunde mit Wert, alle Zahlen so lang wie in JSON möglich */
function longestAnswer({ key, from, to }: AddonHistoryQuery): HistorySeries {
  const value = -1e-7 / 3;
  const points = Array.from({ length: (to - from) / (15 * MIN) }, (_, i) => ({
    ...{ ts: from + i * 15 * MIN, avg: value, min: null, max: null, energy: value },
  }));
  return series(Object.fromEntries(key.split(",").map((name) => [name, points])));
}

describe("LoadProfile", () => {
  function setup(history?: (query: AddonHistoryQuery) => HistorySeries) {
    const queries: AddonHistoryQuery[] = [];
    const ctx = createTestAddonContext({
      clock: new FakeClock(MON),
      history: (query) => {
        queries.push(query);
        return history?.(query) ?? series({ "home.power": [point(at(-1, 12), 1000)] });
      },
    });
    return { ctx, queries, profile: new LoadProfile() };
  }

  it("refresh lädt einmal am Tag und loggt die Optionen als Zahlen", async () => {
    const { ctx, queries, profile } = setup();
    await profile.refresh(ctx, at(0, 8), TZ, { days: 7 });
    await profile.refresh(ctx, at(0, 20), TZ, { days: 7 });
    expect(queries).toEqual([
      { key: "home.power", from: at(-7, 0), to: at(0, 0), resolution: "15m" },
    ]);
    expect(profile.powerAt(at(0, 12))).toBe(1000);
    expect(profile.ready(TZ, { days: 7 })).toBe(true);
    expect(ctx.lines.join("\n")).toMatch(
      /msg="load profile loaded" days=7 daysWithData=0 keys=1 weekend=false/,
    );
    await profile.refresh(ctx, at(1, 0, 5), TZ, { days: 7 });
    expect(queries).toHaveLength(2);
  });

  it("lädt neu bei geänderten Optionen; ready nur für die Optionen des Stands", async () => {
    const { ctx, queries, profile } = setup();
    await profile.refresh(ctx, at(0, 8), TZ, { days: 7 });
    expect(profile.ready(TZ, { days: 14 })).toBe(false);
    await profile.refresh(ctx, at(0, 8), TZ, { days: 14 });
    await profile.refresh(ctx, at(0, 8), TZ, {
      days: 14,
      keys: ["home.power", "consumer:a.power"],
    });
    expect(queries.map((q) => [(q.to - q.from) / DAY, q.key])).toEqual([
      [7, "home.power"],
      [14, "home.power"],
      [14, "home.power,consumer:a.power"],
    ]);
  });

  it("höchstens 30 Tage: auch über den Herbst-Zeitwechsel unter ADDON_HISTORY_MAX_DAYS", async () => {
    const { ctx, queries, profile } = setup();
    const now = Date.parse("2026-11-10T08:00:00+01:00");
    await profile.refresh(ctx, now, TZ, { days: 45 });
    const span = (queries[0]?.to ?? 0) - (queries[0]?.from ?? 0);
    expect(span).toBe(30 * DAY + H);
    expect(span).toBeLessThanOrEqual(ADDON_HISTORY_MAX_DAYS * DAY);
  });

  it("nach einem Fehler: alter Stand bleibt, warn im Log, neuer Versuch erst nach 1 h", async () => {
    let fail = false;
    const { ctx, queries, profile } = setup(() => {
      if (fail) throw new Error("Range must be 1 ms to 31 days");
      return series({ "home.power": [point(at(-1, 12), 1000)] });
    });
    await profile.refresh(ctx, at(0, 8), TZ, { days: 7 });
    fail = true;
    await profile.refresh(ctx, at(1, 8), TZ, { days: 7 });
    expect(profile.failed).toBe(true);
    expect(profile.powerAt(at(1, 12))).toBe(1000);
    expect(ctx.lines.join("\n")).toMatch(
      /level=warn.*msg="load profile not loaded" error="Range must be 1 ms to 31 days"/,
    );
    await profile.refresh(ctx, at(1, 8, 59), TZ, { days: 7 });
    expect(queries).toHaveLength(2);
    fail = false;
    await profile.refresh(ctx, at(1, 9, 1), TZ, { days: 7 });
    expect(queries).toHaveLength(3);
    expect(profile.failed).toBe(false);
  });

  it("request kehrt vor dem Ende der Abfrage zurück und startet keine zweite", async () => {
    const { ctx, profile } = setup();
    let release: (value: HistorySeries) => void = () => {};
    let calls = 0;
    ctx.history.query = () => {
      calls += 1;
      return new Promise<HistorySeries>((resolve) => (release = resolve));
    };
    profile.request(ctx, at(0, 8), TZ, { days: 7 });
    profile.request(ctx, at(0, 8), TZ, { days: 7 });
    profile.request(ctx, at(0, 8), TZ, { days: 14 });
    expect(profile.loading).toBe(true);
    expect(profile.ready(TZ, { days: 7 })).toBe(false);
    expect(calls).toBe(1);
    release(series({ "home.power": [point(at(-1, 12), 1000)] }));
    await flushPromises();
    expect(profile.loading).toBe(false);
    expect(profile.ready(TZ, { days: 7 })).toBe(true);
    expect(profile.powerAt(at(0, 12))).toBe(1000);
  });

  it("verteilt Schlüssel über 2000 Zeichen auf mehrere Abfragen nacheinander", async () => {
    const consumers = Array.from({ length: 40 }, (_, i) => `consumer:${"v".repeat(60)}-${i}.power`);
    const keys = ["home.power", ...consumers];
    const { ctx, queries, profile } = setup((query) =>
      series(Object.fromEntries(query.key.split(",").map((key) => [key, [point(at(-1, 12), 10)]]))),
    );
    await profile.refresh(ctx, at(0, 8), TZ, { days: 7, keys });
    expect(queries.length).toBeGreaterThan(1);
    expect(queries.every((q) => q.key.length <= 2000)).toBe(true);
    expect(queries.flatMap((q) => q.key.split(","))).toEqual(keys);
    expect(profile.powerAt(at(0, 12))).toBe(410);
  });

  it.each([1, 7, 28, 30])(
    "%i volle Tage mit 41 Reihen: jede Antwort bleibt unter der RPC-Grenze",
    async (days) => {
      const keys = ["home.power", ...Array.from({ length: 40 }, (_, i) => `consumer:v${i}.power`)];
      const sizes: number[] = [];
      const { ctx, profile } = setup((query) => {
        const answer = longestAnswer(query);
        sizes.push(JSON.stringify(answer).length);
        return answer;
      });
      // 10.11.: Die 30 Tage enthalten den Tag mit 25 Stunden
      await profile.refresh(ctx, Date.parse("2026-11-10T08:00:00+01:00"), TZ, { days, keys });
      expect(profile.daysWithData).toBe(days);
      expect(Math.max(...sizes)).toBeLessThan(RPC_MAX_MESSAGE_BYTES * 0.9);
    },
  );
});

describe("keyGroups", () => {
  it("füllt Gruppen bis zur Grenze", () => {
    expect(keyGroups(["aaa", "bb", "c", "dddd"], 6)).toEqual([
      ["aaa", "bb"],
      ["c", "dddd"],
    ]);
    expect(keyGroups([], 6)).toEqual([]);
  });
});
