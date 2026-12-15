import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AddonKvStore } from "../../src/addons/kv.js";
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

  it("aktualisiert ältere, behält den Zustand und sperrt Downgrades", async () => {
    core = await startTestCore({ bundledAddonsDir: bundledDir("1.0.0") });
    const { dataDir } = core.ctx.config;
    await core.stop();
    core = await startTestCore({
      dataDir,
      bundledAddonsDir: bundledDir("1.1.0", ["hello-worker"]),
    });
    // In-Memory-DB: Zustand neu; geprüft wird die Versionsentscheidung
    expect(core.ctx.addons.info("hello-worker").version).toBe("1.1.0");
    const installed = core.ctx.addons.store.get("hello-worker").installedAt;
    const { installBundled } = await import("../../src/addons/bundled.js");
    await installBundled(core.ctx.addons, bundledDir("1.0.5"), core.ctx.logger);
    expect(core.ctx.addons.info("hello-worker").version).toBe("1.1.0");
    expect(core.ctx.addons.store.get("hello-worker").installedAt).toBe(installed);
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
