// `sbom.json` (CycloneDX) aus dem Lock: `npm sbom` gehört zu npm, das Release lädt dafür nichts nach
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const SBOM_FILE = "sbom.json";
// Nur der Lock zählt: gleiche Liste auf jedem Rechner, mit den Paketen aller Plattformen
const SBOM_ARGS = ["sbom", "--sbom-format", "cyclonedx", "--package-lock-only"];

/** Schreibt `sbom.json` für die Version, die schon in `package.json` und Lock steht */
export function writeSbom(exec, root, version) {
  const text = exec.capture("npm", SBOM_ARGS, { cwd: root });
  const found = sbomVersion(text);
  if (found !== version) {
    throw new Error(`npm sbom: Version ${found ?? "fehlt"} statt ${version}`);
  }
  writeFileSync(join(root, SBOM_FILE), `${text}\n`);
}

function sbomVersion(text) {
  try {
    return JSON.parse(text).metadata?.component?.version;
  } catch (cause) {
    throw new Error("npm sbom: Ausgabe ist kein JSON", { cause });
  }
}
