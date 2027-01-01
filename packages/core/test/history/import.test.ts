import type { ConsumerList, HistoryImport, ImportSession, SessionList } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";
import { daysTouched } from "../../src/history/day-energy.js";
import { withoutOverlaps } from "../../src/history/import.js";
import type { SessionRecord } from "../../src/history/sessions.js";
import { dayOf, startOfDay } from "../../src/history/time.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const ROUTE = "/api/v1/addons/hello-worker/routes/history/import";
const DAY = Date.parse("2026-03-02T00:00:00+01:00");

/** Core mit `hello-worker`, wahlweise mit `permissions.history: "write"` */
async function setup(historyWrite: boolean) {
  core = await startTestCore();
  const c = core;
  // Die Testdaten beschreiben Tage in Berlin; ohne Einstellung gilt die Zeitzone des Rechners (CI: UTC)
  c.ctx.system.save({ timezone: "Europe/Berlin" });
  const cookie = await setupAdmin(c);
  const headers = { cookie: `voltgate_session=${cookie}`, origin: "http://localhost:80" };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const permissions = historyWrite ? { upload: { maxMb: 1 }, history: "write" } : undefined;
  await c.app.inject({
    ...{ method: "POST", url: "/api/v1/addons" },
    payload: Buffer.from(zipAddon(HELLO_DIST, permissions ? { permissions } : {})),
    headers: { ...headers, "content-type": "application/zip" },
  });
  await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
  await waitFor(() => c.ctx.addons.host.isRunning("hello-worker"));
  vi.spyOn(c.ctx.control, "consumers").mockImplementation((): ConsumerList => ({
    dryRun: true,
    consumers: [wallbox()],
  }));
  return { api, core: c };
}

function wallbox(): ConsumerList["consumers"][number] {
  return {
    ...{ id: "wallbox", name: "Garage", kind: "charger", device: null, priority: 1 },
    ...{ mode: "smart", on: null, power: null, quality: null, current: null, learnedPower: null },
    ...{ sessionEnergy: 0, reason: null, reachable: true, manual: null, circuits: [] },
    ...{ directive: null, threshold: null },
  };
}

const BATCH: HistoryImport = {
  quarters: [
    { key: "grid.power", ts: DAY, energy: 250 },
    { key: "grid.power", ts: DAY + 900_000, energy: -100 },
    { key: "consumer:wallbox.power", ts: DAY, energy: 2750 },
  ],
  days: [{ key: "grid.power", day: "2026-03-02", importWh: 4200, exportWh: 1300, cost: 1.26 }],
  sessions: [
    {
      ...{ id: "42", consumer: "wallbox", start: DAY + 3_600_000, end: DAY + 7_200_000 },
      ...{ energy: 11_000, solar: 6600, cost: 1.32 },
    },
  ],
};

const START = DAY + 3_600_000;
const END = DAY + 7_200_000;
const QUARTER = 900_000;

/** Von voltgate selbst aufgezeichnete Sitzung der Wallbox (eine Stunde, wie `BATCH.sessions`) */
function own(start: number, end: number | null, extra: Partial<SessionRecord> = {}): SessionRecord {
  return {
    ...{ id: `own-${start}`, consumer: "wallbox", name: "Garage", kind: "charger", start, end },
    ...{ energy: 10_900, solar: 6500, cost: 1.3, updated: end ?? start, ...extra },
  };
}

const NO_ROWS = { minutes: [], quarters: [], days: [] };

async function importOver(records: SessionRecord[], sessions = BATCH.sessions) {
  const { api, core } = await setup(true);
  core.ctx.history.repo.write(NO_ROWS, records);
  const counts = (await api("POST", ROUTE, { sessions })).json();
  return {
    ...{ written: counts.written.sessions as number, skipped: counts.skipped.sessions as number },
    stored: core.ctx.history.repo.sessions({}),
  };
}

