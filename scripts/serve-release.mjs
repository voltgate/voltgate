// Lokaler Release-Server (Update-Quelle bis zu den GitHub-Releases): liefert dist/releases aus,
//   /<version>/<datei>  → dist/releases/<version>/<datei>
//   /latest/<datei>     → höchste Version
// In /etc/voltgate/config.json: "releaseUrl": "http://<host>:<port>/latest"
// Aufruf: node scripts/serve-release.mjs [--port 8090] [--dir dist/releases]
// Ohne Abhängigkeiten, damit es auch mit /opt/voltgate/node/bin/node im Test-Container läuft.
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const NAME = /^[\w.~+-]+$/;
/** Ordner einer Version (semver, ohne `v`); schließt `.` und `..` aus */
const VERSION = /^\d+\.\d+\.\d+(?:[-+][\w.+-]*)?$/;

/** Vergleicht semver ohne Build-Metadaten; Vorabversionen sortieren vor der Version */
export function compareSemver(a, b) {
  const [coreA, preA] = a.split("-", 2);
  const [coreB, preB] = b.split("-", 2);
  const diff = coreA.split(".").map((part, i) => Number(part) - Number(coreB.split(".")[i]));
  const first = diff.find((d) => d !== 0);
  if (first !== undefined) return first;
  if (preA === preB) return 0;
  if (preA === undefined) return 1;
  if (preB === undefined) return -1;
  return preA.localeCompare(preB, "en", { numeric: true });
}

export function latestVersion(dir) {
  const versions = readdirSync(dir).filter(
    (name) => VERSION.test(name) && statSync(join(dir, name)).isDirectory(),
  );
  return versions.sort(compareSemver).at(-1) ?? null;
}

/** Pfad der Datei zu `/<version>/<name>` bzw. `/latest/<name>`; null, wenn es sie nicht gibt */
export function resolveFile(dir, urlPath) {
  const [, folder, name, ...rest] = urlPath.split("/");
  if (!folder || !name || rest.length > 0 || !NAME.test(name) || name.startsWith(".")) return null;
  const version = folder === "latest" ? latestVersion(dir) : folder;
  if (!version || !VERSION.test(version)) return null;
  const file = join(dir, version, name);
  return existsSync(file) ? file : null;
}

/** `log` erhält eine Zeile je Anfrage (Standard: stdout) */
export function createReleaseServer(dir, log = (line) => process.stdout.write(`${line}\n`)) {
  return createServer((req, res) => {
    const file =
      req.method === "GET" ? resolveFile(dir, new URL(req.url, "http://x").pathname) : null;
    log(`${req.method} ${req.url} ${file ? 200 : 404}`);
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found\n");
      return;
    }
    res.writeHead(200, { "content-length": statSync(file).size });
    createReadStream(file).pipe(res);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: { port: { type: "string", default: "8090" }, dir: { type: "string" } },
  });
  const dir = resolve(values.dir ?? join(import.meta.dirname, "../dist/releases"));
  createReleaseServer(dir).listen(Number(values.port), () => {
    process.stdout.write(`Releases aus ${dir} unter http://0.0.0.0:${values.port}/latest\n`);
  });
}
