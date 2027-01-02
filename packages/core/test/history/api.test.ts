import type {
  ConsumerList,
  ConsumerStatus,
  EnergyReport,
  LiveNode,
  SiteLive,
} from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setupAdmin, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "PUT";

async function adminCore() {
  core = await startTestCore();
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const c = core;
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return { core: c, api };
}

function live(ts: number, grid: number, pv: number, pump: number): SiteLive {
  const node = (id: string, type: LiveNode["type"], power: number): LiveNode => ({
    ...{ id, type, name: id, parent: type === "grid" ? null : "netz" },
    ...{ power, quality: "good" },
  });
  return {
    ts,
    home: grid + pv - pump,
    nodes: [node("netz", "grid", grid), node("pv", "producer", pv), node("pump", "consumer", pump)],
  };
}

function pumpStatus(power: number): ConsumerStatus {
  return {
    ...{ id: "pump", name: "Pumpe", kind: "switch", device: "pump", priority: 1, mode: "smart" },
    ...{ manual: null, on: power > 0, reason: null, reachable: true, power, quality: "good" },
    ...{ current: null, learnedPower: null, sessionEnergy: 0, circuits: [], directive: null },
    threshold: null,
  };
}

/** Eine Stunde im Minutentakt: PV 3 kW, Pumpe 1 kW ab Minute 10 bis Minute 40 */
function simulateHour(c: TestCore) {
  // Werte nur aus dieser Schleife, nicht aus dem Takt der Regelung
  c.ctx.control.stop();
  let current = live(0, 0, 0, 0);
  let pump = 0;
  vi.spyOn(c.ctx.site, "live").mockImplementation(() => current);
  vi.spyOn(c.ctx.control, "consumers").mockImplementation((): ConsumerList => ({
    dryRun: false,
    consumers: [pumpStatus(pump)],
  }));
  vi.spyOn(c.ctx.devices.datapoints, "values").mockImplementation(() => ({ on: pump > 0 }));
  const start = c.clock.now();
  for (let minute = 0; minute <= 60; minute++) {
    pump = minute >= 10 && minute < 40 ? 1000 : 0;
    current = live(c.clock.now(), 500 + pump - 3000, 3000, pump);
    c.ctx.history.sample();
    c.clock.advance(60_000);
  }
  return start;
}

