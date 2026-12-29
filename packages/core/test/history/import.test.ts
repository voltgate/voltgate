import type { ConsumerList, HistoryImport, SessionList } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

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
