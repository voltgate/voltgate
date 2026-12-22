// Kennung der Geräte (→ ADR-009) über die API mit dem Simulator: übernehmen, bestätigen, Abweichung
import type { DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUNDLED_DIR,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

/** Kennung, die der Simulator für `sim-switch` meldet */
const SIM_SWITCH = "SIM-SWITCH-0001";
const ON = { capability: "switch@1", name: "set", args: { on: true } };

async function adminCore() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const c = core;
  const headers = {
    cookie: `voltgate_session=${await setupAdmin(c)}`,
    ...{ origin: "http://localhost:80", host: "localhost:80" },
  };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const info = async () =>
    (await api("GET", "/api/v1/devices/plug")).json<{ device: DeviceInfo }>();
  return { core: c, api, info };
}

type Ctx = Awaited<ReturnType<typeof adminCore>>;

/** Steckdose mit „Schalten erlauben“; `identity` wie aus einem Test */
async function plug({ api }: Ctx, identity?: string) {
  const device = {
    ...{ addon: "simulator", type: "sim-switch", name: "Plug", config: { power: 1000 } },
    ...(identity ? { identity } : {}),
  };
  const assets = [{ function: "consumer", name: "Plug", switchable: true }];
  const created = await api("POST", "/api/v1/assets", { device, assets });
  expect(created.statusCode, created.body).toBe(201);
}

/** Unter der „Adresse“ des Simulators antwortet ein Gerät mit dieser Kennung */
async function answer({ api }: Ctx, identity: string) {
  const response = await api("POST", "/api/v1/addons/simulator/routes/identity/plug", { identity });
  expect(response.statusCode, response.body).toBe(200);
}

const quality = async ({ api }: Ctx) =>
  (await api("GET", "/api/v1/devices/plug"))
    .json<{ datapoints: DatapointEntry[] }>()
    .datapoints.find((d) => d.key === "on")?.quality;

/** Wartet, bis die Abweichung gemeldet ist */
async function mismatched(ctx: Ctx, reported: string) {
  await answer(ctx, reported);
  await waitFor(async () => (await ctx.info()).device.identity?.mismatch === reported);
}

describe("Kennung der Geräte", () => {
  it("Anlegen mit Kennung aus dem Test: bestätigt", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    const { device } = await ctx.info();
    expect(device.identity).toEqual({ value: SIM_SWITCH, confirmed: true, mismatch: null });
  });

  it("ohne gespeicherte Kennung gilt die erste Meldung vorläufig", async () => {
    const ctx = await adminCore();
    await plug(ctx);
    await waitFor(async () => (await ctx.info()).device.identity !== null);
    expect((await ctx.info()).device.identity).toEqual({
      ...{ value: SIM_SWITCH, confirmed: false, mismatch: null },
    });
    expect(ctx.core.logs.join("\n")).toMatch(/device identity adopted.*device=plug/);
  });

  it("Abweichung: Status error, Datenpunkte error, Befehle 409; ein späteres ok hebt sie nicht auf", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    await mismatched(ctx, "OTHER-0002");
    const { device } = await ctx.info();
    expect(device.status).toEqual({ state: "error", message: "core.device.identityMismatch" });
    await waitFor(async () => (await quality(ctx)) === "error");
    const refused = await ctx.api("POST", "/api/v1/devices/plug/commands", ON);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "device-identity-mismatch",
      details: { device: "plug", expected: SIM_SWITCH, reported: "OTHER-0002" },
    });
    // Das Addon meldet danach wieder „ok“ (Fehlermodus aus und wieder an)
    await ctx.api("POST", "/api/v1/addons/simulator/routes/fault/plug", { fault: "timeout" });
    await ctx.api("POST", "/api/v1/addons/simulator/routes/fault/plug", { fault: "none" });
    await waitFor(() => ctx.core.logs.some((line) => /device ok.*device=plug/.test(line)));
    expect((await ctx.info()).device.status.message).toBe("core.device.identityMismatch");
    expect(await quality(ctx)).toBe("error");
    const lines = ctx.core.logs.filter((line) => line.includes("device identity mismatch"));
    expect(lines).toHaveLength(1);
  });

  it("meldet das Gerät wieder die gespeicherte Kennung, ist die Sperre aufgehoben", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    await mismatched(ctx, "OTHER-0002");
    await answer(ctx, SIM_SWITCH);
    await waitFor(async () => (await ctx.info()).device.identity?.mismatch === null);
    await waitFor(async () => (await quality(ctx)) === "good");
    expect((await ctx.info()).device.status.state).toBe("ok");
    expect((await ctx.api("POST", "/api/v1/devices/plug/commands", ON)).statusCode).toBe(200);
    expect(ctx.core.logs.join("\n")).toMatch(/device identity matches again.*device=plug/);
  });

  it("Ändern: neue Config ohne Kennung löscht sie, nur der Name lässt sie", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    const renamed = await ctx.api("PUT", "/api/v1/devices/plug", { name: "Steckdose" });
    expect(renamed.json<DeviceInfo>().identity).toEqual({
      ...{ value: SIM_SWITCH, confirmed: true, mismatch: null },
    });
    const changed = await ctx.api("PUT", "/api/v1/devices/plug", { config: { power: 1500 } });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json<DeviceInfo>().identity).toBeNull();
    // Die nächste Meldung gilt wieder vorläufig
    await waitFor(async () => (await ctx.info()).device.identity?.confirmed === false);
  });

  it("Ändern mit Kennung aus einem neuen Test: bestätigt, Abweichung aufgehoben", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    await mismatched(ctx, "OTHER-0002");
    const tested = await ctx.api("POST", "/api/v1/devices/test", {
      ...{ addon: "simulator", type: "sim-switch", config: { power: 1000 }, device: "plug" },
    });
    expect(tested.json()).toMatchObject({ ok: true, identity: "OTHER-0002" });
    const confirmed = await ctx.api("PUT", "/api/v1/devices/plug", { identity: "OTHER-0002" });
    expect(confirmed.json<DeviceInfo>().identity).toEqual({
      ...{ value: "OTHER-0002", confirmed: true, mismatch: null },
    });
    await waitFor(async () => (await quality(ctx)) === "good");
    expect((await ctx.api("POST", "/api/v1/devices/plug/commands", ON)).statusCode).toBe(200);
  });

  it("die Meldung eines anderen Addons für das Gerät wird verworfen", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    const devices = ctx.core.ctx.devices as unknown as {
      workerEvent(addon: string, event: string, payload: unknown): void;
    };
    devices.workerEvent("hello-worker", "device.identity", { device: "plug", identity: "X" });
    expect((await ctx.info()).device.identity).toEqual({
      ...{ value: SIM_SWITCH, confirmed: true, mismatch: null },
    });
    expect(ctx.core.logs.join("\n")).toMatch(
      /device identity of unknown device.*addon=hello-worker/,
    );
  });

  it("Befehl ohne Freigabe (Stufe read): 403", async () => {
    const ctx = await adminCore();
    await plug(ctx, SIM_SWITCH);
    const { cookie } = userSession(ctx.core);
    const response = await ctx.core.app.inject({
      method: "POST",
      url: "/api/v1/devices/plug/commands",
      headers: {
        cookie: `voltgate_session=${cookie}`,
        ...{ origin: "http://localhost:80", host: "localhost:80" },
      },
      payload: ON,
    });
    expect(response.statusCode).toBe(403);
  });
});
