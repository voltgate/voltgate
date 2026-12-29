// Einstieg updater.mjs. Ohne Befehl: als root von voltgate-update.service gestartet (Path-Unit), liest die
// Anforderung unter UPDATE_REQUEST_DIR und schreibt den Status nach $STATE_DIRECTORY.
// `snapshot|restore|prune --data-dir d --version v`: Unterbefehle als Dienst-User (service-user.ts).
import {
  UPDATE_REQUEST_DIR,
  UPDATE_REQUEST_FILE,
  UPDATE_STATE_DIR,
  errorMessage,
} from "@voltgate/sdk/internal";
import { chmod, copyFile, mkdir, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_CONFIG_PATH, loadUpdaterConfig } from "./config.js";
import { systemTools } from "./dpkg.js";
import { createUpdaterLogger } from "./log.js";
import { runUpdate } from "./run.js";
import { serviceUserRunner } from "./service-user.js";
import { pruneSnapshots, restoreDatabases, snapshotDatabases } from "./snapshot.js";

const OPTIONS = {
  config: { type: "string" },
  "data-dir": { type: "string" },
  version: { type: "string" },
} as const;

/** Exit-Code: 0 installiert oder nichts zu tun, 1 Fehler oder Rollback */
async function main(argv: string[]): Promise<number> {
  const logger = createUpdaterLogger();
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
    });
    const command = positionals[0];
    if (command === undefined) return (await update(values.config)) ? 0 : 1;
    const dataDir = required(values["data-dir"], "--data-dir");
    const version = required(values.version, "--version");
    await serviceUserCommand(command, dataDir, version);
    return 0;
  } catch (err) {
    logger.error("updater failed", { error: errorMessage(err) });
    return 1;
  }
}

async function update(configPath = DEFAULT_CONFIG_PATH): Promise<boolean> {
  const config = await loadUpdaterConfig(configPath);
  const stateDir = process.env.STATE_DIRECTORY ?? UPDATE_STATE_DIR;
  const script = await stageUpdater(process.argv[1], stateDir);
  return runUpdate({
    config,
    stateDir,
    requestFile: join(UPDATE_REQUEST_DIR, UPDATE_REQUEST_FILE),
    tmpDir: tmpdir(),
    logger: createUpdaterLogger(),
    system: systemTools,
    asServiceUser: serviceUserRunner(config.dataDir, script),
  });
}

/**
 * Kopie von updater.mjs im Zustandsverzeichnis (root, lesbar für voltgate): Snapshot und Restore laufen mit
 * diesem Stand, auch wenn apt das Paket inzwischen durch eine kaputte Version ersetzt hat
 */
async function stageUpdater(source: string, stateDir: string): Promise<string> {
  const target = join(stateDir, "updater.mjs");
  await mkdir(stateDir, { recursive: true, mode: 0o755 });
  await copyFile(source, `${target}.tmp`);
  await chmod(`${target}.tmp`, 0o644);
  await rename(`${target}.tmp`, target);
  return target;
}

async function serviceUserCommand(
  command: string,
  dataDir: string,
  version: string,
): Promise<void> {
  if (command === "snapshot") return snapshotDatabases(dataDir, version);
  if (command === "restore") return restoreDatabases(dataDir, version);
  if (command === "prune") return void (await pruneSnapshots(dataDir, version));
  throw new Error(`unknown command ${command}`);
}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
