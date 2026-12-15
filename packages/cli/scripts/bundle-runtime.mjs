// Laufzeit für `voltgate-addon dev` und `startVoltgateWithAddon`: gebauter Core (main.mjs) mit Shell
// (public/), geteilten Modulen (vendor/), Simulator und Standard-Views nach packages/cli/runtime/.
// Voraussetzung: `npm run build -w @voltgate/core`.
import { existsSync } from "node:fs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const here = import.meta.dirname;
const root = resolve(here, "../../..");
const coreDist = resolve(root, "packages/core/dist");
const target = resolve(here, "../runtime");

const VIEWS = ["view-overview", "view-consumers", "view-site", "view-history"];
const ADDONS = ["simulator", ...VIEWS];
/** Lizenz des Cores und Hinweise zu den gebündelten Fremdpaketen */
const LEGAL = ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"];

async function copyCore() {
  for (const name of ["main.mjs", "public", "vendor"]) {
    await cp(resolve(coreDist, name), resolve(target, name), { recursive: true });
  }
  for (const name of LEGAL) await cp(resolve(root, name), resolve(target, name));
}

/** Simulator inaktiv (startet mit dem ersten Gerät), Views aktiv */
async function copyAddons() {
  await mkdir(resolve(target, "addons"), { recursive: true });
  for (const id of ADDONS) {
    await cp(resolve(coreDist, "addons", id), resolve(target, "addons", id), { recursive: true });
  }
  const bundled = `${JSON.stringify({ enabled: VIEWS })}\n`;
  await writeFile(resolve(target, "addons/bundled.json"), bundled);
}

try {
  if (!existsSync(resolve(coreDist, "main.mjs"))) {
    throw new Error(`${coreDist}/main.mjs fehlt, zuerst npm run build -w @voltgate/core`);
  }
  await rm(target, { recursive: true, force: true });
  await copyCore();
  await copyAddons();
} catch (err) {
  process.stderr.write(
    `Laufzeit der CLI nicht gebündelt: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exit(1);
}
