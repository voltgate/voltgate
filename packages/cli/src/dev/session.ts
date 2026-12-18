// Dev-Sitzung: Core aus runtime/ mit temporären Daten, Regelung aktiv (Takt 2 s, ohne dry-run),
// Simulator mit Standardanlage und das eigene Addon als `local` (bei jeder Änderung neu installiert);
// weitere lokale Addons (`addonDirs`) werden einmal gebaut und installiert
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AddonManifest } from "@voltgate/sdk/schema";
import { buildAddon, readManifest } from "../build.js";
import { zipDir } from "../zip.js";
import { connectApi, DEV_LOGIN, type DevApi } from "./api.js";
import { startCoreProcess, type CoreProcess, type DevCoreSettings } from "./core-process.js";
import { createStandardSite } from "./site.js";

export const DEV_PORT = 7070;
export const DEV_PASSWORD = "voltgate-dev";

export interface DevOptions extends DevCoreSettings {
  dir: string;
  /** Weitere Addon-Ordner, vor dem eigenen installiert und aktiviert (z. B. für E2E mit mehreren Addons) */
  addonDirs?: string[];
  /** Standard 7070; 0: freier Port */
  port?: number;
  /** Simulator mit Standardanlage, Standard true */
  simulator?: boolean;
  password?: string;
  /** Zeilen des Core-Logs (logfmt) */
  onLine?: (line: string) => void;
}

export interface DevSession {
  url: string;
  /** Anmeldename des Admins (`admin`) */
  login: string;
  password: string;
  manifest: AddonManifest;
  /** Installierte Version, z. B. `1.0.0-dev.2` */
  version: string;
  /** Neu bauen und installieren (Worker-Neustart, Views laden neu); liefert die neue Version */
  reload(): Promise<string>;
  stop(): Promise<void>;
}

export async function startDev(opts: DevOptions): Promise<DevSession> {
  const dir = resolve(opts.dir);
  const manifest = await readManifest(dir);
  const baseDir = await mkdtemp(join(tmpdir(), `voltgate-dev-${manifest.id}-`));
  const cleanup = () => rm(baseDir, { recursive: true, force: true });
  let core: CoreProcess | undefined;
  try {
    const onLine = opts.onLine ?? (() => undefined);
    core = await startCoreProcess({ ...opts, port: opts.port ?? DEV_PORT, baseDir, onLine });
    const password = opts.password ?? DEV_PASSWORD;
    const api = await prepareCore(core.url, password, opts.simulator ?? true);
    await installOthers(opts.addonDirs ?? [], join(baseDir, "build-others"), api);
    const installer = new DevInstaller(dir, join(baseDir, "build"), manifest, api);
    return sessionOf(core, await installer.start(), password, cleanup);
  } catch (err) {
    await core?.stop();
    await cleanup();
    throw err;
  }
}

async function prepareCore(url: string, password: string, simulator: boolean): Promise<DevApi> {
  const api = await connectApi(url, password);
  await api.request("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
  if (simulator) await createStandardSite(api);
  return api;
}

/** Weitere Addons nacheinander (Abhängigkeiten zuerst nennen), jedes in einem eigenen Build-Ordner */
async function installOthers(dirs: string[], out: string, api: DevApi): Promise<void> {
  for (const [index, other] of dirs.entries()) {
    const dir = resolve(other);
    await new DevInstaller(dir, join(out, String(index)), await readManifest(dir), api).start();
  }
}

function sessionOf(
  core: CoreProcess,
  installer: DevInstaller,
  password: string,
  cleanup: () => Promise<void>,
): DevSession {
  const stop = () => core.stop().then(cleanup);
  return Object.defineProperties(
    {
      ...{ url: core.url, login: DEV_LOGIN, password },
      ...{ reload: () => installer.install(), stop },
    } as DevSession,
    {
      manifest: { get: () => installer.manifest, enumerable: true },
      version: { get: () => installer.version, enumerable: true },
    },
  );
}

/** Jede Installation bekommt eine neue Vorabversion: neue URLs der Views, Neustart des Workers */
class DevInstaller {
  private count = 0;
  version = "";

  constructor(
    private readonly dir: string,
    private readonly out: string,
    public manifest: AddonManifest,
    private readonly api: DevApi,
  ) {}

  /** Erste Installation; liefert den Installer für spätere `install()` */
  async start(): Promise<this> {
    await this.install();
    return this;
  }

  /** Liest das Manifest neu (es kann sich geändert haben), baut und installiert */
  async install(): Promise<string> {
    this.manifest = await readManifest(this.dir);
    const version = devVersion(this.manifest.version, ++this.count);
    await buildAddon({ dir: this.dir, out: this.out, version });
    await this.api.upload(await zipDir(this.out));
    if (this.count === 1) {
      const body = { enabled: true, confirm: true };
      await this.api.request("PUT", `/api/v1/addons/${this.manifest.id}/enabled`, body);
    }
    this.version = version;
    return version;
  }
}

/** `1.2.0` → `1.2.0-dev.3`, `1.2.0-beta.1` → `1.2.0-beta.1.dev.3` */
export function devVersion(version: string, count: number): string {
  return `${version}${version.includes("-") ? "." : "-"}dev.${count}`;
}
