import type { SiteNode } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { buildImage } from "../../src/control/process-image.js";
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

const TARGET = "/api/v1/strategies/hello-worker/hello/targets";

/** Core mit laufendem `hello-worker` (Strategie `hello`) und einer Anlage mit zwei Verbrauchern */
async function setup() {
  core = await startTestCore();
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    core!.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const zip = Buffer.from(zipAddon(HELLO_DIST));
  await core.app.inject({
    ...{ method: "POST", url: "/api/v1/addons", payload: zip },
    headers: { ...headers, "content-type": "application/zip" },
  });
  await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
  await waitFor(() => core!.ctx.addons.host.isRunning("hello-worker"));
  for (const name of ["Heizstab", "Pumpe"]) {
    const created = await api("POST", "/api/v1/devices", {
      addon: "hello-worker",
      type: "hello-switch",
      name,
      config: {},
    });
    expect(created.statusCode, created.body).toBe(201);
  }
  const node = (id: string, type: SiteNode["type"], device?: string) => ({
    ...{ id, type, name: id, parent: type === "grid" ? null : "netz", settings: {} },
    ...(device ? { device, capability: "switch@1" } : {}),
  });
  const nodes = [
    node("netz", "grid"),
    node("heizstab", "consumer", "heizstab"),
    node("pumpe", "consumer", "pumpe"),
    node("speicher", "storage"),
  ];
  expect((await api("PUT", "/api/v1/site", { version: 0, nodes })).statusCode).toBe(200);
  return { api, core };
}

/** Auswertung wie im Regelzyklus (Abbild aus den echten Datenpunkten) */
function collect(core: TestCore) {
  const nodes = core.ctx.site.get().nodes;
  const read = (device: string, capability: string) =>
    core.ctx.devices.datapoints.entries({ device, capability });
  const image = buildImage(nodes, read, core.clock.now());
  return core.ctx.strategies.collect({ nodes, image, consumers: [], dryRun: true });
}

describe("Strategien-API", () => {
  it("listet die Strategie, speichert Reihenfolge und Config pro Ziel", async () => {
    const { api } = await setup();
    const list = (await api("GET", "/api/v1/strategies")).json();
    expect(list.strategies).toEqual([
      expect.objectContaining({
        key: "hello-worker/hello",
        name: "hello-worker.strategy.name",
        targets: ["consumer", "storage"],
        priority: 1,
        running: true,
        enabledTargets: [],
      }),
    ]);
    expect((await api("PUT", "/api/v1/strategies/order", { order: ["x/y"] })).json()).toMatchObject(
      {
        code: "strategy-not-found",
      },
    );
    const order = await api("PUT", "/api/v1/strategies/order", { order: ["hello-worker/hello"] });
    expect(order.statusCode).toBe(200);

    expect((await api("GET", `${TARGET}/heizstab`)).json()).toMatchObject({
      enabled: false,
      type: "consumer",
      config: { action: "force-on", value: 1400, stall: false },
      directive: null,
    });
    const bad = await api("PUT", `${TARGET}/heizstab`, {
      enabled: true,
      config: { partner: ["netz"] },
    });
    expect(bad.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { partner: { code: "option" } } },
    });
    const saved = await api("PUT", `${TARGET}/heizstab`, {
      enabled: true,
      config: { partner: ["pumpe"] },
    });
    expect(saved.json()).toMatchObject({ enabled: true, config: { partner: ["pumpe"] } });
    expect((await api("GET", `${TARGET}/netz`)).json()).toMatchObject({
      code: "strategy-target-invalid",
    });
    expect((await api("GET", "/api/v1/strategies")).json().strategies[0].enabledTargets).toEqual([
      "heizstab",
    ]);
  });

  it("wertet die Strategie im Worker aus; ohne Antwort verfallen die Vorgaben nach 2 s", async () => {
    const { api, core } = await setup();
    await api("PUT", `${TARGET}/heizstab`, { enabled: true, config: { action: "force-off" } });
    await api("PUT", `${TARGET}/speicher`, { enabled: true, config: { mode: "charge" } });
    // Der Speicher ohne battery.control@1 bekommt keine gültige Vorgabe
    expect(await collect(core)).toEqual([
      expect.objectContaining({
        ...{ target: "heizstab", kind: "force-off", addon: "hello-worker", strategy: "hello" },
        reason: { key: "hello-worker.strategy.reason" },
      }),
    ]);
    expect((await api("GET", `${TARGET}/heizstab`)).json().directive).toMatchObject({
      kind: "force-off",
    });

    await api("PUT", `${TARGET}/heizstab`, { enabled: true, config: { stall: true } });
    const pending = collect(core);
    await waitFor(() => core.clock["timers"].length > 0);
    await core.clock.advanceAsync(2000);
    expect(await pending).toEqual([]);
    expect(core.logs.join("")).toMatch(/strategy failed.*hello-worker\/hello.*timed out/);
  });
});
