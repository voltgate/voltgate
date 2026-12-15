// Laufzeit für `voltgate-addon dev`: Core, Shell, @voltgate/ui, Simulator und Standard-Views unter runtime/
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Ordner des Pakets @voltgate/cli (aus dist/ wie aus src/) */
export function cliPackageDir(from = dirname(fileURLToPath(import.meta.url))): string {
  for (let dir = from; dir !== dirname(dir); dir = dirname(dir)) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg) && readName(pkg) === "@voltgate/cli") return dir;
  }
  throw new Error(`@voltgate/cli package.json not found above ${from}`);
}

function readName(path: string): unknown {
  return (JSON.parse(readFileSync(path, "utf8")) as { name?: unknown }).name;
}

/** `runtime/main.mjs` des Pakets; fehlt es, sagt die Meldung, wie es entsteht */
export function runtimeMain(): string {
  const main = join(cliPackageDir(), "runtime", "main.mjs");
  if (!existsSync(main)) {
    throw new Error(`${main} missing (in the voltgate repository: npm run build)`);
  }
  return main;
}
