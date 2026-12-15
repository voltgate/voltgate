// Ablauf des Root-Updaters: Anforderung lesen, signiertes Release prüfen, .deb laden und prüfen,
// Rollback vorbereiten, mit apt installieren, auf health.json warten, sonst zurückrollen.
// Der Dienst übergibt nur eine Version; URL und Prüfsumme holt der Updater selbst.
import {
  PACKAGE_NAME,
  UPDATE_STATUS_FILE,
  debianToSemver,
  errorMessage,
} from "@voltgate/sdk/internal";
import { writeAtomic } from "@voltgate/sdk/internal/node";
import type { UpdateRequest, UpdateState } from "@voltgate/sdk/internal";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Run, Target, UpdaterDeps } from "./context.js";
import { checkRelease, downloadAsset } from "./download.js";
import { commitUpdate, prepareRollback, rollBack, waitForHealth } from "./rollback.js";
import { takeRequest, type TakenRequest } from "./request.js";

/** true: installiert oder nichts zu tun; false: Fehler oder Rollback (Exit-Code 1) */
export async function runUpdate(deps: UpdaterDeps): Promise<boolean> {
  const taken = await readRequest(deps);
  if (taken === null) {
    deps.logger.info("update skipped", { reason: "no request" });
    return true;
  }
  if ("invalid" in taken) {
    deps.logger.error("update failed", { error: taken.invalid });
    return false;
  }
  return performUpdate(createRun(deps, taken.request));
}

async function readRequest(deps: UpdaterDeps): Promise<TakenRequest> {
  try {
    return await takeRequest(deps.requestFile, deps.requestOwnerUid);
  } catch (err) {
    return { invalid: errorMessage(err) };
  }
}

function createRun(deps: UpdaterDeps, request: UpdateRequest): Run {
  const now = deps.now ?? Date.now;
  const setStatus = async (state: UpdateState, message?: string) => {
    const status = { id: request.id, state, version: request.version, message };
    const at = new Date(now()).toISOString();
    await writeAtomic(deps.stateDir, UPDATE_STATUS_FILE, JSON.stringify({ ...status, at }) + "\n");
  };
  return { deps, request, setStatus };
}

async function performUpdate(run: Run): Promise<boolean> {
  const { request, deps } = run;
  try {
    await run.setStatus("downloading");
    return await installRelease(run);
  } catch (err) {
    const message = errorMessage(err);
    deps.logger.error("update failed", {
      id: request.id,
      version: request.version,
      error: message,
    });
    await reportFailure(run, message);
    return false;
  }
}

/** Ein Fehler beim Schreiben des Status wird geloggt; der Lauf ist ohnehin fehlgeschlagen */
async function reportFailure(run: Run, message: string): Promise<void> {
  try {
    await run.setStatus("failed", message);
  } catch (err) {
    run.deps.logger.error("update status not written", { error: errorMessage(err) });
  }
}

async function installRelease(run: Run): Promise<boolean> {
  const target = await checkRelease(run);
  const bytes = await downloadAsset(run.deps, target.base, target.asset);
  const dir = await mkdtemp(join(run.deps.tmpDir, "voltgate-update-"));
  try {
    const file = join(dir, target.asset.name);
    await writeFile(file, bytes, { flag: "wx", mode: 0o644 });
    await checkPackage(run, file);
    const rollbackDeb = await prepareRollback(run, target);
    return await installWithRollback(run, target, file, rollbackDeb);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function installWithRollback(
  run: Run,
  target: Target,
  file: string,
  rollbackDeb: string,
): Promise<boolean> {
  const { deps, request } = run;
  const failure = await installAndVerify(run, file);
  if (failure !== null) {
    await rollBack(run, target, rollbackDeb, failure);
    return false;
  }
  await commitUpdate(run, file);
  await run.setStatus("done");
  deps.logger.info("update installed", { version: request.version });
  return true;
}

/** null, wenn die neue Version installiert ist und health.json meldet; sonst der Grund */
async function installAndVerify(run: Run, file: string): Promise<string | null> {
  const { deps, request } = run;
  await run.setStatus("installing");
  const since = (deps.now ?? Date.now)();
  try {
    await deps.system.aptInstall(file);
  } catch (err) {
    return `Installation von ${request.version} fehlgeschlagen: ${errorMessage(err)}`;
  }
  await run.setStatus("verifying");
  if (await waitForHealth(run, request.version, since)) return null;
  return `${request.version} meldete sich nicht gesund (health.json)`;
}

/** Paketname und Version im .deb; apt darf außer voltgate nichts ändern */
async function checkPackage(run: Run, file: string): Promise<void> {
  const { deps, request } = run;
  const fields = await deps.system.debFields(file);
  if (fields.package !== PACKAGE_NAME || debianToSemver(fields.version) !== request.version) {
    const found = `${fields.package} ${fields.version}`;
    throw new Error(`Paket enthält ${found}, erwartet ${PACKAGE_NAME} ${request.version}`);
  }
  const others = (await deps.system.simulateInstall(file)).filter((name) => name !== PACKAGE_NAME);
  if (others.length > 0) {
    throw new Error(`Das Update würde weitere Pakete ändern: ${others.join(", ")}`);
  }
}
