import type { Clock } from "@voltgate/sdk";
import type { GeocodeResult, LocationServices } from "@voltgate/sdk/schema";
import { FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  GeocodeService,
  geocodeKey,
  geocodeLanguage,
  parseNominatim,
} from "../../src/house/geocode.js";
import { createLogger } from "../../src/logger.js";
import { setupAdmin, startTestCore, userSession, type TestCore } from "../helpers.js";

const LINDENWEG = [
  {
    lat: "47.9873100",
    lon: "7.8829400",
    display_name: "Lindenweg 12, 79117 Freiburg im Breisgau, Deutschland",
    address: { country_code: "DE" },
  },
  { lat: "kaputt", lon: "7", display_name: "ohne Breite" },
  { lat: "48", lon: "8", display_name: "ohne Land" },
];

interface Call {
  url: string;
  headers: Record<string, string>;
}

/** fetch, das jede Anfrage merkt; `status` ≠ 200 antwortet mit Fehler */
function fakeFetch(body: unknown = LINDENWEG, status = 200) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: input instanceof Request ? input.url : input.toString(), headers });
    return new Response(JSON.stringify(body), { status });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

function service(
  fetch: typeof globalThis.fetch,
  clock: Clock = new FakeClock(),
  url = "http://geo.test",
) {
  const lines: string[] = [];
  const sink = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
  const logger = createLogger({ sink, now: () => clock.now() });
  return { geo: new GeocodeService({ url, version: "0.9.0", clock, logger, fetch }), lines };
}

describe("parseNominatim", () => {
  it("prüft Zahlen, kürzt den Namen und schreibt den Ländercode klein", () => {
    const long = { lat: "1", lon: "2", display_name: "x".repeat(300), address: {} };
    expect(parseNominatim([...LINDENWEG, long])).toEqual([
      {
        label: "Lindenweg 12, 79117 Freiburg im Breisgau, Deutschland",
        lat: 47.98731,
        lon: 7.88294,
        countryCode: "de",
      },
      { label: "ohne Land", lat: 48, lon: 8, countryCode: null },
      { label: "x".repeat(200), lat: 1, lon: 2, countryCode: null },
    ]);
  });

  it("höchstens fünf Treffer, keine Liste ist ein Fehler", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ lat: i, lon: i, display_name: `${i}` }));
    expect(parseNominatim(many)).toHaveLength(5);
    expect(() => parseNominatim({ error: "x" })).toThrow();
  });

  it("Schlüssel und Sprache normalisiert", () => {
    expect(geocodeKey("  Lindenweg   12 ", "de")).toBe(geocodeKey("lindenweg 12", "de"));
    expect(geocodeLanguage("de-DE,de;q=0.9,en;q=0.8")).toBe("de-de");
    expect(geocodeLanguage(undefined)).toBe("en");
    expect(geocodeLanguage("*")).toBe("en");
  });
});

