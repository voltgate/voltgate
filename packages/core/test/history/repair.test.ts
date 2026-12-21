import { describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { historyMigrations } from "../../src/db/migrations/history/index.js";
import { HistoryRepo } from "../../src/history/history-repo.js";
import { repaired } from "../../src/history/repair.js";
import { startOfDay } from "../../src/history/time.js";

const BERLIN = "Europe/Berlin";
const QUARTER = 15 * 60_000;

/** history.db vor der Reparatur (Schema 2) mit Viertelstunden und Tageswerten */
function brokenDb() {
  const db = openDatabase(":memory:");
  migrate(db, historyMigrations(BERLIN).slice(0, 2));
  const repo = new HistoryRepo(db);
  const start = startOfDay("2026-12-20", BERLIN);
  // 96 Viertelstunden mit je 100 Wh Bezug, dazu eine mit 40 Wh Einspeisung
  const quarters = Array.from({ length: 96 }, (_, i) => ({
    ...{ key: "grid.power", ts: start + i * QUARTER, avg: 400, energy: 100 },
  }));
  quarters.push({ key: "pv.power", ts: start + 48 * QUARTER, avg: 800, energy: 200 });
  quarters.push({ key: "battery.power", ts: start + 40 * QUARTER, avg: -160, energy: -40 });
  repo.write({ minutes: [], quarters, days: [] }, []);
  const days = [
    // Nach einem Neustart um 23:00 nur noch die letzte Stunde
    { day: "2026-12-20", key: "grid.power", importWh: 400, exportWh: 0, cost: 0.12 },
    // Vollständig (Nulldurchgänge innerhalb der Viertelstunde zählen dort mehr)
    { day: "2026-12-20", key: "pv.power", importWh: 200.5, exportWh: 0, cost: null },
    { day: "2026-12-20", key: "battery.power", importWh: 0, exportWh: 10, cost: null },
  ];
  repo.write({ minutes: [], quarters: [], days }, []);
  return { db, repo };
}

describe("Migration 003: Tagesenergie aus den Viertelstunden reparieren", () => {
  it("ergänzt fehlende Energie, rechnet die Kosten hoch und lässt vollständige Tage", () => {
    const { db, repo } = brokenDb();
    const { applied, notes } = migrate(db, historyMigrations(BERLIN));
    expect(applied).toEqual([3]);
    const byKey = new Map(repo.days("2026-12-20", "2026-12-20").map((row) => [row.key, row]));
    expect(byKey.get("grid.power")).toMatchObject({ importWh: 9600, exportWh: 0 });
    expect(byKey.get("grid.power")?.cost).toBeCloseTo(0.12 * 24, 6);
    expect(byKey.get("pv.power")).toMatchObject({ importWh: 200.5, exportWh: 0 });
    expect(byKey.get("battery.power")).toMatchObject({ importWh: 0, exportWh: 40 });
    expect(notes).toEqual([
      {
        level: "info",
        msg: "history energy days repaired",
        fields: { days: 1, from: "2026-12-20", to: "2026-12-20" },
      },
    ]);
  });

  it("ohne Abweichung keine Änderung und kein Hinweis", () => {
    const db = openDatabase(":memory:");
    expect(migrate(db, historyMigrations(BERLIN))).toEqual({ applied: [1, 2, 3], notes: [] });
  });

  it("Abweichungen bis 1 Wh gelten als Rundung", () => {
    const stored = { key: "grid.power", day: "2026-12-20", importWh: 100, exportWh: 5, cost: 1 };
    expect(repaired(stored, { importWh: 101, exportWh: 5 })).toBeUndefined();
    expect(repaired(stored, { importWh: 50, exportWh: 7 })).toEqual({ ...stored, exportWh: 7 });
  });
});
