// `voltgate-addon dev`: Dev-Sitzung starten, Quellen beobachten, bei Änderungen neu bauen und installieren
import { existsSync, watch, type FSWatcher } from "node:fs";
import { errorMessage } from "@voltgate/sdk/internal";
import { join } from "node:path";
import { readManifest } from "./build.js";
import type { CliArgs } from "./cli.js";
import { startDev, type DevSession } from "./dev/session.js";

/** Beobachtete Pfade relativ zum Addon-Ordner */
const WATCHED = ["src", "i18n", "voltgate-addon.json"];
const DEBOUNCE_MS = 200;

/** Läuft bis SIGINT/SIGTERM; liefert dann die Abschlusszeile */
export async function runDev(args: CliArgs, print: (line: string) => void): Promise<string> {
  const { id } = await readManifest(args.dir);
  const session = await startDev({ ...args, onLine: (line) => forwardLine(id, line, print) });
  print(`voltgate dev: ${session.url} (${session.login} / ${session.password})`);
  print(`${session.manifest.id} ${session.version} installed, watching ${WATCHED.join(", ")}`);
  const watchers = watchSources(args.dir, () => reload(session, print));
  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  watchers.forEach((watcher) => watcher.close());
  await session.stop();
  return "voltgate dev stopped";
}

/** Logzeilen des eigenen Addons sowie Fehler des Cores */
function forwardLine(id: string, line: string, print: (line: string) => void): void {
  if (line.includes(` addon=${id}`) || line.includes("level=error")) print(line);
}

async function reload(session: DevSession, print: (line: string) => void): Promise<void> {
  try {
    print(`reloaded ${session.manifest.id} ${await session.reload()}`);
  } catch (err) {
    // Build- oder Installationsfehler: melden und weiter beobachten
    print(`reload failed: ${errorMessage(err)}`);
  }
}

/** Ein Rebuild pro Schub von Änderungen (Editoren schreiben oft mehrfach), nacheinander */
function watchSources(dir: string, onChange: () => Promise<void>): FSWatcher[] {
  let timer: NodeJS.Timeout | undefined;
  let running = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void (running = running.then(onChange)), DEBOUNCE_MS);
  };
  const paths = WATCHED.map((path) => join(dir, path)).filter((path) => existsSync(path));
  return paths.map((path) => watch(path, { recursive: true }, schedule));
}
