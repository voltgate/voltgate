// `voltgate reset-password [anmeldename]`: neues Startpasswort für den Benutzer (ohne Angabe für den
// ältesten Admin), beendet seine Sitzungen; das Passwort steht nur auf der Konsole, nie im Log
import { HttpError } from "@voltgate/sdk/internal";
import type { CoreConfig } from "../config.js";
import { closeDatabases, createContext } from "../core.js";

export interface ConsoleOut {
  out(text: string): void;
  err(text: string): void;
}

const STDIO: ConsoleOut = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};

/** Liefert den Exit-Code: 0 bei Erfolg und bei offenem Setup, 1 bei unbekanntem Namen */
export async function resetPassword(
  config: CoreConfig,
  login?: string,
  io: ConsoleOut = STDIO,
): Promise<number> {
  const ctx = createContext(config);
  try {
    const reset = await ctx.auth.resetPassword(login);
    if (!reset) io.out("Noch kein Benutzer: Setup ist offen\n");
    else io.out(`Neues Startpasswort für ${reset.login}: ${reset.password}\n`);
    return 0;
  } catch (err) {
    if (!(err instanceof HttpError) || err.code !== "user-not-found") throw err;
    io.err(`Unbekannter Anmeldename: ${login ?? ""}\n`);
    return 1;
  } finally {
    closeDatabases(ctx);
  }
}
