import type { AddonManifest, ConfigBackup, DeviceInfo } from "@voltgate/sdk/schema";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLogger } from "../../src/logger.js";
import { DeviceStore, type DeviceRecord } from "../../src/devices/device-store.js";
import { migrateReplacedTypes, replacements } from "../../src/devices/type-migration.js";
import {
  HELLO_DIST,
  seedHouse,
  setupAdmin,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

const cores: TestCore[] = [];

afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

const ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };
type Method = "GET" | "POST" | "PUT" | "DELETE";

const HELLO_MANIFEST = JSON.parse(
  readFileSync(join(HELLO_DIST, "voltgate-addon.json"), "utf8"),
) as AddonManifest;

/** Version 1.0.0 vor dem Zusammenlegen: eigener Typ `hello-meter`, `hello-plug` ohne `replaces` */
function beforeMerge(): Record<string, unknown> {
  const devices = (HELLO_MANIFEST.devices ?? []).map(({ replaces: _replaces, ...def }) => def);
  const plug = devices.find((def) => def.type === "hello-plug")!;
  const meter = { ...plug, type: "hello-meter", provides: ["meter.power@1"] };
  return { devices: [...devices, meter] };
}

async function adminCore(dataDir?: string, first = true) {
  const c = await startTestCore({}, {}, dataDir ? { dataDir } : {});
  cores.push(c);
  const headers: Record<string, string> = { ...ORIGIN };
  if (first) headers.cookie = `voltgate_session=${await setupAdmin(c)}`;
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const upload = (zip: Uint8Array) =>
    c.app.inject({
      ...{ method: "POST", url: "/api/v1/addons" },
      headers: { ...headers, "content-type": "application/zip" },
      payload: Buffer.from(zip),
    });
  return { core: c, api, upload };
}

const meterRecord = (id: string): DeviceRecord => ({
  ...{ id, addon: "hello-worker", type: "hello-meter", name: id, enabled: true, created: 1 },
  ...{ config: { host: "10.0.0.5", switch: true, answer: "normal" }, provides: null, model: "M1" },
  ...{ identity: null, identityConfirmed: false },
});

/** Zeilen, die eine Migration nicht anfassen darf */
function untouched(core: TestCore) {
  const rows = (sql: string) => core.ctx.db.prepare(sql).all();
  return {
    assets: rows("SELECT * FROM assets ORDER BY id"),
    targets: rows("SELECT * FROM strategy_targets ORDER BY node"),
    settings: rows("SELECT * FROM settings ORDER BY key"),
  };
}

describe("replacements", () => {
  it("schreibt nur ersetzte Typen des eigenen Addons um und überschreibt nur Schlüssel aus config", () => {
    const records = [
      meterRecord("a"),
      { ...meterRecord("b"), addon: "fremd" },
      { ...meterRecord("c"), type: "hello-plug" },
    ];
    expect(replacements(records, "hello-worker", HELLO_MANIFEST)).toEqual([
      {
        ...meterRecord("a"),
        type: "hello-plug",
        provides: ["meter.power@1"],
        config: { host: "10.0.0.5", switch: true, answer: "normal", meter: true },
      },
    ]);
    const withoutDevices = { ...HELLO_MANIFEST, devices: [] };
    expect(replacements(records, "hello-worker", withoutDevices)).toEqual([]);
  });
});

