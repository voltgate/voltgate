// Entscheidungs-Log und Reihenfolge der Verbraucher über die API, Core mit Simulator
import type { ConsumerList, DecisionList } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { BUNDLED_DIR, setupAdmin, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };
const DECISIONS = "/api/v1/control/decisions";
const ORDER = "/api/v1/consumers/order";
const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });

/** Core mit Netz und den Verbrauchern `trockner` und `pumpe` */
async function setup() {
  const c = (core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR }));
  const headers = { cookie: `voltgate_session=${await setupAdmin(c)}`, ...SAME_ORIGIN };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const create = async (device: object, asset: object) => {
    const response = await api("POST", "/api/v1/assets", { device, assets: [asset] });
    expect(response.statusCode, response.body).toBe(201);
  };
  await create(sim("sim-grid", "Netz"), { function: "grid", name: "Netz" });
  for (const name of ["Trockner", "Pumpe"])
    await create(sim("sim-switch", name), { function: "consumer", name, switchable: true });
  return { api, core: c };
}

type Env = Awaited<ReturnType<typeof setup>>;

/** Drei Zyklen im Abstand von 10 s, dazwischen wechselt der Modus: drei verschiedene Einträge */
async function decide({ api, core: c }: Env): Promise<number[]> {
  const times: number[] = [];
  for (const [id, mode] of [
    ["trockner", "on"],
    ["pumpe", "on"],
    ["trockner", "off"],
  ]) {
    const set = await api("PUT", `/api/v1/consumers/${id}/mode`, { mode });
    expect(set.statusCode, set.body).toBe(200);
    await c.clock.advanceAsync(10_000);
    await c.ctx.control.runCycle();
    times.push(c.clock.now());
  }
  return times;
}

const entriesOf = (response: { json: () => unknown }) => (response.json() as DecisionList).entries;

describe("GET /api/v1/control/decisions", () => {
  it("liefert die neuesten Einträge zuerst", async () => {
    const env = await setup();
    const times = await decide(env);
    const response = await env.api("GET", DECISIONS);
    expect(response.statusCode, response.body).toBe(200);
    const entries = entriesOf(response);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(entries[0]?.until).toBe(times.at(-1));
    const starts = entries.map((entry) => entry.ts);
    expect(starts).toEqual([...starts].sort((a, b) => b - a));
  });

  it("filtert nach `since` und `consumer`", async () => {
    const env = await setup();
    const times = await decide(env);
    const last = times.at(-1) ?? 0;
    const recent = entriesOf(await env.api("GET", `${DECISIONS}?since=${last}`));
    expect(recent.length).toBeGreaterThan(0);
    expect(recent.every((entry) => entry.until >= last)).toBe(true);
    expect(recent.length).toBeLessThan(entriesOf(await env.api("GET", DECISIONS)).length);
    const pump = entriesOf(await env.api("GET", `${DECISIONS}?consumer=pumpe`));
    expect(pump.length).toBeGreaterThan(0);
    const consumers = pump.flatMap((entry) => entry.decisions.map((each) => each.consumer));
    expect([...new Set(consumers)]).toEqual(["pumpe"]);
    expect(entriesOf(await env.api("GET", `${DECISIONS}?consumer=weg`))).toEqual([]);
  });

  it("lehnt ein ungültiges `since` ab", async () => {
    const { api } = await setup();
    const response = await api("GET", `${DECISIONS}?since=gestern`);
    expect([response.statusCode, response.json().code]).toEqual([400, "validation"]);
  });
});

describe("PUT /api/v1/consumers/order", () => {
  const ids = (response: { json: () => unknown }) =>
    (response.json() as ConsumerList).consumers.map((each) => each.id);

  it("speichert die Reihenfolge, Antwort und Liste zeigen sie", async () => {
    const { api } = await setup();
    expect(ids(await api("GET", "/api/v1/consumers"))).toEqual(["trockner", "pumpe"]);
    const response = await api("PUT", ORDER, { order: ["pumpe", "trockner"] });
    expect(response.statusCode, response.body).toBe(200);
    expect(ids(response)).toEqual(["pumpe", "trockner"]);
    expect(ids(await api("GET", "/api/v1/consumers"))).toEqual(["pumpe", "trockner"]);
  });

  it("ändert nichts bei einer unbekannten ID oder doppelten IDs", async () => {
    const { api } = await setup();
    const unknown = await api("PUT", ORDER, { order: ["pumpe", "weg"] });
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "consumer-not-found"]);
    const twice = await api("PUT", ORDER, { order: ["pumpe", "pumpe"] });
    expect([twice.statusCode, twice.json().code]).toEqual([400, "validation"]);
    expect(ids(await api("GET", "/api/v1/consumers"))).toEqual(["trockner", "pumpe"]);
  });
});
