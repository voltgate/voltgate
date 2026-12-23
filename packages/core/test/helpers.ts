// Core im Speicher mit FakeClock für API-Tests über `app.inject`; Addon-Fixtures als ZIP
import type { Clock } from "@voltgate/sdk";
import { FakeClock } from "@voltgate/sdk/testing";
import { strToU8, zipSync } from "fflate";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withDefaults, type ConfigFile } from "../src/config.js";
import { type Core, type CoreOverrides, createCore } from "../src/core.js";
import type { AppOptions } from "../src/server/app.js";
import { matchingServices, type MdnsBrowser } from "../src/devices/mdns.js";
import type { AssetFn } from "@voltgate/sdk/internal";
import type { CircuitSettings, MdnsService } from "@voltgate/sdk/schema";
import { CATALOG_PUB, FakeCatalog } from "./catalog/fixture.js";

export interface TestCore extends Core {
  clock: FakeClock;
  logs: string[];
}

export interface TestCoreOptions {
  /** Echte Uhr (z. B. mit Zeitraffer) statt FakeClock */
  clock?: Clock;
  /** mDNS-Quelle der Discovery (Standard: keine Treffer) */
  mdns?: MdnsBrowser;
  /** Datenbanken als Dateien in diesem Ordner (Neustart-Tests) statt im Speicher */
  dataDir?: string;
  /** Pfade des Updaters und fetch für release.json (Plattform-Tests) */
  platform?: Pick<CoreOverrides, "platformPaths" | "fetch" | "journal">;
}

/** mDNS-Quelle ohne Netz: liefert die eingespielten Dienste passend zu den gesuchten Typen */
export class FakeMdnsBrowser implements MdnsBrowser {
  services: MdnsService[] = [];

  async search(types: string[]): Promise<MdnsService[]> {
    return matchingServices(this.services, types);
  }

  close(): void {}
}

const here = fileURLToPath(new URL(".", import.meta.url));

/** Gebautes Test-Addon (globalSetup) */
export const HELLO_DIST = resolve(here, "../../../addons/hello-worker/dist");
/** Mitgelieferte Addons für Tests: Simulator und `strategy-battery` (inaktiv), gebaut von globalSetup */
export const BUNDLED_DIR = resolve(here, "../../../node_modules/.cache/voltgate-test/bundled");
/** Gebauter Sidecar (globalSetup) */
export const SIDECAR_DIST = resolve(here, "fixtures/sidecar/dist");

/**
 * Offizieller Katalog der Test-Cores ohne eigenen `catalogUrl`: leer und mit dem Test-Schlüssel
 * signiert, damit kein Test den echten Katalog aus dem Netz lädt
 */
const OFFICIAL_TEST_CATALOG = new FakeCatalog("http://official-catalog.test");
OFFICIAL_TEST_CATALOG.publish([]);

/** Release-Quelle der Test-Cores ohne eigene `releaseUrl`: antwortet immer mit 404, ohne Netz */
const OFFICIAL_TEST_RELEASES = "http://official-releases.test";

/** fetch des Tests (bzw. global), davor der leere offizielle Katalog und die leere Release-Quelle */
function withOfficialSources(inner: typeof fetch = globalThis.fetch): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(`${OFFICIAL_TEST_RELEASES}/`)) return new Response("", { status: 404 });
    const data = OFFICIAL_TEST_CATALOG.files.get(url);
    return data ? new Response(new Uint8Array(data)) : inner(input, init);
  };
}

/** Offizielle Quellen ohne Netz, soweit der Test keine eigenen angibt */
function offlineDefaults(file: ConfigFile): ConfigFile {
  return {
    ...(file.catalogUrl === undefined && {
      catalogUrl: OFFICIAL_TEST_CATALOG.url,
      catalogKey: CATALOG_PUB,
    }),
    ...(file.releaseUrl === undefined && { releaseUrl: `${OFFICIAL_TEST_RELEASES}/latest` }),
    // Kein Test fragt Nominatim oder die OSM-Kacheln
    geocodeUrl: "",
    tileUrl: "",
  };
}

export async function startTestCore(
  file: ConfigFile = {},
  appOptions: AppOptions = {},
  options: TestCoreOptions = {},
): Promise<TestCore> {
  const clock = new FakeClock();
  const logs: string[] = [];
  const sink = { out: (l: string) => void logs.push(l), err: (l: string) => void logs.push(l) };
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), "voltgate-test-"));
  const config = withDefaults(
    {
      ...{ dataDir, shellDir: "/nonexistent", bundledAddonsDir: "/nonexistent" },
      ...offlineDefaults(file),
      ...file,
    },
    "/",
  );
  const overrides = {
    ...{ clock: options.clock ?? clock, logSink: sink, inMemory: options.dataDir === undefined },
    mdns: options.mdns ?? new FakeMdnsBrowser(),
    ...options.platform,
    fetch: withOfficialSources(options.platform?.fetch),
  };
  const core = await createCore(config, overrides, appOptions);
  await core.app.ready();
  return { ...core, clock, logs };
}

