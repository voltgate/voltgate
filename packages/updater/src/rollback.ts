// Rollback: vorher Paket der installierten Version (Cache installed.deb oder signiertes Release) und
// DB-Snapshots, danach Warten auf health.json der neuen Version; sonst Dienst stoppen, Datenbanken
// zurückspielen und das alte Paket mit --allow-downgrades installieren
import {
  HEALTH_FILE,
  UPDATE_DATA_SUBDIR,
  debianToSemver,
  errorMessage,
  parseHealthReport,
  type ErrorBody,
  type HttpError,
} from "@voltgate/sdk/internal";
import { readSmallFile } from "@voltgate/sdk/internal/node";
import { randomBytes } from "node:crypto";
import { access, copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Run, Target } from "./context.js";
import { downloadInstalled } from "./download.js";
import { updateError } from "./errors.js";

export const INSTALLED_DEB = "installed.deb";
const HEALTH_TIMEOUT_MS = 120_000;
const HEALTH_POLL_MS = 2_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Paket der installierten Version bereitstellen und beide Datenbanken sichern; liefert das .deb */
export async function prepareRollback(run: Run, target: Target): Promise<string> {
  const deb = await ensureInstalledDeb(run, target);
  await run.deps.asServiceUser("snapshot", run.request.version);
  run.deps.logger.info("update snapshot created", { version: run.request.version });
  return deb;
}

async function ensureInstalledDeb(run: Run, target: Target): Promise<string> {
  const { deps } = run;
  const cached = join(deps.stateDir, INSTALLED_DEB);
  if (await matchesVersion(run, cached, target.installed)) return cached;
  const bytes = await downloadInstalled(run, target).catch((err: unknown) => {
    const message = `no package of ${target.installed} for a rollback: ${errorMessage(err)}`;
    throw updateError("update-rollback-missing", message);
  });
  await mkdir(deps.stateDir, { recursive: true, mode: 0o755 });
  const tmp = `${cached}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(tmp, bytes, { flag: "wx", mode: 0o644 });
  await rename(tmp, cached);
  return cached;
}

async function matchesVersion(run: Run, file: string, version: string): Promise<boolean> {
  try {
    await access(file);
    return debianToSemver((await run.deps.system.debFields(file)).version) === version;
  } catch {
    return false;
  }
}

/** true, sobald health.json die Version mit `ok` meldet und nach `since` gestartet wurde */
export async function waitForHealth(run: Run, version: string, since: number): Promise<boolean> {
  const { deps } = run;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const deadline = now() + (deps.healthTimeoutMs ?? HEALTH_TIMEOUT_MS);
  const file = join(deps.config.dataDir, UPDATE_DATA_SUBDIR, HEALTH_FILE);
  while (now() < deadline) {
    if (await isHealthy(file, version, since)) return true;
    await sleep(HEALTH_POLL_MS);
  }
  return isHealthy(file, version, since);
}

async function isHealthy(file: string, version: string, since: number): Promise<boolean> {
  const text = await readSmallFile(file, 4096).catch(() => null);
  const report = text === null ? null : parseHealthReport(text);
  return (
    report !== null &&
    report.ok &&
    report.version === version &&
    Date.parse(report.startedAt) >= since
  );
}

/** Zurück auf die installierte Version mit den Datenbanken von vorher; Status `rolled-back` */
export async function rollBack(
  run: Run,
  target: Target,
  deb: string,
  reason: HttpError,
): Promise<void> {
  const { deps, request } = run;
  const { code, message } = reason;
  deps.logger.warn("update rolling back", { version: request.version, code, error: message });
  await deps.system.stopService();
  await deps.asServiceUser("restore", request.version);
  const since = (deps.now ?? Date.now)();
  await deps.system.aptInstall(deb, { allowDowngrades: true });
  const healthy = await waitForHealth(run, target.installed, since);
  await run.setStatus("rolled-back", rollbackReason(reason, target.installed, healthy));
  deps.logger.warn("update rolled back", { version: request.version, installed: target.installed });
}

/** Ursache des Rollbacks; meldet sich auch die alte Version nicht, ein eigener Code mit beiden Ursachen */
function rollbackReason(reason: HttpError, installed: string, healthy: boolean): ErrorBody {
  const message = `${reason.message}; rolled back to ${installed}`;
  if (healthy) return { code: reason.code, message, details: { ...reason.details, installed } };
  const both = `${message}, which did not report healthy either`;
  return updateError("update-rollback-unhealthy", both, { installed });
}

/** Neues Paket wird zum Rollback-Paket des nächsten Updates; ältere Snapshots werden gelöscht */
export async function commitUpdate(run: Run, file: string): Promise<void> {
  const { deps, request } = run;
  const cached = join(deps.stateDir, INSTALLED_DEB);
  const tmp = `${cached}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await copyFile(file, tmp);
    await rename(tmp, cached);
  } catch (err) {
    await rm(tmp, { force: true });
    deps.logger.warn("installed package not cached", { error: errorMessage(err) });
  }
  await deps.asServiceUser("prune", request.version);
}