describe("RPC history.import", () => {
  it("schreibt 15-Minuten-Energie, Tagesenergie und Sitzungen und überspringt Vorhandenes", async () => {
    const { api, core } = await setup(true);
    const first = await api("POST", ROUTE, BATCH);
    expect(first.json()).toEqual({
      written: { quarters: 3, days: 1, sessions: 1 },
      skipped: { quarters: 0, days: 0, sessions: 0 },
    });
    const again = await api("POST", ROUTE, BATCH);
    expect(again.json()).toMatchObject({ written: { quarters: 0, days: 0, sessions: 0 } });
    expect(again.json()).toMatchObject({ skipped: { quarters: 3, days: 1, sessions: 1 } });

    const quarters = core.ctx.history.repo.quarters(DAY, DAY + 3_600_000, ["grid.power"]);
    expect(quarters).toEqual([
      { key: "grid.power", ts: DAY, avg: 1000, energy: 250 },
      { key: "grid.power", ts: DAY + 900_000, avg: -400, energy: -100 },
    ]);
    expect(core.ctx.history.repo.days("2026-03-02", "2026-03-02", ["grid.power"])).toEqual([
      { key: "grid.power", day: "2026-03-02", importWh: 4200, exportWh: 1300, cost: 1.26 },
    ]);
    const sessions = (await api("GET", "/api/v1/history/sessions")).json<SessionList>();
    expect(sessions.sessions).toEqual([
      expect.objectContaining({
        ...{ id: "hello-worker:42", consumer: "wallbox", name: "Garage", kind: "charger" },
        ...{ start: DAY + 3_600_000, end: DAY + 7_200_000, duration: 3600, energy: 11_000 },
        ...{ solarShare: 0.6, cost: 1.32 },
      }),
    ]);
  });

  it("lehnt unbekannte Verbraucher und Sitzungen mit Ende vor Beginn ab, ohne etwas zu schreiben", async () => {
    const { api, core } = await setup(true);
    const session = BATCH.sessions![0];
    const unknown = await api("POST", ROUTE, {
      ...BATCH,
      sessions: [{ ...session, consumer: "x" }],
    });
    // Fehler des Cores bei einer Anfrage des Addons: 502 mit dem Code des Cores
    expect(unknown.statusCode).toBe(502);
    expect(unknown.json()).toMatchObject({ code: "unknown-consumer" });
    const reversed = { ...session, end: session.start - 1 };
    expect((await api("POST", ROUTE, { sessions: [reversed] })).json()).toMatchObject({
      code: "invalid-session",
    });
    expect(core.ctx.history.repo.quarters(DAY, DAY + 3_600_000)).toEqual([]);
  });

  it("verweigert den Import ohne permissions.history", async () => {
    const { api, core } = await setup(false);
    const response = await api("POST", ROUTE, BATCH);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "permission-denied" });
    expect(core.ctx.history.repo.days("2026-03-02", "2026-03-02")).toEqual([]);
  });
});

