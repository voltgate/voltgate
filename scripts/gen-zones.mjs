// Erzeugt packages/shell/src/pages/house/zones.ts aus zone.tab der tzdata (gemeinfrei):
// je Land die Zonen mit Koordinaten, in der Reihenfolge von zone.tab (erste = Hauptzone)
// Aufruf: node scripts/gen-zones.mjs <tzdata-ordner>  (z. B. /usr/share/zoneinfo)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const TARGET = join(ROOT, "packages/shell/src/pages/house/zones.ts");

/** `+4230` bzw. `+423012` (Grad, Minuten, Sekunden) als Dezimalgrad, zwei Stellen */
function degrees(part, degreeDigits) {
  const sign = part.startsWith("-") ? -1 : 1;
  const digits = part.slice(1);
  const deg = Number(digits.slice(0, degreeDigits));
  const min = Number(digits.slice(degreeDigits, degreeDigits + 2));
  const sec = Number(digits.slice(degreeDigits + 2) || "0");
  return (sign * Math.round((deg + min / 60 + sec / 3600) * 100)) / 100;
}

/** Koordinaten aus zone.tab (`+4230+00131`) als [Breite, Länge] */
export function parseCoordinates(text) {
  const match = /^([+-]\d{4}(?:\d{2})?)([+-]\d{5}(?:\d{2})?)$/.exec(text);
  if (!match) throw new Error(`Koordinaten unbekannt: ${text}`);
  return [degrees(match[1], 2), degrees(match[2], 3)];
}

/** zone.tab → {land: [[lat, lon, zone], …]}, Länder in Kleinbuchstaben */
export function parseZoneTab(text) {
  const zones = {};
  for (const line of text.split("\n")) {
    if (line.startsWith("#") || line.trim() === "") continue;
    const [country, coordinates, zone] = line.split("\t");
    const key = country.toLowerCase();
    (zones[key] ??= []).push([...parseCoordinates(coordinates), zone]);
  }
  return zones;
}

/** Version aus `+VERSION` bzw. der ersten Zeile von `tzdata.zi` (`# version 2026f`) */
function tzdataVersion(dir) {
  const plain = join(dir, "+VERSION");
  if (existsSync(plain)) return readFileSync(plain, "utf8").trim();
  const zi = join(dir, "tzdata.zi");
  if (!existsSync(zi)) return "unbekannt";
  return /^# version (\S+)/.exec(readFileSync(zi, "utf8"))?.[1] ?? "unbekannt";
}

export function renderZones(zones, version) {
  const body = Object.entries(zones)
    .map(([country, list]) => `  ${country}: ${JSON.stringify(list)},`)
    .join("\n");
  return [
    `// Generiert von scripts/gen-zones.mjs aus zone.tab der tzdata ${version} (IANA, gemeinfrei).`,
    "// Nicht von Hand ändern. Je Land [Breite, Länge, Zone], die erste ist die Hauptzone.",
    "export const ZONES: Record<string, [number, number, string][]> = {",
    body,
    "};",
    "",
  ].join("\n");
}

function main(dir) {
  if (!dir) throw new Error("Aufruf: node scripts/gen-zones.mjs <tzdata-ordner>");
  const zones = parseZoneTab(readFileSync(join(dir, "zone.tab"), "utf8"));
  writeFileSync(TARGET, renderZones(zones, tzdataVersion(dir)));
  execFileSync("npx", ["prettier", "--write", TARGET], { cwd: ROOT, stdio: "inherit" });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv[2]);