describe("Historie über die API", () => {
  it("liefert Rohwerte, Messreihen, Tagesenergie, Sitzungen und CSV", async () => {
    const { core: c, api } = await adminCore();
    const start = simulateHour(c);
    const liveRes = await api("GET", `/api/v1/history/live?key=pv.power,grid.power&since=${start}`);
    expect(liveRes.statusCode, liveRes.body).toBe(200);
    expect(liveRes.json().series[0].points).toHaveLength(61);

    const to = start + 3_600_000;
    const series = await api(
      "GET",
      `/api/v1/history/series?key=pv.power&from=${start}&to=${to}&resolution=15m`,
    );
    expect(series.statusCode, series.body).toBe(200);
    const points = series.json().series[0].points;
    expect(points).toHaveLength(4);
    expect(points[0].energy).toBeCloseTo(750, 6);

    const energy = await api("GET", "/api/v1/history/energy?period=day&date=2026-01-01");
    expect(energy.statusCode, energy.body).toBe(200);
    const report = energy.json();
    expect(report.timezone).toBeTruthy();
    expect(report.totals.pv).toBeCloseTo(3000, 0);
    expect(report.totals.gridExport).toBeGreaterThan(0);
    // 29 min mit 1000 W und je eine Rampe von 1 min am Anfang und Ende
    expect(report.totals.consumers.pump).toBeCloseTo(500, 0);
    expect(report.selfConsumption).toBeGreaterThan(0);
    expect(report.autarky).toBe(1);
    expect(report.buckets.length).toBeGreaterThanOrEqual(23);

    const sessions = (await api("GET", "/api/v1/history/sessions")).json();
    expect(sessions.sessions).toHaveLength(1);
    expect(sessions.sessions[0]).toMatchObject({ consumer: "pump", name: "Pumpe", solarShare: 1 });
    // Die Sitzung beginnt mit dem Einschalten, also ohne die erste Rampe
    expect(sessions.sessions[0].energy).toBeCloseTo(491.7, 0);

    const csv = await api("GET", "/api/v1/history/sessions.csv?consumer=pump");
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body.split("\r\n")[0]).toMatch(/^consumer,name,start,end,duration_s,energy_kwh/);
    expect(csv.body).toContain("pump,Pumpe,");
  });

  it("Erlös der Einspeisung: erst mit Vergütung, auch für vergangene Tage, ohne Tarif", async () => {
    const { core: c, api } = await adminCore();
    simulateHour(c);
    const url = "/api/v1/history/energy?period=month&date=2026-01-01";
    const before = (await api("GET", url)).json<EnergyReport>();
    expect(before.totals.gridExport).toBeGreaterThan(0);
    expect(before.totals.earnings).toBeNull();
    c.clock.advance(3 * 86_400_000);

    const rates = [
      { from: null, price: 10 },
      { from: "2026-01-03", price: 5 },
    ];
    const saved = await api("PUT", "/api/v1/house/feed-in", { rates });
    expect(saved.statusCode, saved.body).toBe(200);
    const after = (await api("GET", url)).json<EnergyReport>();
    expect(after.totals.earnings).toBeCloseTo((before.totals.gridExport / 1000) * 0.1, 3);
    expect(after.totals).toMatchObject({ cost: null, gridExport: before.totals.gridExport });
    expect(after.currency).toBeNull();
  });

  it("liefert die Messreihen eines Tages als CSV", async () => {
    const { core: c, api } = await adminCore();
    const start = simulateHour(c);
    const query = `key=pv.power,grid.power&from=${start}&to=${start + 3_600_000}&resolution=1m`;
    const csv = await api("GET", `/api/v1/history/series.csv?${query}`);
    expect(csv.statusCode, csv.body).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toMatch(
      /^attachment; filename="voltgate-series-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const lines = csv.body.trimEnd().split("\r\n");
    expect(lines[0]).toBe("time,pv.power,grid.power");
    expect(lines.length).toBeGreaterThan(50);
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:00,/);

    const invalid = await api(
      "GET",
      `/api/v1/history/series.csv?key=pv.power&from=10&to=5&resolution=1m`,
    );
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().code).toBe("range-invalid");

    c.ctx.auth.publicRead = false;
    const anonymous = await c.app.inject({ url: `/api/v1/history/series.csv?${query}` });
    expect(anonymous.statusCode).toBe(401);
  });

  it("prüft den Zeitraum einer Messreihe", async () => {
    const { api } = await adminCore();
    const res = await api(
      "GET",
      "/api/v1/history/series?key=pv.power&from=0&to=86400000000&resolution=1m",
    );
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("range-invalid");
  });

  it("Systemeinstellungen: Defaults, Zeitzone prüfen, speichern", async () => {
    const { api } = await adminCore();
    const defaults = (await api("GET", "/api/v1/settings/system")).json();
    expect(defaults).toMatchObject({ historyFlushInterval: 300, retention1m: 90 });
    expect(defaults.timezone).toBeTruthy();
    const invalid = await api("PUT", "/api/v1/settings/system", { timezone: "Mars/Olympus" });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().details.fields.timezone.code).toBe("option");
    const tooShort = await api("PUT", "/api/v1/settings/system", { historyFlushInterval: 10 });
    expect(tooShort.statusCode).toBe(422);
    expect(tooShort.json().code).toBe("settings-invalid");
    const saved = await api("PUT", "/api/v1/settings/system", {
      ...{ timezone: "Europe/Berlin", latitude: 48.1, longitude: 11.6 },
    });
    expect(saved.json()).toMatchObject({ timezone: "Europe/Berlin", latitude: 48.1 });
    const cleared = await api("PUT", "/api/v1/settings/system", { latitude: null });
    expect(cleared.json().latitude).toBeUndefined();
  });

  it("liefert einen Snapshot von history.db", async () => {
    const { core: c, api } = await adminCore();
    simulateHour(c);
    const res = await api("GET", "/api/v1/backup/history");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/voltgate-history-.*\.db/);
    expect(res.rawPayload.subarray(0, 15).toString()).toBe("SQLite format 3");
  });
});
