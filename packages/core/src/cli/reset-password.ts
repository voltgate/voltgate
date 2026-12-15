// `voltgate reset-password`: entfernt den Admin samt Sitzungen und Tokens; danach ist das Setup offen
import type { CoreConfig } from "../config.js";
import { closeDatabases, createContext } from "../core.js";

export function resetPassword(config: CoreConfig): void {
  const ctx = createContext(config);
  try {
    ctx.auth.resetAdmin();
    ctx.logger.info("admin password reset", { dataDir: config.dataDir });
  } finally {
    closeDatabases(ctx);
  }
}