describe("GeocodeService", () => {
  it("fragt mit User-Agent und Sprache, die Adresse nur als Parameter q", async () => {
    const { fetch, calls } = fakeFetch();
    const { geo, lines } = service(fetch);
    const hits = await geo.search("Lindenweg 12", "de");
    expect(hits).toHaveLength(2);
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe("/search");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      ...{ format: "jsonv2", addressdetails: "1", limit: "5" },
      ...{ "accept-language": "de", q: "Lindenweg 12" },
    });
    expect(calls[0].headers["user-agent"]).toBe(
      "voltgate/0.9.0 (+https://github.com/voltgate/voltgate)",
    );
    expect(calls[0].headers["accept-language"]).toBe("de");
    expect(lines.join("\n")).toMatch(/msg=geocode results=2 cached=false/);
  });

  it("zweite gleiche Anfrage aus dem Cache, nach 24 h neu", async () => {
    const clock = new FakeClock();
    const { fetch, calls } = fakeFetch();
    const { geo, lines } = service(fetch, clock);
    await geo.search("Lindenweg 12", "de");
    await geo.search(" lindenweg  12", "de");
    expect(calls).toHaveLength(1);
    expect(lines.at(-1)).toMatch(/cached=true/);
    const english = geo.search("Lindenweg 12", "en");
    await clock.advanceAsync(1000);
    await english;
    expect(calls).toHaveLength(2);
    clock.advance(24 * 60 * 60 * 1000);
    await geo.search("Lindenweg 12", "de");
    expect(calls).toHaveLength(3);
  });

  it("drosselt: die zweite Anfrage frühestens 1 s nach der ersten", async () => {
    const clock = new FakeClock();
    const { fetch, calls } = fakeFetch();
    const { geo } = service(fetch, clock);
    const first = geo.search("Lindenweg 1", "de");
    const second = geo.search("Lindenweg 2", "de");
    await first;
    await flushPromises();
    expect(calls).toHaveLength(1);
    await clock.advanceAsync(999);
    expect(calls).toHaveLength(1);
    await clock.advanceAsync(1);
    await second;
    expect(calls).toHaveLength(2);
  });

  it("im Zeitraffer trotzdem mindestens 1 s echte Zeit", async () => {
    const fake = new FakeClock();
    const clock: Clock = {
      now: () => fake.now(),
      setTimeout: (fn, ms) => fake.setTimeout(fn, ms),
      setInterval: (fn, ms) => fake.setInterval(fn, ms),
      timeScale: 60,
    };
    const { fetch, calls } = fakeFetch();
    const { geo } = service(fetch, clock);
    await geo.search("Lindenweg 1", "de");
    const second = geo.search("Lindenweg 2", "de");
    await fake.advanceAsync(59_999);
    expect(calls).toHaveLength(1);
    await fake.advanceAsync(1);
    await second;
    expect(calls).toHaveLength(2);
  });

  it("502 ohne Suchtext und URL in Log und Fehler, danach geht es weiter", async () => {
    const { fetch } = fakeFetch([], 503);
    const clock = new FakeClock();
    const { geo, lines } = service(fetch, clock);
    const err = await geo.search("Geheimweg 7", "de").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 502, code: "geocode-failed", details: { status: 503 } });
    expect(JSON.stringify(err) + String(err) + lines.join("\n")).not.toMatch(/Geheimweg|geo\.test/);
    expect((err as Error).cause).toBeUndefined();
    expect(lines.join("\n")).toMatch(/msg="geocode failed" status=503 code=geocode-failed/);
    const next = geo.search("Lindenweg", "de").catch((e: unknown) => e);
    await clock.advanceAsync(1000);
    expect(await next).toMatchObject({ code: "geocode-failed" });
  });

  it("kaputte Antwort und Netzfehler ebenfalls als 502", async () => {
    const broken = (async () => new Response("<html>")) as unknown as typeof globalThis.fetch;
    const { geo, lines } = service(broken);
    await expect(geo.search("Lindenweg", "de")).rejects.toMatchObject({
      status: 502,
      details: { reason: "invalid-response" },
    });
    const offline = (async () => {
      throw new TypeError("fetch failed http://geo.test/search?q=Lindenweg");
    }) as unknown as typeof globalThis.fetch;
    const other = service(offline);
    await expect(other.geo.search("Lindenweg", "de")).rejects.toMatchObject({
      details: { reason: "network" },
    });
    expect([...lines, ...other.lines].join("\n")).not.toMatch(/Lindenweg/);
  });

  it("503 ohne geocodeUrl, ohne Abruf", async () => {
    const { fetch, calls } = fakeFetch();
    const { geo } = service(fetch, new FakeClock(), "");
    expect(geo.enabled).toBe(false);
    await expect(geo.search("Lindenweg", "de")).rejects.toMatchObject({
      status: 503,
      code: "geocode-disabled",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("Routen /api/v1/house/geocode und location-services", () => {
  let core: TestCore | undefined;

  afterEach(async () => {
    await core?.stop();
    core = undefined;
  });

  const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

  async function start(file: Record<string, string> = {}, body: unknown = LINDENWEG, status = 200) {
    const fake = fakeFetch(body, status);
    const geo = { geocodeUrl: "http://geo.test", ...file };
    core = await startTestCore(geo, {}, { platform: { fetch: fake.fetch } });
    const admin = { cookie: `voltgate_session=${await setupAdmin(core)}`, ...SAME_ORIGIN };
    const user = { cookie: `voltgate_session=${userSession(core).cookie}`, ...SAME_ORIGIN };
    return { core, admin, user, calls: fake.calls };
  }

  const geocode = (c: TestCore, headers: Record<string, string>, q: string) =>
    c.app.inject({ method: "POST", url: "/api/v1/house/geocode", headers, payload: { q } });

  it("200 für Admin, Sprache aus Accept-Language; 401, 403 und 400", async () => {
    const { core: c, admin, user, calls } = await start();
    const ok = await geocode(c, { ...admin, "accept-language": "de-DE,de;q=0.9" }, "Lindenweg 12");
    expect(ok.statusCode).toBe(200);
    expect(ok.json<GeocodeResult>().results[0]).toMatchObject({ countryCode: "de" });
    expect(new URL(calls[0].url).searchParams.get("accept-language")).toBe("de-de");
    expect((await geocode(c, SAME_ORIGIN, "Lindenweg")).statusCode).toBe(401);
    expect((await geocode(c, user, "Lindenweg")).statusCode).toBe(403);
    expect((await geocode(c, admin, "ab")).statusCode).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it("502 ohne Suchtext in Antwort und Log", async () => {
    const { core: c, admin } = await start({}, [], 500);
    const res = await geocode(c, admin, "Geheimweg 7");
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ code: "geocode-failed" });
    expect(res.body + c.logs.join("\n")).not.toMatch(/Geheimweg/);
  });

  it("ohne geocodeUrl 503; location-services nennt die Dienste", async () => {
    const { core: c, admin, user } = await start({ geocodeUrl: "", tileUrl: "" });
    expect((await geocode(c, admin, "Lindenweg")).statusCode).toBe(503);
    const get = (headers: Record<string, string>) =>
      c.app.inject({ method: "GET", url: "/api/v1/house/location-services", headers });
    expect((await get(admin)).json<LocationServices>()).toEqual({ geocode: false, tileUrl: null });
    expect((await get(SAME_ORIGIN)).statusCode).toBe(401);
    expect((await get(user)).statusCode).toBe(403);
  });

  it("location-services mit Kacheln", async () => {
    const tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    const { core: c, admin } = await start({ tileUrl });
    const res = await c.app.inject({
      ...{ method: "GET", url: "/api/v1/house/location-services", headers: admin },
    });
    expect(res.json<LocationServices>()).toEqual({ geocode: true, tileUrl });
  });
});
