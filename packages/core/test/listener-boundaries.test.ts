// Fehlergrenze der Listener in den Diensten: Vor jedem Listener steht einer, der wirft. Der Aufrufer
// läuft weiter, der zweite Listener wird gerufen, das Log nennt den Namen
import type { ConfigBackup } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { sha256 } from "../src/auth/secret-token.js";
import { DATAPOINTS_TOPIC } from "../src/devices/datapoints.js";
import { SocketRegistry, WS_SESSION_ENDED } from "../src/server/ws-sockets.js";
import {
  BUNDLED_DIR,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  type TestCore,
} from "./helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

const fail = () => {
  throw new Error("boom");
};

async function adminCore() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const c = core;
  const cookie = await setupAdmin(c);
  const headers = { ...ORIGIN, cookie: `voltgate_session=${cookie}` };
  const api = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  /** Zeilen `<name> listener failed` */
  const failed = (name: string) =>
    c.logs.filter((line) => line.includes(`level=error msg="${name} listener failed"`));
  return { core: c, cookie, api, failed };
}

type Ctx = Awaited<ReturnType<typeof adminCore>>;

/** Meldet erst einen werfenden, dann einen zweiten Listener an und liefert den zweiten */
function withFailing<T>(on: (listener: (value: T) => void) => unknown) {
  const second = vi.fn<(value: T) => void>();
  on(fail);
  on(second);
  return second;
}

/** Steckdose am Simulator mit „Schalten erlauben“ */
async function addPlug({ api }: Ctx) {
  const device = { addon: "simulator", type: "sim-switch", name: "Plug", config: { power: 1000 } };
  const assets = [{ function: "consumer", name: "Plug", switchable: true }];
  const res = await api("POST", "/api/v1/assets", { device, assets });
  expect(res.statusCode, res.body).toBe(201);
}

