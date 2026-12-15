// tokens.json (DTCG) → dist/tokens.css: CSS-Variablen --voltgate-*, hell und dunkel
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DARK = "voltgate.dark";

/** Flache Liste `[name, hell, dunkel?]` aus der Token-Gruppe */
export function collectTokens(group, path = []) {
  const out = [];
  for (const [key, node] of Object.entries(group)) {
    if (key.startsWith("$") || typeof node !== "object" || node === null) continue;
    if ("$value" in node)
      out.push([[...path, key].join("-"), node.$value, node.$extensions?.[DARK]]);
    else out.push(...collectTokens(node, [...path, key]));
  }
  return out;
}

function declarations(tokens, pick) {
  return tokens
    .filter((token) => pick(token) !== undefined)
    .map((token) => `  --voltgate-${token[0]}: ${pick(token)};`)
    .join("\n");
}

/** CSS mit `prefers-color-scheme` und `[data-theme]` (light/dark erzwingt das Schema) */
export function buildTokensCss(json) {
  const tokens = collectTokens(json);
  const light = declarations(tokens, (t) => t[1]);
  const dark = declarations(tokens, (t) => t[2]);
  return [
    "/* Erzeugt aus packages/ui/tokens/tokens.json – nicht von Hand ändern */",
    `:root {\n  color-scheme: light dark;\n${light}\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${indent(dark)}\n  }\n}`,
    `:root[data-theme="dark"] {\n  color-scheme: dark;\n${dark}\n}`,
    `:root[data-theme="light"] {\n  color-scheme: light;\n}`,
    "",
  ].join("\n\n");
}

function indent(text) {
  return text.replace(/^/gm, "  ");
}

async function main() {
  const root = resolve(import.meta.dirname, "..");
  const json = JSON.parse(await readFile(resolve(root, "tokens/tokens.json"), "utf8"));
  const out = resolve(root, "dist/tokens.css");
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, buildTokensCss(json));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main();
  } catch (err) {
    process.stderr.write(
      `Tokens konnten nicht gebaut werden: ${err instanceof Error ? err.message : err}\n`,
    );
    process.exit(1);
  }
}
