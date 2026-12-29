// ADR-031: Seiten, Views und die gemeinsamen Stile der Shell setzen Abstände (`gap`, `margin`, `padding`)
// nur über Theme-Tokens (var(--voltgate-space-…), var(--voltgate-layout-…))
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, shellSources, viewSources } from "./ui-sources.mjs";

/** Deklaration bis `;`, `}` oder Ende des Attributs, auch über mehrere Zeilen und mit `${…}` */
const DECLARATION =
  /(?<![\w-])(?:(?:row-|column-)?gap|(?:margin|padding)(?:-[a-z]+)*)\s*:(?:\$\{[^}]*\}|[^;{}"`])*/g;
const CALC = /calc\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g;
/** Zahl mit `px` außer 0, auch als `${…}px` */
const FIXED = /(?:\d*\.?\d+|\$\{[^}]*\})px/g;

/** Rahmen-Elemente (Seitenleiste, mobile Reiter, Benutzerblock) dürfen feste Werte haben */
const FRAME = join(ROOT, "packages/shell/src/shell/");

const ALLOWED = [
  {
    file: "packages/shell/src/pages/house/location-map.ts",
    text: "margin: -32px 0 0 -16px",
    reason: "Versatz der Nadel: Ihre Spitze steht auf dem Punkt",
  },
  {
    file: "packages/shell/src/pages/house/electric.ts",
    text: "padding-left: ${row.depth * INDENT}px",
    reason: "Geometrie des Baums, an ihr hängen die Verbindungslinien",
  },
];

/** `calc(…)` zählt nur mit einem Token darin als erlaubt */
function isFixed(declaration) {
  const rest = declaration.replace(CALC, (calc) => (calc.includes("var(--voltgate-") ? "" : calc));
  return (rest.match(FIXED) ?? []).some((value) => Number.parseFloat(value) !== 0);
}

/** Feste Abstände in `text` mit ihrer Zeile */
function spacingHits(text) {
  return [...text.matchAll(DECLARATION)]
    .filter(([declaration]) => isFixed(declaration))
    .map((match) => ({
      line: text.slice(0, match.index).split("\n").length,
      text: match[0].replace(/\s+/g, " ").trim(),
    }));
}

const files = [...shellSources().filter((file) => !file.startsWith(FRAME)), ...viewSources()];
const hits = files.flatMap((path) =>
  spacingHits(readFileSync(path, "utf8")).map((hit) => ({ file: relative(ROOT, path), ...hit })),
);
const same = (hit) => (entry) => entry.file === hit.file && entry.text === hit.text;

describe("feste Abstände", () => {
  it.each([
    "gap: 10px;",
    "row-gap: 3px;",
    "margin: 0 -8px;",
    "margin-top: 1.5px;",
    "padding-inline-start: 6px }",
    "padding: var(--voltgate-space-1) 0 0 26px;",
    "padding:\n    var(--voltgate-space-1)\n    12px;",
    "margin: calc(4px + 1em);",
    'style="padding-left: ${depth * 4}px"',
  ])("erkennt %j", (text) => {
    expect(spacingHits(text)).toHaveLength(1);
  });

  it.each([
    "width: 26px;",
    "border: 1px solid;",
    "gap: 0; margin: 0px auto;",
    "gap: var(--voltgate-space-2); width: 3px;",
    "padding-left: calc(18px + 3 * var(--voltgate-space-2));",
    "margin: calc(-1 * var(--voltgate-space-1)) 0;",
    "--row-gap: 4px;",
    "@media (max-width: 899px) { .a { margin: 0; } }",
  ])("lässt %j zu", (text) => {
    expect(spacingHits(text)).toEqual([]);
  });

  it("gibt es nicht in Seiten, Views und gemeinsamen Stilen", () => {
    expect(files.length).toBeGreaterThan(10);
    const found = hits.filter((hit) => !ALLOWED.some(same(hit)));
    expect(found.map((hit) => `${hit.file}:${hit.line}: ${hit.text}`)).toEqual([]);
  });

  it("die Ausnahmen gibt es noch", () => {
    expect(ALLOWED.filter((entry) => !hits.some(same(entry)))).toEqual([]);
  });
});
