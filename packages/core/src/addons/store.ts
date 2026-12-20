// Ablage installierter Addons: Dateien unter <dataDir>/addons/<id>/ (atomarer Tausch), Zustand in voltgate.db
import type { Clock } from "@voltgate/sdk";
import { errorMessage, isRecord, isValidAddonId, parseManifest } from "@voltgate/sdk/internal";
import {
  MANIFEST_FILE,
  type AddonManifest,
  type AddonTier,
  type SettingValues,
} from "@voltgate/sdk/schema";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Database } from "../db/database.js";
import type { CoreLogger } from "../logger.js";
import { addonNotFound } from "./errors.js";
import type { AddonPackage } from "./package.js";

export type AddonSource = "bundled" | "upload" | "folder" | "catalog";
export type { AddonTier };

/** Id des fest eingetragenen offiziellen Katalogs */
export const OFFICIAL_CATALOG_ID = "voltgate";

export interface InstalledAddon {
  manifest: AddonManifest;
  enabled: boolean;
  installedAt: number;
  source: AddonSource;
  tier: AddonTier;
  channel: string | null;
  /** Katalog, aus dem das Addon stammt (`null` bei mitgelieferten und hochgeladenen) */
  catalog: string | null;
  /** Gespeicherte Werte ohne Defaults; `secret`-Felder versiegelt */
  settings: SettingValues;
  dir: string;
}

export interface InstallOptions {
  source: AddonSource;
  tier: AddonTier;
  channel?: string | null;
  catalog?: string | null;
  /** Zustand bei der Erstinstallation; ein Update behält den bisherigen */
  enabled?: boolean;
}

export interface InstallResult {
  addon: InstalledAddon;
  previousVersion: string | null;
}

interface Row {
  id: string;
  version: string;
  enabled: number;
  installed_at: number;
  source: AddonSource;
  tier: AddonTier;
  channel: string | null;
  catalog: string | null;
  settings: string;
}

/** Eintrag eines Addons, wie ihn das Backup braucht */
export interface AddonEntry {
  id: string;
  version: string;
  enabled: boolean;
  settings: SettingValues;
}

export interface StoreOptions {
  dataDir: string;
  db: Database;
  clock: Clock;
  logger: CoreLogger;
}

/** Neu anlegen oder aktualisieren; `enabled`, `settings` und ein gewählter Kanal bleiben erhalten */
const UPSERT_ADDON = `INSERT INTO addons
    (id, version, enabled, installed_at, source, tier, channel, catalog)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET version = excluded.version, installed_at = excluded.installed_at,
    source = excluded.source, tier = excluded.tier,
    channel = COALESCE(excluded.channel, addons.channel),
    catalog = excluded.catalog`;