describe("history.import und schon aufgezeichnete Sitzungen", () => {
  it("lässt eine Sitzung aus, die voltgate selbst aufgezeichnet hat", async () => {
    const record = own(START + 60_000, END);
    const { written, skipped, stored } = await importOver([record]);
    expect({ written, skipped }).toEqual({ written: 0, skipped: 1 });
    expect(stored).toEqual([record]);
  });

  it("zählt zwei eigene Sitzungen zusammen (Neustart von voltgate)", async () => {
    const records = [own(START, START + QUARTER), own(END - QUARTER, END)];
    expect(await importOver(records)).toMatchObject({ written: 0, skipped: 1 });
  });

  it("schreibt eine Sitzung, von der voltgate nur das letzte Viertel gesehen hat", async () => {
    const result = await importOver([own(END - QUARTER, END)]);
    expect(result).toMatchObject({ written: 1, skipped: 0 });
    expect(result.stored).toHaveLength(2);
  });

  it("rechnet eine noch offene eigene Sitzung bis zur letzten Aktualisierung", async () => {
    const open = own(START, null, { updated: END - QUARTER });
    expect(await importOver([open])).toMatchObject({ written: 0, skipped: 1 });
  });

  it("schreibt sich überschneidende Sitzungen desselben Addons", async () => {
    const [session] = BATCH.sessions!;
    const sessions = [session, { ...session, id: "43", start: START + 60_000 }];
    expect(await importOver([], sessions)).toMatchObject({ written: 2, skipped: 0 });
  });

  it("zählt eine gerade beendete, noch nicht geschriebene Sitzung", async () => {
    const { core: c } = await setup(true);
    c.ctx.control.stop();
    let status = "charging";
    vi.spyOn(c.ctx.control, "consumers").mockImplementation((): ConsumerList => ({
      dryRun: true,
      consumers: [{ ...wallbox(), device: "box", power: 11_000 }],
    }));
    vi.spyOn(c.ctx.devices.datapoints, "values").mockImplementation(() => ({ status }));
    const start = c.clock.now();
    for (let minute = 0; minute <= 30; minute++) {
      if (minute === 30) status = "disconnected";
      c.ctx.history.sample();
      if (minute < 30) c.clock.advance(60_000);
    }
    expect(c.ctx.history.repo.sessions({}).filter((s) => s.end !== null)).toEqual([]);
    const session = { ...BATCH.sessions![0], start, end: c.clock.now() };
    // Direkt am Dienst: Der Sprung der Uhr beendet den Worker über den Watchdog
    const result = c.ctx.history.import("hello-worker", { sessions: [session] });
    expect(result).toMatchObject({ written: { sessions: 0 }, skipped: { sessions: 1 } });
  });
});

describe("history.import und angefangene Tage", () => {
  const KEY = "grid.power";
  const DATE = "2026-03-02";
  /** Viertelstunden mit je 100 Wh Bezug ab der `from`-ten des Tags */
  const quarters = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => ({
      ...{ key: KEY, ts: DAY + (from + i) * QUARTER, energy: 100 },
    }));
  const day = (importWh: number, cost: number | null = null) => ({
    ...{ key: KEY, day: DATE, importWh, exportWh: 0, cost },
  });

  /** voltgate kennt den Tag erst ab der 60. Viertelstunde (15 Uhr) */
  async function startedAt15() {
    const { core: c } = await setup(true);
    const own = quarters(60, 96).map((row) => ({ ...row, avg: 400 }));
    c.ctx.history.repo.write({ minutes: [], quarters: own, days: [day(3600, 0.9)] }, []);
    const stored = () => c.ctx.history.repo.days(DATE, DATE, [KEY])[0];
    return { history: c.ctx.history, stored };
  }

  it("ergänzt den ersten Tag mit voltgate um die Stunden davor, die Kosten im selben Verhältnis", async () => {
    const { history, stored } = await startedAt15();
    const result = history.import("evcc", { quarters: quarters(0, 96) });
    expect(result.written.quarters).toBe(60);
    expect(stored()).toMatchObject({ importWh: 9600, exportWh: 0 });
    expect(stored().cost).toBeCloseTo(2.4, 6);
    expect(history.import("evcc", { days: [day(9500, 2)] }).skipped.days).toBe(1);
    expect(stored().importWh).toBe(9600);
  });

  it("kommt in zwei Blöcken zum selben Ergebnis", async () => {
    const { history, stored } = await startedAt15();
    history.import("evcc", { quarters: quarters(0, 30) });
    history.import("evcc", { quarters: quarters(30, 96) });
    expect(stored().importWh).toBe(9600);
    expect(stored().cost).toBeCloseTo(2.4, 6);
  });

  it("ändert ohne neue Viertelstunden nichts, auch nicht beim zweiten Import", async () => {
    const { core: c } = await setup(true);
    const batch = { quarters: quarters(0, 96), days: [day(9000)] };
    const stored = () => c.ctx.history.repo.days(DATE, DATE);
    c.ctx.history.import("evcc", batch);
    expect(stored()).toEqual([day(9000)]);
    c.ctx.history.import("evcc", batch);
    expect(stored()).toEqual([day(9000)]);
  });

  it("zählt den laufenden Tag mit den importierten Stunden weiter", async () => {
    const { core: c } = await setup(true);
    c.ctx.control.stop();
    const { history } = c.ctx;
    vi.spyOn(c.ctx.site, "live").mockImplementation(() => ({
      ...{ ts: c.clock.now(), home: 1000 },
      nodes: [
        {
          ...{ id: "netz", type: "grid", name: "Netz", parent: null },
          power: 1000,
          quality: "good",
        },
      ],
    }));
    const minutes = (count: number) => {
      for (let i = 0; i < count; i++) {
        c.clock.advance(60_000);
        history.sample();
      }
    };
    const timezone = c.ctx.system.timezone();
    const midnight = startOfDay(dayOf(c.clock.now(), timezone), timezone);
    const today = () => {
      history.stop();
      return history.repo.days(dayOf(midnight, timezone), dayOf(midnight, timezone), [KEY])[0];
    };
    history.sample();
    minutes(30);
    expect(today().importWh).toBeCloseTo(500, 3);
    history.import("evcc", { quarters: [{ key: KEY, ts: midnight, energy: 700 }] });
    expect(today().importWh).toBeCloseTo(1200, 3);
    minutes(30);
    expect(today().importWh).toBeCloseTo(1700, 3);
  });
});

