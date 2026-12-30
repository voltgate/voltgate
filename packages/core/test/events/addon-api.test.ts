import type { VoltgateEvent } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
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

const ROUTES = "/api/v1/addons/hello-worker/routes";

/** Core mit laufendem `hello-worker`; `manifest` ändert Felder seines Manifests */
async function setup(manifest: Record<string, unknown> = {}) {
  core = await startTestCore({ logLevel: "debug" });
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    core!.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  await core.app.inject({
    ...{
      method: "POST",
      url: "/api/v1/addons",
      payload: Buffer.from(zipAddon(HELLO_DIST, manifest)),
    },
    headers: { ...headers, "content-type": "application/zip" },
  });
  await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
  await waitFor(() => core!.ctx.addons.host.isRunning("hello-worker"));
  return { api, core };
}

async function received(api: Awaited<ReturnType<typeof setup>>["api"]): Promise<VoltgateEvent[]> {
  return (await api("GET", `${ROUTES}/events`)).json<{ events: VoltgateEvent[] }>().events;
}

describe("Addon-API: Standort, Historie, Übersetzung, Ereignisse", () => {
  it("liest Standort, aggregierte Historie und übersetzt Texte", async () => {
    const { api, core } = await setup();
    expect((await api("GET", `${ROUTES}/location`)).json()).toMatchObject({ lat: null, lon: null });
    await api("PUT", "/api/v1/settings/system", {
      latitude: 48.1,
      longitude: 11.5,
      timezone: "Europe/Berlin",
    });
    expect((await api("GET", `${ROUTES}/location`)).json()).toEqual({
      lat: 48.1,
      lon: 11.5,
      timezone: "Europe/Berlin",
    });

    const now = core.clock.now();
    const history = await api("GET", `${ROUTES}/history?from=${now - 3_600_000}&to=${now}`);
    expect(history.json()).toMatchObject({ resolution: "15m", series: [{ key: "grid.power" }] });
    const tooLong = await api("GET", `${ROUTES}/history?from=${now - 40 * 86_400_000}&to=${now}`);
    expect(tooLong.statusCode).toBeGreaterThanOrEqual(400);

    const translate = await api(
      "GET",
      `${ROUTES}/translate?lang=de&key=core.event.updateAvailable`,
    );
    expect(translate.json()).toEqual({ texts: ["voltgate {version} ist verfügbar"] });
  });

  it("liefert ohne permissions.location nur die Zeitzone und loggt das einmal", async () => {
    const { api, core } = await setup({ permissions: { upload: { maxMb: 1 } } });
    await api("PUT", "/api/v1/settings/system", {
      ...{ latitude: 48.1, longitude: 11.5, timezone: "Europe/Berlin" },
    });
    for (let i = 0; i < 2; i++) {
      expect((await api("GET", `${ROUTES}/location`)).json()).toEqual({
        ...{ lat: null, lon: null, timezone: "Europe/Berlin" },
      });
    }
    const lines = core.logs.filter((l) => l.includes("location without coordinates"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("addon=hello-worker");
  });

  it("leitet Ereignisse nach Abonnement weiter und nimmt eigene Ereignisse an", async () => {
    const { api, core } = await setup();
    const text = { key: "core.event.sessionEnded", params: { consumer: "Wallbox", energy: 7 } };
    core.ctx.bus.emit("core", "session.ended", text, { energy: 7000 });
    await api("POST", `${ROUTES}/events/subscribe`, { pattern: "session.*" });
    // Die Anfrage `events.subscribe` geht vor der Antwort der Route an den Core
    core.ctx.bus.emit("core", "session.ended", text, { energy: 7000 });
    core.ctx.bus.emit("core", "control.paused", { key: "core.event.controlPaused" });
    await waitFor(async () => (await received(api)).length === 1);
    expect((await received(api))[0]).toMatchObject({
      event: "session.ended",
      source: "core",
      text,
    });

    await api("POST", `${ROUTES}/events/subscribe`, { pattern: "hello-worker.*" });
    const emitted = await api("POST", `${ROUTES}/events/emit`, {
      ...{ name: "plan.missed", key: "hello-worker.name" },
    });
    expect(emitted.statusCode).toBe(200);
    await waitFor(async () => (await received(api)).length === 2);
    expect((await received(api))[1]).toMatchObject({
      ...{ event: "hello-worker.plan.missed", source: "hello-worker" },
      data: { from: "hello" },
    });
    const foreign = await api("POST", `${ROUTES}/events/emit`, { name: "x", key: "core.name" });
    expect(foreign.statusCode).toBeGreaterThanOrEqual(400);
  });

  it("gibt Geräte und Entscheidung mit, auch an ein Addon ohne notifications.status", async () => {
    const { api, core } = await setup();
    const device = { addon: "hello-worker", type: "hello-switch", name: "Lampe", config: {} };
    const assets = [{ function: "consumer", name: "Lampe" }];
    const created = await api("POST", "/api/v1/assets", { device, assets });
    expect(created.statusCode, created.body).toBe(201);
    await api("POST", `${ROUTES}/events/subscribe`, { pattern: "*" });
    const text = { key: "core.event.consumerStarted", params: { consumer: "Lampe" } };
    core.ctx.bus.emit("core", "consumer.started", text, {}, ["lampe"]);
    core.ctx.bus.emit("core", "control.paused", { key: "core.event.controlPaused" });
    const event = { name: "hint", key: "hello-worker.name", assets: ["lampe", "weg", "lampe"] };
    expect((await api("POST", `${ROUTES}/events/emit`, event)).statusCode).toBe(200);
    const names = ["consumer.started", "control.paused", "hello-worker.hint"];
    const relevant = async () => (await received(api)).filter((e) => names.includes(e.event));
    await waitFor(async () => (await relevant()).length === 3);
    const [started, paused, hint] = await relevant();
    expect(started).toMatchObject({ assets: ["lampe"], notify: false });
    expect(paused).not.toHaveProperty("notify");
    expect(paused).not.toHaveProperty("assets");
    // Unbekannte Geräte entfallen; ohne Regel ein allgemeines Ereignis
    expect(hint).toMatchObject({ assets: ["lampe"] });
    expect(hint).not.toHaveProperty("notify");
  });
});
