// Legt dev/config.json für `npm run dev` an (Core auf Port 7090, Daten unter dev/data), falls sie fehlt.
// Einer älteren dev/config.json ohne `bundledAddonsDir` fehlt sonst der Simulator: das Feld wird ergänzt.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const configPath = resolve(root, "dev/config.json");

const DEV_CONFIG = {
  host: "127.0.0.1",
  port: 7090,
  dataDir: "data",
  logLevel: "debug",
  shellDir: "../packages/core/dist/public",
  // Mitgelieferte Addons samt Simulator (dist/addons ist der Inhalt des .deb, ohne Simulator)
  bundledAddonsDir: "../packages/core/dist/dev-addons",
};

async function addBundledAddonsDir() {
  const config = JSON.parse(await readFile(configPath, "utf8"));
  if (config.bundledAddonsDir) return;
  config.bundledAddonsDir = DEV_CONFIG.bundledAddonsDir;
  await writeFile(configPath, JSON.stringify(config, null, 2) + "\n");
  process.stdout.write(`dev/config.json: bundledAddonsDir ergänzt (${config.bundledAddonsDir})\n`);
}

try {
  if (!existsSync(configPath)) {
    await mkdir(resolve(root, "dev/data"), { recursive: true });
    await writeFile(configPath, JSON.stringify(DEV_CONFIG, null, 2) + "\n");
    process.stdout.write(`dev/config.json angelegt (Port ${DEV_CONFIG.port})\n`);
  } else {
    await addBundledAddonsDir();
  }
} catch (err) {
  process.stderr.write(`dev-seed fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`);
  process.exit(1);
}
