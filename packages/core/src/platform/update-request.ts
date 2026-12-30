// Update der Plattform: verfügbares Release gegenüber der laufenden Version, Erkennung des Root-Updaters,
// Anforderung (request.json im root-eigenen Verzeichnis, überwacht von voltgate-update.path) und Status
// des Updaters (status.json). Vorbild: evcc-addons platform/service.ts.
import type { Clock } from "@voltgate/sdk";
import {
  HttpError,
  INSTALL_DIR,
  UPDATE_REQUEST_DIR,
  UPDATE_REQUEST_FILE,
  UPDATE_STATE_DIR,
  UPDATE_STATUS_FILE,
  VERSION_PATTERN,
  compareVersions,
  errorBody,
  errorMessage,
  parseUpdateStatus,
  type UpdateStatus,
} from "@voltgate/sdk/internal";
import { writeAtomic } from "@voltgate/sdk/internal/node";
import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { randomBytes } from "node:crypto";
import { access, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { CoreLogger } from "../logger.js";
import type { ReleaseCheck, ReleaseChecker } from "./release.js";

export interface PlatformPaths {
  /** updater.mjs des Pakets; null, wenn der Core nicht aus /opt/voltgate/app läuft */
  updaterScript: string | null;
  unitFile: string;
  statusFile: string;
  requestFile: string;
}

export interface PlatformServiceOptions {
  /** Laufende Version; "dev" ohne esbuild-define */
  currentVersion: string;
  releases: ReleaseChecker;
  paths: PlatformPaths;
  clock: Clock;
  logger: CoreLogger;
}

/** Eine jüngere request.json hat der Updater noch nicht abgeholt */
const REQUEST_PENDING_MS = 120_000;
/** Wie TimeoutStartSec des Updaters; ein älterer Zwischenstand gilt als abgebrochen */
const RUN_TIMEOUT_MS = 900_000;
const RUNNING: readonly UpdateStatus["state"][] = ["downloading", "installing", "verifying"];

/** `appDir`: Ordner des laufenden main.mjs */
export function defaultPlatformPaths(appDir: string): PlatformPaths {
  return {
    updaterScript:
      appDir === join(INSTALL_DIR, "app") ? join(INSTALL_DIR, "updater/updater.mjs") : null,
    unitFile: "/usr/lib/systemd/system/voltgate-update.path",
    statusFile: join(UPDATE_STATE_DIR, UPDATE_STATUS_FILE),
    requestFile: join(UPDATE_REQUEST_DIR, UPDATE_REQUEST_FILE),
  };
}

/** Neuere Version als die laufende; ohne semver (dev) gibt es nie ein Update */
export function isUpdateAvailable(current: string, check: ReleaseCheck): boolean {
  if (!check.release || !VERSION_PATTERN.test(current)) return false;
  return compareVersions(check.release.version, current) > 0;
}

export class PlatformService {
  constructor(private readonly opts: PlatformServiceOptions) {}

  async info(refresh = false): Promise<PlatformInfo> {
    const [check, canInstall, update] = await Promise.all([
      this.opts.releases.check(refresh),
      this.canInstall(),
      this.readStatus(),
    ]);
    const { release, checkError } = check;
    return {
      current: this.opts.currentVersion,
      latest: release && {
        ...{ version: release.version, api: release.api },
        ...{ publishedAt: release.publishedAt, notes: release.notes },
      },
      updateAvailable: isUpdateAvailable(this.opts.currentVersion, check),
      checkError: checkError && errorBody(checkError),
      ...{ canInstall, update: update && updateInfo(update) },
    };
  }

  /** Paket mit Updater unter /opt/voltgate, Path-Unit und Anforderungsverzeichnis (postinstall.sh) */
  async canInstall(): Promise<boolean> {
    const { updaterScript, unitFile, requestFile } = this.opts.paths;
    if (!updaterScript) return false;
    const found = await Promise.all(
      [updaterScript, unitFile, dirname(requestFile)].map((path) => exists(path)),
    );
    return found.every(Boolean);
  }

  /** Status des Updaters; fehlende oder unlesbare Datei ergibt null */
  async readStatus(): Promise<UpdateStatus | null> {
    const file = this.opts.paths.statusFile;
    try {
      return parseUpdateStatus(await readFile(file, "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        this.opts.logger.warn("platform update status unreadable", { error: errorMessage(err) });
      }
      return null;
    }
  }

  /** Legt request.json für den Updater ab und liefert die id des Laufs */
  async requestUpdate(version: string): Promise<string> {
    await this.assertInstallable(version);
    await this.assertNotRunning();
    const file = this.opts.paths.requestFile;
    const id = randomBytes(8).toString("hex");
    await writeAtomic(dirname(file), basename(file), JSON.stringify({ id, version }) + "\n", 0o750);
    this.opts.logger.info("platform update requested", { version, id });
    return id;
  }

  /**
   * Jeder Fall mit eigenem Code; eine gescheiterte Release-Prüfung meldet ihren eigenen Fehler. Fragt
   * am Cache vorbei: Ein seither erschienenes Release lehnte sonst erst der Updater ab
   */
  private async assertInstallable(version: string): Promise<void> {
    if (!(await this.canInstall())) {
      const message = `No updater of the Debian package under ${INSTALL_DIR}`;
      throw new HttpError(503, "update-not-supported", message);
    }
    const check = await this.opts.releases.check(true);
    if (check.checkError) throw check.checkError;
    const latest = check.release?.version;
    const current = this.opts.currentVersion;
    if (!latest || !isUpdateAvailable(current, check))
      throw new HttpError(409, "update-unavailable", `No release newer than ${current}`);
    if (version !== latest) {
      const message = `Latest release is ${latest}, requested ${version}`;
      throw new HttpError(409, "update-outdated", message, { latest });
    }
  }

  /** Eine noch nicht abgeholte Anforderung oder ein laufender Updater blockieren */
  private async assertNotRunning(): Promise<void> {
    const pending = await this.requestAge();
    const status = await this.readStatus();
    const running =
      status !== null &&
      RUNNING.includes(status.state) &&
      this.opts.clock.now() - Date.parse(status.at) < RUN_TIMEOUT_MS;
    if ((pending !== null && pending < REQUEST_PENDING_MS) || running) {
      throw new HttpError(409, "update-running", "An update is already running");
    }
  }

  /** Alter der request.json in ms, null ohne Datei */
  private async requestAge(): Promise<number | null> {
    const file = this.opts.paths.requestFile;
    try {
      return this.opts.clock.now() - (await stat(file)).mtimeMs;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new Error(`${file} not readable: ${errorMessage(err)}`, { cause: err });
    }
  }
}

/** status.json in der Form der API; ein Updater bis 0.26 schreibt nur `message` ohne Code */
function updateInfo(status: UpdateStatus): UpdateStatusSchema {
  const { id, state, version, at, message = "", code, details } = status;
  const failed = state === "failed" || state === "rolled-back";
  if (!failed) return { id, state, version, at, error: null };
  const error = code ? { code, message, details } : { code: "update-failed", message };
  return { id, state, version, at, error };
}

/** Fehlt die Datei oder ist sie nicht zugänglich, gibt es den Updater nicht */
async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
