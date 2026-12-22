// Baut die Addon-Fixtures einmal vor allen Core-Tests: hello-worker (über die CLI) und den Test-Sidecar.
// globalSetup löst die Exportbedingung `source` nicht auf; deshalb wird die CLI hier mit esbuild
// gebündelt (wie `npm run build -w @voltgate/cli`) und als eigener Prozess aufgerufen.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../../..");

async function bundle(entry: string, outfile: string, external: string[] = []): Promise<void> {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    conditions: ["source"],
    external,
    banner: { js: "#!/usr/bin/env node" },
    logLevel: "warning",
  });
  await chmod(outfile, 0o755);
}

/** Baut `hello-worker` (dist), den Simulator und `strategy-battery` als mitgelieferte Addons (inaktiv) */
async function buildAddons(): Promise<void> {
  const cli = join(root, "node_modules/.cache/voltgate-test/voltgate-addon.mjs");
  await bundle(join(root, "packages/cli/src/main.ts"), cli, ["esbuild", "fflate", "yaml"]);
  execFileSync(process.execPath, [cli, "build", join(root, "addons/hello-worker")], { cwd: root });
  const bundled = join(root, "node_modules/.cache/voltgate-test/bundled");
  await rm(bundled, { recursive: true, force: true });
  for (const id of ["simulator", "strategy-battery"]) {
    const args = [cli, "build", join(root, "addons", id), "--out", join(bundled, id)];
    execFileSync(process.execPath, args, { cwd: root });
  }
  await writeFile(join(bundled, "bundled.json"), JSON.stringify({ enabled: [] }));
}

async function buildSidecar(): Promise<void> {
  const dir = resolve(here, "fixtures/sidecar");
  const out = join(dir, "dist");
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, "bin"), { recursive: true });
  await bundle(join(dir, "src/sidecar.ts"), join(out, "bin/sidecar.mjs"));
  await cp(join(dir, "voltgate-addon.json"), join(out, "voltgate-addon.json"));
  await cp(join(dir, "i18n"), join(out, "i18n"), { recursive: true });
}

export default async function setup(): Promise<void> {
  await buildAddons();
  await buildSidecar();
}
