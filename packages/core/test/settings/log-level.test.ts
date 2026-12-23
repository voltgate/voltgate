import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { createLogger, type CoreLogLevel } from "../../src/logger.js";
import { LOG_LEVEL_KEY, LogLevelService } from "../../src/settings/log-level.js";

const HOUR = 3_600_000;

function setup(floor: CoreLogLevel = "info", settings = repo(), clock = new FakeClock()) {
  const lines: string[] = [];
  const logger = createLogger({
    sink: { out: (l) => void lines.push(l), err: (l) => void lines.push(l) },
  });
  const service = new LogLevelService({ settings, clock, logger, floor, journal: false });
  const changes: CoreLogLevel[] = [];
  service.onChange((level) => changes.push(level));
  return { service, settings, clock, lines, changes };
}

function repo() {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  return new SettingsRepo(db);
}

describe("LogLevelService", () => {
  it("Standard info; debug für 24 h mit Ablauf, Logzeile und Rückfall auf info", () => {
    const { service, clock, lines, changes } = setup();
    service.start();
    expect(service.status()).toEqual({
      ...{ level: "info", until: null, duration: null },
      ...{ forced: false, journal: false },
    });
    const status = service.set({ level: "debug", duration: "24h" }, "anna");
    expect(status).toMatchObject({
      level: "debug",
      until: clock.now() + 24 * HOUR,
      duration: "24h",
    });
    expect(changes).toEqual(["debug"]);
    expect(lines.at(-1)).toMatch(
      /msg="log level changed" level=debug until=\d{4}-\d\d-\d\dT[\d:.]+Z by=anna$/,
    );
    clock.advance(24 * HOUR - 1);
    expect(service.level()).toBe("debug");
    clock.advance(1);
    expect(service.level()).toBe("info");
    expect(changes).toEqual(["debug", "info"]);
    expect(lines.at(-1)).toMatch(/msg="log level expired" level=info$/);
  });

  it("7 Tage und dauerhaft; ein erneutes Setzen beginnt die Dauer neu", () => {
    const { service, clock, changes } = setup();
    service.start();
    service.set({ level: "debug", duration: "7d" });
    expect(service.status().until).toBe(clock.now() + 7 * 24 * HOUR);
    clock.advance(6 * 24 * HOUR);
    service.set({ level: "debug", duration: "7d" });
    clock.advance(2 * 24 * HOUR);
    expect(service.level()).toBe("debug");
    service.set({ level: "debug", duration: "permanent" });
    expect(service.status()).toMatchObject({ until: null, duration: "permanent" });
    clock.advance(365 * 24 * HOUR);
    expect(service.level()).toBe("debug");
    expect(changes).toEqual(["debug"]);
    service.set({ level: "info", duration: "7d" });
    expect(service.status()).toMatchObject({ level: "info", until: null, duration: null });
    expect(changes).toEqual(["debug", "info"]);
  });

  it("debug ohne Dauer: 422 log-duration-required, nichts gespeichert", () => {
    const { service, settings } = setup();
    expect(() => service.set({ level: "debug" })).toThrow(
      expect.objectContaining({ status: 422, code: "log-duration-required" }),
    );
    expect(settings.get(LOG_LEVEL_KEY, null)).toBeNull();
  });

  it("übersteht einen Neustart: läuft weiter bzw. ist abgelaufen", () => {
    const first = setup();
    first.service.start();
    first.service.set({ level: "debug", duration: "24h" });
    first.service.stop();
    const later = new FakeClock(first.clock.now() + 2 * HOUR);
    const second = setup("info", first.settings, later);
    expect(second.service.level()).toBe("debug");
    second.service.start();
    later.advance(22 * HOUR);
    expect(second.service.level()).toBe("info");
    expect(second.changes).toEqual(["info"]);
    // Neustart nach Ablauf: schon vor `start` info, `start` räumt auf und loggt
    first.settings.set(LOG_LEVEL_KEY, { level: "debug", until: later.now() - 1, duration: "24h" });
    const third = setup("info", first.settings, later);
    expect(third.service.level()).toBe("info");
    third.service.start();
    expect(third.lines).toEqual([expect.stringMatching(/msg="log level expired"/)]);
    expect(first.settings.get(LOG_LEVEL_KEY, null)).toEqual({ level: "info", until: null });
    expect(third.changes).toEqual([]);
  });

  it("Untergrenze debug aus config.json: forced, ein PUT wird gespeichert, debug bleibt", () => {
    const { service, settings, changes } = setup("debug");
    service.start();
    expect(service.status()).toMatchObject({ level: "debug", forced: true, until: null });
    const status = service.set({ level: "info" });
    expect(status).toMatchObject({ level: "debug", forced: true, duration: null });
    expect(settings.get(LOG_LEVEL_KEY, null)).toEqual({ level: "info", until: null });
    service.set({ level: "debug", duration: "24h" });
    expect(service.status()).toMatchObject({ until: null, duration: null });
    expect(changes).toEqual([]);
  });
});
