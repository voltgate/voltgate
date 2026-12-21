import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { historyMigrations } from "../../src/db/migrations/history/index.js";
import { Aggregator } from "../../src/history/aggregate.js";
import { HistoryRepo } from "../../src/history/history-repo.js";
import { SessionTracker } from "../../src/history/sessions.js";
import { HistoryWriter } from "../../src/history/writer.js";
import { createLogger } from "../../src/logger.js";

const DAY = 24 * 3_600_000;

function setup(retentionDays = 90) {
  const clock = new FakeClock(Date.UTC(2026, 5, 1, 10));
  const db = openDatabase(":memory:");
  migrate(db, historyMigrations("Europe/Berlin"));
  const repo = new HistoryRepo(db);
  const aggregator = new Aggregator(() => "Europe/Berlin");
  const sessions = new SessionTracker(() => "id");
  const logger = createLogger({
    level: "info",
    now: () => clock.now(),
    sink: { out: () => {}, err: () => {} },
  });
  const writer = new HistoryWriter({
    ...{ db, repo, aggregator, sessions, clock, logger },
    interval: () => 300,
    retentionDays: () => retentionDays,
    timezone: () => "Europe/Berlin",
  });
  return { clock, db, repo, aggregator, writer };
}

describe("Writer der Historie", () => {
  it("schreibt genau einmal pro Intervall und beim Herunterfahren", () => {
    const { clock, repo, aggregator, writer } = setup();
    const write = vi.spyOn(repo, "write");
    writer.start();
    for (let s = 0; s < 290; s += 10) {
      aggregator.add("grid.power", clock.now(), 1000);
      clock.advance(10_000);
    }
    expect(write).toHaveBeenCalledTimes(0);
    clock.advance(10_000);
    expect(write).toHaveBeenCalledTimes(1);
    clock.advance(300_000);
    expect(write).toHaveBeenCalledTimes(2);
    writer.stop();
    expect(write).toHaveBeenCalledTimes(3);
    clock.advance(600_000);
    expect(write).toHaveBeenCalledTimes(3);
  });

  it("schreibt offene Intervalle und ersetzt sie später", () => {
    const { clock, repo, aggregator, writer } = setup();
    const t0 = clock.now();
    aggregator.add("grid.power", t0, 1000);
    aggregator.add("grid.power", t0 + 30_000, 1000);
    writer.flush();
    expect(repo.minutes(["grid.power"], t0, t0 + 60_000)[0]?.avg).toBeCloseTo(1000, 6);
    aggregator.add("grid.power", t0 + 60_000, 3000);
    writer.flush();
    expect(repo.minutes(["grid.power"], t0, t0 + 60_000)[0]?.avg).toBeCloseTo(1500, 6);
    expect(repo.days("2026-06-01", "2026-06-01")[0]?.importWh).toBeCloseTo(
      1000 / 120 + 2000 / 120,
      6,
    );
  });

  it("die Aufbewahrung löscht alte 1-Minuten-Werte einmal pro Tag", () => {
    const { clock, repo, writer } = setup(90);
    const now = clock.now();
    const old = {
      minutes: [{ key: "grid.power", ts: now - 91 * DAY, avg: 1, min: 1, max: 1 }],
      quarters: [],
      days: [],
    };
    const recent = {
      minutes: [{ key: "grid.power", ts: now - 89 * DAY, avg: 1, min: 1, max: 1 }],
      quarters: [],
      days: [],
    };
    repo.write(old, []);
    repo.write(recent, []);
    writer.start();
    clock.advance(300_000);
    expect(repo.minutes(["grid.power"], 0, now)).toHaveLength(1);
    repo.write(old, []);
    clock.advance(300_000);
    // Am selben Tag kein zweites Aufräumen
    expect(repo.minutes(["grid.power"], 0, now)).toHaveLength(2);
    writer.stop();
  });

  it("zählt nach einem Neustart Tag, Viertelstunde und Minute mit den gespeicherten Werten weiter", () => {
    const { clock, db, repo, aggregator, writer } = setup();
    const t0 = clock.now();
    // 1000 W von 10:00:00 bis 10:07:30, dann Neustart (Herunterfahren schreibt alles)
    for (let s = 0; s <= 450; s += 10) aggregator.add("grid.power", t0 + s * 1000, 1000, 30);
    writer.stop();
    const restarted = new Aggregator(() => "Europe/Berlin", repo);
    const next = new HistoryWriter({
      ...{ db, repo, aggregator: restarted, sessions: new SessionTracker(() => "id"), clock },
      ...{ logger: createLogger({ level: "info", sink: { out: () => {}, err: () => {} } }) },
      ...{ interval: () => 300, retentionDays: () => 90, timezone: () => "Europe/Berlin" },
    });
    // 3000 W ab 10:07:40 bis 10:15:00
    for (let s = 460; s <= 900; s += 10) restarted.add("grid.power", t0 + s * 1000, 3000, 30);
    next.flush();
    const [day] = repo.days("2026-06-01", "2026-06-01");
    expect(day?.importWh).toBeCloseTo(1000 / 8 + 3000 * (440 / 3600), 6);
    expect(day?.cost).toBeCloseTo((day?.importWh ?? 0) * 0.0003, 6);
    const [quarter] = repo.quarters(t0, t0 + 1, ["grid.power"]);
    expect(quarter?.energy).toBeCloseTo(1000 / 8 + 3000 * (440 / 3600), 6);
    expect(quarter?.avg).toBeCloseTo((1000 * 450 + 3000 * 440) / 890, 6);
    const minute = repo.minuteAt("grid.power", t0 + 7 * 60_000);
    expect(minute).toMatchObject({ min: 1000, max: 3000 });
  });
});
