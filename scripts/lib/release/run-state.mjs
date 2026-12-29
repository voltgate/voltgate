// Zustand von `npm run release` unter dist/release/ (nicht im Git): nur Beschleunigung und Anzeige. Was
// veröffentlicht ist, liest `--continue` immer aus git und GitHub
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const DURATIONS_FILE = "durations.json";
const PACKAGE_TESTS_FILE = "package-tests.json";

/** JSON-Objekt aus `file`; eine fehlende oder kaputte Datei heißt „nichts bekannt“ */
function readState(file) {
  if (!existsSync(file)) return {};
  try {
    const state = JSON.parse(readFileSync(file, "utf8"));
    return typeof state === "object" && state !== null ? state : {};
  } catch (err) {
    if (err instanceof SyntaxError) return {};
    throw err;
  }
}

function writeState(file, state) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
}

/** Ist `test:package` für genau die Pakete mit diesen sha256 schon bestanden? */
export function packageTestsPassed(dir, shas) {
  const { sha256 } = readState(join(dir, PACKAGE_TESTS_FILE));
  if (!Array.isArray(sha256) || sha256.length !== shas.length) return false;
  return shas.every((sha) => sha256.includes(sha));
}

/** Vermerkt die Pakete, für die `test:package` bestanden ist */
export function markPackageTests(dir, shas) {
  writeState(join(dir, PACKAGE_TESTS_FILE), { sha256: shas });
}

/** Dauer in ms des letzten erfolgreichen Laufs je Schritt; `kind` trennt `core` und `addons` */
export function readDurations(dir, kind) {
  const entries = Object.entries(readState(join(dir, DURATIONS_FILE))[kind] ?? {});
  return Object.fromEntries(entries.filter(([, ms]) => Number.isFinite(ms) && ms > 0));
}

/** Nur nach Erfolg aufrufen, sonst schätzt der nächste Lauf zu kurz */
export function saveDuration(dir, kind, id, ms) {
  const file = join(dir, DURATIONS_FILE);
  const state = readState(file);
  writeState(file, { ...state, [kind]: { ...state[kind], [id]: ms } });
}
