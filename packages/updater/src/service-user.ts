// Führt Snapshot, Restore und Aufräumen als Eigentümer von `dataDir` aus (Unterprozess mit uid/gid von
// voltgate): `node updater.mjs <befehl> --data-dir <d> --version <v>`
import { errorMessage } from "@voltgate/sdk/internal";
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

export type ServiceUserCommand = "snapshot" | "restore" | "prune";
export type AsServiceUser = (command: ServiceUserCommand, version: string) => Promise<void>;

const run = promisify(execFile);

/** Unterprozess mit demselben Node und demselben updater.mjs; Eigentümer root wird abgelehnt */
export function serviceUserRunner(dataDir: string, script: string): AsServiceUser {
  return async (command, version) => {
    const { uid, gid } = await stat(dataDir);
    if (uid === 0) throw new Error(`${dataDir} gehört root; erwartet ist der Dienst-User`);
    const args = [script, command, "--data-dir", dataDir, "--version", version];
    try {
      await run(process.execPath, args, { uid, gid, env: { PATH: process.env.PATH } });
    } catch (err) {
      const stderr = (err as { stderr?: string }).stderr?.trim();
      throw new Error(`${command} als uid ${uid} fehlgeschlagen: ${stderr || errorMessage(err)}`, {
        cause: err,
      });
    }
  };
}
