import { describe, expect, it } from "vitest";
import { ControlStore, type ConsumerTimes } from "../../src/control/control-store.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";

function database() {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  return db;
}

const TIMES: ConsumerTimes = { on: true, since: 1000, lastOff: 500, lastPhaseSwitch: null };

describe("ControlStore: Schutzzeiten", () => {
  it("übersteht einen neuen Store auf derselben Datenbank", () => {
    const db = database();
    new ControlStore(new SettingsRepo(db)).setConsumerTimes(new Map([["boiler", TIMES]]), [
      "boiler",
    ]);
    const restored = new ControlStore(new SettingsRepo(db)).consumerTimes();
    expect(restored.get("boiler")).toEqual(TIMES);
  });

  it("verwirft unbekannte Verbraucher; forget löscht", () => {
    const store = new ControlStore(new SettingsRepo(database()));
    const times = new Map([
      ["boiler", TIMES],
      ["alt", { ...TIMES, on: false }],
    ]);
    store.setConsumerTimes(times, ["boiler", "pumpe"]);
    expect([...store.consumerTimes().keys()]).toEqual(["boiler"]);
    store.setConsumerTimes(new Map([...times, ["pumpe", TIMES]]), ["boiler", "pumpe", "alt"]);
    store.forget(["boiler", "alt"]);
    expect([...store.consumerTimes().keys()]).toEqual(["pumpe"]);
  });
});
