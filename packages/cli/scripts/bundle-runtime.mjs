// Laufzeit für `voltgate-addon dev` und `startVoltgateWithAddon`: gebauter Core (main.mjs) mit Shell
// (public/), geteilten Modulen (vendor/) und den Addons aus dist/dev-addons (wie im .deb: Views aktiv,
// Strategien inaktiv; dazu der Simulator, inaktiv) nach packages/cli/runtime/.
// Voraussetzung: `npm run build -w @voltgate/core`.
import { existsSync } from "node:fs";
import { cp, rm } from "node:fs/promises";
import { resolve } from "node:path";

const here = import.meta.dirname;
const root = resolve(here, "../../..");
const coreDist = resolve(root, "packages/core/dist");
const target = resolve(here, "../runtime");

/** Lizenz des Cores und Hinweise zu den gebündelten Fremdpaketen */
const LEGAL = ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"];

async function copyCore() {
  for (const name of ["main.mjs", "public", "vendor"]) {
    await cp(resolve(coreDist, name), resolve(target, name), { recursive: true });
  }
  for (const name of LEGAL) await cp(resolve(root, name), resolve(target, name));
}

/** Liste und Zustand (`bundled.json`) legt packages/core/build.mjs fest */
async function copyAddons() {
  await cp(resolve(coreDist, "dev-addons"), resolve(target, "addons"), { recursive: true });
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
