// Versionen für `npm run release`: anheben, in Paketdateien setzen, übrige feste Stellen finden
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ExecError } from "./exec.mjs";
import { git } from "./git.mjs";

export const LEVELS = ["patch", "minor", "major"];
/**
 * Dateien, in denen die alte Core-Version bleiben darf: Historie (`RELEASES.md`, Notizen in den
 * ADRs wie „Stand X.Y.Z“) bzw. von npm erzeugt
 * (dort kann auch ein fremdes Paket zufällig diese Version haben)
 */
export const LEFTOVER_ALLOWED = ["RELEASES.md", "ADR.md", "package-lock.json", "sbom.json"];
/**
 * Ordner, in denen Versionen Testdaten sind (die Tests von `release` selbst): Dort stehen feste Versionen
 * wie `1.4.2` mit Absicht, sie hängen nicht an der Core-Version
 */
export const LEFTOVER_ALLOWED_DIRS = ["scripts/test/release/"];

/** `1.4.2` + `minor` → `1.5.0`; nur `X.Y.Z` ohne Vorabversion */
export function bump(version, level) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Version ${version} ist nicht X.Y.Z`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (level === "major") return `${major + 1}.0.0`;
  if (level === "minor") return `${major}.${minor + 1}.0`;
  if (level === "patch") return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Stufe ${level} ist nicht ${LEVELS.join(", ")}`);
}

export const readVersion = (file) => JSON.parse(readFileSync(file, "utf8")).version;

/** Root-`package.json` und `packages/*\/package.json` des Core-Repos */
export function corePackageFiles(root) {
  const dirs = readdirSync(join(root, "packages"), { withFileTypes: true }).filter((d) =>
    d.isDirectory(),
  );
  const files = dirs.map((d) => join(root, "packages", d.name, "package.json")).filter(existsSync);
  return [join(root, "package.json"), ...files];
}

/** Ersetzt `"version": "<from>"` und Bereiche `"@voltgate/…": "^<from>"`; Format bleibt erhalten */
export function replaceVersion(text, from, to) {
  const esc = from.replaceAll(".", "\\.");
  return text
    .replace(new RegExp(`("version": )"${esc}"`), `$1"${to}"`)
    .replace(new RegExp(`("@voltgate/[a-z-]+": )"\\^${esc}"`, "g"), `$1"^${to}"`);
}

/** Setzt die Core-Version in allen Paketdateien und erneuert den Lock */
export async function setCoreVersion(exec, root, from, to) {
  for (const file of corePackageFiles(root))
    writeFileSync(file, replaceVersion(readFileSync(file, "utf8"), from, to));
  await updateLock(exec, root);
}

/** Erneuert `package-lock.json`, ohne etwas zu installieren */
export async function updateLock(exec, dir) {
  await exec.run("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund"], {
    cwd: dir,
  });
}

/** Setzt die Version eines Addons in `package.json` und `voltgate-addon.json` */
export function setAddonVersion(dir, from, to) {
  for (const name of ["package.json", "voltgate-addon.json"]) {
    const file = join(dir, name);
    const text = readFileSync(file, "utf8");
    const next = replaceVersion(text, from, to);
    if (next === text) throw new Error(`${file}: Version ${from} nicht gefunden`);
    writeFileSync(file, next);
  }
}

/** `0.1.0` trifft weder `10.1.0` noch `0.1.0-beta.1` noch `0.1.0.1` */
export function versionPattern(version) {
  return new RegExp(`(?<![\\d.])${version.replaceAll(".", "\\.")}(?![\\d.-])`);
}

/** Stellen `datei:zeile: text`, an denen die alte Version außerhalb der Ausnahmen noch steht */
export function leftovers(exec, root, version) {
  const pattern = versionPattern(version);
  return grepLines(exec, root, version).filter((line) => {
    const [file, , ...text] = line.split(":");
    return !leftoverAllowed(file) && pattern.test(text.join(":"));
  });
}

function leftoverAllowed(file) {
  const named = LEFTOVER_ALLOWED.some((name) => file === name || file.endsWith(`/${name}`));
  return named || LEFTOVER_ALLOWED_DIRS.some((dir) => file.startsWith(dir));
}

/** `git grep -nF`; Exit-Code 1 heißt „kein Treffer“ */
function grepLines(exec, root, text) {
  try {
    return git(exec, root, ["grep", "-nF", text]).split("\n").filter(Boolean);
  } catch (err) {
    if (err instanceof ExecError && err.status === 1) return [];
    throw err;
  }
}

/** `["lg-ess:minor", "tibber:patch"]` → `[{id, level}]`; prüft Id, Stufe und Doppelte */
export function parseAddonArgs(args, known) {
  const seen = new Set();
  return args.map((arg) => {
    const [id, level, ...rest] = arg.split(":");
    if (rest.length || !LEVELS.includes(level)) {
      throw new Error(`${arg}: erwartet <id>:<${LEVELS.join("|")}>`);
    }
    if (!known.includes(id)) throw new Error(`${id}: kein Addon (bekannt: ${known.join(", ")})`);
    if (seen.has(id)) throw new Error(`${id}: doppelt angegeben`);
    seen.add(id);
    return { id, level };
  });
}
