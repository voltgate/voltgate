// Einstieg: Argumente lesen, Core starten, bei SIGTERM geordnet herunterfahren
import { errorMessage } from "@voltgate/sdk/internal";
import { parseArgs } from "./cli/args.js";
import { createClock } from "./clock.js";
import { resetPassword } from "./cli/reset-password.js";
import { type CoreConfig, loadConfig } from "./config.js";
import { type Core, createCore } from "./core.js";
import { createLogger, type CoreLogger } from "./logger.js";
import { announceReady } from "./platform/ready.js";
import { SystemdNotifier } from "./platform/systemd.js";
import { API_VERSION, VERSION } from "./version.js";

/**
 * Länger darf das Herunterfahren nicht dauern (systemd TimeoutStopSec, Standard 90 s, ist größer):
 * laufende Befehle und Bestätigung der Speicher je bis 15 s, Stoppen der Addons mit 5 s Gnadenfrist
 * und das letzte Schreiben der Addons
 */
const SHUTDOWN_TIMEOUT_MS = 40_000;

export async function main(argv: string[]): Promise<void> {
  const bootLogger = createLogger();
  try {
    const options = parseArgs(argv);
    const config = await loadConfig(options);
    if (options.command === "reset-password") {
      process.exitCode = await resetPassword(config, options.login);
    } else await serve(config);
  } catch (err) {
    bootLogger.error("startup failed", { error: errorMessage(err) });
    process.exitCode = 1;
  }
}

async function serve(config: CoreConfig): Promise<void> {
  const core = await createCore(config);
  try {
    const address = await core.listen();
    core.ctx.logger.info("voltgate started", {
      version: VERSION,
      api: API_VERSION,
      address,
      timeScale: core.ctx.clock.timeScale,
    });
  } catch (err) {
    await core.stop();
    throw new Error(listenErrorMessage(err, config.port), { cause: err });
  }
  const notifier = startNotifier(core);
  registerShutdown(core, core.ctx.logger, notifier);
}

/** READY=1, Watchdog und health.json; ein Fehler wird geloggt (der Updater rollt dann zurück) */
function startNotifier(core: Core): SystemdNotifier {
  const realClock = createClock(1);
  const notifier = new SystemdNotifier({ clock: realClock, logger: core.ctx.logger });
  announceReady(core.ctx, notifier, realClock).catch((err: unknown) => {
    core.ctx.logger.error("ready announcement failed", { error: errorMessage(err) });
  });
  return notifier;
}

function listenErrorMessage(err: unknown, port: number): string {
  if ((err as NodeJS.ErrnoException).code === "EADDRINUSE") {
    return `Port ${port} ist belegt, bitte "port" in der Konfiguration ändern`;
  }
  return `Server konnte nicht starten: ${errorMessage(err)}`;
}

function registerShutdown(core: Core, logger: CoreLogger, notifier: SystemdNotifier): void {
  const shutdown = (signal: string) => {
    logger.info("voltgate stopping", { signal });
    notifier.stop();
    // Echtzeit (ohne Zeitraffer): das Herunterfahren darf nie länger hängen
    createClock(1).setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS);
    core.stop().then(
      () => process.exit(0),
      (err: unknown) => {
        logger.error("shutdown failed", { error: errorMessage(err) });
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
