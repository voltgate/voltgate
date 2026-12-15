// Start abgeschlossen: nach Datenbank, Addon-Start und erstem Regelzyklus READY=1 an systemd,
// danach health.json für den Updater
import type { Clock } from "@voltgate/sdk";
import type { CoreContext } from "../context.js";
import { VERSION } from "../version.js";
import { writeHealth } from "./health.js";
import type { SystemdNotifier } from "./systemd.js";

/** Spätestens dann gilt der Start als fertig, auch ohne Zyklus (Echtzeit, unter TimeoutStartSec) */
const FIRST_CYCLE_TIMEOUT_MS = 60_000;

export async function announceReady(
  ctx: CoreContext,
  notifier: SystemdNotifier,
  realClock: Clock,
): Promise<void> {
  const cycled = await firstCycle(ctx, realClock);
  if (!cycled) ctx.logger.warn("first cycle missing", { waitedMs: FIRST_CYCLE_TIMEOUT_MS });
  await notifier.ready();
  await writeHealth(ctx.config.dataDir, {
    version: VERSION,
    startedAt: new Date(ctx.startedAt).toISOString(),
    ok: true,
  });
  ctx.logger.info("voltgate ready", { systemd: notifier.enabled });
}

/** true nach dem ersten Zyklus, false nach dem Zeitlimit */
function firstCycle(ctx: CoreContext, realClock: Clock): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = realClock.setTimeout(() => finish(false), FIRST_CYCLE_TIMEOUT_MS);
    const unsubscribe = ctx.control.onCycle(() => finish(true));
    function finish(cycled: boolean) {
      timer.cancel();
      unsubscribe();
      resolve(cycled);
    }
  });
}
