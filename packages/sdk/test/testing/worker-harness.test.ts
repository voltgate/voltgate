import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createTestAddonContext,
  createTestDeviceContext,
  createWorkerHarness,
  testStrategyImage,
  type WorkerHarness,
} from "../../src/testing/index.js";

const HELLO = resolve(import.meta.dirname, "../../../../addons/hello-worker");
const OUTLOOK = resolve(import.meta.dirname, "../fixtures/outlook-worker.ts");
let harness: WorkerHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

describe("createWorkerHarness", () => {
  it("startet das Addon mit Settings-Defaults und beantwortet Routen", async () => {
    harness = await createWorkerHarness(HELLO, { settings: { greeting: "Moin" } });
    expect(harness.logs.some((line) => line.includes('msg="hello worker started"'))).toBe(true);
    expect(await harness.request("GET", "/greeting")).toEqual({
      status: 200,
      body: { greeting: "Moin" },
    });
    expect(await harness.request("POST", "/counter")).toEqual({
      status: 201,
      body: { counter: 1 },
    });
    expect(harness.kv.get("counter")).toBe(1);
    expect(await harness.request("GET", "/items/a%20b?x=1")).toMatchObject({
      body: { id: "a b", query: { x: "1" } },
    });
    expect(await harness.request("GET", "/nope")).toMatchObject({ status: 404 });
  });

  it("legt Geräte an, liefert die gemeldeten Werte und sendet Befehle", async () => {
    harness = await createWorkerHarness(HELLO);
    const device = await harness.device("hello-switch", { host: "192.168.1.5" });
    expect(device.values("switch@1")).toEqual({ on: false });
    await device.command("switch@1", "set", { on: true });
    expect(device.values("switch@1")).toEqual({ on: true });
    await harness.clock.advanceAsync(5000);
    expect(device.published).toHaveLength(3);
    await expect(device.command("switch@1", "set", {})).rejects.toMatchObject({
      code: "args-invalid",
    });
    await expect(harness.device("hello-switch", { host: "not a host!" })).rejects.toMatchObject({
      code: "settings-invalid",
    });
    expect(harness.problems).toEqual([]);
  });

  it("übergibt provides an das Gerät und prüft Meldungen dagegen", async () => {
    harness = await createWorkerHarness(HELLO);
    const plug = await harness.device("hello-plug", {}, "plug", { provides: ["switch@1"] });
    expect(plug.values("switch@1")).toEqual({ on: false });
    expect(plug.values("meter.power@1")).toEqual({});
    expect((await harness.request("GET", "/plug/plug")).body).toEqual({ provides: ["switch@1"] });
    const full = await harness.device("hello-plug");
    expect(full.values("meter.power@1")).toEqual({ power: 0, energyImport: 0 });
    await expect(
      harness.device("hello-plug", {}, "x", { provides: ["battery@1"] }),
    ).rejects.toMatchObject({ code: "provides-invalid" });
    await expect(harness.device("hello-plug", {}, "y", { provides: [] })).rejects.toMatchObject({
      code: "provides-invalid",
    });
    expect(harness.problems).toEqual([]);
  });

  it("sammelt die Kennung des Geräts; das SDK sendet sie nur bei einer Änderung", async () => {
    harness = await createWorkerHarness(HELLO);
    const plug = await harness.device("hello-plug");
    await plug.command("switch@1", "set", { on: true });
    await plug.command("switch@1", "set", { on: false });
    expect(plug.identities).toEqual(["HELLO-PLUG-0001"]);
    // Im Test meldet der Typ ebenfalls; der Test-Kontext sendet nichts (sonst ein Problem)
    expect(await harness.test("hello-plug", {})).toMatchObject({ identity: "HELLO-PLUG-0001" });
    expect(harness.problems).toEqual([]);
  });

  it("meldet Testergebnisse außerhalb des Typs in problems", async () => {
    harness = await createWorkerHarness(HELLO);
    expect(await harness.test("hello-plug", { meter: true })).toMatchObject({
      ok: true,
      provides: ["switch@1", "meter.power@1"],
      model: "Hello Plug",
    });
    expect(harness.problems).toEqual([]);
    await harness.test("hello-plug", { answer: "foreign" });
    expect(harness.problems).toEqual([expect.stringContaining("battery@1 is not in provides")]);
    await harness.test("hello-plug", { answer: "long-model" });
    expect(harness.problems[1]).toMatch(/test hello-plug: .*model/);
    await harness.test("hello-plug", { switch: false });
    expect(harness.problems[2]).toMatch(/provides of hello-plug is empty/);
  });

  it("wertet Strategien mit Config-Defaults aus", async () => {
    harness = await createWorkerHarness(HELLO);
    const directives = await harness
      .strategy("hello")
      .evaluate(testStrategyImage({ ts: 0 }), [
        { node: "pumpe" },
        { node: "speicher", type: "storage", config: { mode: "hold" } },
      ]);
    expect(directives.map((d) => [d.target, d.kind])).toEqual([
      ["pumpe", "force-on"],
      ["speicher", "battery-mode"],
    ]);
    expect(() => harness?.strategy("unknown")).toThrow(/no strategy unknown/);
  });

  it("strategy.outlook: ohne Methode unknown-method, sonst Slots, null als leerer Ausblick", async () => {
    harness = await createWorkerHarness(HELLO);
    const image = testStrategyImage({ ts: 0 });
    await expect(harness.strategy("hello").outlook(image, { node: "pumpe" })).rejects.toMatchObject(
      { code: "unknown-method" },
    );
    await harness.stop();
    harness = await createWorkerHarness(HELLO, { module: OUTLOOK });
    const now = harness.clock.now();
    const hello = harness.strategy("hello");
    expect(await hello.outlook(image, { node: "pumpe" })).toEqual({
      slots: [{ start: now + 3_600_000, end: now + 7_200_000, kind: "force-on" }],
      note: { key: "hello-worker.strategy.reason" },
    });
    const storage = { node: "speicher", type: "storage" as const };
    expect(await hello.outlook(image, storage)).toEqual({ slots: [], note: null });
    expect(harness.problems).toEqual([]);
    await hello.outlook(image, { node: "pumpe", config: { stall: true } });
    expect(harness.problems).toEqual([expect.stringMatching(/^hello outlook: .*kind/)]);
  });

  it("stellt abonnierte Ereignisse zu und meldet Settings-Änderungen", async () => {
    harness = await createWorkerHarness(HELLO);
    await harness.request("POST", "/events/subscribe", { pattern: "session.*" });
    const event = { event: "session.ended", source: "core", ts: 0, text: { key: "k" }, data: {} };
    expect(await harness.deliver(event)).toBe(true);
    expect(await harness.deliver({ ...event, event: "addon.failed" })).toBe(false);
    expect((await harness.request("GET", "/events")).body).toMatchObject({ events: [event] });
    await harness.setSettings({ greeting: "Hallo" });
    expect(harness.logs.at(-1)).toContain("greeting=Hallo");
  });

  it("liefert Breite und Länge mit permissions.location aus dem Manifest", async () => {
    const location = { lat: 47.99, lon: 7.88, timezone: "Europe/Berlin" };
    harness = await createWorkerHarness(HELLO, { location });
    expect(await harness.request("GET", "/location")).toEqual({ status: 200, body: location });
  });

  it("createTestAddonContext liefert ohne Berechtigung nur die Zeitzone", async () => {
    const location = { lat: 47.99, lon: 7.88, timezone: "Europe/Vienna" };
    const without = createTestAddonContext({ location });
    expect(await without.location()).toEqual({ lat: null, lon: null, timezone: "Europe/Vienna" });
    const ctx = createTestDeviceContext({ location, permissions: { location: "read" } });
    expect(await ctx.addon.location()).toEqual(location);
  });

  it("createTestDeviceContext zeichnet jede Kennung auf", () => {
    const ctx = createTestDeviceContext();
    ctx.identity("A");
    ctx.identity("A");
    expect(ctx.identities).toEqual(["A", "A"]);
  });

  it("createTestDeviceContext setzt provides (Standard leer)", () => {
    expect(createTestDeviceContext().provides).toEqual([]);
    expect(createTestDeviceContext({ provides: ["switch@1"] }).provides).toEqual(["switch@1"]);
  });

  it("verweigert history.import ohne Berechtigung wie der Core", async () => {
    harness = await createWorkerHarness(HELLO);
    const batch = { days: [{ key: "grid.power", day: "2026-01-01", importWh: 1, exportWh: 0 }] };
    expect(await harness.request("POST", "/history/import", batch)).toMatchObject({
      status: 403,
      body: { code: "permission-denied" },
    });
    expect(harness.imported.days.size).toBe(0);
  });

  it("legt Uploads unter dataDir/uploads ab und meldet sie", async () => {
    harness = await createWorkerHarness(HELLO);
    const uploaded = await harness.upload(resolve(HELLO, "voltgate-addon.json"), "manifest.json");
    expect(uploaded).toMatchObject({
      name: "manifest.json",
      path: expect.stringMatching(/uploads/),
    });
    expect(harness.kv.get("lastUpload")).toEqual({ name: "manifest.json", size: uploaded.size });
  });

  it("lehnt einen fehlgeschlagenen Start mit der Meldung ab", async () => {
    await expect(createWorkerHarness(HELLO, { settings: { mode: "crash" } })).rejects.toThrow(
      /crash requested/,
    );
  });
});
