import type { ShadowStatus } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { ControlStore } from "../../src/control/control-store.js";
import { DecisionLog } from "../../src/control/decision-log.js";
import { shadowStatus, trackShadow } from "../../src/control/shadow.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { setupAdmin, startTestCore, type TestCore } from "../helpers.js";

const DAY = 86_400_000;
const NOW = Date.parse("2026-03-10T12:00:00Z");

function store(): ControlStore {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  return new ControlStore(new SettingsRepo(db));
}

function entry(ts: number, on: boolean) {
  const inputs = { grid: 0, pv: 0, battery: null, reserve: 100, available: 0 };
  const reason = { key: "core.reason.x" };
  const decision = {
    consumer: "plug",
    action: on ? "on" : "off",
    value: null,
    changed: false,
    reason,
  };
  return {
    cycle: ts,
    ts,
    dryRun: true,
    inputs,
    directives: [],
    batteries: [],
    decisions: [decision],
  };
}

describe("Schattenbetrieb", () => {
  it("merkt den Beginn des Schattenbetriebs, zählt Tage und vergisst ihn ohne Schattenbetrieb", () => {
    const s = store();
    trackShadow(s, NOW - 3 * DAY - 1000);
    trackShadow(s, NOW - DAY);
    const log = new DecisionLog();
    expect(shadowStatus(s, log, NOW)).toMatchObject({
      dryRun: true,
      since: NOW - 3 * DAY - 1000,
      days: 3,
    });
    s.saveSettings({ dryRun: false });
    trackShadow(s, NOW);
    expect(shadowStatus(s, log, NOW)).toMatchObject({ dryRun: false, since: null, days: 0 });
    s.saveSettings({ dryRun: true });
    trackShadow(s, NOW);
    expect(shadowStatus(s, log, NOW + DAY / 2)).toMatchObject({ since: NOW, days: 0 });
  });

  it("merkt das Ende beim Ausschalten und vergisst es beim neuen Schattenbetrieb", () => {
    const s = store();
    const log = new DecisionLog();
    trackShadow(s, NOW - DAY);
    expect(shadowStatus(s, log, NOW).endedAt).toBeNull();
    s.saveSettings({ dryRun: false });
    trackShadow(s, NOW);
    // weitere Aufrufe ohne Schattenbetrieb ändern das Ende nicht
    trackShadow(s, NOW + DAY);
    expect(shadowStatus(s, log, NOW + DAY)).toMatchObject({ since: null, endedAt: NOW });
    s.saveSettings({ dryRun: true });
    trackShadow(s, NOW + 2 * DAY);
    expect(shadowStatus(s, log, NOW + 2 * DAY)).toMatchObject({
      since: NOW + 2 * DAY,
      endedAt: null,
    });
  });

  it("zählt die Einträge im Entscheidungs-Log der letzten 24 h", () => {
    const s = store();
    const log = new DecisionLog();
    // -2 d an, -1,5 d aus, -1 d an, -0,5 d an (gleich: zählt mit -1 d als ein Eintrag), jetzt aus
    const states = [true, false, true, true];
    for (const [i, on] of states.entries())
      log.add(entry(NOW - 2 * DAY - 1000 + (i * DAY) / 2, on) as never);
    log.add(entry(NOW - 1000, false) as never);
    expect(shadowStatus(s, log, NOW).decisions).toBe(2);
  });
});

describe("GET /api/v1/control/shadow", () => {
  let core: TestCore | undefined;
  afterEach(async () => {
    await core?.stop();
    core = undefined;
  });

  it("liefert den Schattenbetrieb seit dem Start mit Link zur Checkliste", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const response = await core.app.inject({
      method: "GET",
      url: "/api/v1/control/shadow",
      headers: { cookie: `voltgate_session=${cookie}` },
    });
    expect(response.statusCode, response.body).toBe(200);
    const shadow = response.json<ShadowStatus>();
    expect(shadow).toMatchObject({ dryRun: true, since: core.clock.now(), days: 0, decisions: 0 });
    expect(shadow.guide).toMatch(/docs\/migration-from-evcc\.md$/);
  });

  it("liefert endedAt, nachdem der Schattenbetrieb über die Route ausgeschaltet wurde", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const headers = {
      cookie: `voltgate_session=${cookie}`,
      origin: "http://localhost:80",
      host: "localhost:80",
    };
    const put = await core.app.inject({
      method: "PUT",
      url: "/api/v1/control/settings",
      headers,
      payload: { dryRun: false },
    });
    expect(put.statusCode, put.body).toBe(200);
    const response = await core.app.inject({
      method: "GET",
      url: "/api/v1/control/shadow",
      headers,
    });
    expect(response.json<ShadowStatus>()).toMatchObject({
      dryRun: false,
      since: null,
      endedAt: core.clock.now(),
    });
  });
});
