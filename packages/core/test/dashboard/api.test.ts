// Anordnung der Übersicht: GET/PUT /api/v1/dashboard je Sitzung, anonym die Standard-Anordnung
import { afterEach, describe, expect, it } from "vitest";
import { setupAdmin, startTestCore, userSession, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "PUT";
const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };
const EMPTY = { kpis: [], main: [], cards: [], devices: [], cardOptions: {} };

function client(c: TestCore, cookie?: string) {
  const headers = { ...SAME_ORIGIN, ...(cookie && { cookie: `voltgate_session=${cookie}` }) };
  return (method: Method, payload?: object) =>
    c.app.inject({ method, url: "/api/v1/dashboard", headers, ...(payload ? { payload } : {}) });
}

async function clients() {
  core = await startTestCore();
  const admin = client(core, await setupAdmin(core));
  const user = client(core, userSession(core).cookie);
  return { core, admin, user, anon: client(core) };
}

describe("/api/v1/dashboard", () => {
  it("speichert je Benutzer nur die angegebenen Felder", async () => {
    const { admin, user } = await clients();
    expect((await admin("GET")).json()).toEqual(EMPTY);
    const kpis = await admin("PUT", { kpis: ["grid", "pv"] });
    expect(kpis.statusCode, kpis.body).toBe(200);
    const cards = await admin("PUT", { cards: ["tibber/tibber-card", "lead"] });
    expect(cards.json()).toEqual({
      ...EMPTY,
      kpis: ["grid", "pv"],
      cards: ["tibber/tibber-card", "lead"],
    });
    expect((await admin("GET")).json()).toMatchObject({ kpis: ["grid", "pv"] });
    // Jeder Benutzer hat seine eigene Anordnung
    expect((await user("GET")).json()).toEqual(EMPTY);
    expect((await user("PUT", { devices: ["plug"] })).json()).toEqual({
      ...EMPTY,
      devices: ["plug"],
    });
    expect((await admin("GET")).json().devices).toEqual([]);
  });

  it("Lesen ohne Anmeldung: Standard-Anordnung, Ändern braucht eine Sitzung", async () => {
    const { admin, anon } = await clients();
    await admin("PUT", { main: ["active", "flow"] });
    expect((await anon("GET")).json()).toEqual(EMPTY);
    const denied = await anon("PUT", { kpis: ["pv"] });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe("forbidden");
  });

  it("speichert Einstellungen je Karte und ersetzt sie als Ganzes", async () => {
    const { admin } = await clients();
    const first = { "forecast-solar/forecast-solar-card": { days: 2 } };
    const saved = await admin("PUT", { cardOptions: first });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toEqual({ ...EMPTY, cardOptions: first });
    const second = { "tibber/tibber-prices": { days: 1, compact: true, mode: "bars" } };
    await admin("PUT", { cardOptions: second });
    expect((await admin("GET")).json().cardOptions).toEqual(second);
  });

  it("weist ungültige Einstellungen je Karte ab", async () => {
    const { admin } = await clients();
    const put = (cardOptions: unknown) => admin("PUT", { cardOptions });
    expect((await put({ "a/b": { days: [2] } })).statusCode).toBe(400);
    expect((await put({ "a/b": { days: { n: 2 } } })).statusCode).toBe(400);
    expect((await put({ "a/b": 2 })).statusCode).toBe(400);
    expect((await put({ "a/b": { ["x".repeat(61)]: 1 } })).statusCode).toBe(400);
    expect((await put({ ["x".repeat(121)]: { days: 1 } })).statusCode).toBe(400);
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, i]));
    expect((await put({ "a/b": many })).statusCode).toBe(400);
  });

  it("weist unbekannte Felder und zu lange Schlüssel ab", async () => {
    const { admin } = await clients();
    expect((await admin("PUT", { order: ["x"] })).statusCode).toBe(400);
    expect((await admin("PUT", { kpis: ["x".repeat(121)] })).statusCode).toBe(400);
    expect((await admin("PUT", { kpis: "pv" })).statusCode).toBe(400);
  });
});
