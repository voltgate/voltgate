// Core als Kindprozess aus runtime/: eigene config.json im temporären Ordner, nur auf 127.0.0.1
import { spawn, type ChildProcess } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { runtimeMain } from "./runtime.js";

/** Einstellungen nur für Entwicklung und Tests (in Produktion wirkungslos) */
export interface DevCoreSettings {
  /** Zeitraffer aller Timer von Core und Workern */
  timeScale?: number;
  /** Startzeit der Uhr (ISO 8601) */
  startTime?: string;
  /** mDNS-Treffer aus einer JSON-Datei `{ services: [...] }` statt aus dem Netz */
  mdnsFile?: string;
  /** Ohne Internet: kein Katalog, keine Releases, keine Adresssuche und keine Karte (Tests) */
  offline?: boolean;
}

/**
 * Geschlossener Port auf dem eigenen Rechner: Katalog und Releases scheitern sofort, ohne dass das
 * Internet gefragt wird (`catalogUrl`/`releaseUrl` kennen kein „leer = aus“); Suche und Karte sind aus.
 */
const OFFLINE_BASE = "http://127.0.0.1:9";
export const OFFLINE_CONFIG = {
  ...{ catalogUrl: `${OFFLINE_BASE}/index.json`, releaseUrl: `${OFFLINE_BASE}/releases` },
  ...{ geocodeUrl: "", tileUrl: "" },
};

export interface CoreProcessOptions extends DevCoreSettings {
  /** 0: freier Port */
  port: number;
  /** Temporärer Ordner: config.json und data/ */
  baseDir: string;
  /** Jede Zeile der Ausgabe (logfmt) */
  onLine(line: string): void;
}

export interface CoreProcess {
  url: string;
  stop(): Promise<void>;
}

export async function startCoreProcess(opts: CoreProcessOptions): Promise<CoreProcess> {
  const port = opts.port || (await freePort());
  const config = join(opts.baseDir, "config.json");
  const settings = {
    ...{ host: "127.0.0.1", port, dataDir: "data", logLevel: "info" },
    ...devSettings(opts),
  };
  await writeFile(config, `${JSON.stringify(settings, null, 2)}\n`);
  const child = spawn(process.execPath, [runtimeMain(), "serve", "--config", config], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr])
    createInterface({ input: stream }).on("line", (line) => opts.onLine(line));
  const url = `http://127.0.0.1:${port}`;
  await waitForHealth(url, child);
  return { url, stop: () => stopChild(child) };
}

/** Nur gesetzte Werte; `mdnsFile` absolut, weil der Core Pfade relativ zu config.json auflöst */
/** Felder der config.json aus den Einstellungen; nur gesetzte */
export function devSettings(opts: DevCoreSettings): Record<string, unknown> {
  return {
    ...(opts.timeScale !== undefined && { timeScale: opts.timeScale }),
    ...(opts.startTime !== undefined && { startTime: opts.startTime }),
    ...(opts.mdnsFile !== undefined && { mdnsFile: resolve(opts.mdnsFile) }),
    ...(opts.offline && OFFLINE_CONFIG),
  };
}

async function waitForHealth(url: string, child: ChildProcess): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw new Error(`Core exited with code ${child.exitCode}`);
    const ok = await fetch(`${url}/api/v1/system/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (ok) return;
    await delay(100);
  }
  await stopChild(child);
  throw new Error(`Core did not answer on ${url}`);
}

/** Auch bei Strg+C erhält der Core das Signal selbst; dann ist er womöglich schon beendet */
async function stopChild(child: ChildProcess): Promise<void> {
  const exited = new Promise((resolve) => child.once("exit", resolve));
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await exited;
}

/** Freier Port auf 127.0.0.1 (kurz belegt und wieder freigegeben) */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}
