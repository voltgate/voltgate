import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installBundled, replaces } from "../../src/addons/bundled.js";
import { AddonKvStore } from "../../src/addons/kv.js";
import { readAddonDir } from "../../src/addons/package.js";
import { HELLO_DIST, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

/** Ordner mit mitgelieferten Addons: hello-worker in `version`, aktiv laut bundled.json */
function bundledDir(version: string, enabled: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-bundled-"));
  cpSync(HELLO_DIST, join(dir, "hello-worker"), { recursive: true });
  const path = join(dir, "hello-worker/voltgate-addon.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), version }));
  writeFileSync(join(dir, "bundled.json"), JSON.stringify({ enabled }));
  return dir;
}

describe("Mitgelieferte Addons", () => {
  it("installiert fehlende als official/bundled mit dem Zustand aus bundled.json", async () => {
    core = await startTestCore({ bundledAddonsDir: bundledDir("1.0.0", ["hello-worker"]) });
    const addon = core.ctx.addons.info("hello-worker");
    expect(addon).toMatchObject({
      tier: "official",
      source: "bundled",
      enabled: true,
      version: "1.0.0",
    });
  });

  it("folgt bei Quelle bundled jeder anderen Version des Pakets und behält Zustand und Settings", async () => {
    // Stand bis 0.10.0: Manifest 1.0.0; ab 0.10.1 trägt das Paket die Core-Version
    core = await startTestCore({ bundledAddonsDir: bundledDir("1.0.0", ["hello-worker"]) });
    const { addons, logger } = core.ctx;
    addons.store.setSettings("hello-worker", { greeting: "Servus" });
    await installBundled(addons, bundledDir("0.10.1"), logger);
    expect(addons.info("hello-worker")).toMatchObject({ version: "0.10.1", enabled: true });
    expect(addons.store.get("hello-worker").settings).toEqual({ greeting: "Servus" });
    await installBundled(addons, bundledDir("0.10.0"), logger);
    expect(addons.info("hello-worker").version).toBe("0.10.0");
  });

  it("installiert bei gleicher Version nicht neu", async () => {
    core = await startTestCore({ bundledAddonsDir: bundledDir("0.10.1") });
    const installed = core.ctx.addons.store.get("hello-worker").installedAt;
    core.clock.advance(60_000);
    await installBundled(core.ctx.addons, bundledDir("0.10.1"), core.ctx.logger);
    expect(core.ctx.addons.store.get("hello-worker").installedAt).toBe(installed);
  });

  it("ersetzt ein Addon aus einer anderen Quelle nur durch eine neuere Version", async () => {
    core = await startTestCore();
    const { addons, logger } = core.ctx;
    const pkg = await readAddonDir(join(bundledDir("1.1.0"), "hello-worker"));
    await addons.install(pkg, { source: "upload", tier: "community" });
    await installBundled(addons, bundledDir("1.0.5"), logger);
    expect(addons.info("hello-worker")).toMatchObject({ version: "1.1.0", source: "upload" });
    await installBundled(addons, bundledDir("1.2.0"), logger);
    expect(addons.info("hello-worker")).toMatchObject({ version: "1.2.0", source: "bundled" });
  });

  it("replaces: bundled bei jeder Abweichung, sonst nur neuer", () => {
    expect(replaces("0.10.1", "1.0.0", "bundled")).toBe(true);
    expect(replaces("0.10.0", "0.10.1", "bundled")).toBe(true);
    expect(replaces("0.10.1", "0.10.1", "bundled")).toBe(false);
    expect(replaces("0.10.1", "1.0.0", "catalog")).toBe(false);
    expect(replaces("1.0.1", "1.0.0", "upload")).toBe(true);
    expect(replaces("1.0.0", "1.0.0", "folder")).toBe(false);
  });
});

describe("KV-Speicher", () => {
  it("begrenzt die Größe pro Addon", async () => {
    core = await startTestCore({ bundledAddonsDir: bundledDir("1.0.0") });
    const kv = new AddonKvStore(core.ctx.db, 100);
    kv.set("hello-worker", "a", "x".repeat(50));
    expect(kv.get("hello-worker", "a")).toBe("x".repeat(50));
    kv.set("hello-worker", "a", "y".repeat(90));
    expect(() => kv.set("hello-worker", "b", "z".repeat(20))).toThrow(/exceeds/);
    kv.delete("hello-worker", "a");
    expect(kv.get("hello-worker", "a")).toBeUndefined();
  });
});