describe("Fehlergrenze der Listener: Anmeldung", () => {
  it("Token widerrufen", async () => {
    const ctx = await adminCore();
    const { auth } = ctx.core.ctx;
    const second = withFailing<number[]>((l) => auth.tokens.onRevoked(l));
    const { info, token } = auth.tokens.create(null, "HA", "read");
    expect((await ctx.api("DELETE", `/api/v1/auth/tokens/${info.id}`)).statusCode).toBeLessThan(
      300,
    );
    expect(second).toHaveBeenCalledWith([info.id]);
    expect(auth.tokens.verify(token)).toBeNull();
    const lines = ctx.failed("token");
    expect(lines).toHaveLength(1);
    // Nur Name und Fehler, keine Token-ID
    expect(lines[0]).toMatch(/msg="token listener failed" error=boom$/);
    expect(ctx.core.logs.join("\n")).toMatch(/msg="api token revoked"/);
  });

  it("Sitzung beenden: das Log nennt weder Cookie noch Hash", async () => {
    const ctx = await adminCore();
    const second = withFailing<string[]>((l) => ctx.core.ctx.auth.sessions.onEnded(l));
    expect((await ctx.api("POST", "/api/v1/auth/logout")).statusCode).toBeLessThan(300);
    const hash = sha256(ctx.cookie);
    expect(second).toHaveBeenCalledWith([hash]);
    expect(ctx.failed("session")).toHaveLength(1);
    const log = ctx.core.logs.join("\n");
    expect(log).not.toContain(hash);
    expect(log).not.toContain(ctx.cookie);
  });

  it("„Lesen ohne Anmeldung“ aus", async () => {
    const ctx = await adminCore();
    const second = withFailing<void>((l) => ctx.core.ctx.auth.onPublicReadOff(l));
    ctx.core.ctx.auth.publicRead = false;
    expect(second).toHaveBeenCalledTimes(1);
    expect(ctx.failed("public read")).toHaveLength(1);
  });

  it("WebSockets schließen mit 4401, auch wenn ein Listener davor scheitert", async () => {
    const ctx = await adminCore();
    const { auth, logger } = ctx.core.ctx;
    auth.sessions.onEnded(fail);
    auth.tokens.onRevoked(fail);
    auth.onPublicReadOff(fail);
    const registry = new SocketRegistry(logger);
    registry.follow(auth);
    const open = (sessionId: string | null, tokenId: number | null) => {
      const socket = { on: vi.fn(), close: vi.fn() };
      registry.add(socket as unknown as WebSocket, { sessionId, tokenId });
      return socket;
    };
    const { info } = auth.tokens.create(null, "HA", "read");
    const sockets = [open(sha256(ctx.cookie), null), open(null, info.id), open(null, null)];
    auth.sessions.delete(ctx.cookie);
    auth.revokeToken(info.id, "admin");
    auth.publicRead = false;
    for (const socket of sockets)
      expect(socket.close).toHaveBeenCalledExactlyOnceWith(WS_SESSION_ENDED, expect.any(String));
  });

  it("Benutzer löschen: Sitzungen beendet, Benutzer weg", async () => {
    const ctx = await adminCore();
    const { auth } = ctx.core.ctx;
    const jonas = userSession(ctx.core);
    const second = withFailing<string[]>((l) => auth.sessions.onEnded(l));
    const res = await ctx.api("DELETE", `/api/v1/users/${jonas.id}`);
    expect(res.statusCode, res.body).toBeLessThan(300);
    expect(second).toHaveBeenCalledWith([sha256(jonas.cookie)]);
    expect(auth.users.get(jonas.id)).toBeUndefined();
    expect(auth.sessions.validate(jonas.cookie)).toBeNull();
  });

  it("Backup-Import mit Benutzern wird angewendet", async () => {
    const ctx = await adminCore();
    const { auth } = ctx.core.ctx;
    const jonas = userSession(ctx.core);
    auth.tokens.create(null, "HA", "read");
    const backup = (await ctx.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const ended = withFailing<string[]>((l) => auth.sessions.onEnded(l));
    const revoked = withFailing<number[]>((l) => auth.tokens.onRevoked(l));
    const changed = { ...backup, users: backup.users?.filter((user) => user.login !== "jonas") };
    const res = await ctx.api("POST", "/api/v1/backup/config", changed);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ applied: true, users: 1 });
    expect(ended).toHaveBeenCalled();
    expect(revoked).toHaveBeenCalled();
    expect(auth.users.byLogin("jonas")).toBeUndefined();
    expect(auth.sessions.validate(jonas.cookie)).toBeNull();
    expect(auth.sessions.validate(ctx.cookie)).toBeNull();
  });
});