describe("daysTouched", () => {
  const row = (key: string, ts: number) => ({ key, ts, avg: 0, energy: 0 });

  it("nennt jeden Tag je Messreihe einmal, mit den Grenzen der Zeitzone", () => {
    const rows = [row("a", DAY), row("a", DAY + QUARTER), row("b", DAY), row("a", DAY - QUARTER)];
    const ranges = daysTouched(rows, "Europe/Berlin");
    expect(ranges.map(({ key, day }) => `${key} ${day}`)).toEqual([
      "a 2026-03-02",
      "b 2026-03-02",
      "a 2026-03-01",
    ]);
    expect(ranges[0]).toMatchObject({ from: DAY, to: DAY + 86_400_000 });
  });

  it("kennt den kurzen Tag der Zeitumstellung", () => {
    const [range] = daysTouched([row("a", Date.parse("2026-03-29T12:00:00Z"))], "Europe/Berlin");
    expect(range.to - range.from).toBe(23 * 3_600_000);
  });
});

describe("withoutOverlaps", () => {
  const session = (start: number, end: number): ImportSession => ({
    ...{ id: "1", consumer: "wallbox", start, end, energy: 1, solar: 0, cost: null },
  });
  const span = (start: number, end: number, consumer = "wallbox") => ({ consumer, start, end });

  it.each([
    ["genau die Hälfte", [span(0, 50)], 0],
    ["knapp weniger als die Hälfte", [span(0, 49)], 1],
    ["eigene Sitzung ohne Dauer", [span(50, 50)], 1],
    ["anderer Verbraucher", [span(0, 100, "pump")], 1],
    ["Ende gleich Beginn", [span(100, 200), span(-100, 0)], 1],
    ["ohne Vorhandenes", [], 1],
  ])("%s", (_name, spans, kept) => {
    expect(withoutOverlaps([session(0, 100)], spans)).toHaveLength(kept);
  });

  it("lässt eine Sitzung ohne Dauer nur innerhalb eines Zeitraums aus", () => {
    expect(withoutOverlaps([session(10, 10)], [span(10, 20)])).toEqual([]);
    expect(withoutOverlaps([session(20, 20)], [span(10, 20)])).toHaveLength(1);
  });
});
