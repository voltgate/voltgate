// Kindprozesse für `npm run ship`: einzige Stelle mit execFileSync. Die Abläufe bekommen das Objekt als
// `deps.exec`, Tests ersetzen gh, npm und docker (git läuft in Tests echt gegen temporäre Repos).
import { execFileSync } from "node:child_process";

/** Fehler eines Kindprozesses mit seiner Fehlerausgabe, ohne Umgebung oder Eingabe */
export class ExecError extends Error {
  /** @param {string} command @param {string} stderr @param {number | null} status */
  constructor(command, stderr, status) {
    super(`${command} endete mit ${status ?? "Signal"}${stderr ? `: ${stderr.trim()}` : ""}`);
    this.stderr = stderr;
    this.status = status;
  }
}

/** Wirft ExecError mit dem Befehl (Programm und Argumente, nie Eingabe) */
function rethrow(cmd, args, err) {
  const stderr = typeof err?.stderr === "string" ? err.stderr : (err?.stderr?.toString() ?? "");
  throw new ExecError([cmd, ...args].join(" "), stderr, err?.status ?? null);
}

/**
 * `run` zeigt die Ausgabe im Terminal (Tests, Build, Passwortabfrage von minisign), `capture` liefert
 * stdout ohne Leerzeichen am Rand, `ok` meldet nur, ob der Befehl mit 0 endet
 */
export function createExec() {
  const call = (cmd, args, opts, stdio) => {
    try {
      return execFileSync(cmd, args, { cwd: opts.cwd, input: opts.input, encoding: "utf8", stdio });
    } catch (err) {
      return rethrow(cmd, args, err);
    }
  };
  return {
    run: (cmd, args, opts = {}) => {
      call(cmd, args, opts, [opts.input === undefined ? "inherit" : "pipe", "inherit", "inherit"]);
    },
    capture: (cmd, args, opts = {}) => call(cmd, args, opts, ["pipe", "pipe", "pipe"]).trim(),
    ok: (cmd, args, opts = {}) => okOf(() => call(cmd, args, opts, ["pipe", "pipe", "pipe"])),
  };
}

/** Erwarteter Fehler: Exit-Code ≠ 0 heißt nur „nein“ (z. B. `docker info` ohne Docker) */
function okOf(fn) {
  try {
    fn();
    return true;
  } catch (err) {
    if (err instanceof ExecError) return false;
    throw err;
  }
}