describe("Fehlergrenze der Listener: Geräte und Haus", () => {
  it("Verbindung anlegen und ändern: gespeichert, Antwort ohne Fehler", async () => {
    const ctx = await adminCore();
    const { devices } = ctx.core.ctx;
    const created = withFailing<string>((l) => devices.onCreated(l));
    const changed = withFailing<string>((l) => devices.onChanged(l));
    await addPlug(ctx);
    const res = await ctx.api("PUT", "/api/v1/devices/plug", { name: "Steckdose" });
    expect(res.statusCode, res.body).toBe(200);
    expect(created).toHaveBeenCalledWith("plug");
    expect(changed).toHaveBeenCalledWith("plug");
    expect(devices.info("plug").name).toBe("Steckdose");
    expect(ctx.failed("device")).toHaveLength(2);
  });

  it("Haus ändern", async () => {
    const ctx = await adminCore();
    const second = withFailing<void>((l) => ctx.core.ctx.house.onChanged(l));
    const res = await ctx.api("PUT", "/api/v1/house/floors", { count: 2, basement: false });
    expect(res.statusCode, res.body).toBe(200);
    expect(second).toHaveBeenCalledTimes(1);
    expect(ctx.failed("house")).toHaveLength(1);
  });

  it("„Schalten erlauben“ aus: Modus danach „Aus“", async () => {
    const ctx = await adminCore();
    await addPlug(ctx);
    ctx.core.ctx.control.setMode("plug", "on");
    const second = withFailing<void>((l) => ctx.core.ctx.assets.onChanged(l));
    const res = await ctx.api("PUT", "/api/v1/assets/plug/switchable", { switchable: false });
    expect(res.statusCode, res.body).toBe(200);
    expect(second).toHaveBeenCalled();
    expect(ctx.core.ctx.control.consumer("plug").consumer.mode).toBe("off");
    expect(ctx.failed("asset").length).toBeGreaterThan(0);
  });

  it("Datenpunkte: der zweite Listener und das Thema bekommen den Wert", async () => {
    const ctx = await adminCore();
    const { devices, events } = ctx.core.ctx;
    const second = withFailing((l) => devices.datapoints.onValues(l));
    // Der Snapshot beim Abonnieren hat keine Grenze: Der erste Abonnent wirft erst danach
    const failing = vi.fn();
    events.subscribe(DATAPOINTS_TOPIC, failing);
    failing.mockImplementation(fail);
    const topic = vi.fn();
    events.subscribe(DATAPOINTS_TOPIC, topic);
    topic.mockClear();
    await addPlug(ctx);
    await waitFor(() => second.mock.calls.length > 0 && topic.mock.calls.length > 0);
    expect(ctx.failed("datapoint").length).toBeGreaterThan(0);
    expect(ctx.failed("topic")[0]).toContain(`topic=${DATAPOINTS_TOPIC}`);
  });

  it("AddonHost: Status und ready gehen an alle Beobachter", async () => {
    const ctx = await adminCore();
    const { host } = ctx.core.ctx.addons;
    const [ready, status] = [vi.fn(), vi.fn()];
    host.listen({ ready: fail, status: fail, event: fail });
    host.listen({ ready, status });
    await addPlug(ctx);
    await host.sync("simulator");
    await waitFor(() => ready.mock.calls.some(([id]) => id === "simulator"));
    expect(status).toHaveBeenCalledWith("simulator", expect.anything());
    expect(ctx.failed("addon host")[0]).toMatch(/addon=simulator error=boom/);
  });
});

describe("Fehlergrenze der Listener: Einstellungen und Themen", () => {
  it("Systemeinstellungen und Log-Level", async () => {
    const ctx = await adminCore();
    const { system, logLevel } = ctx.core.ctx;
    const saved = withFailing((l) => system.onChange(l));
    const level = withFailing((l) => logLevel.onChange(l));
    const settings = await ctx.api("PUT", "/api/v1/settings/system", { retention1m: 30 });
    expect(settings.statusCode, settings.body).toBe(200);
    logLevel.set({ level: "debug", duration: "24h" });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(level).toHaveBeenCalledWith("debug");
    expect(ctx.failed("system settings")).toHaveLength(1);
    expect(ctx.failed("log level")).toHaveLength(1);
  });

  it("Thema des EventHub: ein scheiternder Filter trifft nur seinen Abonnenten", async () => {
    const ctx = await adminCore();
    const { events } = ctx.core.ctx;
    events.register("test", {
      narrow: (payload, filter) => (filter.broken === true ? fail() : payload),
    });
    const [broken, second] = [vi.fn(), vi.fn()];
    events.subscribe("test", broken, { broken: true });
    events.subscribe("test", second);
    events.publish("test", { secret: "nutzdaten" });
    expect(broken).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ secret: "nutzdaten" });
    expect(ctx.failed("topic")).toEqual([expect.stringMatching(/topic=test error=boom$/)]);
  });

  it("der Snapshot beim Abonnieren bleibt ohne Grenze", async () => {
    const ctx = await adminCore();
    ctx.core.ctx.events.register("test", fail);
    expect(() => ctx.core.ctx.events.subscribe("test", vi.fn())).toThrow("boom");
  });

  it("Ereignisse: der zweite Listener läuft, das Log nennt das Ereignis", async () => {
    const ctx = await adminCore();
    const { bus } = ctx.core.ctx;
    const second = withFailing((l) => bus.on(l));
    bus.emit("core", "control.paused", { key: "core.reason.gridStale" });
    expect(second).toHaveBeenCalledTimes(1);
    expect(ctx.failed("event")[0]).toContain("event=control.paused");
  });
});
