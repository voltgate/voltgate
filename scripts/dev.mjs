// `npm run dev`: baut Tokens, CLI und Core (samt mitgelieferter Addons), startet den Core (Port 7090) und den Vite-Dev-Server der Shell
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "..");

function buildOnce() {
  const run = (workspace) =>
    execFileSync("npm", ["run", "build", "-w", workspace], { cwd: root, stdio: "inherit" });
  run("@voltgate/ui");
  run("@voltgate/cli");
  run("@voltgate/core");
}

function startCore() {
  const main = resolve(root, "packages/core/dist/main.mjs");
  const config = resolve(root, "dev/config.json");
  const core = spawn(process.execPath, [main, "--config", config], { cwd: root, stdio: "inherit" });
  core.on("exit", (code) => {
    process.stderr.write(`Core beendet (Code ${code})\n`);
    process.exit(code ?? 1);
  });
  return core;
}

/** Wartet, bis der Core antwortet, damit der Proxy der Shell nicht ins Leere läuft */
async function waitForCore(url = "http://127.0.0.1:7090/api/v1/system/health") {
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Core antwortet nicht auf Port 7090");
}

async function startShell() {
  const server = await createServer({ configFile: resolve(root, "packages/shell/vite.config.ts") });
  await server.listen();
  server.printUrls();
  return server;
}

try {
  buildOnce();
  const core = startCore();
  await waitForCore();
  const shell = await startShell();
  const stop = () => void shell.close().finally(() => core.kill("SIGTERM"));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
} catch (err) {
  process.stderr.write(`dev fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`);
  process.exit(1);
}
