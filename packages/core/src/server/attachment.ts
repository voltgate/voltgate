// Header `content-disposition` für Downloads (Backup, Journal)
import type { CoreContext } from "../context.js";
import { dayOf } from "../history/time.js";

/** Dateiname `<prefix>-<tag>.<extension>` mit dem heutigen Tag in der Zeitzone der Anlage */
export function attachment(ctx: CoreContext, prefix: string, extension: string): string {
  const day = dayOf(ctx.clock.now(), ctx.system.timezone());
  return `attachment; filename="${prefix}-${day}.${extension}"`;
}
