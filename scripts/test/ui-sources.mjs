// Quelltexte der Oberfläche für die Prüfungen der Theme-Tokens (ADR-031)
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");

/** Alle `.ts`-Dateien unter `dir`, rekursiv */
function sources(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

export const shellSources = () => sources(join(ROOT, "packages/shell/src"));

/** Mitgelieferte Views (`addons/view-*`) */
export function viewSources() {
  const addons = join(ROOT, "addons");
  return readdirSync(addons)
    .filter((name) => name.startsWith("view-"))
    .flatMap((name) => sources(join(addons, name, "src")));
}
