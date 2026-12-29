#!/usr/bin/env node
// Release in einem Befehl, für Core-Repo, ../voltgate-addons und ../voltgate-catalog (→ ADR-026):
//   npm run release -- core <patch|minor|major> [--continue] [--dry-run] [--yes] [--skip-e2e]
//                         [--package-tests] [--no-vendor]
//   npm run release -- addons <id>:<patch|minor|major> … [--continue] [--dry-run] [--yes] [--skip-e2e]
//                         [--no-wait]
// Gemeinsam: [--addons-dir ../voltgate-addons] [--catalog-dir ../voltgate-catalog]
// Eine Checkliste zeigt alle Schritte, die Ausgaben stehen unter dist/release/. Vor der einen Rückfrage geht
// nichts nach außen, außer bei `core` die .deb als Entwurf eines GitHub-Releases; dessen Passwort für den
// Release-Schlüssel kommt direkt nach der Rückfrage. `core` wartet nicht auf die Freigabe des Katalogs.
// Braucht den Build von @voltgate/sdk (`npm run build`).
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createExec } from "./lib/release/exec.mjs";
import { askTerminal } from "./lib/release/prompt.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const USAGE =
  "npm run release -- core <patch|minor|major> [Optionen] | addons <id>:<stufe> … [--no-wait] [Optionen]";

const OPTIONS = {
  continue: { type: "boolean", default: false },
  "dry-run": { type: "boolean", default: false },
  yes: { type: "boolean", default: false },
  "skip-e2e": { type: "boolean", default: false },
  "package-tests": { type: "boolean", default: false },
  vendor: { type: "boolean", default: true },
  wait: { type: "boolean", default: true },
  "addons-dir": { type: "string", default: resolve(ROOT, "../voltgate-addons") },
  "catalog-dir": { type: "string", default: resolve(ROOT, "../voltgate-catalog") },
};

/** Befehl und Optionen aus der Kommandozeile */
function parse(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    allowNegative: true,
  });
  const [command, ...rest] = positionals;
  if (command !== "core" && command !== "addons") throw new Error(`Aufruf: ${USAGE}`);
  return { command, rest, options: toOptions(values) };
}

function toOptions(values) {
  return {
    root: ROOT,
    continue: values.continue,
    dryRun: values["dry-run"],
    yes: values.yes,
    skipE2e: values["skip-e2e"],
    packageTests: values["package-tests"],
    vendor: values.vendor,
    wait: values.wait,
    addonsDir: resolve(values["addons-dir"]),
    catalogDir: resolve(values["catalog-dir"]),
  };
}

/** Echte Abhängigkeiten; Tests übergeben eigene */
async function realDeps() {
  const { OFFICIAL_CATALOG_KEY, OFFICIAL_RELEASE_KEY } = await import("@voltgate/sdk/internal");
  return {
    exec: createExec(),
    fetch: globalThis.fetch,
    ask: askTerminal,
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    now: () => Date.now(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (line) => process.stdout.write(`${line}\n`),
    out: process.stdout,
    platform: process.platform,
    env: process.env,
    keys: { release: OFFICIAL_RELEASE_KEY, catalog: OFFICIAL_CATALOG_KEY },
  };
}

/** Core-Ablauf bzw. Addon-Ablauf; Module erst hier laden, sie brauchen den Build von @voltgate/sdk */
async function main(argv) {
  const { command, rest, options } = parse(argv);
  const deps = await realDeps();
  if (command === "core") {
    const { runCoreRelease } = await import("./lib/release/core.mjs");
    if (!options.continue && rest.length !== 1) throw new Error(`Aufruf: ${USAGE}`);
    return runCoreRelease({ ...options, level: rest[0] }, deps);
  }
  const { runAddonsRelease } = await import("./lib/release/addons.mjs");
  return runAddonsRelease({ ...options, addons: rest }, deps);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  const missingBuild = err?.code === "ERR_MODULE_NOT_FOUND" && /@voltgate\/sdk/.test(err.message);
  const message = missingBuild ? "@voltgate/sdk ist nicht gebaut (npm run build)" : err.message;
  process.stderr.write(`release fehlgeschlagen: ${message}\n`);
  process.exitCode = 1;
}
