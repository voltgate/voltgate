// Startet den gebauten Core (packages/core/dist/main.mjs) mit eigenem dataDir auf einem freien Port.
// Ohne `catalogUrl` bzw. `releaseUrl` in `config` nutzt er einen lokalen leeren Katalog und eine lokale
// Release-Quelle ohne Releases statt der echten Quellen. Adresssuche und Karte sind aus, mit `geo`
// zeigen sie auf einen lokalen Fake (`fake-geo.mjs`); kein Test fragt Nominatim oder OSM.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FakeCatalogServer, TEST_CATALOG_PUB } from "./fake-catalog.mjs";
import { FakeGeoServer } from "./fake-geo.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const MAIN = join(ROOT, "packages/core/dist/main.mjs");
/** Mitgelieferte Addons samt Simulator (nicht im .deb); `--bundled-addons-dir` in `args` überschreibt */
const DEV_ADDONS = join(ROOT, "packages/core/dist/dev-addons");

export interface StartedCore {
  url: string;
  dataDir: string;
  logs: string[];
  /** Fake-Geocoder und -Kacheln (nur mit `geo: true`) */
  geo?: FakeGeoServer;
  stop(): Promise<void>;
}

export interface StartOptions {
  /** Zusätzliche CLI-Argumente, z. B. `["--time-scale", "60"]` */
  args?: string[];
  /** Felder der config.json, z. B. `releaseUrl` oder `catalogUrl` samt `catalogKey` */
  config?: Record<string, unknown>;
  /** Adresssuche und Karte über `fake-geo.mjs` statt aus */
  geo?: boolean;
}

export async function startCore(options: StartOptions = {}): Promise<StartedCore> {
  const dataDir = mkdtempSync(join(tmpdir(), "voltgate-e2e-"));
  const configDir = mkdtempSync(join(tmpdir(), "voltgate-e2e-config-"));
  // Leerer Katalog und Release-Quelle ohne Releases (404) auf 127.0.0.1 statt der echten Quellen
  const local = await new FakeCatalogServer().start();
  local.publish([]);
  const config = join(configDir, "config.json");
  const geo = options.geo ? await new FakeGeoServer().start() : undefined;
  const offline = {
    ...{ catalogUrl: local.url, catalogKey: TEST_CATALOG_PUB },
    releaseUrl: `${local.url.replace(/\/index\.json$/, "")}/releases/latest`,
    ...(geo?.config ?? { geocodeUrl: "", tileUrl: "" }),
  };
  writeFileSync(config, JSON.stringify({ ...offline, ...options.config }));
  const port = await freePort();
  const args = [
    ...[MAIN, "--config", config, "--data-dir", dataDir, "--port", String(port)],
    ...["--host", "127.0.0.1", "--bundled-addons-dir", DEV_ADDONS, ...(options.args ?? [])],
  ];
  const child = spawn(process.execPath, args, { env: { ...process.env, NODE_ENV: "test" } });
  const logs: string[] = [];
  child.stdout.on("data", (chunk: Buffer) => logs.push(chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => logs.push(chunk.toString()));
  const url = `http://127.0.0.1:${port}`;
  const cleanup = async () => {
    await local.close();
    await geo?.close();
    rmSync(configDir, { recursive: true, force: true });
  };
  await waitForHealth(url, child, logs).catch(async (err: unknown) => {
    await stop(child, dataDir, cleanup);
    throw err;
  });
  return { url, dataDir, logs, geo, stop: () => stop(child, dataDir, cleanup) };
}

async function waitForHealth(url: string, child: ChildProcess, logs: string[]): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null)
      throw new Error(`Core beendet (${child.exitCode}):\n${logs.join("")}`);
    const ok = await fetch(`${url}/api/v1/system/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Core antwortet nicht:\n${logs.join("")}`);
}

async function stop(
  child: ChildProcess,
  dataDir: string,
  cleanup: () => Promise<void>,
): Promise<void> {
  if (child.exitCode === null) {
    const exited = new Promise((r) => child.once("exit", r));
    child.kill("SIGTERM");
    await exited;
  }
  rmSync(dataDir, { recursive: true, force: true });
  await cleanup();
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolvePort(port));
    });
  });
}
