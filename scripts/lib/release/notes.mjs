// Release-Hinweise für `npm run release`: Abschnitt `## Unveröffentlicht` lesen und zur Version machen
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readVersion } from "./version.mjs";

export const UNRELEASED = "## Unveröffentlicht";

/** Zeile der Überschrift `## Unveröffentlicht`; -1, wenn sie fehlt */
const headingIndex = (lines) => lines.findIndex((line) => line.trimEnd() === UNRELEASED);

/** Inhalt unter `## Unveröffentlicht` bis zur nächsten `## `; `null`, wenn die Überschrift fehlt */
export function unreleased(markdown) {
  const lines = markdown.split("\n");
  const start = headingIndex(lines);
  if (start < 0) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
}

/** `de` → `TT.MM.JJJJ` (Core), `iso` → `JJJJ-MM-TT` (Addons); Datum in lokaler Zeit */
export function formatDate(date, style) {
  const pad = (n) => String(n).padStart(2, "0");
  const [y, m, d] = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())];
  return style === "de" ? `${d}.${m}.${y}` : `${y}-${m}-${d}`;
}

/** Macht aus `## Unveröffentlicht` `## <version> (<datum>)` und legt darüber eine neue, leere an */
export function stamp(markdown, version, date, style) {
  const lines = markdown.split("\n");
  const start = headingIndex(lines);
  if (start < 0) throw new Error(`„${UNRELEASED}“ fehlt`);
  const heading = `## ${version} (${formatDate(date, style)})`;
  lines.splice(start, 1, UNRELEASED, "", heading);
  return lines.join("\n");
}

/** Addons in `<addonsDir>/addons` mit Hinweisen unter `## Unveröffentlicht` */
export function candidates(addonsDir) {
  const root = join(addonsDir, "addons");
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "RELEASES.md")))
    .map((entry) => addonInfo(join(root, entry.name), entry.name))
    .filter((addon) => addon.notes);
}

/** Id, Version und unveröffentlichte Hinweise eines Addons */
export function addonInfo(dir, id) {
  const notes = unreleased(readFileSync(join(dir, "RELEASES.md"), "utf8")) ?? "";
  return { id, dir, version: readVersion(join(dir, "voltgate-addon.json")), notes };
}
