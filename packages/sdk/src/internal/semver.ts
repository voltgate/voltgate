// Versionen und Versionsbereiche nach semver 2.0.0 (ohne Build-Metadaten), Bereiche wie npm

/** x.y.z mit optionaler Vorabversion, z. B. `1.0.0-beta.7` */
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

interface Version {
  core: [number, number, number];
  pre: string[];
}

type Operator = "<" | "<=" | ">" | ">=" | "=";

interface Comparator {
  op: Operator;
  version: Version;
}

/** <0: a älter, 0: gleich, >0: a neuer; Eingaben erfüllen VERSION_PATTERN */
export function compareVersions(a: string, b: string): number {
  return compareParsed(parseVersion(a), parseVersion(b));
}

/** Prüft, ob `version` im Bereich liegt (`^`, `~`, `>=`, `<`, `>`, `<=`, `=`, `*`, `||`, Leerzeichen = und) */
export function satisfies(version: string, range: string): boolean {
  if (!VERSION_PATTERN.test(version)) return false;
  const parsed = parseVersion(version);
  return parseRange(range).some((set) => satisfiesSet(parsed, set));
}

/** Prüft die Syntax eines Bereichs */
export function isValidRange(range: string): boolean {
  try {
    parseRange(range);
    return true;
  } catch {
    return false;
  }
}

function parseVersion(version: string): Version {
  const dash = version.indexOf("-");
  const core = dash === -1 ? version : version.slice(0, dash);
  const pre = dash === -1 ? [] : version.slice(dash + 1).split(".");
  const [major, minor, patch] = core.split(".").map(Number);
  return { core: [major, minor, patch], pre };
}

function compareParsed(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const diff = a.core[i] - b.core[i];
    if (diff !== 0) return Math.sign(diff);
  }
  return comparePrerelease(a.pre, b.pre);
}

/** Ohne Vorabversion ist neuer; sonst Bezeichner für Bezeichner, ein kürzerer Satz ist kleiner */
function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return Math.sign(b.length - a.length);
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const diff = compareIdentifier(a[i], b[i]);
    if (diff !== 0) return diff;
  }
  return Math.sign(a.length - b.length);
}

/** Numerische Bezeichner numerisch und vor alphanumerischen, sonst lexikalisch (ASCII) */
function compareIdentifier(a: string, b: string): number {
  const numA = /^\d+$/.test(a);
  const numB = /^\d+$/.test(b);
  if (numA && numB) return Math.sign(Number(a) - Number(b));
  if (numA !== numB) return numA ? -1 : 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Eine Vorabversion erfüllt einen Satz nur, wenn ein Vergleich darin dieselbe Kernversion
 * mit Vorabversion nennt (Regel von npm: `^1.0.0-beta` erlaubt `1.0.0-beta.7`, nicht `1.1.0-beta.1`)
 */
function satisfiesSet(version: Version, set: Comparator[]): boolean {
  if (!set.every((c) => test(version, c))) return false;
  if (version.pre.length === 0) return true;
  return set.some((c) => c.version.pre.length > 0 && sameCore(c.version, version));
}

function sameCore(a: Version, b: Version): boolean {
  return a.core.every((part, i) => part === b.core[i]);
}

function test(version: Version, { op, version: bound }: Comparator): boolean {
  const cmp = compareParsed(version, bound);
  if (op === "<") return cmp < 0;
  if (op === "<=") return cmp <= 0;
  if (op === ">") return cmp > 0;
  if (op === ">=") return cmp >= 0;
  return cmp === 0;
}

function parseRange(range: string): Comparator[][] {
  const sets = range.split("||").map((set) => set.trim());
  return sets.map((set) => {
    const parts = set === "" ? ["*"] : set.split(/\s+/);
    return parts.flatMap(parseComparator);
  });
}

const COMPARATOR =
  /^(\^|~|>=|<=|>|<|=)?(\*|x|\d+)(?:\.(\*|x|\d+))?(?:\.(\*|x|\d+))?(?:-([0-9A-Za-z.-]+))?$/;

interface PartialVersion {
  parts: (number | undefined)[];
  pre: string[];
}

function parseComparator(text: string): Comparator[] {
  const match = COMPARATOR.exec(text);
  if (!match) throw new Error(`Ungültiger Versionsbereich: ${text}`);
  const parts = [match[2], match[3], match[4]].map((p) =>
    p === undefined || p === "*" || p === "x" ? undefined : Number(p),
  );
  const partial: PartialVersion = { parts, pre: match[5] ? match[5].split(".") : [] };
  return desugar(match[1] ?? "", partial);
}

function desugar(op: string, partial: PartialVersion): Comparator[] {
  if (partial.parts[0] === undefined) return [{ op: ">=", version: v(0, 0, 0) }];
  if (op === "^") return caret(partial);
  if (op === "~") return tilde(partial);
  if (op === "" || op === "=") return xRange(partial);
  return [{ op: op as Operator, version: fill(partial) }];
}

function v(major: number, minor: number, patch: number, pre: string[] = []): Version {
  return { core: [major, minor, patch], pre };
}

function fill({ parts, pre }: PartialVersion): Version {
  return v(parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, pre);
}

/** Obere Grenze `<x.y.z-0`: schließt auch Vorabversionen der nächsten Stufe aus */
function below(major: number, minor: number, patch: number): Comparator {
  return { op: "<", version: v(major, minor, patch, ["0"]) };
}

function caret(partial: PartialVersion): Comparator[] {
  const [major, minor, patch] = partial.parts as [number, number?, number?];
  const lower: Comparator = { op: ">=", version: fill(partial) };
  if (major > 0 || minor === undefined) return [lower, below(major + 1, 0, 0)];
  if (minor > 0 || patch === undefined) return [lower, below(0, minor + 1, 0)];
  return [lower, below(0, 0, patch + 1)];
}

function tilde(partial: PartialVersion): Comparator[] {
  const [major, minor] = partial.parts as [number, number?];
  const lower: Comparator = { op: ">=", version: fill(partial) };
  if (minor === undefined) return [lower, below(major + 1, 0, 0)];
  return [lower, below(major, minor + 1, 0)];
}

function xRange(partial: PartialVersion): Comparator[] {
  const [major, minor, patch] = partial.parts as [number, number?, number?];
  if (patch !== undefined) return [{ op: "=", version: fill(partial) }];
  const lower: Comparator = { op: ">=", version: fill(partial) };
  if (minor === undefined) return [lower, below(major + 1, 0, 0)];
  return [lower, below(major, minor + 1, 0)];
}
