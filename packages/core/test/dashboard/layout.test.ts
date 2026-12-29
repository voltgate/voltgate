// Gespeicherte Anordnung der Übersicht: Fehlendes und Ungültiges gilt als Standard
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { DashboardStore, emptyLayout, layoutOf } from "../../src/auth/dashboards.js";
import { UserStore } from "../../src/auth/users.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";

describe("layoutOf", () => {
  it.each([null, undefined, "kpis", 5, []])("nimmt für %j den Standard", (value) => {
    expect(layoutOf(value)).toEqual(emptyLayout());
  });

  it("lässt falsche Listen und Werte weg, der Rest bleibt", () => {
    const stored = { kpis: "grid", main: ["flow", 3, null, "active"], cards: {}, extra: [1] };
    expect(layoutOf(stored)).toEqual({ ...emptyLayout(), main: ["flow", "active"] });
  });

  it("nimmt je Karte nur einfache Einstellungen", () => {
    const cardOptions = {
      "tibber/card": { days: 2, compact: true, mode: "bar", nested: {}, list: [1], none: null },
      ...{ broken: "x", list: [1], empty: {} },
    };
    expect(layoutOf({ cardOptions }).cardOptions).toEqual({
      "tibber/card": { days: 2, compact: true, mode: "bar" },
      empty: {},
    });
    expect(layoutOf({ cardOptions: ["x"] }).cardOptions).toEqual({});
  });
});

describe("DashboardStore", () => {
  function setup() {
    const db = openDatabase(":memory:");
    migrate(db, VOLTGATE_MIGRATIONS);
    const users = new UserStore(db, new FakeClock());
    const user = { name: "Ada", role: "user", passwordHash: "-", passwordChange: false } as const;
    const create = (login: string) => users.create({ ...user, login })!.id;
    return { db, store: new DashboardStore(db), ada: create("ada"), bob: create("bob") };
  }

  it("liefert ohne Eintrag den Standard", () => {
    const { store, ada, bob } = setup();
    store.set(ada, { ...emptyLayout(), kpis: ["pv"] });
    expect(store.get(ada).kpis).toEqual(["pv"]);
    expect(store.get(bob)).toEqual(emptyLayout());
    expect(store.all().map((each) => each.user)).toEqual([ada]);
  });

  it("prüft gespeichertes JSON mit falscher Struktur beim Lesen", () => {
    const { db, store, ada } = setup();
    const insert = db.prepare("INSERT INTO user_dashboard (user_id, layout) VALUES (?, ?)");
    insert.run(ada, JSON.stringify({ kpis: { grid: true }, devices: ["plug", 1] }));
    const expected = { ...emptyLayout(), devices: ["plug"] };
    expect(store.get(ada)).toEqual(expected);
    expect(store.all()).toEqual([{ user: ada, layout: expected }]);
  });
});