/** Wert des Cookies `voltgate_session` aus einer Antwort */
export function sessionCookie(response: { cookies: { name: string; value: string }[] }): string {
  const cookie = response.cookies.find((c) => c.name === "voltgate_session");
  if (!cookie) throw new Error("Kein Sitzungs-Cookie in der Antwort");
  return cookie.value;
}

/** Legt den ersten Admin (`admin`/„Admin“) an und liefert das Sitzungs-Cookie */
export async function setupAdmin(core: Core, password = "geheim123"): Promise<string> {
  const response = await core.app.inject({
    method: "POST",
    url: "/api/v1/auth/setup",
    payload: { name: "Admin", login: "admin", password },
  });
  if (response.statusCode !== 200) throw new Error(`Setup fehlgeschlagen: ${response.body}`);
  return sessionCookie(response);
}

export interface UserSessionOptions {
  role?: "admin" | "user";
  login?: string;
  name?: string;
  /** Freigegebene Geräte (direkt in der Datenbank, ohne Prüfung) */
  grants?: string[];
  /** Startpasswort: Sitzung nur lesend */
  passwordChange?: boolean;
}

/**
 * Legt einen Benutzer direkt in der Datenbank an (ohne gültiges Passwort) und liefert das Cookie
 * einer Sitzung und seine ID; Standard: User `jonas` ohne Startpasswort
 */
export function userSession(
  core: Core,
  options: UserSessionOptions = {},
): { cookie: string; id: number } {
  const { auth } = core.ctx;
  const login = options.login ?? "jonas";
  const user = auth.users.create({
    ...{ login, name: options.name ?? "Jonas Keller", role: options.role ?? "user" },
    ...{ passwordHash: "-", passwordChange: options.passwordChange ?? false },
  });
  if (!user) throw new Error("Benutzer nicht angelegt");
  if (options.grants) auth.grants.set(user.id, options.grants);
  return { cookie: auth.sessions.create(user.id), id: user.id };
}

/** Dateien eines Ordners (rekursiv) mit relativen Pfaden */
export function readTree(dir: string): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path.slice(dir.length + 1)] = readFileSync(path);
  }
  return files;
}

/** ZIP aus einem Ordner; `manifest` ändert Felder von voltgate-addon.json, `extra` ergänzt Dateien */
export function zipAddon(
  dir: string,
  manifest: Record<string, unknown> = {},
  extra: Record<string, Uint8Array> = {},
): Uint8Array {
  const files = readTree(dir);
  const original = JSON.parse(Buffer.from(files["voltgate-addon.json"] ?? []).toString("utf8"));
  files["voltgate-addon.json"] = strToU8(JSON.stringify({ ...original, ...manifest }));
  return zipSync({ ...files, ...extra });
}

/** Wartet, bis `check` wahr ist (echte Zeit) */
export async function waitFor(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await check())) {
    if (performance.now() > deadline) throw new Error("Bedingung nicht erfüllt");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Gerät für `seedHouse`; ohne Namen heißt es wie seine Kennung */
export interface SeedAsset {
  id: string;
  device: string;
  function: AssetFn;
  name?: string;
  circuit?: string | null;
  room?: string | null;
  switchable?: boolean;
  settings?: Record<string, unknown>;
}

/** Stromkreis für `seedHouse`; Zähler ist die Kennung eines Messpunkt-Geräts */
export interface SeedCircuit {
  id: string;
  parent?: string | null;
  maxCurrent?: number;
  maxPower?: number;
  meter?: string;
}

/**
 * Legt Geräte (an vorhandenen Verbindungen), Stromkreise und Netzgrenzen direkt in der Datenbank an,
 * ohne Prüfung gegen die Capabilities, und leitet den Baum neu ab
 */
export function seedHouse(
  core: Core,
  assets: SeedAsset[],
  house: { circuits?: SeedCircuit[]; grid?: CircuitSettings } = {},
): void {
  const repo = core.ctx.house.repo;
  const circuits = (house.circuits ?? []).map((c, sort) => ({
    ...{ id: c.id, name: c.id, parent: c.parent ?? null, meter: c.meter ?? null, sort },
    ...{ maxCurrent: c.maxCurrent ?? null, maxPower: c.maxPower ?? null },
  }));
  for (const circuit of circuits) repo.insertCircuit({ ...circuit, meter: null });
  assets.forEach((a, index) =>
    core.ctx.assets.repo.insert({
      ...{ id: a.id, device: a.device, function: a.function, name: a.name ?? a.id, icon: null },
      ...{ room: a.room ?? null, circuit: a.circuit ?? null, switchable: a.switchable ?? false },
      ...{ settings: a.settings ?? {}, sort: circuits.length + index, created: 0 },
    }),
  );
  for (const circuit of circuits.filter((c) => c.meter !== null)) repo.updateCircuit(circuit);
  if (house.grid) repo.setGrid(house.grid);
  core.ctx.site.refresh();
}