export class AddonStore {
  readonly addonsDir: string;
  private readonly manifests = new Map<string, { installedAt: number; manifest: AddonManifest }>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: StoreOptions) {
    this.addonsDir = join(opts.dataDir, "addons");
  }

  /** Alle Addons mit lesbarem Manifest, nach id sortiert */
  list(): InstalledAddon[] {
    const rows = this.opts.db.prepare("SELECT * FROM addons ORDER BY id").all() as unknown as Row[];
    return rows.flatMap((row) => {
      const addon = this.fromRow(row);
      return addon ? [addon] : [];
    });
  }

  find(id: string): InstalledAddon | null {
    const row = this.opts.db.prepare("SELECT * FROM addons WHERE id = ?").get(id) as
      Row | undefined;
    return row ? this.fromRow(row) : null;
  }

  get(id: string): InstalledAddon {
    const addon = this.find(id);
    if (!addon) throw addonNotFound(id);
    return addon;
  }

  install(pkg: AddonPackage, options: InstallOptions): Promise<InstallResult> {
    return this.serialized(() => this.doInstall(pkg, options));
  }

  setEnabled(id: string, enabled: boolean): InstalledAddon {
    this.get(id);
    this.opts.db.prepare("UPDATE addons SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
    return this.get(id);
  }

  /** Alle Addons mit Schalter und Settings, auch ohne lesbares Manifest, nach id (Backup) */
  entries(): AddonEntry[] {
    const rows = this.opts.db.prepare("SELECT * FROM addons ORDER BY id").all() as unknown as Row[];
    return rows.map((row) => ({
      ...{ id: row.id, version: row.version, enabled: row.enabled === 1 },
      settings: parseSettings(row.settings),
    }));
  }

  /** Schalter und Settings aus einem Backup; unbekannte Addons ändern nichts */
  restoreEntry(id: string, enabled: boolean, settings: SettingValues): void {
    this.opts.db
      .prepare("UPDATE addons SET enabled = ?, settings = ? WHERE id = ?")
      .run(enabled ? 1 : 0, JSON.stringify(settings), id);
  }

  /** Kanal für Updates aus den Katalogen (`stable`, `beta`) */
  setChannel(id: string, channel: string): InstalledAddon {
    this.get(id);
    this.opts.db.prepare("UPDATE addons SET channel = ? WHERE id = ?").run(channel, id);
    return this.get(id);
  }

  /** Ersetzt die gespeicherten Werte (Prüfung macht der Aufrufer) */
  setSettings(id: string, values: SettingValues): InstalledAddon {
    this.get(id);
    this.opts.db
      .prepare("UPDATE addons SET settings = ? WHERE id = ?")
      .run(JSON.stringify(values), id);
    return this.get(id);
  }

  /** Entfernt Dateien, Datenordner, KV und Zustand */
  remove(id: string): Promise<void> {
    return this.serialized(async () => {
      this.get(id);
      await rm(this.dirOf(id), { recursive: true, force: true });
      await rm(this.dataDirOf(id), { recursive: true, force: true });
      this.opts.db.prepare("DELETE FROM addons WHERE id = ?").run(id);
      this.manifests.delete(id);
    });
  }

  dirOf(id: string): string {
    if (!isValidAddonId(id)) throw addonNotFound(id);
    return join(this.addonsDir, id);
  }

  /** Datenordner des Addons `<dataDir>/addon-data/<id>/` */
  dataDirOf(id: string): string {
    if (!isValidAddonId(id)) throw addonNotFound(id);
    return join(this.opts.dataDir, "addon-data", id);
  }

  private async doInstall(pkg: AddonPackage, options: InstallOptions): Promise<InstallResult> {
    const { id, version } = pkg.manifest;
    const previous = this.find(id);
    await this.placeFiles(id, pkg);
    const installedAt = this.opts.clock.now();
    const enabled = previous?.enabled ?? options.enabled ?? false;
    const { source, channel = null, catalog = null } = options;
    // `third-party` steht als `community` mit Katalog in der Tabelle (siehe 006_catalogs.sql)
    const tier = options.tier === "third-party" ? "community" : options.tier;
    this.opts.db
      .prepare(UPSERT_ADDON)
      .run(id, version, enabled ? 1 : 0, installedAt, source, tier, channel, catalog);
    this.manifests.set(id, { installedAt, manifest: pkg.manifest });
    return { addon: this.get(id), previousVersion: previous?.manifest.version ?? null };
  }

  /** Schreibt die Dateien in ein temporäres Verzeichnis und tauscht es gegen das bisherige */
  private async placeFiles(id: string, pkg: AddonPackage): Promise<void> {
    const tmpDir = join(this.addonsDir, `.tmp-${id}-${randomSuffix()}`);
    try {
      await writeFiles(tmpDir, pkg.files);
      await markExecutable(tmpDir, pkg.manifest);
      await swapIn(tmpDir, this.dirOf(id));
    } catch (err) {
      await rm(tmpDir, { recursive: true, force: true });
      throw new Error(`Installation of ${id} failed: ${errorMessage(err)}`, { cause: err });
    }
  }

  private fromRow(row: Row): InstalledAddon | null {
    const manifest = this.manifestOf(row);
    if (!manifest) return null;
    return {
      manifest,
      enabled: row.enabled === 1,
      installedAt: row.installed_at,
      source: row.source,
      tier: tierOf(row),
      channel: row.channel,
      catalog: row.catalog,
      settings: parseSettings(row.settings),
      dir: this.dirOf(row.id),
    };
  }

  /** Manifest aus dem Cache bzw. von der Platte; unlesbar → Warnung und `null` */
  private manifestOf(row: Row): AddonManifest | null {
    const cached = this.manifests.get(row.id);
    if (cached?.installedAt === row.installed_at) return cached.manifest;
    try {
      const text = readFileSync(join(this.dirOf(row.id), MANIFEST_FILE), "utf8");
      const manifest = parseManifest(JSON.parse(text));
      this.manifests.set(row.id, { installedAt: row.installed_at, manifest });
      return manifest;
    } catch (err) {
      this.opts.logger.warn("addon manifest unreadable", {
        addon: row.id,
        error: errorMessage(err),
      });
      return null;
    }
  }

  /** Installationen und Entfernen laufen nacheinander, damit Dateien und Zustand passen */
  private serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }
}

function tierOf(row: Row): AddonTier {
  return row.catalog !== null && row.catalog !== OFFICIAL_CATALOG_ID ? "third-party" : row.tier;
}

function parseSettings(text: string): SettingValues {
  const parsed: unknown = JSON.parse(text);
  return isRecord(parsed) ? (parsed as SettingValues) : {};
}

async function writeFiles(dir: string, files: Map<string, Uint8Array>): Promise<void> {
  for (const [name, data] of files) {
    const path = join(dir, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }
}

/** Sidecars brauchen das Ausführungsrecht (ZIP-Einträge tragen es nicht) */
async function markExecutable(dir: string, manifest: AddonManifest): Promise<void> {
  for (const bin of Object.values(manifest.process?.bin ?? {})) await chmod(join(dir, bin), 0o755);
}

/** Tauscht das neue Verzeichnis per Rename ein; das alte bleibt bis zum Erfolg erhalten */
async function swapIn(newDir: string, targetDir: string): Promise<void> {
  const oldDir = join(dirname(targetDir), `.old-${randomSuffix()}`);
  const hadOld = await rename(targetDir, oldDir).then(
    () => true,
    (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return false;
      throw err;
    },
  );
  try {
    await rename(newDir, targetDir);
  } catch (err) {
    if (hadOld) await rename(oldDir, targetDir);
    throw err;
  }
  if (hadOld) await rm(oldDir, { recursive: true, force: true });
}

function randomSuffix(): string {
  return randomBytes(4).toString("hex");
}