describe("Migration ersetzter Gerätetypen", () => {
  it("schreibt beim Start um, behält Geräte, Erlaubnis, Modus und Ziele, ändert danach nichts mehr", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "voltgate-retype-"));
    const a = await adminCore(dataDir);
    expect((await a.upload(zipAddon(HELLO_DIST))).statusCode).toBe(201);
    new DeviceStore(a.core.ctx.db).insert(meterRecord("truhe"));
    seedHouse(a.core, [{ id: "truhe-geraet", device: "truhe", function: "consumer" }]);
    a.core.ctx.db
      .prepare("INSERT INTO strategy_targets (addon, strategy, node) VALUES ('x', 's', ?)")
      .run("truhe-geraet");
    a.core.ctx.control.store.setMode("truhe-geraet", "off");
    const before = untouched(a.core);
    await a.core.stop();
    cores.splice(0);

    const b = await adminCore(dataDir, false);
    const device = (await b.api("GET", "/api/v1/devices/truhe")).json<{ device: DeviceInfo }>();
    expect(device.device).toMatchObject({
      type: "hello-plug",
      provides: ["meter.power@1"],
      model: "M1",
    });
    expect(device.device.status.message).not.toBe("core.device.typeMissing");
    const stored = new DeviceStore(b.core.ctx.db).get("truhe");
    expect(stored.config).toEqual({
      host: "10.0.0.5",
      switch: true,
      answer: "normal",
      meter: true,
    });
    expect(untouched(b.core)).toEqual(before);
    expect(b.core.logs.some((l) => l.includes('msg="device type replaced"'))).toBe(true);
    expect(b.core.logs.some((l) => l.includes("from=hello-meter to=hello-plug"))).toBe(true);

    const logs: string[] = [];
    const logger = createLogger({
      level: "debug",
      sink: { out: (l) => logs.push(l), err: (l) => logs.push(l) },
    });
    migrateReplacedTypes(new DeviceStore(b.core.ctx.db), "hello-worker", HELLO_MANIFEST, logger);
    expect(logs).toEqual([]);
    expect(new DeviceStore(b.core.ctx.db).get("truhe")).toEqual(stored);
  });

  it("schreibt eine Verbindung aus einem importierten Backup beim nächsten Start um", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "voltgate-retype-"));
    const a = await adminCore(dataDir);
    expect((await a.upload(zipAddon(HELLO_DIST))).statusCode).toBe(201);
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    // Backup ohne Erkennung (wie vor Version 0.10.0)
    const device = {
      ...meterRecord("zaehler"),
      ...{ config: { host: "10.0.0.6" }, provides: undefined },
      ...{ identity: undefined, identityConfirmed: undefined },
    };
    const imported = await a.api("POST", "/api/v1/backup/config", {
      ...backup,
      devices: [...backup.devices, device],
    });
    expect(imported.statusCode, imported.body).toBe(200);
    await a.core.stop();
    cores.splice(0);

    const b = await adminCore(dataDir, false);
    expect(new DeviceStore(b.core.ctx.db).get("zaehler")).toMatchObject({
      type: "hello-plug",
      provides: ["meter.power@1"],
      config: { host: "10.0.0.6", meter: true },
    });
  });

  it("loggt einen Fehler der Migration und installiert trotzdem", async () => {
    const { core, upload } = await adminCore();
    core.ctx.addons.addInstallHook(() => {
      throw new Error("Datenbank gesperrt");
    });
    expect((await upload(zipAddon(HELLO_DIST))).statusCode).toBe(201);
    const failed = core.logs.find((l) => l.includes('msg="device type migration failed"'));
    expect(failed).toContain("Datenbank gesperrt");
  });

  it("schreibt beim Update des Addons um, bevor der neue Worker bereit ist", async () => {
    const { core, api, upload } = await adminCore();
    expect((await upload(zipAddon(HELLO_DIST, beforeMerge()))).statusCode).toBe(201);
    await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
    const created = await api("POST", "/api/v1/devices", {
      ...{ addon: "hello-worker", type: "hello-meter", name: "Zähler" },
      config: { host: "10.0.0.7" },
    });
    expect(created.statusCode, created.body).toBe(201);

    const updated = await upload(zipAddon(HELLO_DIST, { version: "1.1.0" }));
    expect(updated.statusCode, updated.body).toBe(201);
    const replaced = core.logs.findIndex((l) => l.includes('msg="device type replaced"'));
    const started = core.logs.findIndex(
      (l) => l.includes('msg="addon worker started"') && l.includes("version=1.1.0"),
    );
    expect(replaced).toBeGreaterThan(-1);
    expect(replaced).toBeLessThan(started);
    const plug = () => api("GET", "/api/v1/addons/hello-worker/routes/plug/zahler");
    await waitFor(async () => Array.isArray((await plug()).json().provides));
    expect((await plug()).json()).toEqual({ provides: ["meter.power@1"] });
  });
});
